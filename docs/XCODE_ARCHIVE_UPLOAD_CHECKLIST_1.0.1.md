# Xcode archive & upload checklist — 1.0.1 (build 4)
Run on your Mac. Nothing here has been done (this branch was prepared on Linux: no Xcode, no device). **Do not delete the app from your phone at any point** (`UPGRADE_SAFETY_PROCEDURE.md`).

## 0. Preconditions
- [ ] Exported a JSON backup / made the encrypted Finder backup of your phone (`UPGRADE_SAFETY_PROCEDURE.md` A–B).
- [ ] App Store Connect: confirm the latest uploaded build number is **< 4** for version 1.0.x (if not, bump `CURRENT_PROJECT_VERSION` in both configurations and re-run `npm test`; `test/version.test.js` keeps iOS/Android/npm consistent).
- [ ] Privacy policy URL is live with the new text (blocker B1), and the App Privacy answers are ready (`APP_STORE_SUBMISSION_PACK_1.0.1.md`).

## 1. Get the exact code
```bash
git fetch origin
git checkout feature/reliability-optimisation     # or the release-candidate commit you were given
git log -1 --oneline                               # write this hash down — it is what you are archiving
git status                                         # must be clean
```
- [ ] CI is green on that exact commit (GitHub → Actions).

## 2. Build the web bundle into the native project
```bash
npm ci
npm test && npm run check                          # expect all green
npx cap sync ios                                   # copies www/ into ios/App/App/public (git-ignored) and resolves plugins
git status                                         # cap sync may touch ios/App/CapApp-SPM/Package.swift: it must show NO changes. If it does, stop and ask.
npx cap open ios
```
- [ ] The Swift packages resolve (plugins are referenced from `node_modules`, so `npm ci` must have run first).

## 3. Xcode settings (target **App**)
- [ ] General → Identity: Display Name RugbyCoach.AI, Bundle Identifier **ai.rugbycoach.app** (unchanged), Version **1.0.1**, Build **4**.
- [ ] Deployment target iOS 15.0. Device: iPhone (iPad listing as already published; keep as is).
- [ ] Signing & Capabilities → *Automatically manage signing* with **the same Team that published the live app**. If Xcode wants a different team or says "newer version installed", STOP.
- [ ] Info tab / Info.plist contains: URL scheme `ai.rugbycoach.app`; **no** `NSUserTrackingUsageDescription`, `GADApplicationIdentifier`, `SKAdNetworkItems`; `ITSAppUsesNonExemptEncryption` = NO.
- [ ] Optional dry run: run on your phone **over** the installed app (Product → Run on device). This is an in-place update; data is kept.

## 4. Archive
- [ ] Destination **Any iOS Device (arm64)** → Product → **Clean Build Folder** → Product → **Archive**.
- [ ] Organizer → the new archive → **Validate App** → fix every error. Read warnings; in particular any "Missing privacy manifest" / ITMS-91xxx message (see Risks).
- [ ] Organizer → **Distribute App → App Store Connect → Upload**. Keep automatic signing, include symbols.

## 5. After upload
- [ ] App Store Connect → TestFlight: wait for processing (10–30 min); answer export compliance if asked (should not be, plist key set).
- [ ] Install the build from **TestFlight over the existing App Store version** on your phone; do `ACCEPTANCE_CHECKLIST_1.0.1.md`.
- [ ] Only when acceptance passes: App Store Connect → version 1.0.1 → attach build 4, paste the listing text, fill App Review notes + demo account, App Privacy, then **choose "Manually release"**. *Submitting for review is your decision; this checklist stops here.*

## Risks to watch (cannot be checked without Xcode)
- **Privacy manifest:** the app target has no own `PrivacyInfo.xcprivacy`; Capacitor core ships one. If Validate/upload reports a missing required-reason API declaration for a plugin (`@aparajita/capacitor-secure-storage`, local-notifications, haptics, keep-awake), add a `PrivacyInfo.xcprivacy` to the App target declaring what the message names, then re-archive (bump build to 5).
- **Package.swift drift** after `cap sync` (see step 2).
- Local notifications: `UNUserNotificationCenter` needs no plist key; the permission prompt appears only after the user enables yellow-card alerts.
