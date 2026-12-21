#!/usr/bin/env bash
# Local bare repository, fake agent lookup, no external remotes or real profile.
set -eu
package=$(realpath "${1:?package directory}")
lab=$(mktemp -d)
cd "$lab"
export HOME="$lab" PATH="$lab:$PATH" ASSEMBLY_CONFIG="$lab/config.json" GIT_CONFIG_NOSYSTEM=1 GIT_ALLOW_PROTOCOL=file
mkdir -p data/world-policy
printf '{"data":"%s/data"}' "$lab" > config.json
printf '{"GitHub.push":"deny","Entire.push":"deny"}' >data/world-policy/.defaults.json
printf '%b\n' '#!/bin/sh' 'test "$1" = inspect || exit 1' 'echo \x27{"Provider":"fixture"}\x27' >paseo
chmod +x paseo
git init -q --bare remote
git init -q -b main app
cd app
git remote add origin "$lab/remote"
printf '{"id":"fixture","base":"main","checks":["true"],"review":false,"build":null}' >assembly.json
git add assembly.json
git -c user.email=test@example.invalid -c user.name=test commit -qm init
git switch -qc work
git -c user.email=test@example.invalid -c user.name=test commit --allow-empty -qm update
for tool in assembly wayfinder; do
 if "$package/bin/$tool" submit --agent fake --title test --summary test >"../$tool.log" 2>&1; then exit 1; fi
 grep world-policy-denied "../$tool.log"
 test ! -e .git/FETCH_HEAD
 test -z "$(git -C ../remote for-each-ref)"
 test -z "$(find ../data/candidates -type f)"
done
