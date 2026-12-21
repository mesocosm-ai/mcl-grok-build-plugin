#!/bin/sh
# Mesocosm Cloud Space — one-line installer for Grok Build.
#
#   curl -fsSL https://www.mesocosm.im/downloads/grok-cloud-plugin/install.sh | sh
#
# Optional environment:
#   MESOCOSM_GROK_PLUGIN_VERSION   pin a version (default: latest in the index)
#   MESOCOSM_GROK_PLUGIN_BASE      override the download base URL
#   MESOCOSM_GROK_PLUGIN_DIR       install root (default ~/.cursor/plugins/local)
#   MESOCOSM_SKIP_LOGIN=1          do not prompt for a Mesocosm sign-in
#
# What it does: downloads the versioned tarball, unpacks it into
# ~/.cursor/plugins/local/mesocosm-cloud, then prints the one sign-in command.
# It never edits an existing profile and never runs a background process.

set -eu

BASE="${MESOCOSM_GROK_PLUGIN_BASE:-https://www.mesocosm.im/downloads/grok-cloud-plugin}"
VERSION="${MESOCOSM_GROK_PLUGIN_VERSION:-}"
TARGET_ROOT="${MESOCOSM_GROK_PLUGIN_DIR:-$HOME/.cursor/plugins/local}"
TARGET="$TARGET_ROOT/mesocosm-cloud"

say() { printf '%s\n' "$*"; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

command -v curl >/dev/null 2>&1 || die "curl is required"
command -v tar  >/dev/null 2>&1 || die "tar is required"

# Grok Build on macOS lives at one of these; used only to print the right hint.
APP=""
for candidate in "/Applications/Grok Build.app" "$HOME/Applications/Grok Build.app" "/Applications/Cursor.app"; do
  [ -d "$candidate" ] && { APP="$candidate"; break; }
done

if [ -z "$VERSION" ]; then
  VERSION=$(curl -fsSL "$BASE/latest.txt" 2>/dev/null | tr -d '[:space:]') || true
  [ -n "${VERSION:-}" ] || die "could not read $BASE/latest.txt (set MESOCOSM_GROK_PLUGIN_VERSION)"
fi

FILE="mesocosm-grok-cloud-plugin-$VERSION.tgz"
URL="$BASE/$FILE"

# A file:// base often points at a folder with spaces in its path (a Downloads
# folder, a build directory). curl rejects a raw space in a URL, so encode it.
case "$URL" in
  file://*) URL=$(printf '%s' "$URL" | sed 's/ /%20/g') ;;
esac

TMP=$(mktemp -d "${TMPDIR:-/tmp}/mesocosm-plugin.XXXXXX")
trap 'rm -rf "$TMP"' EXIT INT TERM

say "Mesocosm Cloud Space for Grok Build · $VERSION"
say "  downloading $URL"
curl -fsSL "$URL" -o "$TMP/plugin.tgz" || die "download failed"

# The package is a directory at the archive root (npm pack style: package/…).
mkdir -p "$TMP/unpack"
tar -xzf "$TMP/plugin.tgz" -C "$TMP/unpack" || die "the downloaded file is not a valid tarball"

SRC=""
for candidate in "$TMP/unpack/package" "$TMP/unpack/mesocosm-cloud"; do
  [ -f "$candidate/.mcp.json" ] && { SRC="$candidate"; break; }
done
[ -n "$SRC" ] || SRC=$(find "$TMP/unpack" -maxdepth 2 -name '.mcp.json' -print 2>/dev/null | head -1 | xargs -I{} dirname {})
[ -n "$SRC" ] && [ -f "$SRC/.mcp.json" ] || die "the archive does not contain the plugin manifest"

mkdir -p "$TARGET_ROOT"
# Replace an existing copy atomically enough: move the old one aside first so a
# failed copy cannot leave a half-installed plugin in place.
if [ -e "$TARGET" ]; then
  BACKUP="$TARGET.bak.$(date +%Y%m%d%H%M%S)"
  say "  replacing the existing copy (kept at $BACKUP)"
  mv "$TARGET" "$BACKUP"
fi
cp -R "$SRC" "$TARGET"
chmod +x "$TARGET/bin/launch" "$TARGET/bin/mesocosm-cloud.js" 2>/dev/null || true
# macOS marks downloaded content; the launcher is executed by the host.
xattr -dr com.apple.quarantine "$TARGET" 2>/dev/null || true

say "  installed to $TARGET"
say ""
say "Next:"
say "  1. sign in once (credentials go to the macOS Keychain):"
say "       \"$TARGET/bin/launch\" --login"
say "     or, if Node is on your PATH:"
say "       node \"$TARGET/bin/mesocosm-cloud.js\" login"
say "  2. enable the plugin: ${APP:+open \"$APP\" → }Customize → Plugins → \"Mesocosm Cloud Space\""
say "  3. ask: \"List my Cloud Spaces\""
say ""
say "Doctor:  \"$TARGET/bin/launch\" --doctor"

if [ "${MESOCOSM_SKIP_LOGIN:-0}" != "1" ] && [ -t 0 ] && [ -t 1 ]; then
  printf 'Sign in now? [y/N] '
  read -r answer || answer=""
  case "$answer" in
    [yY]*) "$TARGET/bin/launch" --login ;;
    *) say "Skipped. Run the sign-in command above before using the tools." ;;
  esac
else
  say "Run the sign-in command above before using the tools."
fi
