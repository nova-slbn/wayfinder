#!/usr/bin/env bash
# Exercise the actual packaged launcher and Qt WebEngine, never a live daemon.
# Pass --installed to check both actions registered in the desktop file.
set -euo pipefail
umask 077
release=$(realpath "${1:?verified release directory}")
pkg="$release/package"
(cd "$pkg" && sha256sum --check --quiet "$release/verified")
server="$(npm root -g)/@getpaseo/cli/node_modules/@getpaseo/server"
cli="$pkg/bin/wayfinder"
plugin="$pkg"
if [[ ${2:-} == --installed ]]; then
  file="$HOME/.local/share/applications/wayfinder.desktop"
  desktop-file-validate "$file"
  mapfile -t commands < <(grep '^Exec=' "$file")
  [[ ${#commands[@]} == 2 ]]
  [[ ${commands[0]} =~ ^Exec=env\ \"PATH=([^\"]+)\"\ \"([^\"]+)\"\ desk$ ]]
  PATH=${BASH_REMATCH[1]}
  cli=${BASH_REMATCH[2]}
  [[ ${commands[1]} == "${commands[0]} --reviews" ]]
  [[ $(realpath "$cli") == "$pkg/bin/wayfinder" ]]
  plugin=$(jq -er '.plugins.wayfinder | select(.enabled) | .path' "$HOME/.paseo/config.json")
  [[ $plugin == "$HOME/.local/share/wayfinder-releases/verified-"*/package ]]
  (cd "$plugin" && sha256sum --check --quiet ../verified)
fi
cd "$(dirname "$0")/../.."
mkdir -p dist
out=$(mktemp -d "$PWD/dist/desk-XXXXXXXX")
printf 'Desktop %s\nPlugin %s\nEvidence %s\n' "$cli" "$plugin" "$out"
timeout -k 5 90 env -i PATH="$PATH" HOME="$out" unshare -Urnpf --mount-proc bash -ec '
  ip link set lo up
  exec node wayfinder/evidence/daemon.mjs "$@"
' _ "$plugin" "$server" --desk "$HOME/.local/share/wayfinder/desktop" "$out" "$cli"
