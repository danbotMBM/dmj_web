#!/usr/bin/env python3
"""Weekly SEO health report for danbotlab.com, posted to Discord.

Pulls from Google Search Console (read-only) and crawls the live site, then
posts one summary to the same Discord webhook the backend's analytics use:

  * clicks, impressions and average position: last 7 days vs the 7 before
  * top pages, and pages that lost the most clicks
  * sitemap status (errors, warnings, last read)
  * index status of every sitemap URL (URL Inspection), listing the ones
    Google hasn't indexed and why
  * live crawl: any internal URL that doesn't answer 200 (or one 301 hop)

Auth is Google Application Default Credentials: by default the gcloud ADC
login at ~/.config/gcloud/application_default_credentials.json (an
"authorized_user" file, made with
`gcloud auth application-default login --scopes=...webmasters.readonly,...cloud-platform`).
Standard library only.

Usage:
  python3 utils/seo_report.py            # post to Discord
  python3 utils/seo_report.py --dry-run  # print instead

Env:
  GOOGLE_APPLICATION_CREDENTIALS  ADC file (default: gcloud's)
  DISCORD_WEBHOOK_FILE            webhook URL file (default: backend/discord_webhook.txt next to this repo)
  GSC_SITE                        property (default: sc-domain:danbotlab.com)
"""
import datetime as dt
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request

SITE = os.environ.get("GSC_SITE", "sc-domain:danbotlab.com")
SITE_URL = "https://danbotlab.com"
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ADC = os.environ.get("GOOGLE_APPLICATION_CREDENTIALS",
                     os.path.expanduser("~/.config/gcloud/application_default_credentials.json"))
WEBHOOK_FILE = os.environ.get("DISCORD_WEBHOOK_FILE", os.path.join(REPO, "backend", "discord_webhook.txt"))
DISCORD_MAX = 2000
UA = "danbotlab-seo-report/1.0"


# ---------------------------------------------------------------- HTTP / auth

def http(method, url, body=None, headers=None, follow=True, timeout=30):
    data = None
    headers = dict(headers or {})
    if body is not None:
        if isinstance(body, dict):
            data = json.dumps(body).encode()
            headers.setdefault("Content-Type", "application/json")
        else:
            data = body.encode() if isinstance(body, str) else body
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    opener = urllib.request.build_opener() if follow else urllib.request.build_opener(_NoRedirect)
    try:
        with opener.open(req, timeout=timeout) as r:
            return r.status, dict(r.headers), r.read()
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers or {}), e.read()


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


class GSC:
    def __init__(self):
        creds = json.load(open(ADC))
        if creds.get("type") != "authorized_user":
            sys.exit(f"{ADC}: expected an authorized_user ADC file, got {creds.get('type')!r}")
        status, _, body = http("POST", "https://oauth2.googleapis.com/token", urllib.parse.urlencode({
            "grant_type": "refresh_token",
            "client_id": creds["client_id"],
            "client_secret": creds["client_secret"],
            "refresh_token": creds["refresh_token"],
        }), {"Content-Type": "application/x-www-form-urlencoded"})
        if status != 200:
            raise RuntimeError(f"Google token refresh failed ({status}): {body[:300]!r}. "
                               "Re-run `gcloud auth application-default login` with the webmasters.readonly scope.")
        self.headers = {"Authorization": "Bearer " + json.loads(body)["access_token"]}
        if creds.get("quota_project_id"):
            self.headers["x-goog-user-project"] = creds["quota_project_id"]
        self.site = urllib.parse.quote(SITE, safe="")

    def call(self, method, url, body=None):
        status, _, data = http(method, url, body, self.headers)
        if status != 200:
            raise RuntimeError(f"{method} {url} -> {status}: {data[:300]!r}")
        return json.loads(data or b"{}")

    def analytics(self, start, end, dims):
        return self.call("POST", f"https://www.googleapis.com/webmasters/v3/sites/{self.site}/searchAnalytics/query",
                         {"startDate": str(start), "endDate": str(end), "dimensions": dims,
                          "rowLimit": 1000, "dataState": "final"}).get("rows", [])

    def sitemaps(self):
        return self.call("GET", f"https://www.googleapis.com/webmasters/v3/sites/{self.site}/sitemaps").get("sitemap", [])

    def inspect(self, url):
        r = self.call("POST", "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect",
                      {"inspectionUrl": url, "siteUrl": SITE})
        return r.get("inspectionResult", {}).get("indexStatusResult", {})


# ------------------------------------------------------------------ sections

def totals(rows):
    clicks = sum(r["clicks"] for r in rows)
    imps = sum(r["impressions"] for r in rows)
    pos = sum(r["position"] * r["impressions"] for r in rows) / imps if imps else 0
    return clicks, imps, pos


def delta(new, old, fmt="{:+d}"):
    return fmt.format(new - old)


def short(url):
    return url.replace(SITE_URL, "") or "/"


def performance(gsc, lines):
    end = dt.date.today() - dt.timedelta(days=3)  # final data lags 2-3 days
    cur_start, prev_end = end - dt.timedelta(days=6), end - dt.timedelta(days=7)
    prev_start = prev_end - dt.timedelta(days=6)
    cur = gsc.analytics(cur_start, end, ["page"])
    prev = gsc.analytics(prev_start, prev_end, ["page"])
    c, i, p = totals(cur)
    pc, pi, pp = totals(prev)
    lines.append(f"**Search, {cur_start:%b %d} – {end:%b %d}** (vs the week before)")
    lines.append(f"Clicks **{c}** ({delta(c, pc)}) · Impressions **{i}** ({delta(i, pi)}) · "
                 f"Avg position **{p:.1f}** ({p - pp:+.1f}; lower is better)")

    prev_by = {r["keys"][0]: r for r in prev}
    top = sorted(cur, key=lambda r: (-r["clicks"], -r["impressions"]))[:5]
    if top:
        lines.append("Top pages: " + ", ".join(
            f"`{short(r['keys'][0])}` {int(r['clicks'])}c/{int(r['impressions'])}i" for r in top))
    cur_by = {r["keys"][0]: r for r in cur}
    drops = []
    for page, r in prev_by.items():
        lost = r["clicks"] - cur_by.get(page, {}).get("clicks", 0)
        if lost >= 2:
            drops.append((lost, page))
    if drops:
        lines.append("Lost clicks: " + ", ".join(f"`{short(p)}` −{int(n)}" for n, p in sorted(drops, reverse=True)[:5]))

    queries = gsc.analytics(cur_start, end, ["query"])
    topq = sorted(queries, key=lambda r: (-r["clicks"], -r["impressions"]))[:5]
    if topq:
        lines.append("Top searches: " + ", ".join(
            f"“{r['keys'][0][:40]}” {int(r['clicks'])}c/{int(r['impressions'])}i" for r in topq))


def sitemap_status(gsc, lines):
    maps = gsc.sitemaps()
    if not maps:
        lines.append("**Warning: no sitemap submitted** in Search Console.")
        return
    for m in maps:
        errs, warns = int(m.get("errors", 0)), int(m.get("warnings", 0))
        flag = "**Warning:** " if errs or warns or m.get("isPending") else ""
        last = (m.get("lastDownloaded") or "never")[:10]
        lines.append(f"{flag}Sitemap `{short(m['path'])}`: last read {last}, {errs} errors, {warns} warnings")


def fetch_sitemap():
    status, _, body = http("GET", SITE_URL + "/sitemap.xml", headers={"User-Agent": UA})
    if status != 200:
        raise RuntimeError(f"sitemap.xml -> {status}")
    return re.findall(r"<loc>\s*([^<\s]+)\s*</loc>", body.decode())


def index_status(gsc, urls, lines):
    indexed, problems = 0, []
    for u in urls:
        try:
            r = gsc.inspect(u)
        except RuntimeError as e:
            problems.append(f"`{short(u)}`: inspection failed ({str(e)[:60]})")
            continue
        state = r.get("coverageState", "?")
        if r.get("verdict") == "PASS":
            indexed += 1
        else:
            problems.append(f"`{short(u)}`: {state}")
    lines.append(f"**Index:** {indexed}/{len(urls)} sitemap pages indexed")
    lines.extend("• " + p for p in problems)


def live_crawl(urls, lines):
    """Fetch every sitemap URL and every internal link they contain."""
    seen, bad, queue = {}, [], list(urls)
    asset = re.compile(r"\.(css|js|mjs|png|jpe?g|gif|svg|webp|ico|mp4|webm|json|txt|wgsl|xml)$", re.I)
    while queue and len(seen) < 300:
        u = queue.pop()
        if u in seen:
            continue
        status, headers, body = http("GET", u, headers={"User-Agent": UA}, follow=False)
        seen[u] = status
        if status in (301, 308):
            loc = urllib.parse.urljoin(u, headers.get("Location", ""))
            if loc.rstrip("/") + "/" != u.rstrip("/") + "/":  # anything but a slash fix is worth a note
                bad.append(f"`{short(u)}` {status} → `{short(loc)}`")
            elif u not in urls:
                bad.append(f"`{short(u)}` is linked without its trailing slash")
            continue
        if status != 200:
            bad.append(f"`{short(u)}` {status}")
            continue
        if "html" not in headers.get("Content-Type", headers.get("content-type", "")):
            continue
        for href in re.findall(r'href=["\']([^"\'#]+)', body.decode("utf-8", "replace")):
            t = urllib.parse.urljoin(u, href)
            p = urllib.parse.urlparse(t)
            if p.netloc == "danbotlab.com" and not asset.search(p.path):
                queue.append(urllib.parse.urlunparse(p._replace(query="", fragment="")))
    lines.append(f"**Live crawl:** {len(seen)} URLs, " + ("all OK" if not bad else f"{len(bad)} problem(s)"))
    lines.extend("• " + b for b in bad[:15])


# --------------------------------------------------------------------- output

def post(lines, dry_run):
    chunks, cur = [], ""
    for line in lines:
        if len(cur) + len(line) + 1 > DISCORD_MAX:
            chunks.append(cur)
            cur = ""
        cur += line + "\n"
    if cur:
        chunks.append(cur)
    if dry_run:
        print("\n---\n".join(chunks))
        return
    url = open(WEBHOOK_FILE).read().strip()
    if not url.startswith("https://discord.com/api/webhooks/") and not url.startswith("https://discordapp.com/api/webhooks/"):
        sys.exit(f"{WEBHOOK_FILE} doesn't hold a Discord webhook URL")
    for c in chunks:
        status, _, body = http("POST", url, {"content": c, "username": "danbot lab SEO",
                                             "allowed_mentions": {"parse": []}},
                               {"User-Agent": UA})
        if status not in (200, 204):
            sys.exit(f"Discord webhook {status}: {body[:200]!r}")


def main():
    dry_run = "--dry-run" in sys.argv
    lines = [f"**Weekly SEO report — danbotlab.com** ({dt.date.today():%a %b %d})"]
    sections = []
    try:
        gsc = GSC()
        sections += [lambda: performance(gsc, lines), lambda: sitemap_status(gsc, lines)]
    except Exception as e:  # still send the crawl, and say why GSC is missing
        lines.append(f"**Warning:** Search Console unavailable: {e}")
        gsc = None
    urls = []
    try:
        urls = fetch_sitemap()
    except Exception as e:
        lines.append(f"**Warning:** Couldn't read the live sitemap: {e}")
    if gsc and urls:
        sections.append(lambda: index_status(gsc, urls, lines))
    if urls:
        sections.append(lambda: live_crawl(urls, lines))
    for s in sections:
        lines.append("")
        try:
            s()
        except Exception as e:
            lines.append(f"**Warning:** {e}")
    post(lines, dry_run)


if __name__ == "__main__":
    main()
