#!/usr/bin/env bash
# Builds the Debug app for the iOS SIMULATOR with the signing the Keychain needs, then verifies it. Local only; nothing is uploaded or published.
#   scripts/build-ios-sim.sh [derivedDataPath]      default /tmp/rc-dd     prints the .app path on success
# NEVER build with code signing switched off: the app then has no entitlements and every Keychain write fails (-34018), see docs/NATIVE_AUTH_PERSISTENCE.md.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; DD="${1:-/tmp/rc-dd}"
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
cd "$ROOT" && npx cap sync ios >/dev/null
cd "$ROOT/ios/App"
xcodebuild -project App.xcodeproj -scheme App -configuration Debug -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath "$DD" CODE_SIGN_IDENTITY="-" CODE_SIGNING_ALLOWED=YES build 2>&1 | grep -E "error:|BUILD (SUCCEEDED|FAILED)" || true
APP="$DD/Build/Products/Debug-iphonesimulator/App.app"
[ -d "$APP" ] || { echo "build failed: $APP missing" >&2; exit 1; }
node "$ROOT/scripts/verify-ios-sim-build.js" "$APP" ai.rugbycoach.app
echo "$APP"
