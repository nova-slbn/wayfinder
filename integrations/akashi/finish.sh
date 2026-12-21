#!/usr/bin/env bash
# finish.sh AGENT_ID WORKTREE CHECK_SCRIPT COMMIT_MSG_FILE JOB_NAME
# Waits for a Paseo agent, runs CHECK_SCRIPT (arg: WORKTREE; exit 0 = done) outside the agent's sandbox,
# sends failures back to the same agent (at most 2 corrections), commits locally on pass, labels the agent
# homura.outcome=ready or blocked, and writes state to ~/.local/state/homura-gate/JOB_NAME/ and a line in metrics.tsv
# (job, agent, start, end, state, rounds). No model calls.
set -uo pipefail
A=$1; W=$2; CHECK=$3; MSG=$4; JOB=$5
G=$(dirname "$(readlink -f "$0")")
J=$HOME/.local/state/homura-gate/$JOB
MAX=3
mkdir -p -m 700 "$J"
START=$(date -Is)
log() { echo "$(date -Is) $*" >> "$J/log"; }
finish() { # state detail
  echo "$1 $2" > "$J/result"; log "result $1 $2"
  printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$JOB" "$A" "$START" "$(date -Is)" "$1" "${round:-0}" >> "$HOME/.local/state/homura-gate/metrics.tsv"
  paseo agent update "$A" --label "homura.outcome=$1" >> "$J/log" 2>&1 || log "label update failed"
  exit 0
}
snap() { # tree hash of the worktree's full content (tracked + untracked), without touching the real index
  local i=$J/index.$$ t
  cp "$(git -C "$W" rev-parse --absolute-git-dir)/index" "$i" 2>/dev/null
  t=$(GIT_INDEX_FILE=$i git -C "$W" add -A >/dev/null 2>&1 && GIT_INDEX_FILE=$i git -C "$W" write-tree)
  rm -f "$i"; echo "${t:-none}"
}
log "start agent=$A worktree=$W check=$CHECK"
sleep 5
for ((round = 1; round <= MAX; round++)); do
  if ! paseo wait "$A" --timeout 1500 >> "$J/log" 2>&1; then finish blocked "wait-failed-round-$round"; fi
  head=$(git -C "$W" rev-parse HEAD); tree=$(snap)
  for try in 1 2 3; do
    # Output goes to a file, not a pipe: a process that escapes the timeout cannot hold us open.
    "$G/hw-run" --timeout 150 -- "$CHECK" "$W" > "$J/check-$round.txt" 2>&1 < /dev/null; rc=$?
    (( rc == 75 )) || break
    log "check deferred (try $try)"; sleep 60
  done
  out=$(tail -c 20000 "$J/check-$round.txt"); log "round $round check rc=$rc"
  if (( rc == 0 )); then
    # Commit exactly what was judged: nothing may have moved or appeared during the check.
    if [[ $tree == none || $(git -C "$W" rev-parse HEAD) != "$head" || $(snap) != "$tree" ]]; then
      finish blocked "tree-changed-during-check"
    fi
    if git -C "$W" add -A >> "$J/log" 2>&1 && git -C "$W" commit -q -F "$MSG" >> "$J/log" 2>&1; then
      [[ $(git -C "$W" rev-parse 'HEAD^{tree}') == "$tree" ]] || finish blocked "committed-tree-differs-from-judged $(git -C "$W" rev-parse HEAD)"
      finish ready "$(git -C "$W" rev-parse HEAD)"
    fi
    finish blocked "commit-failed"
  fi
  (( rc == 75 )) && finish blocked "check-deferred"
  (( round == MAX )) && break
  { echo "The completion check failed (attempt $round of $MAX). Fix the cause, then stop. Do not commit. Check output:"; echo; printf '%s\n' "$out" | tail -40; } > "$J/feedback-$round.txt"
  paseo send "$A" --prompt-file "$J/feedback-$round.txt" >> "$J/log" 2>&1 || finish blocked "send-failed-round-$round"
done
finish blocked "check-failed-after-$MAX"
