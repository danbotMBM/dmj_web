# Utilities for making this website easier

This folder should not be accessible from the internet. If it is that is kinda cringe.

## Image processor for making varying levels of image qualities for lazy loading

## markdown to html script

## SEO checks

- `seo_check.py [_site]` runs on every `deploy.sh`, after the Eleventy build, and stops the deploy on
  broken or redirecting internal links, or a sitemap page that's missing, noindex, untitled or wrongly
  canonical. Standard library only; reads the built files, needs no server.
- `seo_report.py [--dry-run]` posts a weekly Search Console + live-crawl summary to the Discord webhook in
  `backend/discord_webhook.txt`. It authenticates with the gcloud ADC login
  (`gcloud auth application-default login --scopes=https://www.googleapis.com/auth/webmasters.readonly,https://www.googleapis.com/auth/cloud-platform`).
  Run weekly from cron:
  `0 9 * * 1 cd /opt/dmj_web && python3 utils/seo_report.py >> $HOME/.local/state/seo_report.log 2>&1`
