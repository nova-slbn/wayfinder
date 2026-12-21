#!/usr/bin/env bash
set -eu
mkdir -p dist
package=$(realpath "$1")
server="$(npm root -g)/@getpaseo/cli/node_modules/@getpaseo/server"
sed '/const map = await rpc/i\    await checkWorld(client,data);' wayfinder/evidence/daemon.mjs >dist/worlddaemon.mjs
echo 'import {checkWorld} from "../wayfinder/worlds/daemon-check.mjs"' >>dist/worlddaemon.mjs
env -i PATH="$PATH" HOME="$(mktemp -d)" unshare -Urn bash -ec 'ip link set lo up; node dist/worlddaemon.mjs "$1" "$2"' _ "$package" "$server" >dist/worlddaemon.log 2>&1 || { tail -30 dist/worlddaemon.log;exit 1; }
tail -8 dist/worlddaemon.log
