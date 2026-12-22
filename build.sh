#!/usr/bin/env bash
# DawnStride static build. Run with bash build.sh from a clean checkout.
# Cloudflare runs npx wrangler deploy separately after this succeeds.
set -euo pipefail
cd "$(dirname "$0")"

# Only list files intended for public download. Add new root-level assets here.
files=(
  index.html
  dashboard.html
  app.js
  check-in.js
  challenge.js
  google-health.js
  profile.js
  member.js
  motion.js
  site.js
  state.js
  dashboard.css
  styles.css
  manifest.webmanifest
  dawnstride-app-512.png
  dawnstride-mark.png
  valley.png
)

fail() {
  printf 'DawnStride build failed: %s\n' "$1" >&2
  exit 1
}

for file in "${files[@]}"; do
  [[ "$file" != */* && -f "$file" && -s "$file" && ! -L "$file" ]] ||
    fail "Missing, empty, linked or invalid website file: $file"
done

# Keep the same Worker, asset directory and compatibility date as before.
config='{"name":"dawnstride","compatibility_date":"2026-12-01","assets":{"directory":"./public"}}'
[[ ! -L wrangler.jsonc ]] || fail "wrangler.jsonc is a symbolic link."
if [[ -e wrangler.jsonc ]]; then
  [[ -f wrangler.jsonc && "$(cat wrangler.jsonc)" == "$config" ]] ||
    fail "A different wrangler.jsonc exists. Review it before deploying."
else
  printf '%s\n' "$config" > wrangler.jsonc
fi

# Never publish stale files or follow links from a previous local build.
[[ ! -L public ]] || fail "public is a symbolic link."
mkdir -p public
shopt -s nullglob dotglob
for path in public/*; do
  allowed=false
  for file in "${files[@]}"; do
    if [[ "$path" == "public/$file" && -f "$path" && ! -L "$path" ]]; then
      allowed=true
      break
    fi
  done
  [[ "$allowed" == true ]] || fail "Unexpected output: $path. Use a clean checkout."
done

cp "${files[@]}" public/
printf 'DawnStride build complete: %d files in public/\n' "${#files[@]}"
