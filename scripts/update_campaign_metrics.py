"""Drive one resumable daily collection of marketing reports."""

import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request

AUDIENCE = "luzhniki-campaign-metrics"
SYNC_URL = "https://luzhniki-feedback-api.darkvxdbxn.chatgpt.site/api/campaign-metrics-sync"
REQUEST_INTERVAL = 2


def get_token():
    url = os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"]
    separator = "&" if "?" in url else "?"
    request = urllib.request.Request(
        url + separator + urllib.parse.urlencode({"audience": AUDIENCE}),
        headers={"Authorization": "Bearer " + os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"]},
    )
    with urllib.request.urlopen(request, timeout=15) as response:
        return json.load(response)["value"]


def sync_step(token):
    refresh_id = os.environ.get("CAMPAIGN_REFRESH_ID")
    url = SYNC_URL + "?" + urllib.parse.urlencode({"refresh": refresh_id}) if refresh_id else SYNC_URL
    request = urllib.request.Request(
        url,
        method="POST",
        headers={"Authorization": "Bearer " + token, "User-Agent": "Luzhniki-Campaign-Reports/1.0", "Accept": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=90) as response:
        return json.load(response)


def main():
    token, renew_after = "", 0
    failures = 0
    processed = 0
    while True:
        started = time.monotonic()
        if started >= renew_after:
            token = get_token()
            renew_after = started + 180
        try:
            progress = sync_step(token)
        except urllib.error.HTTPError as error:
            if error.code == 401 or error.code < 500 or failures >= 4:
                challenge = error.headers.get("cf-mitigated", "")
                content_type = error.headers.get_content_type()
                raise RuntimeError(f"Server rejected the update (HTTP {error.code}, {content_type}, {challenge or 'no challenge header'}).") from None
            failures += 1
            time.sleep(5 * failures)
            continue
        except (urllib.error.URLError, TimeoutError) as error:
            if failures >= 4:
                raise RuntimeError("The report storage server could not be reached.") from error
            failures += 1
            time.sleep(5 * failures)
            continue
        failures = 0
        if progress.get("done"):
            print(f"{progress['day']}: {progress['total'] - (progress['failed'] or 0)} "
                  f"saved, {progress['failed'] or 0} failed.", flush=True)
            return int(bool(progress["failed"]))
        if progress.get("state") in {"saved", "failed"}:
            processed += 1
            if processed % 25 == 0:
                print(f"{processed} reports processed this run.", flush=True)
        delay = progress.get("cooldown") or (10 if "remaining" in progress else REQUEST_INTERVAL)
        time.sleep(max(0, delay - (time.monotonic() - started)))


if __name__ == "__main__":
    raise SystemExit(main())
