#!/usr/bin/env bash
# Build piano.nueava.com into deploy/piano-site/dist (git-ignored): only the app's public files — the
# same list tools/stage.sh publishes to GitHub Pages. No course material (videos, song packs, book pages)
# ever goes here: her class songs are added on the device (Add a song) or tested via tools/test-pack.py.
#   deploy/piano-site/build.sh && npx wrangler deploy --config deploy/piano-site/wrangler.toml
set -euo pipefail
cd "$(dirname "$0")/../.."
OUT=deploy/piano-site/dist
rm -rf "$OUT" && mkdir -p "$OUT/assets"
cp index.html manifest.json sw.js icon-192.png icon-512.png \
   addsong.js echo.js hear.js midi.js music-core.js notes.js piano.js pixel-avatar.js progress.js \
   songfile.js songs.js sound.js studio.js today.js "$OUT"/
cp assets/bunny.png assets/pixelify.woff2 assets/pixelify-OFL.txt assets/sunset.webp \
   assets/sunset-stage-banner.webp assets/sunset-stage-phone.webp assets/sunset-stage-footer.webp \
   assets/sunset-stage-desktop-footer.webp assets/cyber-stage.webp "$OUT/assets/"
# a family app: reachable by link, kept out of search results
cat > "$OUT/_headers" <<'H'
/*
  X-Robots-Tag: noindex, nofollow
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(), microphone=(self), geolocation=(), midi=(self)
H
du -sh "$OUT"; find "$OUT" -type f | wc -l
