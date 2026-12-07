#!/bin/sh
# Tests herdr-app.sh against a fake release server in a temporary folder:
#   sh .github/scripts/herdr-app_test.sh
set -eu

here=$(cd "$(dirname "$0")" && pwd)
script="$here/herdr-app.sh"
work=$(mktemp -d "${TMPDIR:-${RUNNER_TEMP:-.}}/herdr-app-test.XXXXXX")
work=$(cd "$work" && pwd)
trap 'rm -rf "$work"' EXIT
failures=0

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
  else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

# A release folder holding a herdr-app that prints its version, and a
# latest.json listing it for $1 with the checksum $2 ("good" for the real one).
release() {
  dir="$work/$3"
  mkdir -p "$dir/app" "$dir/build/herdr-app"
  printf '#!/bin/sh\necho "herdr-app 9.9.9"\n' > "$dir/build/herdr-app/herdr-app"
  chmod +x "$dir/build/herdr-app/herdr-app"
  tar -czf "$dir/app/herdr-app.tar.gz" -C "$dir/build" herdr-app
  sum=$2
  [ "$sum" = good ] && sum=$(sha256 "$dir/app/herdr-app.tar.gz")
  cat > "$dir/app/latest.json" <<EOF
{
  "version": "9.9.9",
  "targets": {
    "$1": { "url": "file://$dir/app/herdr-app.tar.gz", "sha256": "$sum" }
  }
}
EOF
  printf 'file://%s' "$dir"
}

check() {
  name=$1 want_status=$2 want_text=$3
  shift 3
  status=0
  out=$("$@" 2>&1) || status=$?
  if [ "$status" != "$want_status" ] && { [ "$want_status" = 0 ] || [ "$status" = 0 ]; }; then
    echo "FAIL $name: exit $status, want $want_status: $out"
    failures=$((failures + 1))
  elif ! printf '%s' "$out" | grep -qF -- "$want_text"; then
    echo "FAIL $name: output lacks '$want_text': $out"
    failures=$((failures + 1))
  else
    echo "ok   $name"
  fi
}

good=$(release linux-x86_64 good good)
check "a good build unpacks" 0 "herdr-app 9.9.9" \
  env HERDR_RELEASES_URL="$good" sh "$script" "$work/out-good"
[ -x "$work/out-good/herdr-app/herdr-app" ] || { echo "FAIL the app is not where the script said"; failures=$((failures + 1)); }

bad=$(release linux-x86_64 0000 bad)
check "a wrong checksum is refused" 1 "checksum mismatch" \
  env HERDR_RELEASES_URL="$bad" sh "$script" "$work/out-bad"

mac=$(release macos-aarch64 good mac)
check "no Linux build is refused" 1 "no linux-x86_64 build" \
  env HERDR_RELEASES_URL="$mac" sh "$script" "$work/out-mac"

[ "$failures" = 0 ] || { echo "$failures failed"; exit 1; }
echo "all passed"
