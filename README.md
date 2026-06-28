# Bubloo Clock

Cat feeding countdown clock for **Bubloo**, plus a live bird-feeder camera. Runs on a wall-mounted Amazon Fire HD 10 tablet in landscape kiosk mode.

> See **[NOTES.md](NOTES.md)** for the full deployment / hardware / quirks reference. This README is the high-level overview.
>
> The 43 personal cat photos (`pics/`) and the alarm sound (`audio/alarm.mp3`) aren't included in this repo. Drop your own images into `pics/`, run `python update-photos.py`, and add an `audio/alarm.mp3` if you want a custom alarm.

## What it does

- Big digital clock with a 24-hour perimeter ring, marked feeding times around the edge.
- Live countdown to the next feeding. Plays an alarm (custom MP3 + Web Audio fallback) when it's time to eat.
- Cat photo slideshow (drop your photos in `pics/`).
- **Bird cam**: between feedings, the screen auto-flips to a live feed from a Reolink RLC-811WA pointed at the bird feeder. Closes ~30 minutes before the next feeding so the countdown is visible. Falls back silently to the clock if the bird cam can't be reached.

## How it's deployed

```
                    Home WiFi
   ┌─────────────────┬───────────────────────┬────────────────────┐
   │                 │                       │                    │
   ▼                 ▼                       ▼                    │
Reolink            Fire HD 10              PC                     │
RLC-811WA          (the kiosk)             (only on for           │
<camera LAN IP>    <tablet LAN IP>         bird-cam viewing)      │
                                           <PC LAN IP>            │
                                                                  │
   • RTSP +         • lWS static server     • python server.py:   │
     HTTP-FLV         on /sdcard/            - proxies camera     │
                      Bubloo-Clock           - ffmpeg HEVC→H.264  │
                                              transcode (NVENC)   │
```

(All three live on the same LAN. Plug in your own addresses — see **Configuration** below.)

Two HTTP servers, two roles:

- **lWS** (sideloaded F-Droid app) on the **tablet** serves the static Bubloo Clock files. Always on, runs offline. This is what makes the clock work standalone.
- **`server.py`** on the **PC** proxies and transcodes the camera. Only needed when you want the bird cam. If the PC is off, the clock still works — the bird cam just won't show.

## Project layout

```
Bubloo-Clock/
  index.html             — single-page app
  css/style.css          — all themes + animations
  js/
    app.js               — main controller, schedule loop, alarm logic
    storage.js           — localStorage settings + feeding log
    alarm.js             — Web Audio + custom MP3 alarm + audio keepalive
    clock.js             — digital + perimeter-ring clock rendering
    schedule.js          — feeding-time math and countdown
    slideshow.js         — photo slideshow
    birdcam.js           — bird-cam player (mpegts.js + auto-show logic)
    libs/mpegts.min.js   — vendored, plays HTTP-FLV in browser
  server.py              — PC dev server: serves files + camera proxy + transcode
  cam_config.json        — local camera credentials (gitignored)
  cam_config.example.json — template for new setups
  update-photos.py       — regenerates photos.json from pics/
  photos.json            — static photo list (regenerate with update-photos.py)
  pics/                  — your cat photos, max 1280px (not included in repo)
  audio/alarm.mp3        — custom alarm sound (not included in repo)
  fonts/                 — DM Serif Display + Nunito (no CDN)
  NOTES.md               — operations / quirks reference (read this for details)
```

## Configuration

Two spots to set for your own network. Both default to harmless placeholders, so the clock itself runs untouched — only the bird cam needs these.

- **Camera credentials** — copy `cam_config.example.json` to `cam_config.json` and fill in your camera's LAN IP, username, and password. `server.py` reads it; it's never shipped to the browser, and it's gitignored.

  ```json
  { "host": "192.168.1.x", "user": "your-camera-username", "password": "your-camera-password" }
  ```

- **PC proxy address** — in `js/birdcam.js`, set `PC_PROXY_HOST` (top of the file) to the LAN `ip:port` of the PC running `server.py`. The tablet's static server can't proxy the camera itself, so the browser calls back to this address for the stream.

## Local development

On the PC:

```bash
python server.py
```

Then open `http://localhost:8080` in any browser. Hot-edit any file under the project — refresh the page to see changes.

## Deploying to the tablet

```bash
# Assumes `adb` is on your PATH. If not, use the full path to your adb binary.
adb shell "am force-stop net.basov.lws.fdroid"
adb shell "rm -rf /sdcard/Bubloo-Clock"
MSYS_NO_PATHCONV=1 adb push /path/to/bubloo-clock /sdcard/Bubloo-Clock
adb shell "am start -n net.basov.lws.fdroid/net.basov.lws.StartActivity"
# Then tap "Start" in lWS on the tablet.
```

For a single-file edit, the `rm -rf` + full push isn't necessary — just push that one file. See `NOTES.md` for ADB gotchas (the `MSYS_NO_PATHCONV=1` prefix is one of them).

## Bird cam: how it works

| Browser side | PC side (`server.py`) | Camera |
|---|---|---|
| `birdcam.js` calls `mpegts.createPlayer({url: '/cam/flv?stream=sub'})` | `/cam/flv?stream=sub` — fetches Reolink HTTP-FLV (H.264 sub stream) and pipes it through unchanged | `http://CAM/flv?...&token=...` |
| `mpegts.createPlayer({url: '/cam/flv?stream=main&max_height=720'})` | `/cam/flv?stream=main` — pulls RTSP HEVC, transcodes to H.264 FLV via NVDEC + NVENC (full GPU pipeline) | `rtsp://CAM:554/h264Preview_01_main` |

The camera credentials live in `cam_config.json` (server-side only — never shipped to the browser). When the page is loaded from the tablet, `birdcam.js` calls back to the PC at the address you set in `PC_PROXY_HOST` (see **Configuration**). CORS is handled in `server.py`.

The auto-show logic (`App._checkBirdCamAuto`):
- Bird cam opens automatically when the next feed is **more than 30 minutes** away.
- Auto-closes inside the 30-minute pre-feed window so the countdown is visible.
- If the PC is unreachable (off, restart, etc.), the bird cam silently doesn't open — the clock just stays.
- If the stream dies mid-show, falls back to the clock with a 30-second cooldown before retrying.
- Manually closing the bird cam suppresses auto-reopen until the next feed cycle.

## Caveats

Read `NOTES.md` for the full list. The big ones:

- **Reolink RLC-811WA caps 4K HEVC at 5120 kbps.** That's a firmware limit on the WiFi version. The PoE version (RLC-811A) goes to 8192 kbps.
- **`mpegts.js` requires WebCodecs for HEVC**, which Chrome 95 (the tablet's browser) doesn't have — so HD goes through the PC's ffmpeg transcode rather than direct.
- **Chrome on Android revokes audio focus from pages that go idle for hours.** `Alarm._startKeepAlive()` runs a sub-audible 20 Hz / -80 dB Web Audio oscillator forever after first user gesture, which keeps the page's audio session active so the alarm actually plays when it fires.
- The tablet's lWS only binds to LAN (and now `127.0.0.1`); set up a static DHCP reservation for the camera and PC if your router doesn't keep IPs stable.
