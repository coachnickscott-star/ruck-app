# Documentation index (status 19 Dec 2026 — feature freeze)

**Release candidate, 19 December 2026.** The owner approved offering free cloud backup in 1.0.1, merging after checks and publishing the updated privacy policy. Backup and player names both require opt-in. Production migration completed 18 December with all 14 checks passing. Do not reapply. This status supersedes older flag and migration notes.

## Before App Review
- Follow `NATIVE_AUTH_PERSISTENCE.md` and `ACCEPTANCE_CHECKLIST_1.0.1.md`. Confirm real sign-in persists offline after relaunch. Test isolation, offline sync, stale-device deletion and account deletion with a disposable backup. Verify upgrade over the installed version on a real iPhone.
- Verify the live privacy URL, privacy declarations, demo credentials and release build number in App Store Connect. Owner handles ICO registration. Apple submission remains a separate decision.
- Run both browser configurations using `npm run test:e2e:backup-on` and `npm run test:e2e:backup-off`. Record skipped local integration tests separately.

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
