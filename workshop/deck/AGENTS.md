# Workshop deck

This folder holds desktop builds (trial candidates and accepted builds of `main`) for commands hosted on Entire.
The tools and this file come from `deck/` in the workshop repository; local edits are flagged by `python3 tools/collect.py check` and replaced by `adopt`.

## Runtime layout (inside the deck data directory)
- One build per release version (`app.AppImage`, `SHA256SUMS`, `REVISION`), immutable once filed.
- A `current` pointer per command naming the version started by its launcher, plus a one-line-per-filing release log and an incoming drop directory for full base builds.

## Operations
- Builds are triggered by the workshop plugin on review pass (candidate) and owner acceptance (merge commit); there is no timer.
- Manual commands: `python3 tools/collect.py build <command> --ref <commit>`, `use <command> <version>`, `status`, `check`.
- Each workshop card opens the filed build of its own revision (`collect.py launch`), regardless of `current`. Retention keeps open-card builds and the newest trial builds (default 2 per command, configured via `retention.trialBuilds`).
- A command's recipe lives in its repo recipe (`build.recipe`), filed alongside each version and recorded into the catalog on acceptance (`collect.py record`).
- Follow the `command-deck` skill for build packaging rules: every build bundles its own runtime and filed versions are never rewritten.
