set -Eeuo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
base="$HOME/.local/share/wayfinder-releases"
test "$(hostname)" = traverse
exec 9>"$base/update.lock"
flock -n 9
cd "$here/../.."
out=$1
[[ "$out" == "$base"/verified-* && "$(realpath "$out")" == "$out" ]]
old=$(cat "$out/previous")
new="$out/package"
export WF_SERVER=$(cat "$out/server")
export WF_DOWNLOAD_HOST=$(jq -er .downloads.host ~/.config/workshop/config.json)
test "$(jq -er .serverId ~/.paseo/paseo.pid)" = "$WF_SERVER"
prior=$(cat "$out/previous-id")
[[ "$prior" == wayfinder || "$prior" == wayfinder-combined ]]
settings="$HOME/.paseo/plugin-settings/$prior"
data="$HOME/.local/share/workshop"
deck="$HOME/.local/opt/apps"
bins="$HOME/.local/bin"
id=$prior
server="$(npm root -g)/@getpaseo/cli/node_modules/@getpaseo/server"

config="$HOME/.paseo/config.json"
function idle(){ node "$here/idle.mjs" "$data"; }
function check_release(){
 for i in {1..40}; do
   if [[ ! -f "$data/plugin.alive" ]] && flock -n "$data/work/delivery-worker.lock" true && [[ -z "$(ss -H -ltn '( sport = :6769 )')" ]]; then return 0; fi
   sleep .3
 done
 return 1
}
function probe(){
 node "$here/probe.mjs" "$server" "$HOME/.paseo" "$id" "$1" "$2" "$3" "$4"
}
function links(){
 ln -s "$1/bin/wayfinder" "$bins/.wayfinder-$$"
 mv -Tf "$bins/.wayfinder-$$" "$bins/wayfinder"
 if [[ -f "$1/delivery/tools/mirror.sh" ]]; then
   mkdir -p "$HOME/.local/share/repo-mirror"
   ln -s "$1/delivery/tools/mirror.sh" "$HOME/.local/share/repo-mirror/.mirror.sh-$$"
   mv -Tf "$HOME/.local/share/repo-mirror/.mirror.sh-$$" "$HOME/.local/share/repo-mirror/mirror.sh"
 fi
}
function path_for(){ jq -r --arg id "$1" '.plugins[$id].path // ""' "$config"; }
function install_release(){
 local target="$HOME/.paseo/plugin-settings/$id"
 if [[ -e "$out/settings" && ! -e "$target" ]]; then cp -a "$out/settings" "$target"; fi
 paseo plugin install "$1" --id "$id"
}
function restore(){
 set -e
 local path
 path=$(path_for wayfinder)
 if [[ "$path" == "$new" ]]; then
   paseo plugin disable wayfinder
   check_release
   paseo plugin remove wayfinder
 elif [[ -n "$path" && "$prior" == wayfinder && "$path" != "$old" ]]; then
   return 1
 fi
 id=$prior
 path=$(path_for "$prior")
 if [[ "$path" == "$old" ]]; then
   paseo plugin enable "$prior"
 elif [[ -z "$path" ]]; then
   install_release "$old"
 else
   return 1
 fi
 links "$old"
 probe before "$out/rollback.json" - "$old"
}
if [[ ${2:-} == rollback ]];then
 test "$(path_for wayfinder)" = "$new"
 idle
 restore
 exit
fi
test -z "${WORKSHOP_CONFIG:-}"
test "${PASEO_HOME:-$HOME/.paseo}" = "$HOME/.paseo"
test "$(path_for "$prior")" = "$old"
test "$(readlink "$bins/wayfinder")" = "$old/bin/wayfinder"
test ! -e "$out/paseo-before.json"
test "$(git rev-parse HEAD)" = "$(cat "$out/pin")"
test -z "$(git status --porcelain)"
(cd "$new"; find . -type f -print0 | sort -z | xargs -0 sha256sum | cmp - "$out/verified")
test "$(jq -er .conversation.revision "$new/provenance.json")" = "$(cat "$out/pin")"
test "$(jq -er .workshop.revision "$new/provenance.json")" = "$(git rev-parse HEAD:workshop)"
test "$(cat "$out/source")/.git" = "$(git rev-parse --path-format=absolute --git-common-dir)"
if [[ "$prior" != wayfinder && -n "$(path_for wayfinder)" ]]; then
 jq -e '.plugins.wayfinder | .enabled==false and .source=="directory"' "$config"
 test ! -e "$HOME/.paseo/plugin-settings/wayfinder"
fi
idle
cp "$config" "$out/paseo-before.json"
cp ~/.config/workshop/config.json "$out/workshop-before.json"
paseo plugin ls --json > "$out/plugins-before.json"
paseo plugin logs "$id" > "$out/log-before" || true
probe before "$out/before.json" - "$old"
trial=$(jq -r '.cards[0].id // empty' "$out/before.json")
if [[ -n "$trial" ]]; then wayfinder --json show "$trial" > "$out/show-before.json"; fi
cd "$new"
node --experimental-strip-types --input-type=module -e 'import {loadConfig} from "./delivery/server/core/config.ts"; const {data,deck,downloads,onboard}=loadConfig();console.log(JSON.stringify({data,deck,host:downloads.host,port:downloads.port,clones:onboard.clones}))' > "$out/paths"
jq -e --arg data "$data" --arg deck "$deck" '.data==$data and .deck==$deck and .port==6769' "$out/paths"
idle
trap 'rc=$?; trap - ERR; echo "Halted at $LINENO, restoring prior package"; restore; exit "$rc"' ERR
paseo plugin disable "$id"
check_release
idle
cp -a --reflink=always "$data" "$out/delivery-snapshot"
cp -a --reflink=always "$deck" "$out/deck-snapshot"
idle
if [[ -e "$settings" ]]; then cp -a "$settings" "$out/settings"; fi
if [[ -d "$HOME/.local/share/wayfinder" ]]; then cp -a --reflink=always "$HOME/.local/share/wayfinder" "$out/practice"; fi
test "$(path_for "$prior")" = "$old"
paseo plugin remove "$prior"
id=wayfinder
if [[ -n "$(path_for wayfinder)" ]]; then paseo plugin remove wayfinder; fi
install_release "$new"
settings="$HOME/.paseo/plugin-settings/wayfinder"
if [[ -e "$out/settings" ]]; then diff -qr "$out/settings" "$settings"; fi
probe after "$out/after.json" "$out/before.json" "$new"
for i in {1..40}; do if [[ -s "$data/plugin.alive" ]];then break;fi;sleep .35;done
pid=$(cat "$data/plugin.alive")
kill -0 "$pid"
ss -H -ltnp '( sport = :6769 )' |grep -q "pid=$pid,"
lslocks -n -o PID,PATH |grep -F "$data/work/delivery-worker.lock" > "$out/lock"
test "$(wc -l < "$out/lock")" = 1
links "$new"
if [[ -n "$trial" ]]; then
 "$bins/wayfinder" --json show "$trial" > "$out/wayfinder-after.json"
 cmp <(jq -S .data.target "$out/show-before.json") <(jq -S .data.target "$out/wayfinder-after.json")
fi
paseo plugin ls --json > "$out/plugins-after.json"
jq -e 'any(.[]; .id=="wayfinder" and .status=="running" and .enabled) and all(.[]; if .id=="genui" or .id=="wayfinder-combined" or .id=="chat-preview" then .enabled==false else true end)' "$out/plugins-after.json"
# Startup reconciliation holds a short-lived decision lock per open trial.
# Wait for a quiet interval without touching locks or excluding any records.
quiet=0
for attempt in {1..240}; do
  if compgen -G "$data/candidates/*.json.lock" >/dev/null; then
    quiet=0
  else
    quiet=$((quiet + 1))
    if [[ $quiet -ge 6 ]]; then break; fi
  fi
  sleep .25
done
test "$quiet" -ge 6
idle
# A new store has not made every folder yet. One absent before and after has not changed.
for part in candidates native-marks native-drafts wayfinder-maps queue; do [[ -e "$out/delivery-snapshot/$part" || -e "$data/$part" ]] || continue; diff -qr "$out/delivery-snapshot/$part" "$data/$part" > "$out/$part.diff"; done
wayfinder doctor
wayfinder --json capabilities | jq -e '.data.sketch.jsx'
trap - ERR
echo "Verified live worker $pid"
