#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
pin=${1:?full integrated revision}
base="$HOME/.local/share/wayfinder-releases"
repairRoot="$HOME/entire/.paseo-worktrees/wayfinder-repairs"
record() {
  printf '%s %s\n' "$1" "$pin" > "$result.tmp-$$"
  mv -T "$result.tmp-$$" "$result"
}
result=
branch=$(git branch --show-current)
if [[ "$PWD" == "$repairRoot/"* || "$branch" == wayfinder-repair-* ]]; then
  key=${PWD##*/}
  [[ "$key" =~ ^[0-9a-f]{64}$ && "$PWD" == "$repairRoot/$key" ]]
  exec 8>"$repairRoot/$key.lock"
  flock -n 8
  result="$repairRoot/$key.result"
  if [[ -f "$result" ]] && grep -q '^activated ' "$result"; then exit 1; fi
  trap 'record failed' EXIT
  record checking
  [[ "$branch" == "wayfinder-repair-$key" && "${2:-}" == --activate ]]
  mapfile -t expected < "$repairRoot/$key.base"
  test "$(git rev-parse --path-format=absolute --git-common-dir)" = "$(cat "$(dirname "${expected[1]}")/source")/.git"
  test "$(git rev-parse "$pin^")" = "${expected[0]}"
  test "$(git rev-list --parents -n1 "$pin" | wc -w)" = 2
  git diff --quiet "${expected[0]}" "$pin" -- wayfinder/update
fi
test "$(git rev-parse HEAD)" = "$pin"
test -z "$(git status --porcelain)"
test "$(hostname)" = traverse
test -f trial/canvas.mjs
test -f wayfinder/star/canvas.tsx
exec 7>"$base/verification.lock"
flock -n 7
id=$(jq -er '[.plugins|to_entries[]|select((.key=="wayfinder" or .key=="wayfinder-combined") and .value.enabled)] | if length==1 then .[0].key else error("plugin-count") end' ~/.paseo/config.json)
old=$(jq -er --arg id "$id" '.plugins[$id].path' ~/.paseo/config.json)
[[ "$old" == "$base"/*/package ]]
previous=$(jq -er .conversation.revision "$old/provenance.json")
workshop=$(jq -er '.workshop.revision // .assembly.revision' "$old/provenance.json")
jq -e --arg identity "$previous:$workshop" '.conversation.clean and .packageIdentity==$identity' "$old/provenance.json"
if [[ -n "${result:-}" ]]; then
  test "$old" = "${expected[1]}"
  test "$previous" = "${expected[0]}"
fi
test "$pin" != "$previous"
if ! git merge-base --is-ancestor "$previous" "$pin" 2>/dev/null; then
  # A history that does not descend from the installed release can replace it in two cases:
  # at the identical verified source tree, or when the pinned revision itself records, in
  # wayfinder/update/adopted, the exact installed release it takes over from. The record is
  # committed, so the takeover is reviewed with the code and holds for that one release only.
  test -z "$result"
  test "$(git rev-parse "$pin^{tree}")" = "$(jq -er .sourceTree "$old/provenance.json")" ||
    test "$(git show "$pin:wayfinder/update/adopted" 2>/dev/null)" = "$(jq -er .packageIdentity "$old/provenance.json")"
fi
out=$(mktemp -d "$base/verified-XXXXXXXX")
echo "$out"
echo "$pin" > "$out/pin"
echo "$old" > "$out/previous"
echo "$id" > "$out/previous-id"
dirname "$(git rev-parse --path-format=absolute --git-common-dir)" > "$out/source"
jq -er .serverId ~/.paseo/paseo.pid > "$out/server"
server="$(npm root -g)/@getpaseo/cli/node_modules/@getpaseo/server"
export CHROME=${CHROME:-$(find "$HOME/.cache/ms-playwright" -path '*/chrome-linux64/chrome' | sort | tail -1)}
npm run typecheck > "$out/types.log" 2>&1
npm test -- --reporter=json --outputFile="$out/tests.json"
export WAYFINDER_CHROME="$CHROME" SKETCH="$PWD/runtime/fixture.html" CANVAS_TRIAL=1
HOST_SRC= npm run trial
node trial/runtime.mjs
if [[ -n "${HOST_SRC:-}" ]]; then
  TRIAL_OUT="$out/host.html" npm run trial
  node trial/runtime.mjs "$out/host.html"
fi
OUT="$out" node trial/canvas.mjs > "$out/ui.log"
OUT="$out" node trial/transport.mjs > "$out/feedback.log"
MEDIA_TRIAL=1 npm run trial
node trial/media.mjs > "$out/media.log"
node wayfinder/build.mjs "$out/package"
node runtime/test.mjs "$out/package" > "$out/runtime.log"
WF_PACKAGE="$out/package" TEST_PASEO_SERVER="$server" node wayfinder/evidence/check.mjs > "$out/tools.log" 2>&1
node wayfinder/worlds/map-check.mjs > "$out/maps.log"
bash wayfinder/worlds/deny.sh "$out/package" > "$out/policy.log"
bash wayfinder/worlds/daemon-check.sh "$out/package" > "$out/worlds.log"
workshop=$(git rev-parse HEAD:workshop)
jq -e --arg tree "$(git rev-parse HEAD^{tree})" --arg identity "$pin:$workshop" '.sourceTree==$tree and .conversation.clean and .packageIdentity==$identity' "$out/package/provenance.json"
(cd "$out/package"; find . -type f -print0 | sort -z | xargs -0 sha256sum > "$out/hashes")
env -i PATH="$PATH" HOME="$out" unshare -Urn bash -ec 'ip link set lo up; node wayfinder/evidence/daemon.mjs "$@"' _ "$out/package" "$server" "$PWD/dist/trial.html" "$CHROME" > "$out/daemon.log" 2>&1
mv "$out/hashes" "$out/verified"
if [[ ${2:-} == --activate ]]; then
  bash wayfinder/update/switch.sh "$out"
  if [[ -n "${result:-}" ]]; then
    record activated
    trap - EXIT
  fi
fi
