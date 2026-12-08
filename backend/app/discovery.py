"""생활권 후보와 최근 검색 관심도 스냅샷."""
import json
import math
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

TREND_PATH = Path(__file__).resolve().parents[1] / "data" / "discovery_trends.json"
SEOUL = timezone(timedelta(hours=9))


def rising_regions(path=TREND_PATH, today=None):
    today = today or datetime.now(SEOUL).date()
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        end = date.fromisoformat(data["end"])
        if not 1 <= (today - end).days <= 7:
            return {}
        return {key: (value, end.isoformat()) for key, value in data["growth"].items()
                if isinstance(value, (float, int)) and math.isfinite(value) and value > 0}
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return {}
