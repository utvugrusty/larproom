# Larproom

Film simulation for RAW photos, built on [M-Film](https://github.com/HNGSeries/mfilm-canon-film-simulation)'s 68 film stocks.

Start a roll, bring in photos from a camera card (by the day), a folder or a few files, then pick a side. A roll stays on the side you pick.

- **Edit**: a photo editor built around film. Pick a stock from the shelf and adjust with sliders: exposure, contrast, highlights, shadows, whites, blacks, temperature, tint, saturation, grain, halation and push/pull. Export one photo or the whole roll.
- **Darkroom**: the roll is one strip of film, start to finish. Pick a stock and push or pull without seeing a frame, develop it, then jog along the strip to keep or cut, and export a contact sheet (every frame or only keepers) and frames (keepers, cut frames or everything).

Works with a controller (Steam Deck), touch, or keyboard and mouse.

## Download

Get the newest files from the [latest release](https://github.com/utvugrusty/larproom/releases/latest).
Pick the one for your computer. Put it anywhere you like: a folder, or a USB stick or SSD. The app keeps its
`Rolls` and `data` folders right next to itself, so the whole folder moves with you.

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

**On a Steam Deck**, do this in Desktop Mode, then to play with the controller in Game Mode:
open **Steam** in Desktop Mode → **Games → Add a Non-Steam Game to My Library** → **Browse**, pick the AppImage, and add it.
After that it shows up in your Game Mode library like any game.

### Your own folder on a USB stick

When you update from a Mac, Windows or Linux copy of Larproom, the app also downloads the other two apps into the same folder
(`Larproom (Windows).exe` and `Larproom (Linux).AppImage`). Put that folder on a USB stick and you have all three.

## Steam Deck and controller support

Larproom is built to be used with a controller as well as a mouse, touch or keyboard.
Every screen can be driven with the sticks, D-pad and buttons, the on-screen hints change to show what each button does,
and the bottom of the screen always shows what's available. Controllers work the same on Mac, Windows and Linux,
not only on a Steam Deck. See **Controls** below.

The Steam Deck layout is built from the controller side, but it hasn't had much time on real Steam Deck hardware yet.
If a button doesn't respond in Game Mode, check that Steam's controller layout for the app is set to a regular **Gamepad**.

Photos can come from a card reader, a folder, or individual files. Most RAW formats are supported, including Nikon NEF, Sony ARW,
Canon CR2 and CR3, Fujifilm RAF, Olympus ORF, Panasonic RW2 and Adobe DNG.

## Updates

Home → **Updates** finds the newest release, downloads it, and swaps it in when the app restarts.
Your `Rolls` and `data` folders aren't touched. The app also looks once a day when it opens.

To publish a release: raise `version` in `package.json` and push a commit with `[release]` in its
message. The build puts the app on a GitHub Release named after that version.

### Stable and Beta

Two branches, two channels:

- **`main`** is the stable app. A `[release]` push here publishes a normal release (`1.1.0`) and it's what
  everyone gets by default.
- **`beta`** is for new features. A `[release]` push here publishes a *pre-release* whose version has a
  suffix (`1.2.0-beta.1`, then `-beta.2`, and so on). The build refuses a beta version without the suffix.

In the app, Settings → **Update channel** switches between Stable and Beta. Beta sees both kinds and takes
whichever is newest. Stable only sees full releases, so betas never reach it. When a beta is ready, merge
`beta` into `main`, set the version to the plain number (`1.2.0`) and release from `main`; Beta users move
over to it automatically because `1.2.0` is newer than `1.2.0-beta.3`.

## Controls

| | Controller | Keyboard |
|---|---|---|
| Choose / back | A / B | Enter / Esc |
| Frame | D-pad ← → | ← → |
| Setting | D-pad ↑ ↓ | ↑ ↓ |
| Adjust | LT / RT (press harder to go faster) | Z / C |
| Film stock | LB / RB | Q / E |
| Context wheel | Hold Y, aim, let go | Tab |
| See the original | Hold X | Hold Space |
| Zoom | R3 | F |
| Roll / menu | View / ☰ | G / M |

## Building the stocks

`app/films` is made from an M-Film checkout with `scripts/export_stocks.py` (see the script's notes).

## Licence

GPL-2.0. See [CREDITS.md](CREDITS.md) for everything this is built on.
