# akashi

akashi runs a check you supply for a Paseo coding job. The scripts make no
model calls. The Stop hook and the job finisher run independently.

## When an agent stops

`akashi-stop.sh` looks up the repository in `~/.config/homura-gate/checks.tsv`.
Each row holds the absolute Git common directory, a tab and the absolute
path to an executable check. Keep the registry and checks outside the
worktree the agent edits. The check receives the worktree root as its only
argument.

For Codex and Claude Code, the hook lets the agent stop if there is no
registered executable check, the check passes (0), or it defers (75).
Other failures return exit 2 with the last 40 lines of output so the agent
can try again. The hook skips a turn already continued by a Stop hook.

## When a job finishes

`finish.sh AGENT WORKTREE CHECK COMMIT_MSG JOB` waits for the Paseo agent,
runs CHECK outside the agent sandbox and sends failures back for up to two
corrections. It retries deferred checks up to three attempts per round.

On a pass, the finisher verifies that HEAD and the worktree snapshot stayed
fixed during the check, stages all changes and commits locally using the
COMMIT_MSG file. **Ready** means the committed tree matches the snapshot
that passed. Review and merge are separate steps. A failed wait, exhausted
retries, changed snapshot or failed commit leaves the job blocked.

The finisher writes logs and the result under `~/.local/state/homura-gate/JOB/`,
appends a row to `~/.local/state/homura-gate/metrics.tsv` and attempts to set
the Paseo label `homura.outcome=ready` or `homura.outcome=blocked`.

`hw-run [--heavy] [--timeout S] -- CMD` runs a command in `homurawork.slice`
with private scratch space (`$HW_SCRATCH`) and a timeout. Low memory, low
disk space or a busy heavy lock can defer the check. The Stop hook falls
back to a plain timeout when the systemd scope is unavailable.

## Installation and compatibility

`integrations/akashi/install.sh` installs the helpers and intentionally copies
`akashi-stop.sh` to **`~/.local/share/homura-gate/done-gate-stop.sh`**.
The existing absolute command stays registered in `~/.codex/hooks.json`
and `~/.claude/settings.json` so the rename needs no second hook or trust
reset. On a first install, trust the new Codex hook under `/hooks`.

The installer backs up settings files it changes. Run
`integrations/akashi/install.sh --remove` to remove its Stop command and
installed files. The registry, job history and metrics stay in place.
