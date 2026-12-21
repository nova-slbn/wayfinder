#!/usr/bin/env bash
# A private managed interpreter and Qt runtime for the first-party window.
set -euo pipefail
root="$HOME/.local/share/wayfinder/desktop"
mkdir -p "$root"
if [[ ! -x "$root/python/bin/python3" ]]; then
  uv python install 3.13.15 --no-bin
  interpreter=$(uv python find --managed-python 3.13.15)
  cp -a "$(dirname "$(dirname "$(realpath "$interpreter")")")" "$root/python"
fi
uv pip install --python "$root/python/bin/python3" --break-system-packages --link-mode copy PySide6==6.10.2
"$root/python/bin/python3" -I -c 'from PySide6.QtWebEngineWidgets import QWebEngineView'
if [[ ${1:-} == --launcher ]]; then
  package=$(dirname "$(dirname "$(readlink -f "$HOME/.local/bin/wayfinder")")")
  cli="$HOME/.local/bin/wayfinder"
  if [[ -n ${2:-} ]]; then
    release=$(realpath "$2")
    [[ "$release" == "$HOME/.local/share/wayfinder-releases/verified-"* ]]
    package=$release/package
    (cd "$package" && sha256sum --check --quiet "$release/verified")
    cli="$package/bin/wayfinder"
  fi
  test -f "$package/browser/window.py"
  dest="$HOME/.local/share/applications/wayfinder.desktop"
  mkdir -p "$(dirname "$dest")"
  cat >"$dest" <<ENTRY
[Desktop Entry]
Type=Application
Name=wayfinder
Comment=Open the folded star and your trials
Exec=env "PATH=$(dirname "$(command -v node)"):$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin" "$cli" desk
Icon=$package/assets/icon.png
Terminal=false
Categories=Development;
Actions=Reviews;

[Desktop Action Reviews]
Name=Skill reviews
Exec=env "PATH=$(dirname "$(command -v node)"):$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin" "$cli" desk --reviews
ENTRY
  desktop-file-validate "$dest"
fi
