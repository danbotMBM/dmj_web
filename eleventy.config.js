// Eleventy build for danbot lab.
//
// The site is a flat tree of hand-authored pages plus a lot of static assets
// (CSS, JS, photos, sim data, videos) living alongside the Go backend. Eleventy
// turns the .njk / .md pages into HTML using a shared layout + header partial,
// and passthrough-copies every static asset into _site/ untouched.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

module.exports = function (eleventyConfig) {
  // Cache busting: "/games/metro/metro.js" | v  ->  "/games/metro/metro.js?v=1a2b3c4d"
  // (hash of the file's contents). A page then always loads the scripts and
  // styles it was built with, never a stale copy from the browser cache.
  const hashes = new Map();
  eleventyConfig.addFilter("v", (url) => {
    if (!hashes.has(url)) {
      const file = path.join(__dirname, url.replace(/^\//, ""));
      const hash = crypto.createHash("md5").update(fs.readFileSync(file)).digest("hex").slice(0, 10);
      hashes.set(url, `${url}?v=${hash}`);
    }
    return hashes.get(url);
  });
  // Clear between --serve rebuilds so edited files get a new hash.
  eleventyConfig.on("eleventy.before", () => hashes.clear());

  // Some assets we ship are gitignored (e.g. *.mp4 videos), so we can't let
  // Eleventy use .gitignore to decide what to include. We manage ignores
  // ourselves via .eleventyignore instead. (node_modules is always ignored.)
  eleventyConfig.setUseGitIgnore(false);

  // Every static asset extension present in the tree.
  const ASSET_EXT =
    "{jpg,jpeg,JPG,JPEG,png,PNG,gif,svg,webp,ico,mp4,webm,wgsl,txt,json,js,css,woff2}";

  // Root-level assets. Non-recursive globs only match the repo root, so the
  // backend/ and utils/ trees are never pulled in.
  eleventyConfig.addPassthroughCopy("*.css");
  eleventyConfig.addPassthroughCopy("*.js");
  eleventyConfig.addPassthroughCopy("favicon.ico");

  // Per-section assets. Scoped to the content directories so passthrough never
  // recurses into backend/, utils/, or node_modules.
  for (const dir of ["blogs", "games", "photos", "about", "login", "styles"]) {
    eleventyConfig.addPassthroughCopy(`${dir}/**/*.${ASSET_EXT}`);
  }

  // Standalone pages that intentionally don't use the shared site layout
  // (their own complete HTML documents). Copied verbatim.
  eleventyConfig.addPassthroughCopy("blogs/webgpu/sandbox.html");
  eleventyConfig.addPassthroughCopy("games/paper-plane/pad.html");
  eleventyConfig.addPassthroughCopy("games/party/pad.html");
  eleventyConfig.addPassthroughCopy("googleb013b887decc3e89.html");

  return {
    dir: {
      input: ".",
      output: "_site",
      includes: "_includes",
      data: "_data",
    },
    templateFormats: ["njk", "md"],
    markdownTemplateEngine: "njk",
    htmlTemplateEngine: "njk",
  };
};
