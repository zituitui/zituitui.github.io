#!/usr/bin/env python3
"""Save the public MapMyVisitors totals and regional breakdown as a snapshot."""
from datetime import datetime, timezone
from pathlib import Path
import json
import re
import subprocess

SOURCE = "https://mapmyvisitors.com/web/1c2q0"
DESTINATION = Path(__file__).resolve().parents[1] / "src/data/visitor-history.json"


def extract(pattern, html):
    match = re.search(pattern, html)
    if not match:
        raise ValueError(f"Source did not contain the expected field: {pattern}")
    return match[1]


def location_points(html):
    source = json.loads(extract(r"var addressPoints = (\[[^;]+\]);", html))
    cities = []
    countries = []
    for latitude, longitude, label, pageviews, _ in source:
        if not label.strip() or label == "Unknown Location":
            continue
        locality, separator, country = label.rpartition(",")
        if separator and (not locality.strip() or not country.strip()):
            continue
        lat, lon = float(latitude), float(longitude)
        if not (-90 <= lat <= 90 and -180 <= lon <= 180 and pageviews > 0):
            continue
        points = cities if separator else countries
        points.append({
            "label": label,
            "latitude": round(lat, 2),
            "longitude": round(lon, 2),
            "pageviews": pageviews,
        })
    if not cities:
        raise ValueError("The source did not include city-level points; the existing snapshot was kept.")
    cities.sort(key=lambda point: point["label"])
    countries.sort(key=lambda point: point["label"])
    return cities, countries


def main():
    html = subprocess.check_output(
        ["curl", "--fail", "--silent", "--show-error", "--location", "--max-time", "20", SOURCE],
        encoding="utf-8",
    )

    # The geographic report and the dashboard header can refresh at different times.
    total = int(extract(
        r'<strong data-count="(\d+)">[\d,]+</strong>\s+total visits for:\s*'
        r'<div[^>]*>\s*<input[^>]*\bid="dp3"',
        html,
    ))
    started = extract(r'class="text-nowrap pvTT">Since ([A-Za-z]{3} \d+(?:st|nd|rd|th) \d{4})</span>', html)
    since = datetime.strptime(re.sub(r"(?<=\d)(st|nd|rd|th) ", " ", started), "%b %d %Y").date()
    refreshed = extract(r'class="last-update">([^<]+) UTC</span>', html)
    snapshot_at = datetime.strptime(refreshed, "%b %d, %Y %H:%M:%S").replace(tzinfo=timezone.utc)
    heatmap = json.loads(extract(r'var gdpData = (\{[^;]+\});', html))
    if not heatmap or any(type(count) is not int or count < 0 for count in heatmap.values()):
        raise ValueError("Source returned invalid geographic counts.")
    by_region = {code: count for code, count in heatmap.items() if re.fullmatch(r"[A-Z]{2}", code) and count}
    unassigned = total - sum(by_region.values())
    if not by_region or total != sum(heatmap.values()) or snapshot_at.date() < since:
        raise ValueError("The source counts or dates disagree; the existing snapshot was kept.")
    if DESTINATION.exists():
        previous = json.loads(DESTINATION.read_text(encoding="utf-8"))
        if total < previous["pageviews"] or snapshot_at.isoformat().replace("+00:00", "Z") < previous["snapshotAt"]:
            raise ValueError("The source returned an older snapshot; the existing snapshot was kept.")

    cities, country_points = location_points(html)
    snapshot = {
        "source": SOURCE,
        "since": since.isoformat(),
        "snapshotAt": snapshot_at.isoformat().replace("+00:00", "Z"),
        "pageviews": total,
        "unassignedPageviews": unassigned,
        "byRegion": dict(sorted(by_region.items())),
        "cities": cities,
        "countryPoints": country_points,
    }
    temporary = DESTINATION.with_suffix(".tmp")
    temporary.write_text(json.dumps(snapshot, indent=2) + "\n", encoding="utf-8")
    temporary.replace(DESTINATION)
    print(f"Saved {total} pageviews since {since}, {len(cities)} city points, and {len(country_points)} country points.")


if __name__ == "__main__":
    main()
