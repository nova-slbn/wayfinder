#!/bin/bash
# Entire -> GitHub mirror. repos.tsv (slug, main clone, Entire project) is the list of which copy is main.
# Pushes base branch (workshop.json .base or main) + tags only, never forces, never sends sessions, refuses public targets.
# Flags:
#   --bootstrap       create missing private repos under nova-slbn before mirroring
#   --only <slug>     mirror a single repo slug and update only its row in status.tsv
set -uo pipefail
D=$(dirname "$(readlink -f "$0")")
REGISTRY=${REPO_MIRROR_TSV:-$HOME/.local/share/repo-mirror/repos.tsv}
ST=${REPO_MIRROR_STATE:-$HOME/.local/state/repo-mirror}
mkdir -p "$ST"
exec 9>"$ST/lock"
flock -n 9 || exit 0

BOOTSTRAP=0
ONLY=""
while [ $# -gt 0 ]; do
  case "$1" in
    --bootstrap) BOOTSTRAP=1 ;;
    --only) ONLY=${2:-}; shift ;;
    --only=*) ONLY=${1#--only=} ;;
  esac
  shift
done

unset GH_TOKEN GITHUB_TOKEN
export GH_CONFIG_DIR=${GH_NOVA_CONFIG_DIR:-$HOME/.config/gh-nova}
export ENTIRE_CONTEXT=${ENTIRE_MIRROR_CONTEXT:-nova-slbn@us.auth.entire.io}
export GIT_TERMINAL_PROMPT=0

E=entire://aws-us-east-2.entire.io/et
bad=0
out=$ST/status.tsv.new
: > "$out"

say() {
  printf '%s\t%s\t%s\n' "$1" "$2" "$3" >> "$out"
  [ "$2" = ok ] || [ "$2" = waiting ] || bad=1
}

finish_status() {
  if [ -n "$ONLY" ] && [ -f "$ST/status.tsv" ]; then
    awk -F'\t' -v s="$ONLY" '$1 != s' "$ST/status.tsv" > "$ST/status.tsv.merged"
    cat "$out" >> "$ST/status.tsv.merged"
    LC_ALL=C sort -t$'\t' -k1,1 "$ST/status.tsv.merged" > "$ST/status.tsv.final"
    mv "$ST/status.tsv.final" "$ST/status.tsv"
    rm -f "$out" "$ST/status.tsv.merged"
  else
    mv "$out" "$ST/status.tsv"
  fi
  date -u +%FT%TZ > "$ST/last-run"
}

if [ ! -f "$REGISTRY" ]; then
  finish_status
  exit 0
fi

if ! gh auth status >/dev/null 2>&1; then
  while IFS=$'\t' read -r n d j; do
    [ -n "$n" ] || continue
    [ -n "$ONLY" ] && [ "$n" != "$ONLY" ] && continue
    say "$n" waiting "gh-nova not logged in (run: GH_CONFIG_DIR=\$HOME/.config/gh-nova gh auth login -h github.com -p https -w)"
  done < "$REGISTRY"
  finish_status
  exit 0
fi

while IFS=$'\t' read -r n d j; do
  [ -n "$n" ] || continue
  [ -n "$ONLY" ] && [ "$n" != "$ONLY" ] && continue
  H=$E/${j:-slbn}
  case "$n$d$j" in
    *miraeproof*) say "$n" REFUSED "miraeproof is never mirrored"; continue ;;
  esac
  [ "$(git -C "$d" remote get-url origin 2>/dev/null)" = "$H/$n" ] || { say "$n" BAD-ORIGIN "$d"; continue; }

  # Determine base branch: workshop.json .base when present, else main.
  base=main
  if [ -f "$d/workshop.json" ]; then
    wb=$(jq -r '.base // empty' "$d/workshop.json" 2>/dev/null || true)
    [ -n "$wb" ] && base=$wb
  fi

  refs=$(git ls-remote "$H/$n" 2>/dev/null) || { say "$n" ENTIRE-UNREACHABLE ""; continue; }
  s=$(grep -cE 'refs/entire/|refs/heads/entire/' <<<"$refs")
  [ "$s" = 0 ] || { say "$n" SESSIONS-ON-ENTIRE "$s"; continue; }
  m=$(awk -v b="refs/heads/$base" '$2==b{print $1}' <<<"$refs")
  [ -n "$m" ] || { say "$n" NO-BASE "$base"; continue; }

  p=$(gh api "repos/nova-slbn/$n" --jq '.full_name+" "+(.private|tostring)' 2>/dev/null || true)
  if [ -z "$p" ] && [ "$BOOTSTRAP" = 1 ]; then
    if gh repo create "nova-slbn/$n" --private --description "Private mirror of Entire $j/$n" >/dev/null 2>&1; then
      p="nova-slbn/$n true"
    else
      say "$n" CREATE-FAILED "could not create private nova-slbn/$n"
      continue
    fi
  fi
  case "$p" in
    "nova-slbn/$n true") ;;
    "nova-slbn/$n false") say "$n" REFUSED-PUBLIC ""; continue ;;
    *) say "$n" waiting "no GitHub repo under nova-slbn yet (run mirror.sh --bootstrap)"; continue ;;
  esac

  G=https://github.com/nova-slbn/$n.git
  gr=$(git -C "$d" -c credential.helper= -c credential.https://github.com.helper= -c 'credential.https://github.com.helper=!gh auth git-credential' ls-remote "$G" 2>/dev/null) || { say "$n" GITHUB-UNREACHABLE ""; continue; }
  s=$(grep -cE 'refs/entire/|refs/heads/entire/' <<<"$gr")
  [ "$s" = 0 ] || { say "$n" SESSIONS-ON-GITHUB "$s"; continue; }

  git -C "$d" fetch -q --no-tags "$H/$n" "refs/heads/$base" 'refs/tags/*:refs/tags/*' 2>/dev/null || { say "$n" FETCH-FAILED ""; continue; }
  spec=("$m:refs/heads/$base")
  while read -r t; do
    [ -n "$t" ] && spec+=("$t:$t")
  done < <(awk '$2 ~ /^refs\/tags\// && $2 !~ /\^\{\}$/{print $2}' <<<"$refs")

  if e=$(git -C "$d" -c credential.helper= -c credential.https://github.com.helper= -c 'credential.https://github.com.helper=!gh auth git-credential' push -q --no-verify "$G" "${spec[@]}" 2>&1); then
    say "$n" ok "$base:${m:0:10}"
  else
    say "$n" PUSH-REFUSED "$(grep -vE '^(hint|To )' <<<"$e" | head -2 | tr '\n\t' '  ')"
  fi
done < "$REGISTRY"

finish_status
exit "$bad"
