# Bubloo Clock — deployment & ops notes

The grubby details: hardware, ADB workflow, Fire OS 5 quirks, and the things that wasted hours so they don't waste yours. The README is the overview; this is the field manual.

Cat feeding countdown clock for a wall-mounted Amazon Fire tablet. Displays feeding schedule, countdown timer, Bubloo's photos, and fires an alarm when it's time to eat.

## Project overview

Offline single-page web app (HTML/CSS/JS) served by a lightweight HTTP server. No build step, no framework, no dependencies. All vanilla JS with Web Audio API for alarms.

**Cat's name:** Bubloo

## Target hardware

| Detail | Value |
|---|---|
| Device | Amazon Fire HD 10 5th gen (2015) |
| Model | KFFOWI |
| OS | Fire OS 5 / Android 5.1.1 (API 22) |
| Serial | (your device's own — `adb get-serialno`) |
| Display | 1280x800, locked landscape |
| RAM | 1 GB |
| Browser | Chrome 95.0.4638.74 (real Chrome, not Silk) |
| Local server | lWS 07.00.00 (F-Droid, `net.basov.lws.fdroid`) |
| Storage path | `/sdcard/Bubloo-Clock/` |

**Critical constraint:** 1 GB RAM. Photos MUST be resized to max 1280px (use `update-photos.py` or manually resize). Original camera photos (4000-8160px, 3-11 MB each) crash Chrome after 1-2 loads. Current photos are ~80-260 KB each.

## How the tablet serves Bubloo

1. **lWS** (lightweight Web Server) is installed on the tablet via sideloaded F-Droid APK
2. lWS document root is set to `/sdcard/Bubloo-Clock`
3. lWS serves on the tablet's LAN IP, port 8080 (e.g. `http://<tablet-lan-ip>:8080`)
4. Chrome on the tablet loads that URL
5. lWS must be started manually after boot (tap Start in the app) — there is no autostart configured

**lWS only binds to the LAN interface**, NOT localhost/127.0.0.1. This means:
- `http://<tablet-lan-ip>:8080` works
- `http://localhost:8080` does NOT work
- `http://127.0.0.1:8080` does NOT work
- The LAN IP may change if the router reassigns DHCP (not yet fixed with a static reservation)

## ADB setup

These notes assume `adb` is on your PATH. (I ran it from a Windows "Minimal ADB and Fastboot" install — if `adb` isn't on PATH, use the full path to your `adb.exe` / `adb` binary in place of `adb` below.)

**IMPORTANT — Git Bash path translation:** Git Bash on Windows converts Unix-style paths (like `/sdcard/`) to Windows paths. Always prefix ADB push/pull commands with `MSYS_NO_PATHCONV=1`:

```bash
# WRONG — Git Bash mangles /sdcard/ into C:/Program Files/Git/sdcard/
adb push file.txt /sdcard/Bubloo-Clock/

# CORRECT
MSYS_NO_PATHCONV=1 adb push file.txt /sdcard/Bubloo-Clock/
```

**ADB push gotcha:** When pushing a folder to an existing target, `adb push src/ /sdcard/dst/` creates `dst/src/` (nested). To overwrite cleanly:
```bash
adb shell "rm -rf /sdcard/Bubloo-Clock"
MSYS_NO_PATHCONV=1 adb push /path/to/bubloo-clock /sdcard/Bubloo-Clock
```

**ADB push while lWS is running:** lWS locks files it's serving. Force-stop it first:
```bash
adb shell "am force-stop net.basov.lws.fdroid"
# ... push files ...
adb shell "am start -n net.basov.lws.fdroid/net.basov.lws.StartActivity"
```
Note: force-stopping lWS means the user must tap "Start" in the app again to restart the server.

## Tablet settings applied via ADB

These were set and persist across reboot:
```
screen_off_timeout = 2147483647  (never dim/sleep)
accelerometer_rotation = 0       (auto-rotate off)
user_rotation = 1                (landscape)
screen_brightness = 255          (max)
screen_brightness_mode = 0       (manual, no auto-brightness)
```

To re-apply if needed:
```bash
adb shell "settings put system screen_off_timeout 2147483647"
adb shell "settings put system accelerometer_rotation 0"
adb shell "settings put system user_rotation 1"
adb shell "settings put system screen_brightness 255"
adb shell "settings put system screen_brightness_mode 0"
```

If rotation is upside-down landscape, change `user_rotation` to `3`.

## Fire OS 5 limitations (things that DO NOT WORK)

- **`pm uninstall --user 0` for system apps:** Fire OS 5 lies — returns "Success" but silently reverts. Amazon bloatware cannot be removed without root. The apps are dormant and invisible during normal kiosk use.
- **`pm disable-user`:** Permission denied for system packages.
- **`pm hide`:** Returns `new hidden state: false` — does not take effect without root.
- **`cmd` command:** Does not exist on Fire OS 5 (`/system/bin/sh: cmd: not found`).
- **`locksettings`:** Not available. Lockscreen must be disabled manually: Security Settings > Lock Screen Password > None.
- **Shell utilities:** `head`, `tail`, `wc`, `sort` are NOT available in the Fire OS shell. Pipe output to the PC side for processing instead.
- **PWA install in Chrome:** Does not work despite adding manifest.json, service worker, icons, and Chrome flag `#unsafely-treat-insecure-origin-as-secure`. Chrome 95 on Fire OS 5 refuses to offer "Install app" or "Add to Home screen" as a PWA. The sw.js and manifest.json are still in the project but are non-functional on this device.
- **Play Store app compatibility:** Most modern apps require API 24+. Fire HD 10 5th gen is API 22. Many apps show "won't work for your device" in Play Store.

## Project structure

```
Bubloo-Clock/
  index.html          — Main HTML (single page, all screens)
  manifest.json       — PWA manifest (non-functional on Fire tablet, kept for completeness)
  sw.js               — Service worker (same — non-functional, kept for completeness)
  photos.json         — Static list of photo paths, generated by update-photos.py
  server.py           — Dev server for PC (python server.py, serves on port 8080)
  update-photos.py    — Regenerates photos.json from pics/ directory
  setup.sh            — Legacy Pi setup script (not used for Fire tablet)
  css/
    style.css         — All styles, light/dark themes, responsive layout
  js/
    storage.js        — LocalStorage wrapper, settings, feeding log
    alarm.js          — Alarm system (custom audio + Web Audio fallback, 30s auto-stop)
    clock.js          — Digital clock + 24-hour perimeter ring with feed markers
    schedule.js       — Feeding schedule logic, countdown calculation
    slideshow.js      — Cat photo slideshow
    app.js            — Main controller, screen management, event binding
  fonts/
    fonts.css         — @font-face declarations
    *.woff2           — DM Serif Display + Nunito (bundled, no CDN)
  pics/               — your cat photos, resized to max 1280px, EXIF-transposed (not included in repo)
  audio/
    alarm.mp3         — custom alarm sound, looped (~690 KB; not included in repo)
  icons/
    bubloo-192.png    — PWA icon 192x192 (generated from bubloo-face.jpg)
    bubloo-512.png    — PWA icon 512x512
```

## Key code patterns

### Photo management

Photos are NOT served via a dynamic API. The old `server.py` had `/api/photos` and `/photos/<name>` endpoints — these were replaced with a static `photos.json` file and direct `pics/<filename>` paths.

**To add/remove photos:**
1. Add/remove files in `pics/`
2. Run `python update-photos.py` to regenerate `photos.json`
3. Push to tablet (see deployment section below)

**Photo processing requirements:**
- Max 1280px on longest side (tablet is 1280x800, larger photos waste RAM and crash Chrome)
- MUST apply EXIF transpose before saving (use `ImageOps.exif_transpose()` from Pillow) — otherwise photos from phones display sideways
- JPEG quality 82 is a good balance (~100-250 KB per photo)

Example resize script:
```python
from PIL import Image, ImageOps
img = Image.open('source.jpg')
img = ImageOps.exif_transpose(img)
img.thumbnail((1280, 1280), Image.LANCZOS)
img.save('output.jpg', 'JPEG', quality=82, optimize=True)
```

### Alarm system

- Looks for `audio/alarm.mp3` (or `.wav`) — plays that if found (looping)
- Falls back to Web Audio API synthesized chime (C major arpeggio) if no audio file
- Auto-stops after 30 seconds
- Chrome on Android requires a prior user interaction before audio can play — if the tablet has been untouched for hours, the first alarm may be silent until tapped

### Clock ring

The 24-hour perimeter ring uses an SVG path around the clock card. Labels at 12AM, 6AM, 12PM, 6PM. Hour ticks every hour, major ticks at label positions. Feed times are shown as colored arc segments on the outer ring (past = dimmed, next = highlighted, upcoming = standard).

### Themes

Light and dark themes via `.theme-light` / `.theme-dark` CSS classes on `<body>`. Auto-night mode switches between them on a schedule (configurable start/end times in settings). Design should be warm, playful, and cat-themed — NOT dark/developer aesthetic.

## Deploying updates to the tablet

Standard workflow when you've edited files on the PC:

```bash
# 1. Verify tablet is connected
adb devices

# 2. Stop the web server (prevents file lock errors)
adb shell "am force-stop net.basov.lws.fdroid"

# 3. Remove old files and push fresh copy
adb shell "rm -rf /sdcard/Bubloo-Clock"
MSYS_NO_PATHCONV=1 adb push /path/to/bubloo-clock /sdcard/Bubloo-Clock

# 4. Restart the web server app
adb shell "am start -n net.basov.lws.fdroid/net.basov.lws.StartActivity"
# Then tap "Start" in lWS on the tablet

# 5. Clear Chrome cache on the tablet, then reload the page
```

For pushing a single file (faster):
```bash
MSYS_NO_PATHCONV=1 adb push /path/to/bubloo-clock/css/style.css /sdcard/Bubloo-Clock/css/style.css
```

## Installed apps on tablet

| App | Package | Source | Notes |
|---|---|---|---|
| Chrome | `com.android.chrome` | Play Store | v95, main browser for Bubloo |
| lWS | `net.basov.lws.fdroid` | Sideloaded APK from F-Droid | Static HTTP server |
| Kiosk Browser | `com.procoit.kioskbrowser` | Play Store | Installed but unused, can be removed |
| Amazon Appstore | `com.amazon.venezia` | System | Cannot be removed |
| (Amazon bloatware) | various `com.amazon.*` | System | Cannot be removed without root, dormant |

## Known issues / not yet done

- **No boot autostart:** lWS and Chrome/Bubloo must be opened manually after every reboot. An autostart solution was not implemented.
- **DHCP IP may change:** The tablet's LAN IP is assigned by DHCP. If the router gives it a new IP, the bookmarked URL in Chrome breaks. Fix: set a static DHCP reservation on the router.
- **Chrome URL bar visible:** PWA install failed, so Bubloo runs in a regular Chrome tab with the URL bar visible at the top. This costs ~50px of screen space.
- **Lockscreen:** Must be disabled manually in Security Settings (not automatable via ADB on Fire OS 5).
- **No Kiosk Browser setup:** User opted not to use Kiosk Browser (which would have provided fullscreen + autostart). It's still installed if the user changes their mind.
