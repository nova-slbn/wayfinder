# assembly deck

This folder holds the desktop builds the assembly plugin makes: candidates on trial and accepted
builds of `main`, for commands whose repository is on Entire. It is the only deck: iterate was
retired on 2026-12-04, and `~/Documents/command deck` is frozen (nothing is built or filed
there any more). This folder still reads the runtime kits and the AppImage packer from that folder
through two links in `tools/`; moving them here is the one step left before it can go.

The tools and this file come from the `deck/` directory in the assembly repository.
An edit made here is reported by `python3 tools/collect.py check` and replaced by `adopt`.

| Path | What it is |
| --- | --- |
| `releases/<command>/<version>/app.AppImage` | One build, with `SHA256SUMS` and `REVISION`. Never changed after filing. |
| `releases/<command>/current` | The version `bin/<command>` starts: the candidate on trial, or the last accepted build. |
| `bin/<command>` | The launcher. |
| `releases/LOG` | One line per filing. |
| `incoming/` | A full build placed here is filed and becomes the base for later builds. |

- Builds are started by the plugin: a candidate when it passes review, the merge commit when the
  owner accepts it. There is no timer.
- By hand: `python3 tools/collect.py build <command> --ref <commit>`, `use <command> <version>`,
  `status`, `check`.
- The Line card opens the filed version of its own revision (`collect.py launch`), whatever `current`
  is. The plugin's retention keeps the builds of open cards and the newest earlier trial builds, two
  per command unless `retention.trialBuilds` in `~/.config/assembly/config.json` says otherwise.
- A command's recipe is in its project's `assembly.json` (`build.recipe`). The plugin hands it to
  `collect.py build <command> --ref <commit> --recipe <file>`, which files it with the version as
  `releases/<command>/<version>/RECIPE.json` and lists a new command in `deck/tools/commands.json` in the
  assembly repository; an accepted recipe becomes that entry (`collect.py record`). Commands onboarded
  from iterate's catalog keep the catalog's entry until their project carries a recipe. A launcher
  follows the version that runs: its own `RECIPE.json`, else the entry in `commands.json`.
- The rules for what a build may contain are the `command-deck` skill's: every build carries its
  own runtime, a filed version is never rewritten.
