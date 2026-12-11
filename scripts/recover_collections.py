import json
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.error import URLError
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo


COLLECTIONS = (
    ('update-news.yml', 'news-data.json', 'updatedAt', 55),
    ('update-promotions.yml', 'promotions-live.json', 'checkedAt', 175),
    ('monitor-sites.yml', 'updates-data.json', 'generatedAt', 175),
)
MOSCOW = ZoneInfo('Europe/Moscow')


def fresh_snapshot(path, key, now, max_age):
    try:
        payload = json.loads(path.read_text(encoding='utf-8'))
        if key == 'fullUpdatedAt' and key not in payload:
            key = 'updatedAt'
        timestamp = datetime.fromisoformat(payload[key])
        return timedelta(0) <= now - timestamp < max_age
    except (OSError, ValueError, TypeError, KeyError):
        return False


def full_news_due(now, snapshot):
    local = now.astimezone(MOSCOW)
    hour = 19 if local.hour >= 19 or local.hour < 6 else 6
    slot = local.replace(hour=hour, minute=0, second=0, microsecond=0)
    if local.hour < 6:
        slot -= timedelta(days=1)
    return not fresh_snapshot(snapshot, 'fullUpdatedAt', now, now - slot + timedelta(seconds=1))


def news_recovery_mode(now, snapshot):
    if now.astimezone(MOSCOW).hour in (5, 18):
        return None
    if full_news_due(now, snapshot):
        return 'full'
    if not fresh_snapshot(snapshot, 'updatedAt', now, timedelta(minutes=55)):
        return 'incremental'
    return None


def recover(api, root, now, collections=COLLECTIONS):
    failures = []
    for workflow, filename, key, minutes in collections:
        snapshot = root / filename
        if workflow == 'update-news.yml':
            mode = news_recovery_mode(now, snapshot)
            if not mode:
                print(f'{workflow}: no additional scan due')
                continue
        elif fresh_snapshot(snapshot, key, now, timedelta(minutes=minutes)):
            print(f'{workflow}: fresh snapshot')
            continue
        endpoint = f'/actions/workflows/{workflow}'
        try:
            runs = api(endpoint + '/runs?branch=main&per_page=10')['workflow_runs']
            if any(run['status'] != 'completed' for run in runs):
                print(f'{workflow}: already running or queued')
                continue
            dispatch = {'ref': 'main'}
            if workflow == 'update-news.yml':
                dispatch['inputs'] = {'mode': mode}
            api(endpoint + '/dispatches', dispatch)
            print(f'{workflow}: recovery requested')
        except (URLError, TimeoutError, ValueError, KeyError, TypeError) as error:
            print(f'{workflow}: recovery failed ({error})')
            failures.append(workflow)
    return failures


def main():
    repository = os.environ['GITHUB_REPOSITORY']
    token = os.environ['GH_TOKEN']

    def api(endpoint, data=None):
        request = Request(
            f'https://api.github.com/repos/{repository}{endpoint}',
            data=json.dumps(data).encode() if data is not None else None,
            headers={
                'Authorization': f'Bearer {token}',
                'Accept': 'application/vnd.github+json',
                'Content-Type': 'application/json',
                'X-GitHub-Api-Version': '2022-11-28',
            },
        )
        with urlopen(request, timeout=15) as result:
            body = result.read()
            return json.loads(body) if body else None

    collections = COLLECTIONS[:1] if os.environ.get('NEWS_ONLY') == '1' else COLLECTIONS
    return bool(recover(api, Path.cwd(), datetime.now(timezone.utc), collections))


if __name__ == '__main__':
    raise SystemExit(main())
