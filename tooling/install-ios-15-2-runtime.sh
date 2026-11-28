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
# iOS 15.2 ships as a signed installer package containing a .simruntime bundle.
expanded="$scratch/expanded"
pkgutil --expand-full "${packages[0]}" "$expanded"
bundle=$(python3 - "$expanded" <<'PYTHON'
import os
import plistlib
import sys
from pathlib import Path

root = Path(sys.argv[1])
matches = []
for parent, names, _ in os.walk(root):
    directory = Path(parent)
    if len(directory.relative_to(root).parts) > 12:
        names.clear()
        continue
    if directory.name == "Payload" or directory.suffix == ".simruntime":
        info = directory / "Contents" / "Info.plist"
        if info.is_file():
            with info.open("rb") as stream:
                identifier = plistlib.load(stream).get("CFBundleIdentifier", "")
                if directory.suffix == ".simruntime" or identifier.startswith("com.apple.CoreSimulator.SimRuntime."):
                    print("Signed runtime candidate:", directory.name, identifier, file=sys.stderr)
                if identifier == "com.apple.CoreSimulator.SimRuntime.iOS-15-2":
                    matches.append(directory)
                    names.clear()
if len(matches) != 1:
    sys.exit("The signed package did not contain exactly one expected simulator bundle.")
print(matches[0])
PYTHON
)
runtime_dir='/Library/Developer/CoreSimulator/Profiles/Runtimes'
target="$runtime_dir/iOS 15.2.simruntime"
[[ ! -e "$target" && ! -L "$target" ]]
sudo mkdir -p "$runtime_dir"
# Register the unchanged Apple payload in CoreSimulator's legacy runtime location.
sudo mv "$bundle" "$target"
xcrun simctl list runtimes --json | python3 -c '
import json, sys
for runtime in json.load(sys.stdin)["runtimes"]:
    if runtime["identifier"] == "com.apple.CoreSimulator.SimRuntime.iOS-15-2":
        print("CoreSimulator registration:", runtime.get("version"), runtime.get("buildversion"),
              runtime.get("isAvailable"), runtime.get("availabilityError", ""))
'
