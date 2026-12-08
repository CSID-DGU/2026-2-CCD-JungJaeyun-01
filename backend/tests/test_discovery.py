import json
from datetime import date
from fastapi.testclient import TestClient
from app.discovery import rising_regions
from app.main import app
from app.services import get_route_provider


def test_growth_snapshot_expires_and_ignores_flat_values(tmp_path):
    path = tmp_path / "trend.json"
    path.write_text(json.dumps({"end":"2026-12-06", "growth":{"a": 4.2, "b": 0, "c": -1}}))
    assert rising_regions(path, date(2026,12,7)) == {"a": (4.2, "2026-12-06")}
    assert rising_regions(path, date(2026,12,15)) == {}


def test_five_people_discovery_rotation_and_share(monkeypatch):
    origins = [(37.5216,126.9242),(37.4981,127.0280),(37.5926,127.0164),
               (37.5345,126.9946),(37.5571,127.0795)]
    query = {"participants": [dict(name=str(i),lat=a,lng=b,age_group="20s") for i,(a,b) in enumerate(origins)],
             "purpose":"meal", "recent_regions":[]}
    monkeypatch.setitem(app.dependency_overrides, get_route_provider, lambda: None)
    monkeypatch.setattr("app.recommend.rising_regions",lambda: {})
    with TestClient(app) as client:
        def result():
            response = client.post("/api/recommend/regions", json=query)
            assert response.status_code == 200
            return response.json()
        first = result()
        assert len(first["regions"]) == 4
        rows = first["meta"]["comparison"]
        assert len(rows) > 8 and any(r["lowest_average"] for r in rows)
        chosen = first["regions"][3]
        assert chosen["rank"] == next(r["rank"] for r in rows if r["id"] == chosen["station"]["id"])
        query["recent_regions"] = [r["station"]["id"] for r in first["regions"]]
        second = result()["regions"][3]
        assert second["station"]["id"] != chosen["station"]["id"]
        query["shared_region_id"] = chosen["station"]["id"]
        assert result()["regions"][3]["station"]["id"] == chosen["station"]["id"]
        del query["shared_region_id"]
        query["recent_regions"] = []
        monkeypatch.setattr("app.recommend.rising_regions",lambda: {second["station"]["id"]:(12.5,"2026-12-06")})
        trending = result()
        assert trending["regions"][3]["station"]["id"] == second["station"]["id"]
        assert "12.5%" in trending["meta"]["discovery_reason"]
