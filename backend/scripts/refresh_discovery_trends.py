"""NAVER_CLIENT_ID / NAVER_CLIENT_SECRET 환경변수로 최근 2주와 직전 2주 검색 관심도를 비교."""
import json
import os
import logging
from tempfile import NamedTemporaryFile
import sys
from datetime import datetime, timedelta
from pathlib import Path
from urllib.request import Request, urlopen

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.discovery import SEOUL, TREND_PATH
from app.stations import load_stations


def refresh():
    end = datetime.now(SEOUL).date() - timedelta(days=1)
    days = [(end - timedelta(days=n)).isoformat() for n in reversed(range(28))]
    stations = [s for s in load_stations() if s.id.startswith("area-")]
    growth = {}
    for start in range(0, len(stations), 5):
        groups = [{"groupName": s.id, "keywords": [s.name.removesuffix("역") + word
                   for word in (" 맛집", " 카페", " 가볼만한곳")]} for s in stations[start:start + 5]]
        body = {"startDate": days[0], "endDate": days[-1], "timeUnit": "date", "keywordGroups": groups}
        req = Request("https://naverapihub.apigw.ntruss.com/search-trend/v1/search", json.dumps(body).encode(),
                      headers={"Content-Type": "application/json", "X-NCP-APIGW-API-KEY-ID": os.environ["NAVER_CLIENT_ID"],
                               "X-NCP-APIGW-API-KEY": os.environ["NAVER_CLIENT_SECRET"]})
        with urlopen(req, timeout=15) as response:
            for result in json.load(response)["results"]:
                daily = {r["period"]: r["ratio"] for r in result["data"]}
                if all(d in daily for d in days):
                    before = sum(daily[d] for d in days[:14])
                    if before > 0:
                        growth[result["title"]] = round((sum(daily[d] for d in days[14:]) / before - 1) * 100, 1)
    with NamedTemporaryFile(mode="w", dir=TREND_PATH.parent, delete=False, encoding="utf-8") as output:
        json.dump({"end": days[-1], "growth": growth}, output)
        temporary = Path(output.name)
    temporary.replace(TREND_PATH)


def refresh_if_needed():
    try:
        yesterday = (datetime.now(SEOUL).date() - timedelta(days=1)).isoformat()
        if TREND_PATH.exists() and json.loads(TREND_PATH.read_text())["end"] == yesterday:
            return
    except (ValueError, OSError, KeyError):
        pass
    try:
        refresh()
    except Exception as exc:
        logging.getLogger(__name__).warning("검색 추이 갱신 실패 (%s)", type(exc).__name__)


if __name__ == "__main__":
    refresh()
