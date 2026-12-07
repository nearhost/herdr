#!/bin/sh
# Checks release-please's config has the shape the release relies on: one package ".", tagged
# vX.Y.Z (the Go module version) with no component, and version.go bumped in each release PR.
#   sh .github/scripts/release-config.sh
set -eu
jq -e '.packages | keys == ["."]' release-please-config.json
jq -e '.packages["."] | .["release-type"] == "go" and .["include-component-in-tag"] == false
  and .["extra-files"] == ["version.go"]' release-please-config.json
jq -e 'keys == ["."] and (.["."] | test("^[0-9]+\\.[0-9]+\\.[0-9]+$"))' .release-please-manifest.json
grep -q 'x-release-please-version' version.go || { echo "version.go lacks x-release-please-version" >&2; exit 1; }
echo "release config ok"
