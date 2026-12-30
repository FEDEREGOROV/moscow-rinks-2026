#!/usr/bin/env bash
set -euo pipefail

message=$1
shift
git add .news-store/news.sqlite3.gz news-data.json "$@"
if git ls-files --error-unmatch .news-store/news.sqlite3 >/dev/null 2>&1; then
  git rm -- .news-store/news.sqlite3
fi
if [[ -f news-data-sources.json ]]; then
  git add news-data-sources.json
fi
if ! git diff --cached --quiet -- news-data.json; then
  python3 scripts/export_instagram_mentions.py
  python3 scripts/export_rink_mentions.py
  python3 scripts/export_dashboard_news.py
  python3 -c 'import json; print(json.dumps({"updatedAt": json.load(open("news-data.json", encoding="utf-8"))["updatedAt"]}))' > news-version.json
  git add news-version.json instagram-mentions.json rink-mentions.json dashboard-news.json
fi
if ! git diff --cached --quiet -- .news-store/instagram-discovery.json; then
  python3 scripts/export_instagram_search_log.py
  git add instagram-search-log.json
fi
if git diff --cached --quiet; then
  exit 0
fi

git config user.name 'github-actions[bot]'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
git commit -m "$message"

for attempt in 1 2 3; do
  git fetch origin main
  if ! git diff --quiet HEAD^ FETCH_HEAD -- .news-store/news.sqlite3 .news-store/news.sqlite3.gz .news-store/instagram-discovery.json news-data.json news-data-sources.json news-version.json instagram-search-log.json instagram-mentions.json rink-mentions.json dashboard-news.json max-channel-catalogue.json 'news-*-sources.json'; then
    echo 'News data or the source catalogue changed after the scan started.'
    exit 1
  fi
  git rebase FETCH_HEAD
  if git push origin HEAD:main; then
    exit 0
  fi
done
exit 1
