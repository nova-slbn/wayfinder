#!/bin/sh
# Make the key that signs trial phone builds. It is not the owner's real signing key: a package signed
# with it installs beside the real app and can never replace it. Does nothing when the key exists.
set -eu
dir="${ASSEMBLY_DATA:-$HOME/.local/share/assembly}/keys"
[ -f "$dir/trial.jks" ] && { echo "the trial key already exists: $dir/trial.jks"; exit 0; }
umask 077
mkdir -p "$dir"
head -c 32 /dev/urandom | base64 | tr -d '/+=\n' > "$dir/trial.pass"
keytool -genkeypair -keystore "$dir/trial.jks" -storetype PKCS12 -storepass:file "$dir/trial.pass" \
    -alias assembly-trial -keyalg RSA -keysize 3072 -validity 3650 -dname "CN=assembly trial builds" >/dev/null
echo "made $dir/trial.jks (password in trial.pass, readable only by you)"
