#!/bin/bash
# Build "Party Line Office.app" (the office window) into a folder, ~/Applications by default.
#   desktop/build.sh [folder]
# The bundle id is com.<your login name>.party-line.office (its settings live under that name).
# PARTY_LINE_BUNDLE_ID=<id> uses another one instead, for test builds (install.sh never passes it).
# OFFICE_DEV=1 builds a test copy to run beside the real one: "Party Line Office Dev.app", bundle id
# <the id above>.dev (so its own settings) and executable PartyLineOfficeDev.
# OFFICE_VERSION=<text> is the version the app reports (install.sh passes the server's, so the two
# match); otherwise `git describe` of this checkout, else "dev".
# Needs Xcode's command line tools (swiftc). Signed ad hoc, which is enough to run it on this Mac.
# Everything is built in a temporary folder: <folder>/<the app> is replaced only when every step worked.
set -euo pipefail
SRC="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$SRC/.." && pwd)"
DEST="${1:-$HOME/Applications}"
NAME="Party Line Office.app"
EXE=PartyLineOffice
[ "${OFFICE_DEV:-}" = 1 ] && NAME="Party Line Office Dev.app" && EXE=PartyLineOfficeDev
die() { echo "build.sh: $*" >&2; exit 1; }

xcrun --find swiftc >/dev/null 2>&1 \
  || die "no Swift compiler. Install Xcode's command line tools (xcode-select --install), then run this again."
# A bundle id may hold only letters, digits, hyphens and periods: anything else in the login name
# (an underscore, say) becomes a hyphen.
USER_PART="$(printf %s "$(id -un)" | LC_ALL=C tr -c 'A-Za-z0-9.-' '-')"
BUNDLE_ID="${PARTY_LINE_BUNDLE_ID:-com.${USER_PART}.party-line.office}"
[ "${OFFICE_DEV:-}" = 1 ] && BUNDLE_ID="$BUNDLE_ID.dev"
if ! printf %s "$BUNDLE_ID" | LC_ALL=C grep -Eq '^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$'; then
  die "\"$BUNDLE_ID\" is not a valid bundle id (letters, digits, hyphens, at least one period)"
fi
# Compile for the oldest macOS the app says it runs on (Info.plist), so the compiler checks every API
# against it; left to itself, swiftc targets the macOS it runs on.
MIN_OS="$(/usr/libexec/PlistBuddy -c 'Print :LSMinimumSystemVersion' "$SRC/Info.plist" 2>/dev/null || true)"
[[ "$MIN_OS" =~ ^[0-9]+(\.[0-9]+)*$ ]] || die "$SRC/Info.plist has no usable LSMinimumSystemVersion (\"$MIN_OS\")"
TARGET="$(uname -m)-apple-macos$MIN_OS"
# The version, like the server's (install.sh), and a build number that only grows.
VERSION="${OFFICE_VERSION:-}"
BUILD=""
if [ -e "$ROOT/.git" ]; then
  [ -n "$VERSION" ] || VERSION="$(git -C "$ROOT" describe --always --dirty 2>/dev/null || true)"
  BUILD="$(git -C "$ROOT" rev-list --count HEAD 2>/dev/null || true)"
fi
[ -n "$VERSION" ] || VERSION=dev

TMP="$(mktemp -d)"
NEW=""; OLD=""
cleanup() {  # on any exit: never leave a half-made app, and put the old one back if it was moved aside
  rm -rf "$TMP"
  if [ -n "$OLD" ] && [ -e "$OLD" ]; then
    if [ -e "$DEST/$NAME" ]; then rm -rf "$OLD"; else mv "$OLD" "$DEST/$NAME" || true; fi
  fi
  if [ -n "$NEW" ]; then rm -rf "$NEW"; fi
}
trap cleanup EXIT
APPDIR="$TMP/$NAME"
mkdir -p "$APPDIR/Contents/MacOS" "$APPDIR/Contents/Resources"
xcrun swiftc -O -swift-version 5 -target "$TARGET" -o "$APPDIR/Contents/MacOS/$EXE" "$SRC/PartyLineOffice.swift" \
  -framework Cocoa -framework WebKit -framework Carbon \
  || die "the Swift build failed (the compiler's messages are above), so $DEST/$NAME was left as it was"
P="$APPDIR/Contents/Info.plist"
cp "$SRC/Info.plist" "$P"
plutil -replace CFBundleIdentifier -string "$BUNDLE_ID" "$P"
plutil -replace PartyLineVersion -string "$VERSION" "$P"
if [[ "$BUILD" =~ ^[0-9]+$ ]]; then plutil -replace CFBundleVersion -string "$BUILD" "$P"; fi
if [ "${OFFICE_DEV:-}" = 1 ]; then
  plutil -replace CFBundleExecutable -string "$EXE" "$P"
  plutil -replace CFBundleName -string "Party Line Office Dev" "$P"
  plutil -replace CFBundleDisplayName -string "Party Line Office Dev" "$P"
fi
plutil -lint -s "$P" || die "the app's Info.plist came out broken, so $DEST/$NAME was left as it was"
# The Dock / app-switcher icon, drawn by make-icon.swift (no binary art in the repo). The app works
# without it (with the generic icon), so a failure here is only a warning.
if ! { xcrun swift "$SRC/make-icon.swift" "$TMP/AppIcon.iconset" &&
       iconutil -c icns "$TMP/AppIcon.iconset" -o "$APPDIR/Contents/Resources/AppIcon.icns"; }; then
  rm -f "$APPDIR/Contents/Resources/AppIcon.icns"
  echo "build.sh: warning: the app icon wasn't drawn (see above), so the app gets the generic icon" >&2
fi
# codesign says "replacing existing signature" when it works, so its output is shown only when it fails.
if ! codesign --force --sign - "$APPDIR" >"$TMP/codesign.log" 2>&1; then
  cat "$TMP/codesign.log" >&2
  die "codesign couldn't sign the app (above), so $DEST/$NAME was left as it was"
fi

# Into place: move the new app next to the old one (a copy, if the temporary folder is on another
# disk), then swap the two with renames, so a failure at any point leaves the old app where it was.
mkdir -p "$DEST" || die "can't create $DEST"
NEW="$DEST/.$EXE.new.$$"
mv "$APPDIR" "$NEW" || die "couldn't copy the app into $DEST, so $DEST/$NAME was left as it was"
if [ -e "$DEST/$NAME" ]; then
  OLD="$DEST/.$EXE.old.$$"
  mv "$DEST/$NAME" "$OLD" || { OLD=""; die "couldn't move the old $DEST/$NAME aside, so it was left as it was"; }
fi
mv "$NEW" "$DEST/$NAME" || die "couldn't put the new app in place, so $DEST/$NAME was left as it was"
NEW=""
echo "$DEST/$NAME"
