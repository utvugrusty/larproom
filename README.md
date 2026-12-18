# Larproom

Film simulation for RAW photos, built on [M-Film](https://github.com/HNGSeries/mfilm-canon-film-simulation)'s 68 film stocks.

A RAW photo editor in the Lightroom mould, with real film emulation built in. The film looks aren't LUTs laid on top:
each stock develops the photo through its own colour response, grain, halation and bloom, and you can push or pull it.

- **Library**: albums, import from a memory card or a folder (always copied into the album), star ratings, pick and
  reject flags, colour labels, keywords, filters and sorting, virtual copies, and the camera's shooting details.
- **Develop**: white balance (with a picker), exposure, contrast, highlights, shadows, whites, blacks, texture,
  clarity, dehaze, vibrance and saturation; the **Film** panel (68 stocks, strength, push/pull, grain amount and size,
  halation, bloom); point tone curve with red, green and blue curves; colour mixer; colour grading wheels;
  sharpening and noise reduction; lens distortion and vignetting; perspective transform; post-crop vignette.
- **Tools**: crop and straighten, spot removal (heal or clone), masks (linear gradient, radial gradient, brush) with
  their own sliders, before/after and side by side, clipping warnings, histogram, zoom to 100% and beyond.
- **Workflow**: history and undo, snapshots, presets (yours and built in), copy/paste and sync settings across photos,
  export to JPEG, PNG or TIFF (8 or 16 bit) at full size or resized, with naming options and export presets.

Edits never change the RAW files. The picture is drawn on the graphics card, so sliders move in real time.

## Download

Get the newest files from the [latest release](https://github.com/utvugrusty/larproom/releases/latest).
Pick the one for your computer. Put it anywhere you like: a folder, or a USB stick or SSD. The app keeps its
library (`Rolls`) and `data` folders right next to itself, so the whole folder moves with you.

None of the apps are signed with a paid developer account, so each system asks once before it will open one.

### Mac

1. Download `Larproom-…-mac.zip` and unzip it.
2. Put **Larproom.app** where you want it to live.
3. The first time, **right-click the app → Open → Open**.

### Windows

1. Download `Larproom-…-windows-portable.exe`. It's one file and needs no installer.
2. Double-click it. If Windows says it protected your PC, click **More info → Run anyway**.

### Linux and Steam Deck

1. Download `Larproom-…-linux.AppImage`.
2. Make it runnable: right-click → **Properties → Permissions → Allow executing**, or run `chmod +x` on it in a terminal.
3. Double-click it to start.


### Your own folder on a USB stick

When you update from a Mac, Windows or Linux copy of Larproom, the app also downloads the other two apps into the same folder
(`Larproom (Windows).exe` and `Larproom (Linux).AppImage`). Put that folder on a USB stick and you have all three.

## Photos

Most RAW formats are supported, including Nikon NEF, Sony ARW, Canon CR2 and CR3, Fujifilm RAF, Olympus ORF,
Panasonic RW2 and Adobe DNG (iPhone ProRAW too). JPEG, PNG and WebP work as well: with no edits they look exactly as
they went in. When a camera shoots RAW + JPEG, only the RAW is imported.

A RAW photo gets an automatic starting point the first time it opens (exposure, contrast, whites and blacks), like
Lightroom's auto tone; turn it off in Settings. A DNG's own baseline exposure and tone curve are used, as Lightroom does,
so iPhone ProRAW opens looking like it does on the phone (and isn't auto toned).

## Updates

Settings (the gear in the top bar) → **Check for updates** finds the newest release, downloads it, and swaps it in when the app restarts.
Your `Rolls` and `data` folders aren't touched. The app also looks once a day when it opens.

To publish a release: raise `version` in `package.json` and push a commit with `[release]` in its
message. The build puts the app on a GitHub Release named after that version.

### Stable and Beta

Two branches, two channels:

- **`main`** is the stable app. A `[release]` push here publishes a normal release (`1.1.0`) and it's what
  everyone gets by default.
- **`beta`** is for new features. A `[release]` push here publishes a *pre-release* whose version has a
  suffix (`1.2.0-beta.1`, then `-beta.2`, and so on). The build refuses a beta version without the suffix.

In the app, Settings → **Updates** switches between Stable and Beta. Beta sees both kinds and takes
whichever is newest. Stable only sees full releases, so betas never reach it. When a beta is ready, merge
`beta` into `main`, set the version to the plain number (`1.2.0`) and release from `main`; Beta users move
over to it automatically because `1.2.0` is newer than `1.2.0-beta.3`.

## Keys

| | |
|---|---|
| Library / Develop | G / D |
| Previous / next photo | ← → |
| Stars, flags, labels | 0–5, P / X / U, 6–9 |
| Crop, spot removal, white balance picker | R, Q, W |
| Linear, radial, brush mask | M, Shift+M, K (O shows the mask) |
| Before / after, side by side, clipping | \\, Y, J |
| Zoom to 100% | Z or Space |
| Undo / redo | ⌘Z / ⇧⌘Z (Ctrl on Windows and Linux) |
| Copy / paste settings | ⇧⌘C / ⇧⌘V |
| Virtual copy, export, import | ⌘', ⇧⌘E, ⇧⌘I |
| Hide the side panels | Tab |

## Building the stocks

`app/films` is made from an M-Film checkout with `scripts/export_stocks.py` (see the script's notes).

## Licence

GPL-2.0. See [CREDITS.md](CREDITS.md) for everything this is built on.
