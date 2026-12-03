#!/usr/bin/env bash
# Link the Nearhost mod into the Herdr app's mods folder, so a git pull updates it.
# An existing real folder is kept as nearhost.pre-link-<time>.
set -euo pipefail

repo="$(cd "$(dirname "$0")" && pwd)"
home="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
dest="$home/mods/nearhost"

if [ ! -d "$home" ]; then
  echo "No Herdr app folder at $home. Open Herdr once, or set HERDR_APP_HOME." >&2
  exit 1
fi
mkdir -p "$home/mods"

if [ -e "$dest" ] && [ ! -L "$dest" ]; then
  backup="$dest.pre-link-$(date +%Y%m%d-%H%M%S)"
  mv "$dest" "$backup"
  echo "kept the old mod as $backup"
fi
ln -sfn "$repo/mods/nearhost" "$dest"
echo "linked $dest -> $repo/mods/nearhost"

if command -v herdr-app >/dev/null 2>&1; then
  herdr-app check "$dest"
fi
