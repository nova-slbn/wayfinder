#!/usr/bin/env bash
# Stop hook for Codex and Claude Code (user level).
# Runs a done-check only for repositories registered in ~/.config/homura-gate/checks.tsv
# (lines: <absolute git common dir><TAB><absolute check script>). The registry and the check
# live outside every repository, so cloning or editing a repository can never make this hook
# execute anything. Unregistered repository, or no repository: no-op.
# On failure exit 2 so the agent reads the output and continues once. Never loops: a turn
# already continued by a Stop hook is let through, and the finish script judges the result.
set -uo pipefail
G=$(dirname "$(readlink -f "$0")")
REG=$HOME/.config/homura-gate/checks.tsv
[[ -r $REG ]] || exit 0
in=$(cat)
read -r active cwd < <(printf '%s' "$in" | python3 -c '
import json, sys
try:
    d = json.load(sys.stdin)
except ValueError:
    d = {}
print(d.get("stop_hook_active") is True, d.get("cwd") or ".")' 2>/dev/null) || exit 0
[[ $active == True ]] && exit 0
cd "$cwd" 2>/dev/null || exit 0
top=$(git rev-parse --show-toplevel 2>/dev/null) || exit 0
common=$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || exit 0
check=$(awk -F'\t' -v c="$common" '$1 == c { print $2; exit }' "$REG")
[[ -n $check && -x $check ]] || exit 0
out=$(mktemp) || exit 0
trap 'rm -f -- "$out"' EXIT
if systemd-run --user --scope --quiet --slice=homurawork.slice -- true 2>/dev/null; then
  "$G/hw-run" --timeout 120 -- "$check" "$top" > "$out" 2>&1 < /dev/null; rc=$?
else
  timeout -k 5s 120s "$check" "$top" > "$out" 2>&1 < /dev/null; rc=$?
fi
(( rc == 0 || rc == 75 )) && exit 0
{ echo "Done-check failed (exit $rc). Fix the cause, then stop."; tail -40 "$out"; } >&2
exit 2
