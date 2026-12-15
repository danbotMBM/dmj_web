#!/usr/bin/env python3
"""Build games/metro/map-light.svg and map-dark.svg from WMATA's official
Metrorail system map PDF.

    python3 utils/metro_map_svg.py [path/to/system-map-rail.pdf]

With no path it downloads the PDF from wmata.com. Needs `pdftocairo`
(poppler-utils).

The PDF is converted with pdftocairo, which keeps the PDF's coordinate space
(1080x1312 pt), so the station positions in games/metro/stations.js still line
up. Then the map's handful of neutral colours (paper white, text black, road
grey, park green, river blue...) are swapped for CSS custom properties, and
two copies are written with those pinned to the light and the dark palette.
The page picks one with <picture> and a prefers-color-scheme media query. (A
single SVG with its own prefers-color-scheme block doesn't work: iPhone Safari
sometimes draws an SVG shown as an image in light mode on a dark page.)
Line colours are left alone. White *lettering* (route bullets, labels on
coloured shapes) stays white in both themes.

If WMATA republishes the map with different colours, unknown colours are
reported and left as they are: add them to NEUTRALS below.
"""
import collections
import re
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path

MAP_URL = "https://www.wmata.com/content/dam/wmata-com/maps/system-map-rail.pdf"
OUT_DIR = Path(__file__).resolve().parent.parent / "games" / "metro"
STATIONS_JS = OUT_DIR / "stations.js"
# Sample station markers in the map's key (top right: "Station in Service",
# "Transfer Station"), as (x, y, marker diameter). Not real stations, so not
# in stations.js, but they should look like the stations on the map.
LEGEND_MARKERS = [(943.2, 134.8, 13.6), (976.5, 171.2, 14.9), (943.2, 171.0, 13.6)]

# pdftocairo colour -> CSS variable. Light values are the originals.
NEUTRALS = {
    "rgb(100%, 100%, 100%)": "paper",
    "rgb(13.729858%, 12.159729%, 12.548828%)": "ink",
    "rgb(0%, 0%, 0%)": "ink",
    "rgb(48.182678%, 46.350098%, 47.018433%)": "ink-soft",
    "rgb(76.878357%, 80.744934%, 75.715637%)": "road",
    "rgb(80.000305%, 91.531372%, 58.058167%)": "park",
    "rgb(51.554871%, 76.011658%, 92.431641%)": "water",
    "rgb(58.351135%, 73.84491%, 30.879211%)": "park-ink",
}

PALETTES = {
    "light": "--paper: #ffffff; --ink: #231f20; --ink-soft: #7b7678; --road: #c4cec1;\n"
             "  --park: #cce994; --water: #84c2ec; --park-ink: #95bd4f;",
    "dark": "--paper: #16181c; --ink: #e9e9ec; --ink-soft: #9a9aa2; --road: #3b423d;\n"
            "  --park: #263a1f; --water: #1d3f5c; --park-ink: #6f9a3a;",
}


def round_numbers(svg: str) -> str:
    # 2 decimals is ~1/14 px even at the page's max zoom.
    return re.sub(r"-?\d+\.\d{3,}", lambda m: f"{float(m.group()):.2f}".rstrip("0").rstrip("."), svg)


def theme(svg: str) -> str:
    unknown = collections.Counter()

    def fix_tag(m: re.Match) -> str:
        tag = m.group(0)
        # A white fill on a group of glyphs is lettering on a coloured
        # shape: keep it white in both themes.
        after = svg[m.end():m.end() + 40].lstrip()
        is_text = after.startswith("<use")

        def repl(am: re.Match) -> str:
            attr, colour = am.group(1), am.group(2)
            var = NEUTRALS.get(colour)
            if var is None:
                unknown[colour] += 1
                return am.group(0)
            if var == "paper" and is_text and attr == "fill":
                return am.group(0)
            return f'style="{attr}:var(--{var})"'

        new = re.sub(r'(fill|stroke)="(rgb\([^)]*\))"', repl, tag)
        # Merge two style attributes (fill + stroke) into one.
        styles = re.findall(r'style="([^"]*)"', new)
        if len(styles) > 1:
            new = re.sub(r'\s*style="[^"]*"', "", new)
            new = re.sub(r"^(<\w+)", lambda t: f'{t.group(1)} style="{";".join(styles)}"', new)
        return new

    out = re.sub(r"<(?:g|path|rect|use)\b[^>]*>", fix_tag, svg)
    if unknown:
        print("Left as-is (line/accent colours):")
        for c, n in unknown.most_common():
            print(f"  {n:4d}  {c}")
    return out


def path_points(tag: str):
    d = re.search(r'\bd="([^"]*)"', tag)
    if not d:
        return []
    nums = [float(x) for x in re.findall(r"-?\d+(?:\.\d+)?", d.group(1))]
    pts = list(zip(nums[0::2], nums[1::2]))
    tr = re.search(r"matrix\(([^)]*)\)", tag)
    if tr:
        a, b, c, dd, e, f = map(float, tr.group(1).split(","))
        pts = [(a * x + c * y + e, b * x + dd * y + f) for x, y in pts]
    return pts


def keep_station_colours(svg: str) -> str:
    """Station markers keep their light-mode look (white disc, black rings)
    in both themes. Transfer stations are black rings whose gaps show the
    paper through, so each station also gets a white disc underneath."""
    stations = [tuple(map(float, m)) for m in
                re.findall(r"x: ([\d.]+), y: ([\d.]+), d: ([\d.]+)", STATIONS_JS.read_text())]
    stations += LEGEND_MARKERS
    underlaid = set()
    pinned = 0

    def fix(m: re.Match) -> str:
        nonlocal pinned
        tag = m.group(0)
        if "var(--paper)" not in tag and "var(--ink)" not in tag:
            return tag
        pts = path_points(tag)
        if len(pts) < 12:  # station markers are curves; skip small ticks
            return tag
        for i, (cx, cy, d) in enumerate(stations):
            # Transfer stations' outer rings reach ~2x the recorded marker
            # size; bezier control points also sit a bit outside each circle.
            r = d * 1.15 + 1
            if all((x - cx) ** 2 + (y - cy) ** 2 <= r * r for x, y in pts):
                pinned += 1
                tag = tag.replace("var(--paper)", "#ffffff").replace("var(--ink)", "#231f20")
                if i not in underlaid:
                    underlaid.add(i)
                    tag = f'<circle cx="{cx}" cy="{cy}" r="{d / 2 - 0.2:.2f}" fill="#ffffff"/>' + tag
                return tag
        return tag

    out = re.sub(r"<path\b[^>]*>", fix, svg)
    print(f"Pinned {pinned} station marker paths across {len(underlaid)}/{len(stations)} stations")
    return out


def main() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        if len(sys.argv) > 1:
            pdf = Path(sys.argv[1])
        else:
            pdf = tmp / "map.pdf"
            print(f"Downloading {MAP_URL}")
            urllib.request.urlretrieve(MAP_URL, pdf)
        raw = tmp / "map.svg"
        subprocess.run(["pdftocairo", "-svg", str(pdf), str(raw)], check=True)
        svg = raw.read_text()

    svg = re.sub(r"<\?xml[^>]*>\s*", "", svg)
    svg = theme(svg)
    svg = keep_station_colours(svg)
    svg = round_numbers(svg)
    svg = re.sub(r'\s*fill-opacity="1"', "", svg)
    svg = re.sub(r'\s*stroke-opacity="1"', "", svg)
    svg = re.sub(r"\n\s*", "\n", svg)
    svg = svg.replace("<svg ", "<svg role=\"img\" aria-label=\"WMATA Metrorail system map\" ", 1)

    for name, palette in PALETTES.items():
        style = f"<style>\n:root {{\n  {palette}\n}}\n</style>"
        out_svg = svg.replace(">", ">" + style, 1)  # right after the opening <svg ...>
        out_svg = (f"<!-- Metrorail system map (c) WMATA, from wmata.com/schedules/maps. "
                   f"Recoloured ({name} theme). -->\n" + out_svg)
        out = OUT_DIR / f"map-{name}.svg"
        out.write_text(out_svg)
        print(f"Wrote {out} ({out.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
