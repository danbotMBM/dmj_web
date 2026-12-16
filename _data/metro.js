// The Metro List's stations and lines, read at build time from the same
// module the page's script uses (games/metro/stations.js), so the station list
// written into the page's HTML for search engines can never drift from the map.
const fs = require("fs");
const path = require("path");

module.exports = async function () {
  // Imported from source text: stations.js is an ES module in a CommonJS
  // package, and importing the file by path makes Node warn on every build.
  const src = fs.readFileSync(path.join(__dirname, "..", "games", "metro", "stations.js"), "utf8");
  const { LINES, STATIONS } = await import("data:text/javascript," + encodeURIComponent(src));
  const stations = Object.values(STATIONS);
  const byName = (a, b) => a.localeCompare(b);
  const lineNames = Object.values(LINES).map((l) => l.name);
  return {
    total: stations.length,
    // "Red, Orange, Silver, Blue, Yellow and Green"
    lineNames: lineNames.slice(0, -1).join(", ") + " and " + lineNames.at(-1),
    lines: Object.entries(LINES).map(([code, line]) => ({
      code,
      name: line.name,
      color: line.color,
      stations: stations.filter((s) => s.lines.includes(code)).map((s) => s.name).sort(byName),
    })),
  };
};
