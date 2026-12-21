#!/usr/bin/env bash
# install.sh : copy akashi to ~/.local/share/homura-gate and register the Stop hook for
# Codex (~/.codex/hooks.json) and Claude Code (~/.claude/settings.json). Idempotent; backs up
# each file it changes. The hook does nothing until a repository is registered in
# ~/.config/homura-gate/checks.tsv. uninstall: install.sh --remove
set -euo pipefail
SRC=$(dirname "$(readlink -f "$0")")
DST=$HOME/.local/share/homura-gate
mkdir -p "$DST"
if [[ ${1:-} != --remove ]]; then
  install -m 755 "$SRC/hw-run" "$SRC/finish.sh" "$DST/"
  # Keep the existing Stop command so the source rename preserves hook trust.
  install -m 755 "$SRC/akashi-stop.sh" "$DST/done-gate-stop.sh"
  git -C "$SRC" rev-parse HEAD > "$DST/REVISION" 2>/dev/null || true
fi
python3 - "$DST/done-gate-stop.sh" "${1:-}" <<'EOF'
import json, os, shutil, sys, time
cmd, mode = sys.argv[1], sys.argv[2]
entry = {"hooks": [{"type": "command", "command": cmd, "timeout": 150}]}
stamp = time.strftime("%Y%m%dT%H%M%S")
for path in (os.path.expanduser("~/.codex/hooks.json"), os.path.expanduser("~/.claude/settings.json")):
    data = {}
    if os.path.exists(path):
        with open(path) as f:
            data = json.load(f)
    before = json.dumps(data, sort_keys=True)
    stops = data.setdefault("hooks", {}).setdefault("Stop", [])
    for group in stops:  # remove only our handler; other handlers in the same group stay
        group["hooks"] = [h for h in group.get("hooks", []) if h.get("command") != cmd]
    stops[:] = [g for g in stops if g.get("hooks")]
    if mode != "--remove":
        stops.append(entry)
    if not stops:
        del data["hooks"]["Stop"]
    if not data["hooks"]:
        del data["hooks"]
    if json.dumps(data, sort_keys=True) == before:
        print("unchanged", path); continue
    if os.path.exists(path):
        shutil.copy2(path, f"{path}.before-done-gate.{stamp}")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + ".tmp", "w") as f:
        json.dump(data, f, indent=2); f.write("\n")
    os.replace(path + ".tmp", path)
    print("updated", path)
EOF
[[ ${1:-} == --remove ]] && rm -f "$DST/hw-run" "$DST/finish.sh" "$DST/done-gate-stop.sh" "$DST/REVISION"
echo "done"
