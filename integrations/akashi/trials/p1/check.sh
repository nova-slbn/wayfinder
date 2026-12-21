#!/usr/bin/env bash
# Done-check for the P1 trial task. Arg: worktree. Runs under hw-run (HW_SCRATCH set).
set -uo pipefail
W=$1
REL=integrations/paseo-hermes-wake
F=$REL/test_continuity.py
BASE=24dca3562745fcd628428c86017ae838aab09954
OLD=e5ed586
cd "$W" || exit 1
[[ $(git rev-parse HEAD) == "$BASE" ]] || { echo "FAIL: HEAD moved; do not commit"; exit 1; }
changed=$(git status --porcelain | sed 's/^...//')
[[ $changed == "$F" ]] || { echo "FAIL scope: exactly $F must be modified. Changed: ${changed:-nothing}"; exit 1; }
# Real test methods only: a module that fails to import shows up as unittest.loader._FailedTest.
names() { grep -P '^(FAIL|ERROR): test_\w+ \(' | grep -v _FailedTest | grep -oP '^(FAIL|ERROR): \K\S+' | sort -u; }
loads() { ! grep -q _FailedTest; }
out=$(cd "$W/$REL" && python3 -B -m unittest test_continuity 2>&1); rc=$?
(( rc == 0 )) || { echo "FAIL: suite does not pass on the current code:"; printf '%s\n' "$out" | tail -30; exit 1; }
S=${HW_SCRATCH:?}
mkdir "$S/new" "$S/base"
cp "$W/$REL"/*.py "$S/new/"; cp "$W/$REL"/*.py "$S/base/"
git show "$BASE:$F" > "$S/base/test_continuity.py"
git show "$OLD:$REL/continuity.py" > "$S/new/continuity.py"
git show "$OLD:$REL/continuity.py" > "$S/base/continuity.py"
newout=$(cd "$S/new" && python3 -B -m unittest test_continuity 2>&1)
baseout=$(cd "$S/base" && python3 -B -m unittest test_continuity 2>&1)
printf '%s\n' "$newout" | loads || { echo "FAIL: the test module does not import against $OLD's continuity.py, so nothing was exercised there."; exit 1; }
newfail=$(printf '%s\n' "$newout" | names)
basefail=$(printf '%s\n' "$baseout" | names)
[[ $(git status --porcelain | sed 's/^...//') == "$F" ]] || { echo "FAIL scope: running the tests left other files in the worktree."; exit 1; }
added=$(comm -23 <(printf '%s\n' "$newfail") <(printf '%s\n' "$basefail") | grep -v '^$')
[[ -n $added ]] || { echo "FAIL: no NEW test method fails against $OLD's continuity.py. The coverage must be a new test method that passes on current code and fails on $OLD. Already failing there: $(echo $basefail)"; exit 1; }
echo "PASS: $(printf '%s\n' "$out" | grep -oP 'Ran \d+ tests'); new tests failing on $OLD: $(echo $added)"
