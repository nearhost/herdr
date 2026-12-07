#!/bin/sh
# Downloads the current Herdr app for Linux x86_64 into DEST, for CI to run
# `herdr-app check` against:
#
#   .github/scripts/herdr-app.sh DEST
#
# It reads the release manifest the way Herdr's own installer does
# (https://releases.herdr.dev/app/install.sh), checks the download's sha256,
# and prints the app's path on its first line and its version on the second.
# HERDR_RELEASES_URL picks another release server, as for that installer.
set -eu

releases=${HERDR_RELEASES_URL:-https://releases.herdr.dev}
target=linux-x86_64
dest=${1:?usage: herdr-app.sh DEST}

fail() { printf 'herdr-app.sh: %s\n' "$*" >&2; exit 1; }
command -v curl >/dev/null 2>&1 || fail "needs curl"

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
  else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

mkdir -p "$dest"
tmp=$(mktemp -d "$dest/.download.XXXXXX")
trap 'rm -rf "$tmp"' EXIT

curl -fsSL "$releases/app/latest.json" -o "$tmp/latest.json" || fail "cannot read $releases/app/latest.json"
# Read without jq: the manifest is flat enough for sed once spaces are gone.
flat=$(tr -d '\n ' < "$tmp/latest.json")
entry=$(printf '%s' "$flat" | sed -n "s/.*\"$target\":{\([^}]*\)}.*/\1/p")
url=$(printf '%s' "$entry" | sed -n 's/.*"url":"\([^"]*\)".*/\1/p')
want=$(printf '%s' "$entry" | sed -n 's/.*"sha256":"\([^"]*\)".*/\1/p')
[ -n "$url" ] && [ -n "$want" ] || fail "no $target build in $releases/app/latest.json"

curl -fsSL "$url" -o "$tmp/app.tar.gz" || fail "cannot download $url"
got=$(sha256 "$tmp/app.tar.gz")
[ "$got" = "$want" ] || fail "checksum mismatch for $url: got $got, want $want"

rm -rf "$dest/herdr-app"
tar -xzf "$tmp/app.tar.gz" -C "$dest"
app="$dest/herdr-app/herdr-app"
[ -x "$app" ] || fail "the download has no herdr-app/herdr-app"

printf '%s\n' "$app"
"$app" --version
