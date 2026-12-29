#!/usr/bin/env bash
# Cloudflare runs npx wrangler deploy separately after this succeeds.
set -euo pipefail
cd "$(dirname "$0")"

# Source paths are grouped by responsibility. Public URLs use their basenames.
sources=(
  src/pages/index.html
  src/pages/app.html
  src/pages/dashboard.html
  src/pages/privacy.html
  src/pages/terms.html
  src/js/core/app.js
  src/js/core/state.js
  src/js/features/check-in.js
  src/js/features/challenge.js
  src/js/features/google-health.js
  src/js/features/member.js
  src/js/features/profile.js
  src/js/features/privacy.js
  src/js/ui/motion.js
  src/js/ui/site.js
  src/js/ui/install.js
  src/js/ui/morning.js
  src/css/dashboard.css
  src/css/styles.css
  src/css/legal.css
  src/css/morning.css
  src/manifest.webmanifest
  src/assets/icons/dawnstride-crest.svg
  src/assets/icons/dawnstride-crest.png
  src/assets/icons/dawnstride-favicon.svg
  src/assets/icons/dawnstride-app-512.png
  src/assets/icons/dawnstride-mark.png
  src/assets/icons/dawnstride-maskable-512.png
  src/assets/icons/apple-touch-icon.png
  src/assets/icons/dawnstride-social.png
  src/assets/images/valley.png
  src/assets/homepage/app.png
  src/assets/homepage/day.webp
  src/assets/homepage/door.webp
  src/assets/homepage/dusk.webp
  src/assets/homepage/mobile-night.webp
  src/assets/homepage/mobile.webp
  src/assets/homepage/morning.webp
  src/assets/homepage/night.webp
  src/assets/homepage/shoe.webp
  src/assets/homepage/spot-0.webp
  src/assets/homepage/spot-1.webp
  src/assets/homepage/spot-2.webp
  src/assets/homepage/phone.svg
  src/assets/homepage/gsap.min.js
  src/assets/homepage/lucide-LICENSE.txt
  src/assets/homepage/manrope-LICENSE.txt
  src/assets/homepage/manrope.woff2
  src/assets/homepage/newsreader-LICENSE.txt
  src/assets/homepage/newsreader.woff2
)

fail() {
  printf 'DawnStride build failed: %s\n' "$1" >&2
  exit 1
}

[[ -f wrangler.jsonc && ! -L wrangler.jsonc ]] || fail "Missing or invalid Wrangler configuration."
names=()
for source in "${sources[@]}"; do
  [[ -f "$source" && -s "$source" && ! -L "$source" ]] ||
    fail "Missing, empty or invalid website file: $source"
  parent="${source%/*}"
  while [[ "$parent" != "." ]]; do
    [[ ! -L "$parent" ]] || fail "Linked asset directory: $parent"
    if [[ "$parent" != */* ]]; then break; fi
    parent="${parent%/*}"
  done
  name="${source##*/}"
  for existing in "${names[@]-}"; do
    [[ "$name" != "$existing" ]] || fail "Duplicate public filename: $name"
  done
  names+=("$name")
done

# Fail closed for unexpected outputs and preserve local files for review.
[[ ! -L public ]] || fail "public is a symbolic link."
mkdir -p public
shopt -s nullglob dotglob
for path in public/*; do
  allowed=false
  for name in "${names[@]}"; do
    if [[ "$path" == "public/$name" && -f "$path" && ! -L "$path" ]]; then
      allowed=true
      break
    fi
  done
  [[ "$allowed" == true ]] || fail "Unexpected output: $path. Use a clean checkout."
done

cp "${sources[@]}" public/
printf 'DawnStride build complete: %d files in public/\n' "${#sources[@]}"
