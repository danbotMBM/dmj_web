#!/usr/bin/env python3
"""Pre-deploy SEO check over the built site (_site/).

Reads the files Eleventy wrote, with no server, and fails (exit 1) on what
would show up as errors in Google Search Console:

  * an internal link, script, stylesheet or image whose target doesn't exist
  * an internal link to a folder without its trailing slash (a 301 hop:
    Search Console's "Page with redirect")
  * a sitemap URL with no page, or one that is noindex, has no <title> or
    meta description, or whose canonical isn't itself
  * robots.txt missing, or not naming the sitemap

and warns about duplicate titles/descriptions and indexable pages left out of
the sitemap. Standard library only.

Usage: python3 utils/seo_check.py [_site]
"""
import os
import re
import sys
from collections import defaultdict
from html.parser import HTMLParser
from urllib.parse import unquote, urljoin, urlparse

SITE_URL = "https://danbotlab.com"
SITE_HOSTS = {"danbotlab.com", "www.danbotlab.com"}

# Pages that are complete documents of their own (not built from the site
# layout), so they aren't held to the layout's SEO rules.
STANDALONE = {"/googleb013b887decc3e89.html", "/blogs/webgpu/sandbox.html",
              "/games/paper-plane/pad.html", "/404.html"}


class PageParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.refs = []  # (attr, value)
        self.title = None
        self._in_title = False
        self.description = None
        self.canonical = None
        self.noindex = False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "a" and a.get("href"):
            self.refs.append(("href", a["href"]))
        elif tag == "link" and a.get("href"):
            rel = (a.get("rel") or "").lower()
            if rel == "canonical":
                self.canonical = a["href"]
            elif rel in ("stylesheet", "icon", "preload", "modulepreload"):
                self.refs.append(("href", a["href"]))
        elif tag in ("script", "img", "source", "video", "audio") and a.get("src"):
            self.refs.append(("src", a["src"]))
        elif tag == "meta":
            name = (a.get("name") or "").lower()
            if name == "description":
                self.description = (a.get("content") or "").strip()
            elif name == "robots" and "noindex" in (a.get("content") or "").lower():
                self.noindex = True
        elif tag == "title":
            self._in_title = True
            self.title = ""

    def handle_endtag(self, tag):
        if tag == "title":
            self._in_title = False

    def handle_data(self, data):
        if self._in_title:
            self.title += data


def page_url(site, path):
    """_site/blogs/x/index.html -> /blogs/x/ ; _site/a.html -> /a.html"""
    rel = "/" + os.path.relpath(path, site).replace(os.sep, "/")
    return rel[: -len("index.html")] if rel.endswith("/index.html") else rel


def resolve(site, url_path):
    """What nginx would do with url_path: 'ok', 'redirect' or 'missing'."""
    fs = os.path.join(site, unquote(url_path).lstrip("/"))
    if url_path.endswith("/"):
        return "ok" if os.path.isfile(os.path.join(fs, "index.html")) else "missing"
    if os.path.isfile(fs):
        return "ok"
    if os.path.isfile(os.path.join(fs, "index.html")):
        return "redirect"
    return "missing"


def main():
    site = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else "_site")
    errors, warnings = [], []

    pages = {}
    for root, _, files in os.walk(site):
        for f in files:
            if f.endswith(".html"):
                path = os.path.join(root, f)
                p = PageParser()
                with open(path, encoding="utf-8", errors="replace") as fh:
                    p.feed(fh.read())
                pages[page_url(site, path)] = p

    # 1. Every internal reference resolves, with no redirect hop.
    for url, p in sorted(pages.items()):
        base = SITE_URL + url
        for attr, ref in p.refs:
            ref = ref.strip()
            if not ref or ref.startswith(("#", "mailto:", "tel:", "javascript:", "data:", "blob:")):
                continue
            if "${" in ref or "{{" in ref:  # template strings inside inline JS
                continue
            target = urlparse(urljoin(base, ref))
            if target.scheme not in ("http", "https") or target.hostname not in SITE_HOSTS:
                continue
            if target.hostname != "danbotlab.com" or target.scheme != "https":
                errors.append(f"{url}: link to non-canonical host/scheme {ref}")
                continue
            state = resolve(site, target.path or "/")
            if state == "missing":
                errors.append(f"{url}: broken {attr} -> {ref}")
            elif state == "redirect" and attr == "href":
                errors.append(f"{url}: link redirects (add trailing slash) -> {ref}")

    # 2. robots.txt and the sitemap.
    robots = os.path.join(site, "robots.txt")
    if not os.path.isfile(robots):
        errors.append("robots.txt missing")
    elif f"Sitemap: {SITE_URL}/sitemap.xml" not in open(robots).read():
        errors.append("robots.txt doesn't declare the sitemap")

    sm_path = os.path.join(site, "sitemap.xml")
    sitemap = []
    if not os.path.isfile(sm_path):
        errors.append("sitemap.xml missing")
    else:
        sitemap = re.findall(r"<loc>\s*([^<\s]+)\s*</loc>", open(sm_path).read())
        if not sitemap:
            errors.append("sitemap.xml has no URLs")

    titles, descs = defaultdict(list), defaultdict(list)
    for loc in sitemap:
        u = urlparse(loc)
        if f"{u.scheme}://{u.netloc}" != SITE_URL:
            errors.append(f"sitemap: non-canonical URL {loc}")
            continue
        p = pages.get(u.path)
        if p is None:
            errors.append(f"sitemap: {loc} has no page" +
                          (" (missing trailing slash)" if resolve(site, u.path) == "redirect" else ""))
            continue
        if p.noindex:
            errors.append(f"sitemap: {loc} is noindex")
        if not (p.title or "").strip():
            errors.append(f"{u.path}: no <title>")
        if not p.description:
            errors.append(f"{u.path}: no meta description")
        if p.canonical != loc:
            errors.append(f"{u.path}: canonical is {p.canonical!r}, expected {loc}")
        titles[(p.title or "").strip()].append(u.path)
        descs[p.description].append(u.path)

    for label, groups in (("title", titles), ("description", descs)):
        for value, urls in groups.items():
            if value and len(urls) > 1:
                warnings.append(f"duplicate {label} on {', '.join(urls)}")

    # 3. Indexable pages that the sitemap leaves out.
    in_sitemap = {urlparse(l).path for l in sitemap}
    for url, p in sorted(pages.items()):
        if url not in in_sitemap and not p.noindex and url not in STANDALONE:
            warnings.append(f"{url}: indexable but not in the sitemap")

    for w in warnings:
        print(f"  warn: {w}")
    for e in errors:
        print(f"  ERROR: {e}")
    print(f"SEO check: {len(pages)} pages, {len(sitemap)} sitemap URLs, "
          f"{len(errors)} errors, {len(warnings)} warnings")
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()
