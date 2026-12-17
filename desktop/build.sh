#!/bin/bash
# Build "Party Line Office.app" (the floating office window) into a folder, ~/Applications by default.
#   desktop/build.sh [folder]
# The bundle id is com.<your login name>.party-line.office (its settings live under that name).
# PARTY_LINE_BUNDLE_ID=<id> uses another one instead.
# OFFICE_DEV=1 builds a test copy to run beside the real one: "Party Line Office Dev.app", bundle id
# <the id above>.dev (so its own settings) and executable PartyLineOfficeDev.
# Needs Xcode's command line tools (swiftc). Signed ad hoc, which is enough to run it on this Mac.
set -euo pipefail
SRC="$(cd "$(dirname "$0")" && pwd)"
DEST="${1:-$HOME/Applications}"
NAME="Party Line Office.app"
EXE=PartyLineOffice
[ "${OFFICE_DEV:-}" = 1 ] && NAME="Party Line Office Dev.app" && EXE=PartyLineOfficeDev
# A bundle id may hold only letters, digits, hyphens and periods: anything else in the login name
# (an underscore, say) becomes a hyphen.
USER_PART="$(printf %s "$(id -un)" | LC_ALL=C tr -c 'A-Za-z0-9.-' '-')"
BUNDLE_ID="${PARTY_LINE_BUNDLE_ID:-com.${USER_PART}.party-line.office}"
[ "${OFFICE_DEV:-}" = 1 ] && BUNDLE_ID="$BUNDLE_ID.dev"
if ! printf %s "$BUNDLE_ID" | LC_ALL=C grep -Eq '^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$'; then
  echo "build.sh: \"$BUNDLE_ID\" is not a valid bundle id (letters, digits, hyphens, at least one period)" >&2
  exit 1
fi
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/$NAME/Contents/MacOS" "$TMP/$NAME/Contents/Resources"
xcrun swiftc -O -swift-version 5 -o "$TMP/$NAME/Contents/MacOS/$EXE" "$SRC/PartyLineOffice.swift" \
  -framework Cocoa -framework WebKit -framework Carbon
P="$TMP/$NAME/Contents/Info.plist"
cp "$SRC/Info.plist" "$P"
plutil -replace CFBundleIdentifier -string "$BUNDLE_ID" "$P"
# The Dock / app-switcher icon, drawn by make-icon.swift (no binary art in the repo).
xcrun swift "$SRC/make-icon.swift" "$TMP/AppIcon.iconset"
iconutil -c icns "$TMP/AppIcon.iconset" -o "$TMP/$NAME/Contents/Resources/AppIcon.icns"
if [ "${OFFICE_DEV:-}" = 1 ]; then
  plutil -replace CFBundleExecutable -string "$EXE" "$P"
  plutil -replace CFBundleName -string "Party Line Office Dev" "$P"
  plutil -replace CFBundleDisplayName -string "Party Line Office Dev" "$P"
fi
codesign --force --sign - "$TMP/$NAME" >/dev/null 2>&1
mkdir -p "$DEST"
rm -rf "$DEST/$NAME"
mv "$TMP/$NAME" "$DEST/$NAME"
echo "$DEST/$NAME"
