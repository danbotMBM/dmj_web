// Builds games/metro/og.jpg, the Metro List's link-preview image (Open Graph /
// Twitter card): the map around downtown, cropped to 1200x630, with the ~40
// stations nearest Metro Center pinned gold. Re-run if the map or stations change:
//
//   node utils/metro_og_image.mjs . /tmp/og.svg
//   google-chrome --headless=new --hide-scrollbars --window-size=1200,630 --screenshot=/tmp/og.png file:///tmp/og.svg
//   convert /tmp/og.png -strip -quality 85 games/metro/og.jpg
import fs from "fs";
const [,, repo, out] = process.argv;
const src = fs.readFileSync(`${repo}/games/metro/stations.js`, "utf8");
const { STATIONS } = await import("data:text/javascript," + encodeURIComponent(src));
let svg = fs.readFileSync(`${repo}/games/metro/map-light.svg`, "utf8");
// Pin the ~40 stations nearest Metro Center gold, like a well-ridden map.
const mc = STATIONS["metro-center"];
const pinned = Object.values(STATIONS)
  .map(s => [Math.hypot(s.x - mc.x, s.y - mc.y), s]).sort((a, b) => a[0] - b[0]).slice(0, 40).map(p => p[1]);
const dots = pinned.map(s => `<circle cx="${s.x}" cy="${s.y}" r="${s.d / 2 + 1.5}" fill="#e6b422" stroke="#9a7400" stroke-width="2"/>`).join("");
// Crop to a 1200x630 (1.905:1) window centred on downtown.
const w = 760, h = w / (1200 / 630), cx = mc.x, cy = mc.y + 10;
svg = svg.replace(/viewBox="[^"]*"/, `viewBox="${cx - w / 2} ${cy - h / 2} ${w} ${h}"`)
         .replace(/width="1080" height="1312"/, 'width="1200" height="630"')
         .replace(/<\/svg>\s*$/, dots + "</svg>");
fs.writeFileSync(out, svg);
console.log(pinned.length, "pins; first:", pinned.slice(0, 4).map(s => s.name).join(", "));
