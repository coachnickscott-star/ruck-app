# Supabase health monitoring

`.github/workflows/supabase-health.yml` runs `scripts/health-check.js` once a day (06:17 UTC), on demand, and when either file changes.
It replaces the ChatGPT scheduled check, which could not reliably reach the Supabase hosts.

## What it checks
| Check | Request | Why |
|---|---|---|
| Authentication API | `GET <auth project>/auth/v1/health` | Confirms the GoTrue service answers. No sign-in, no user lookup. |
| Club search | `GET <clubs project>/rest/v1/team_search_index?select=display_name&limit=1` | Confirms the public read policy still works and the table exists. One row, one column. |

## What it never does
Use a service-role key (none exists in the repo or workflow), read user records, create accounts, send e-mail or write data.
The two publishable keys in the workflow are the same public values that ship in the app (in `www/`). If the app's keys are ever rotated, update the four `SUPABASE_*` values in the workflow too.

## How failures are reported
Each check is retried up to 3 times (2 s, then 4 s back-off, 10 s timeout) **only** for transient causes.
Definitive answers are reported immediately.

| Category | Meaning | Usual action |
|---|---|---|
| `network` | Timeout, DNS or connection failure. DNS failure can mean a paused/deleted project. | Open the Supabase dashboard; check for a paused project. |
| `authentication` | HTTP 401 — publishable key rejected. | Key rotated/revoked. App sign-in and club search will also fail: urgent. |
| `permission` | HTTP 403 / Postgres 42501 on `team_search_index`. | RLS policy or grant changed. |
| `not-found` | HTTP 404. | Project paused/deleted or table renamed. |
| `paused` | HTTP 540/546. | Restore the project in the dashboard. |
| `server-outage` | HTTP 5xx after retries. | Check status.supabase.com; usually wait. |
| `rate-limited` | HTTP 429 after retries. | Unusual at one request a day; investigate. |
| `unexpected-response` | 2xx but wrong shape. | API change; inspect manually. |

Any non-healthy result fails the job (red run, `::error` annotation, table in the run summary). Output contains no keys and no response bodies.

## Cost
Two requests a day, ~10 s of runner time: well inside GitHub's free allowance (and public repositories are unmetered).

## Getting notified of failures
1. GitHub → your avatar → **Settings → Notifications**.
2. Under **System → Actions**, tick **Send notifications for failed workflows only** and choose Email and/or GitHub Mobile.
3. Install the GitHub mobile app and enable push notifications for a phone alert.
4. In the repository choose **Watch → Custom → Actions** if you are not the repository owner.
Scheduled-workflow failures notify the person who last edited the cron line, so keep that account's notifications on.
GitHub disables scheduled workflows after 60 days without repository activity; re-enable them under the Actions tab if that happens.

## Activating the daily schedule
GitHub only runs `schedule` triggers from the **default branch** (`main`). Until the workflow file exists there:
- the daily schedule will not fire;
- *Run workflow* appears in the Actions UI only once the file is on `main`.

Meanwhile this branch is validated by the `push`/`pull_request` triggers, which run the same job when the script or workflow changes.
To activate after you approve: merge (or cherry-pick just `.github/workflows/supabase-health.yml` and `scripts/health-check.js`) to `main`.
That is a decision for you; nothing here merges to `main`.

## Limits — please read
- A passing check **does not prevent** Supabase from pausing an inactive free project. Supabase's rule is about project activity and
  may change; do not rely on this job as a keep-alive. The auth call is a health endpoint and the table read touches the database lightly,
  but Supabase documents no guarantee that either counts as activity.
- It proves reachability and read policy, not that sign-in, sign-up, e-mail delivery or account deletion work.
- GitHub-hosted runners are in US data centres; a regional outage between there and Supabase could look like an outage for UK users, and vice versa.
