#!/usr/bin/env bash
set -euo pipefail

# Builds the native Blood reviewer and its macOS host.
# The app goes into ~/Library/Application Support/PickDesign/ by default, outside the skill
# folder. Published versions use install.mjs to install the prebuilt app.
# Override with: PICK_DESIGN_APP_DIR=/some/dir bash build.sh

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BUILD_DIR="${PICK_DESIGN_APP_DIR:-$HOME/Library/Application Support/PickDesign}"
mkdir -p "$BUILD_DIR"
tmp="$(mktemp -d "$BUILD_DIR/.build.XXXXXXXX")"
trap 'rm -rf "$tmp"' EXIT
source "$SCRIPT_DIR/compiler.sh"
APP_DIR="$tmp/Pick Design.app"
CONTENTS_DIR="$APP_DIR/Contents"
MACOS_DIR="$CONTENTS_DIR/MacOS"
RESOURCES_DIR="$CONTENTS_DIR/Resources"
ICONSET_DIR="$tmp/AppIcon.iconset"


mkdir -p "$MACOS_DIR" "$RESOURCES_DIR"

echo "Generating app icon..."
swift "$SCRIPT_DIR/make-icon.swift" "$ICONSET_DIR"
iconutil -c icns "$ICONSET_DIR" -o "$RESOURCES_DIR/AppIcon.icns"


echo "Writing Info.plist..."
cat > "$CONTENTS_DIR/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>en</string>
  <key>CFBundleDisplayName</key>
  <string>Pick Design</string>
  <key>CFBundleExecutable</key>
  <string>PickDesign</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>CFBundleIdentifier</key>
  <string>com.rafpot.pick-design</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>Pick Design</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>2.1.0</string>
  <key>CFBundleVersion</key>
  <string>5</string>
  <key>LSMinimumSystemVersion</key>
  <string>15.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
  <key>NSAppTransportSecurity</key>
  <dict>
    <key>NSAllowsLocalNetworking</key>
    <true/>
  </dict>
</dict>
</plist>
PLIST

echo "Building the Blood engine..."
(cd "$SCRIPT_DIR/engine" && "$compiler" build review --release --emit staticlib \
    --emit-header "$tmp/Review.h" -o "$tmp/libReview.a")
echo "Compiling the Mac interface..."
swiftc -O -target arm64-apple-macos15.0 -import-objc-header "$tmp/Review.h" \
  "$SCRIPT_DIR"/{main,Engine,Studio,Media,Canvas,Workspace,Feedback,Commands}.swift \
  "$tmp/libReview.a" -o "$MACOS_DIR/PickDesign"
if [[ "${PICK_DESIGN_PACKAGE:-}" == 1 ]]; then
  licenses="$RESOURCES_DIR/Licenses"
  mkdir -p "$licenses/Blood"
  cp "$SCRIPT_DIR/../../../LICENSE" "$licenses/"
  cp "$(dirname "$compiler")"/{LICENSE,THIRD-PARTY-NOTICES.md,UNICODE-LICENSE.txt} "$licenses/Blood/"
fi
codesign --force --deep -s - "$APP_DIR"
codesign --verify --strict "$APP_DIR"

# Keep the installed binary intact during compilation, including failed builds.
destination="$BUILD_DIR/Pick Design.app"
if [[ -d "$destination" ]]; then
  swift -e 'import Foundation
    let urls = CommandLine.arguments.suffix(2).map { URL(fileURLWithPath: $0) }
    _ = try FileManager.default.replaceItemAt(urls[0], withItemAt:urls[1],options:.usingNewMetadataOnly)' "$destination" "$APP_DIR"
else
  mv "$APP_DIR" "$destination"
fi
echo "Built: $destination"
