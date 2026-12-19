# Documentation index (status 19 Dec 2026 — feature freeze)

**Current state:** free version 1.0.1 functionally approved by the owner; mandatory sign-in with six-digit verification; clubs/teams/team sheets; cloud backup **built, validated on the full local Supabase stack (Docker, genuine Auth), switched off in production**. Nothing merged to `main`, no production migration applied, nothing submitted to Apple.

## Decisions waiting for the owner (in order)
1. Read `NATIVE_AUTH_PERSISTENCE.md` (Keychain sign-in persistence: cause, signed simulator builds, verification), `CLOUD_BACKUP_RELEASE_APPROVAL_PACK.md` (decisions, privacy changes, App Privacy declarations, data-preservation and reversibility), then approve `CLOUD_BACKUP_PRODUCTION_PLAN.md` (§8) — only then is the production migration run.
2. Verify the `delete-user` Edge Function (`AUTH_AND_BACKUP_REVIEW.md` §4).
3. Privacy wording + contact address + App Privacy label (`PRIVACY_REVIEW.md`); App Review account and notes (`APP_STORE_SUBMISSION_PACK_1.0.1.md`).
4. Update the Confirm sign-up e-mail template to include `{{ .Token }}` (`SUPABASE_DASHBOARD_AUTH_SETUP.md` §4) if not done.
5. Real-iPhone / TestFlight acceptance (`ACCEPTANCE_CHECKLIST_1.0.1.md`, `MANUAL_TEST_CHECKLIST.md` §J–L).
6. Check the club directory `team_search_index` (`TEAM_MANAGEMENT.md`).

## Where things are
| Topic | Documents |
|---|---|
| **Release** | `RELEASE_CHECKLIST.md` (master), `ACCEPTANCE_CHECKLIST_1.0.1.md`, `XCODE_ARCHIVE_UPLOAD_CHECKLIST_1.0.1.md`, `APP_STORE_SUBMISSION_PACK_1.0.1.md`, `RELEASE_NOTES_1.0.1.md`, `UPGRADE_SAFETY_PROCEDURE.md`, `BACKUP_PROCEDURE.md` |
| **Accounts and auth** | `AUTH_ARCHITECTURE.md` (current design), `AUTH_AND_BACKUP_REVIEW.md` (review + verification matrix), `SUPABASE_DASHBOARD_AUTH_SETUP.md` |
| **Cloud backup** | `CLOUD_BACKUP_DESIGN.md` (design), `CLOUD_BACKUP_STAGING_RUNBOOK.md` (how to validate), `CLOUD_BACKUP_PRODUCTION_PLAN.md` (approval + rollback) |
| **Product** | `PRODUCT_VISION.md`, `TEAM_MANAGEMENT.md`, `MONETISATION_PLAN.md` (not implemented) |
| **Quality** | `TEST_REPORT.md`, `MANUAL_TEST_CHECKLIST.md`, `TECHNICAL_AUDIT.md`, `SECURITY_CSP_AND_DEPENDENCIES.md`, `MONITORING.md` |
| **Privacy** | `PRIVACY_REVIEW.md` |
| **Planning** | `SPRINT_BACKLOG.md` |
| **Historical (kept for the record)** | `RC_1.0.1_STATUS.md`, `CLOUD_SYNC_PROPOSAL.md` |

## Running the checks
`npm test` (unit + integration; live-stack tests skip unless `supabase start` + `node scripts/local-staging/supabase-local-env.js` (or `npm run staging:start`) is running) · `npx playwright test` (WebKit, three iPhone sizes) · `npm run staging:start` / `staging:stop` (local cloud-backup staging) · `node scripts/staging-smoke.js` (see the runbook).
