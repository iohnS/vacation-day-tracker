"""Refresh supplemental nationwide public holidays. Requires holidays==0.111."""
import json
from importlib.metadata import distribution
from pathlib import Path

import holidays

config = Path(__file__).parent / "config"
live = set(json.loads((config / "nager.json").read_text()))
codes = set(holidays.list_supported_countries(include_aliases=False))
if len(codes) != 250 or not live <= codes:
    raise ValueError("Check coverage before replacing the holiday data")

first, last = 2000, 2040
calendars = {}
for code in sorted(codes - live):
    years = []
    for year in range(first, last + 1):
        days = holidays.country_holidays(code, years=year, categories="public")
        # One string per year, four digits per date. Never shift dates across years.
        years.append("".join(day.strftime("%m%d") for day in sorted(days) if day.year == year))
    calendars[code] = years
    missing = [first + i for i, dates in enumerate(years) if not dates]
    if missing:
        print(code, "no dates for", missing)

data = {"version": holidays.__version__, "first": first, "last": last, "dates": calendars}
(config / "holidays.json").write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
package = distribution("holidays")
license_path = next(f for f in package.files if str(f).endswith("/licenses/LICENSE"))
(config / "holidays-LICENSE.txt").write_text(license_path.read_text(encoding="utf-8"), encoding="utf-8")
