# Rehearse a wayfinder switch

The candidate uses the existing assembly candidate JSON, round directories, queue and deck. The switch changes the program reading them. Keep the original binaries, plugin directories and settings available.

## Before touching a host

- Record the exact candidate package and its `provenance.json`. Inspect the configured daemon and its running plugins. Read the CLI and daemon's assembly config paths, download address, project root, deck and data directory. Pay particular attention to remote agent IDs and existing paths embedded in candidate and build records.
- Record every undecided stage and its revision, round, run, agent, last feedback and dependency pin. Record the queue, worker, native marks and selected deck versions. Take a consistent copy for recovery, including the settings that assign the legacy launchers and plugin IDs. Protect this copy as private.
- Rehearse with a distinct daemon home and delivery config using local disposable Git repositories and ports. A direct copy still points at the original repositories and recipients. Never run reconciliation or release actions on a copy until those paths and agent destinations have been made disposable.
- Record the owner's acceptance of the exact package and agreement to the transition. Wait for in-flight dispatches and pipelines to settle, keeping undecided trials open.

## Switch on Traverse

Run `bash wayfinder/update/verify.sh "$(git rev-parse HEAD)"` in the clean checkout. Keep the release directory printed at the start. A release is eligible only when it contains the verified hashes. Use `bash wayfinder/update/switch.sh "$out"` with that directory. A repair session uses the same checks and the `--activate` option. Do not restart the daemon.

The updater backs up settings, data, launcher targets and configuration. It refuses an active worker or a changed package, restores the previous plugin on failed health checks, and retains both launchers. For manual rollback use `bash wayfinder/update/switch.sh "$out" rollback` while that release is active and the daemon identity is unchanged. The switch leaves newer user records in place.

A new history can replace the existing checkout once at the identical installed source tree. Verify and activate the initial clean commit before making changes. The installer records its checkout outside the package so future repairs start at the installed revision.
