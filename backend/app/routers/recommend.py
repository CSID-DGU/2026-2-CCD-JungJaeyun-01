import logging
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException

from app import settings
from app.config import PlaceConfig, RegionConfig, load_meeting_defaults, load_place_config, load_region_config
from app.geo import Coord
from app.line_colors import apply_line_colors
from app.meeting import InvalidMeetingTime, resolve_meeting_time
from app.place_recommend import recommend_with_places
from app.providers.base import RouteProvider, RouteUnavailable
from app.recommend import recommend_regions
from app.route_model import route_to_dict
from app.schemas import (
    RecommendResponse,
    RegionRecommendRequest,
    RegionRecommendResponse,
    RouteOut,
    RouteRequest,
    DriveRequest,
    RouteResponse,
)
from app.services import get_estimator, get_place_service, get_rating_service, get_route_provider, get_routes_store
from app.services.place_search import PlaceService
from app.services.rating import RatingService
from app.services.routes_store import RoutesStore, today
from app.stations import Station, load_stations
from app.subway import TravelEstimator, enrich_route_stops, load_network

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/recommend", tags=["recommend"])
route_router = APIRouter(prefix="/api", tags=["route"])


def get_stations() -> tuple[Station, ...]:
    return load_stations()


def meeting_time_of(value: datetime | None) -> datetime:
    """요청의 약속 시간을 해석한다. 없으면 기본값(다음 토요일 18시), 너무 가까우면 422."""
    weekday, hour = load_meeting_defaults()
    try:
        return resolve_meeting_time(value, weekday=weekday, hour=hour)
    except InvalidMeetingTime as e:
        raise HTTPException(status_code=422, detail=str(e)) from e


@router.post("", response_model=RecommendResponse)
def post_recommend(
    request: RegionRecommendRequest,
    estimator: TravelEstimator = Depends(get_estimator),
    provider: RouteProvider = Depends(get_route_provider),
    place_service: PlaceService = Depends(get_place_service),
    rating_service: RatingService = Depends(get_rating_service),
    stations: tuple[Station, ...] = Depends(get_stations),
    region_config: RegionConfig = Depends(load_region_config),
    place_config: PlaceConfig = Depends(load_place_config),
) -> RecommendResponse:
    """1단계(추정, API 0회) → 후보 8곳을 2단계(경로 API, 최대 1회)로 확인한 최종 3곳 + 지역별 장소 5곳.

    경로는 약속 시간(meeting_time)에 도착하는 기준으로 구한다.
    """
    return recommend_with_places(request, estimator, provider, place_service, rating_service,
                                 stations, region_config, place_config, meeting_time_of(request.meeting_time))


@router.post("/regions", response_model=RegionRecommendResponse)
def post_recommend_regions(
    request: RegionRecommendRequest,
    estimator: TravelEstimator = Depends(get_estimator),
    provider: RouteProvider = Depends(get_route_provider),
    stations: tuple[Station, ...] = Depends(get_stations),
    config: RegionConfig = Depends(load_region_config),
) -> RegionRecommendResponse:
    """지역(역) 추천만 필요할 때."""
    return recommend_regions(request, estimator, provider, stations, config, meeting_time_of(request.meeting_time))


@route_router.post("/route", response_model=RouteResponse)
def post_route(
    request: RouteRequest,
    estimator: TravelEstimator = Depends(get_estimator),
    provider: RouteProvider = Depends(get_route_provider),
    stations: tuple[Station, ...] = Depends(get_stations),
) -> RouteResponse:
    """참여자 한 명의 상세 경로. 사용자가 이름을 눌렀을 때만 호출한다 (캐시됨).

    약속 시간에 도착하려면 몇 시에 출발해야 하는지가 route.departureTime에 들어 있다.
    경로 API가 실패하면 지하철 그래프 추정 경로(source='estimate')를 돌려주고 note에 이유를 적는다.
    """
    station = next((s for s in stations if s.id == request.station_id), None)
    if station is None:
        raise HTTPException(status_code=404, detail="알 수 없는 도착역입니다.")
    origin = Coord(request.lat, request.lng)
    meeting_time = meeting_time_of(request.meeting_time)
    try:
        if request.alternatives and hasattr(provider, "options"):
            try:
                options = provider.options(origin, station, meeting_time)
            except RouteUnavailable:
                options = []
            if options:
                fastest = min(options, key=lambda r: (r.total_minutes, r.transfers))
                fewest = min(options, key=lambda r: (r.transfers, r.total_minutes))
                def output(r):
                    return RouteOut.model_validate(route_to_dict(apply_line_colors(enrich_route_stops(r, load_network()))))
                return RouteResponse(route=output(fastest), fewer=output(fewest) if fewest != fastest else None)
        route = apply_line_colors(enrich_route_stops(provider.route(origin, station, meeting_time), load_network()))
        return RouteResponse(route=RouteOut.model_validate(route_to_dict(route)))
    except RouteUnavailable as e:
        logger.warning("상세 경로 조회 실패, 추정 경로로 대체: %s", e)
        estimate = estimator.estimate_route(origin, station)
        if estimate is None:
            raise HTTPException(status_code=503, detail=f"경로를 구하지 못했어요: {e}") from e
        return RouteResponse(route=RouteOut.model_validate(route_to_dict(estimate)),
                             note=f"실제 경로 조회에 실패해 추정 경로를 보여줘요 ({e})")


@route_router.get("/dev/usage")
def get_usage(store: RoutesStore = Depends(get_routes_store), provider: RouteProvider = Depends(get_route_provider)) -> dict:
    """개발용: 오늘 경로 API 호출 수 (화면 구석 표시용)."""
    return {
        "day": today(), "provider": provider.name, "mode": settings.ROUTE_MODE,
        "counters": store.usage(),  # matrix, route, cache_hit, replay_hit, replay_miss, error, odsay
    }


@route_router.post("/drive")
def drive(request: DriveRequest, stations: tuple[Station, ...] = Depends(get_stations)):
    import httpx
    station = next((s for s in stations if s.id == request.station_id), None)
    if station is None:
        raise HTTPException(404, "알 수 없는 도착역입니다.")
    if not settings.KAKAO_REST_API_KEY:
        raise HTTPException(503, "카카오 REST 키 설정이 필요해요.")
    destination = request.destination or station.coord
    try:
        response = httpx.get("https://apis-navi.kakaomobility.com/v1/directions",
                             headers={"Authorization": "KakaoAK " + settings.KAKAO_REST_API_KEY},
                             params={"origin": f"{request.lng},{request.lat}",
                                     "destination": f"{destination.lng},{destination.lat}",
                                     "summary": "false"}, timeout=8)
        response.raise_for_status()
        route = response.json()["routes"][0]
        if route["result_code"] != 0:
            raise HTTPException(422, "이 출발지와 목적지 사이의 자동차 경로를 찾지 못했어요.")
        summary = route["summary"]
        path, roads = [], []
        for section in route["sections"]:
            for road in section["roads"]:
                vertices = road["vertexes"]
                if len(vertices) < 4 or len(vertices) % 2:
                    raise ValueError("incomplete road")
                for lng, lat in zip(vertices[::2], vertices[1::2]):
                    if not (-180 <= lng <= 180 and -90 <= lat <= 90):
                        raise ValueError("invalid coordinate")
                    if not path or path[-1] != [lat, lng]:
                        path.append([lat, lng])
                name = road.get("name")
                if name and (not roads or roads[-1] != name):
                    roads.append(name)
        if len(path) < 2 or summary["duration"] < 0 or summary["distance"] < 0:
            raise ValueError("incomplete route")
        return {"minutes": max(1, round(summary["duration"] / 60)), "distance": summary["distance"],
                "path": path, "roads": roads, "taxi": (summary.get("fare") or {}).get("taxi")}
    except httpx.TimeoutException:
        raise HTTPException(504, "자동차 경로 응답이 늦어지고 있어요. 다시 시도해 주세요.")
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code in (401, 403):
            raise HTTPException(503, "카카오 자동차 길찾기 권한을 확인해 주세요.") from exc
        raise HTTPException(503, "자동차 길찾기 서비스에 연결할 수 없어요.") from exc
    except (httpx.HTTPError, KeyError, IndexError, ValueError, TypeError):
        raise HTTPException(503, "자동차 경로 정보를 받지 못했어요. 잠시 뒤 다시 시도해 주세요.")
