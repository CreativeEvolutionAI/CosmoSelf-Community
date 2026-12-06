#!/usr/bin/env bash
set -euo pipefail

mode="${1:-run}"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
install_dir="$HOME/Applications"
app="$install_dir/我为宇宙.app"
legacy_app="$install_dir/信息管家.app"
bundle="local.knowledge.archive"
lsregister="/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"
/bin/mkdir -p "$root/.build" "$install_dir"
stage="$(/usr/bin/mktemp -d "$root/.build/archive-build.XXXXXX")"
install_stage="$(/usr/bin/mktemp -d "$install_dir/.archive-install.XXXXXX")"
artifact="$stage/$(basename "$app")"
binary="$artifact/Contents/MacOS/ArchiveDesktop"
previous="$install_stage/previous-contents"
installed=0
renamed=0
fresh=0

cleanup() {
  if [[ "$installed" == 0 ]]; then
    if [[ -d "$previous" ]]; then
      if [[ -d "$app/Contents" ]]; then
        /bin/mv "$app/Contents" "$install_stage/rejected-contents"
      fi
      /bin/mv "$previous" "$app/Contents"
    fi
    if [[ "$renamed" == 1 ]]; then
      /bin/mv "$app" "$legacy_app"
    elif [[ "$fresh" == 1 ]]; then
      /bin/mv "$app" "$install_stage/rejected.app"
    fi
  fi
  /bin/rm -rf "$stage" "$install_stage"
}
trap cleanup EXIT

/bin/mkdir -p "$(dirname "$binary")" "$artifact/Contents/Resources"
/usr/bin/xcrun swiftc -O -target "$(/usr/bin/uname -m)-apple-macosx14.0" "$root/desktop/ArchiveDesktop.swift" -o "$binary"
/bin/cp "$root/desktop/Info.plist" "$artifact/Contents/Info.plist"
icon_source="$root/web/archive-icon.png"
icon_name="$(/usr/libexec/PlistBuddy -c 'Print CFBundleIconFile' "$artifact/Contents/Info.plist")"
iconset="$stage/Archive.iconset"
/bin/mkdir -p "$iconset"
for side in 16 32 128 256 512; do
  /usr/bin/sips -z "$side" "$side" "$icon_source" --out "$iconset/icon_${side}x${side}.png" >/dev/null
  /usr/bin/sips -z "$((side * 2))" "$((side * 2))" "$icon_source" --out "$iconset/icon_${side}x${side}@2x.png" >/dev/null
done
/usr/bin/iconutil -c icns "$iconset" -o "$artifact/Contents/Resources/$icon_name"
for language in zh-Hans zh-Hant en; do
  /usr/bin/ditto "$root/desktop/$language.lproj" "$artifact/Contents/Resources/$language.lproj"
done
/usr/bin/plutil -lint "$artifact/Contents/Info.plist"
/usr/bin/codesign --force --sign - --identifier "$bundle" "$artifact"
/usr/bin/codesign --verify --strict "$artifact"
/usr/bin/ditto "$artifact" "$install_stage/next.app"
/usr/bin/codesign --verify --strict "$install_stage/next.app"
if [[ -e "$app" || -L "$app" ]]; then
  found="$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$app/Contents/Info.plist" 2>/dev/null || true)"
  [[ ! -L "$app" && "$found" == "$bundle" ]] || { echo "Another app already uses $app" >&2; exit 1; }
fi
/usr/bin/pkill -U "$(/usr/bin/id -u)" -x ArchiveDesktop >/dev/null 2>&1 || true
if [[ ! -e "$app" && -d "$legacy_app" && ! -L "$legacy_app" ]]; then
  found="$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$legacy_app/Contents/Info.plist" 2>/dev/null || true)"
  if [[ "$found" == "$bundle" ]]; then
    /bin/mv "$legacy_app" "$app"
    renamed=1
  fi
fi
# Preserve the directory identity used by Finder aliases.
if [[ -d "$app" ]]; then
  /bin/mv "$app/Contents" "$previous"
  /bin/mv "$install_stage/next.app/Contents" "$app/Contents"
else
  /bin/mv "$install_stage/next.app" "$app"
  fresh=1
fi
/usr/bin/touch "$app"
/usr/bin/codesign --verify --strict "$app"
installed=1
if [[ -x "$lsregister" ]]; then
  "$lsregister" -u "$root/.build/信息管家.app" >/dev/null 2>&1 || true
  "$lsregister" -f "$app"
fi
if dock_change="$(/usr/bin/xcrun swift "$root/script/migrate_dock.swift" "$legacy_app" "$app")"; then
  if [[ "$dock_change" == updated ]]; then
    /usr/bin/killall -u "$(/usr/bin/id -un)" Dock 2>/dev/null || true
  fi
else
  echo "Could not update the existing Dock pin." >&2
fi
case "$mode" in
  run) /usr/bin/open "$app" ;;
  --install-only) ;;
  --verify) /usr/bin/open "$app"; /bin/sleep 1; /usr/bin/pgrep -x ArchiveDesktop ;;
  --debug) /usr/bin/open "$app"; /usr/bin/xcrun lldb -n ArchiveDesktop ;;
  --logs) /usr/bin/open "$app"; /usr/bin/log stream --info --style compact --predicate 'process == "ArchiveDesktop"' ;;
  --telemetry) /usr/bin/open "$app"; /usr/bin/log stream --info --style compact --predicate 'subsystem == "local.knowledge.archive"' ;;
  *) echo "usage: $0 [run|--install-only|--verify|--debug|--logs|--telemetry]" >&2; exit 2 ;;
esac
printf '%s\n' "$app"
