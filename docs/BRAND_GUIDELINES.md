# DawnStride brand guidelines

The sunrise crest is DawnStride’s permanent official logo. It comes from the original `crest` symbol in the homepage. The [master SVG](../src/assets/icons/dawnstride-crest.svg) retains the original `0 0 48 40` viewBox and both original paths.

## Colors

| Color | Hex | Use |
| --- | --- | --- |
| Sunrise Gold | `#FFBD68` | Crest and social preview wordmark |
| Midnight Teal | `#08242A` | Solid backgrounds for the crest, app icons, favicon and splash |

## Artwork and placement

- Use the master SVG in the site header, splash, sign-in, verification, install screens and branded gift-card art. On light surfaces, use the gold crest on a Midnight Teal tile for contrast.
- Scale the crest uniformly at its original 48:40 viewBox ratio. Keep the original paths and their spacing. Derive platform exports directly from the master, adding only the required background and padding.
- Pair the crest with the `DawnStride` wordmark where space permits. Use empty alt text when the adjacent text names DawnStride. Give standalone logo links an accessible DawnStride label.
- Use runner, gift and trophy icons for walking activity and milestones. Use the crest wherever the image identifies DawnStride.

## Published assets

The production build publishes these files at the site root.

| Asset | Use |
| --- | --- |
| `dawnstride-crest.svg` | Master vector with a transparent background |
| `dawnstride-crest.png` | Transparent 480 × 400 export for raster use |
| `dawnstride-favicon.svg` | 64 × 64 viewBox with a rounded teal tile |
| `dawnstride-mark.png`, `dawnstride-app-512.png` | Opaque 192 × 192 and 512 × 512 PWA icons with the crest centered at 75% of canvas width |
| `dawnstride-maskable-512.png` | Opaque 512 × 512 Android adaptive icon with the crest centered at 60% of canvas width, inside the 40%-radius safe circle |
| `apple-touch-icon.png` | Opaque 180 × 180 Apple home-screen icon with the crest centered at 75% of canvas width |
| `dawnstride-social.png` | 1200 × 630 share preview with the crest and Manrope wordmark |
| `app.png` | Legacy URL for the 192 × 192 app icon |

Keep the manifest identity and scope at the site root and the start URL at `/dashboard` when updating exports. Keep maskable and standard icons as separate manifest entries. [Maskable icon safe area](https://web.dev/articles/maskable-icon) · [Apple web app icons](https://developer.apple.com/library/archive/documentation/AppleApplications/Reference/SafariWebContent/ConfiguringWebApplications/ConfiguringWebApplications.html).
