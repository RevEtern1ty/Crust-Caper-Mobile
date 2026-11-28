#!/usr/bin/env bash
set -euo pipefail

scratch=${1:?Pass the temporary runtime directory}
mount_dir="$scratch/volume"
mkdir "$mount_dir"
image="$scratch/ios15-2.dmg"
url='https://devimages-cdn.apple.com/downloads/xcode/simulators/com.apple.pkg.iPhoneSimulatorSDK15_2-15.2.1.1643410298.dmg'
curl --fail --show-error --silent --retry 2 --max-time 600 --proto '=https' --output "$image" "$url"
[[ $(stat -f %z "$image") == 5381615550 ]]
hdiutil verify "$image"
hdiutil attach -nobrowse -readonly -mountpoint "$mount_dir" "$image"
trap 'hdiutil detach "$mount_dir"' EXIT
packages=("$mount_dir"/*.pkg)
[[ ${#packages[@]} == 1 && -f ${packages[0]} && ! -L ${packages[0]} ]]
signature=$(pkgutil --check-signature "${packages[0]}")
printf '%s\n' "$signature"
grep -Eq 'Apple (Root CA|Root Certificate Authority)' <<< "$signature"
grep -Fq 'Software Update' <<< "$signature" || grep -Fq 'Software Signing' <<< "$signature"
sudo installer -pkg "${packages[0]}" -target /
