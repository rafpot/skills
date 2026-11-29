#!/usr/bin/env bash
set -euo pipefail

# Builds the optional macOS window for pick-design (needs Xcode command line tools / Swift).
# The app goes into ~/Library/Application Support/PickDesign/ by default, outside the skill
# folder, so updating the skill doesn't delete it. review.mjs looks there first.
# Override with: PICK_DESIGN_APP_DIR=/some/dir bash build.sh

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BUILD_DIR="${PICK_DESIGN_APP_DIR:-$HOME/Library/Application Support/PickDesign}"
APP_DIR="$BUILD_DIR/Pick Design.app"
CONTENTS_DIR="$APP_DIR/Contents"
MACOS_DIR="$CONTENTS_DIR/MacOS"
RESOURCES_DIR="$CONTENTS_DIR/Resources"
ICONSET_DIR="$(mktemp -d)/AppIcon.iconset"

rm -rf "$APP_DIR" "$ICONSET_DIR"
mkdir -p "$MACOS_DIR" "$RESOURCES_DIR"

echo "Generating app icon..."
swift "$SCRIPT_DIR/make-icon.swift" "$ICONSET_DIR"
iconutil -c icns "$ICONSET_DIR" -o "$RESOURCES_DIR/AppIcon.icns"
rm -rf "$ICONSET_DIR"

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
  <string>1.0</string>
  <key>CFBundleVersion</key>
  <string>1</string>
  <key>LSMinimumSystemVersion</key>
  <string>13.0</string>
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

echo "Compiling PickDesign..."
swiftc \
  -O \
  -framework AppKit \
  -framework WebKit \
  "$SCRIPT_DIR/main.swift" \
  -o "$MACOS_DIR/PickDesign"

echo "Signing ad hoc..."
codesign --force --deep -s - "$APP_DIR"
codesign --verify --strict "$APP_DIR"

echo "Built: $APP_DIR"
