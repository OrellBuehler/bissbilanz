# Bissbilanz logo: master files

Mark "Bissgleich": an equals sign (Bilanz) whose upper bar has a bite out of its top edge (Biss).

Every app icon and logo in the repo is generated from the files in this folder. Change a master here, then run
`bun scripts/generate-icons.mjs` to rewrite all platform files; never edit the generated PNGs by hand.

## Geometry

Mark box 100 x 76 units. Two bars 100 x 30, gap 16. The bite is a circle of radius 21 centred at (71, -5),
so it enters through the top edge, goes 16 units deep and leaves an 8.6 unit tip at the right end.
`mark-small.svg` is the small-size cut (bite centred at (68, -6), tip 11.9 units); use it below 24 px mark width.

## Files

| File                                       | Use                                                                                                                                          |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `mark.svg`                                 | Bare mark, `currentColor`, viewBox 100 x 76. In-app use, watch complications, splash.                                                        |
| `mark-small.svg`                           | Small-size cut of the mark, `currentColor`. Below 24 px wide.                                                                                |
| `icon-light.svg` / `icon-light-1024.png`   | iOS AppIcon default ("Any") slot, watchOS icon, web `icon-192`/`icon-512`/`apple-touch-icon` source. Full-bleed square, no alpha in the PNG. |
| `icon-dark.svg` / `icon-dark-1024.png`     | iOS AppIcon "Dark" slot. Opaque (ground #0C0E11) rather than transparent, so the ground is ours and not the system gradient.                 |
| `icon-tinted.svg` / `icon-tinted-1024.png` | iOS AppIcon "Tinted" slot: white mark on pure black, greyscale.                                                                              |
| `adaptive-foreground.svg`                  | Android and Wear OS adaptive icon foreground, 108 x 108 dp, transparent, mark 50 x 38 dp centred (inside the 66 dp safe circle).             |
| `adaptive-monochrome.svg`                  | Android themed-icon layer (`<monochrome>`), same geometry, solid black; only its alpha is used.                                              |
| Android background                         | Plain colour `#FFFFFF` (use `#0C0E11` with a `#F2F4F6` foreground if a dark launcher icon is ever wanted).                                   |
| `favicon.svg`                              | Web favicon, 64 x 64 viewBox, transparent, small-size cut; ink switches to #F2F4F6 under `prefers-color-scheme: dark`.                       |
| `maskable.svg` / `maskable-512.png`        | PWA maskable icon, white ground, mark 300 px wide in 512 (inside the 80 % safe circle).                                                      |
| `wordmark-horizontal.svg`                  | Mark + "Bissbilanz", `currentColor`, viewBox 871.222 x 130.                                                                                  |
| `wordmark-stacked.svg`                     | Mark above "Bissbilanz", `currentColor`, viewBox 638.169 x 308.4.                                                                            |
| `build.py`                                 | Generates the files above.                                                                                                                   |

All SVGs are filled paths only: no text, strokes, filters, masks or images. Each file is one colour plus ground.

## Where the generated files go

`scripts/generate-icons.mjs` (sharp) writes:

| Target                                                                     | Source                                                                                    |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| iOS `Assets.xcassets/AppIcon.appiconset` (all sizes, Any / Dark / Tinted)  | `icon-light.svg`, `icon-dark.svg`, `icon-tinted.svg`                                      |
| iOS `Assets.xcassets/AppLogo.imageset` (sign-in logo, light / dark)        | `mark.svg` with its clear space on a transparent square, ink `#0E1116` / `#F2F4F6`        |
| watchOS `AppIcon.appiconset`                                               | `icon-light.svg`                                                                          |
| Android + Wear OS `drawable/ic_launcher_foreground.xml`, `_monochrome.xml` | `adaptive-foreground.svg`, `adaptive-monochrome.svg` (path copied into a vector drawable) |
| Android + Wear OS `mipmap-*/ic_launcher*.png` (pre-API 26 fallback)        | adaptive layers cut to a rounded square / circle                                          |
| `static/favicon.svg`, `static/favicon.ico`                                 | `favicon.svg`                                                                             |
| `static/icon.svg` (web sidebar and mobile header logo)                     | `mark.svg`, fixed ink `#0E1116`: the web UI is light only, so it must not follow OS dark  |
| `static/icon-192.png`, `icon-512.png`, `apple-touch-icon*.png`             | `icon-light.svg`                                                                          |
| `static/icon-maskable-512.png`                                             | `maskable.svg`                                                                            |
| `static/badge-96.png` (web push badge, alpha only)                         | `mark.svg`                                                                                |

## Regenerating the masters

```bash
python3 brand/build.py                    # icons, marks, favicon, maskable (needs inkscape + Pillow)
python3 brand/build.py 'Geist[wght].ttf'  # also the two wordmarks (needs fontTools)
```

The wordmarks are outlined from Geist, the variable font (`Geist[wght].ttf`, OFL licence) from
https://github.com/vercel/geist-font. Without the font argument the committed wordmark SVGs are left as they are.

## Colours

| Role         | Light                       | Dark      |
| ------------ | --------------------------- | --------- |
| Ground       | `#FFFFFF`                   | `#0C0E11` |
| Mark / ink   | `#0E1116`                   | `#F2F4F6` |
| Tinted (iOS) | mark `#FFFFFF` on `#000000` |           |

The mark is never set in the accent blue or a macro colour.

## Wordmark

"Bissbilanz" outlined from Geist (variable font instanced at wght 600, OFL licence), font kerning applied,
tracking -0.035 em. Cap height is 100 units in both lockups. Horizontal: mark is 1.3 x cap height, centred on
the cap height, gap 62 units. Stacked: mark 190 units wide, gap 64 units, centred.

## Clear space and minimum size

- Clear space: one bar height (30 % of the mark's width) on all sides of the mark or lockup.
- Mark: at least 12 px wide on screen; below 24 px wide use `mark-small.svg`.
- Horizontal lockup: at least 96 px wide. Stacked lockup: at least 72 px wide.
- Do not round the bar corners, rotate, outline or recolour the bite.

## Notes

- iOS and Android mask the icons themselves; the icon files have square corners on purpose.
- The icon mark is 560 px wide in the 1024 square (54.7 %), which also clears a circular watch mask.
- No separate watch drawing: the standard mark holds at small round sizes (checked at 16 px).
- Light and dark marks share one geometry; the reversed version was not thinned.
