#!/usr/bin/env bash
# Renders the SVG sources in assets/ to the PNG files in png/ with headless Chrome or Chromium.
# Usage: docs/brand/render.sh   (set CHROME to the browser binary if it is not found)
# The PNGs are committed so that nobody needs a browser to use them; run this after editing an SVG.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
chrome="${CHROME:-}"
if [ -z "$chrome" ]; then
  for c in "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" "/Applications/Chromium.app/Contents/MacOS/Chromium" google-chrome chromium chromium-browser; do
    if [ -x "$c" ] || command -v "$c" >/dev/null 2>&1; then chrome="$c"; break; fi
  done
fi
[ -n "$chrome" ] || { echo "No Chrome or Chromium found; set CHROME." >&2; exit 1; }
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
mkdir -p "$here/png"

# render <svg> <width> <height> <png> [background]: the SVG is shown as an image of exactly that size on a transparent page, or on an opaque one when a background (RRGGBBAA) is given.
render() {
  printf '<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent}img{display:block}</style><img src="file://%s/assets/%s" width="%s" height="%s">' "$here" "$1" "$2" "$3" > "$tmp/p.html"
  "$chrome" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 --default-background-color="${5:-00000000}" \
    --window-size="$2,$3" --screenshot="$here/png/$4" "file://$tmp/p.html" >/dev/null 2>&1
}

render og-image.svg 1200 630 og-image.png
render github-social.svg 1280 640 github-social.png
render x-banner.svg 1500 500 x-banner.png
render avatar.svg 400 400 avatar.png
render mark.svg 128 128 package-icon.png
render favicon.svg 16 16 favicon-16.png
render favicon.svg 32 32 favicon-32.png
render favicon.svg 64 64 favicon-64.png
# iOS fills transparency with black and applies its own corner mask, so this icon is an opaque square (the tile colour, zinc 900).
# Chrome's headless flag reads the colour as RRGGBBAA (checked: ff18181b renders red, 18181bff renders 24,24,27); the corners of the result are 24,24,27.
render favicon.svg 180 180 apple-touch-icon.png 18181bff
echo "Rendered to $here/png"
