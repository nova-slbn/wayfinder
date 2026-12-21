# Changes from iterate's copy

`collect.py`, `appearance.py`, `install-release.py`, `runtime.py` and `runtimes.json` were copied from
iterate `deployment/command-deck/tools` at the commit in `SNAPSHOT`. The first commit of this
repository holds them unchanged; `git diff 169afc0 -- deck/tools/collect.py` shows every change.

Only `collect.py` and `commands.json` differ:

- **No gate.** A command with `"gate"` set is reported by `check` and is never built (the gate asks
  `bin/iterate`, which this folder does not have). `main` is protected on Entire instead, and the
  assembly plugin builds only what the owner accepted.
- **No timer, no watcher.** `watch` refuses, and `check` does not ask for them. The plugin starts
  every build.
- **No desktop-entry check.** Menu entries belong to the command deck folder.
- **Its own starter.** `tools/collect.py` in the folder starts this copy, not `bin/iterate deck`.
- **Its own unpack cache**, `~/.cache/assembly-deck/<command>`, so pruning here never removes a
  version the command deck is running.
- **Log wording.** A `--ref` build is logged as `ref <commit>`; the plugin always builds by commit.
- **`check` on a new folder.** It no longer stops when `bin/` or `releases/` does not exist yet.
- **`commands.json`** lists only the commands on trial, with projects under `~/entire/`.
- **`catalog.json`** is iterate's unchanged `commands.json` at `491d807`. Nothing in the tools reads
  it; onboarding (`server/core/onboard.ts`) copies a command's recipe from it into `commands.json`,
  without its `gate` and with the project path under `~/entire/`.
- **No pruning of its own.** `prune()` returns at once; the plugin keeps the accepted build, the one
  before it and every live candidate's build, and removes the rest (`retention` in the config).
