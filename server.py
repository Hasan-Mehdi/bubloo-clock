#!/usr/bin/env python3
"""
Bubloo Clock — Local HTTP server

Serves the web app as static files. Photo list comes from photos.json
(regenerate it with update-photos.py whenever you add or remove photos).

Also proxies the bird-feeder camera at /cam/flv so the browser can play
its HTTP-FLV stream without CORS / credential issues. Camera config
lives in cam_config.json (see cam_config.example.json).
"""

import http.server
import os
import json
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request

PORT = 8080
APP_DIR = os.path.dirname(os.path.abspath(__file__))
CAM_CONFIG_PATH = os.path.join(APP_DIR, "cam_config.json")


def load_cam_config():
    if not os.path.exists(CAM_CONFIG_PATH):
        return None
    try:
        with open(CAM_CONFIG_PATH, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception as e:
        print(f"  ! Failed to load cam_config.json: {e}")
        return None


CAM = load_cam_config()
FFMPEG = shutil.which("ffmpeg")
_token = {"value": None, "expires": 0.0}
_token_lock = threading.Lock()


def get_camera_token():
    """Login to camera, return a session token. Cached until shortly before expiry."""
    with _token_lock:
        now = time.time()
        if _token["value"] and now < _token["expires"]:
            return _token["value"]

        body = json.dumps([{
            "cmd": "Login",
            "param": {"User": {
                "Version": "0",
                "userName": CAM["user"],
                "password": CAM["password"],
            }},
        }]).encode("utf-8")

        req = urllib.request.Request(
            f"http://{CAM['host']}/cgi-bin/api.cgi?cmd=Login",
            data=body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read())

        if not data or data[0].get("code") != 0:
            raise RuntimeError(f"Camera login failed: {data}")

        tok = data[0]["value"]["Token"]
        _token["value"] = tok["name"]
        # Renew 10 min before lease expires
        _token["expires"] = now + max(60, int(tok.get("leaseTime", 3600)) - 600)
        return _token["value"]


def invalidate_token():
    with _token_lock:
        _token["value"] = None
        _token["expires"] = 0.0


class BublooHandler(http.server.SimpleHTTPRequestHandler):
    """Static file server rooted at the app directory, plus /cam/flv proxy."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=APP_DIR, **kwargs)

    def log_message(self, format, *args):
        if args and "404" in str(args[0]):
            super().log_message(format, *args)

    def do_GET(self):
        if self.path.startswith("/cam/flv"):
            return self._proxy_flv()
        if self.path.startswith("/cam/snap"):
            return self._proxy_snap()
        if self.path.startswith("/cam/status"):
            return self._cam_status()
        return super().do_GET()

    def do_OPTIONS(self):
        # CORS preflight for cross-origin /cam/* requests from the tablet app.
        self.send_response(204)
        self._send_cors_headers()
        self.end_headers()

    def _send_cors_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")

    def _cam_status(self):
        configured = CAM is not None
        body = json.dumps({"configured": configured}).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-cache")
        self._send_cors_headers()
        self.end_headers()
        self.wfile.write(body)

    def _proxy_snap(self):
        if CAM is None:
            return self.send_error(503, "Camera not configured")
        try:
            token = get_camera_token()
            cam_url = (
                f"http://{CAM['host']}/cgi-bin/api.cgi"
                f"?cmd=Snap&channel=0&token={urllib.parse.quote(token)}"
            )
            with urllib.request.urlopen(cam_url, timeout=10) as upstream:
                self.send_response(200)
                self.send_header("Content-Type", upstream.headers.get("Content-Type", "image/jpeg"))
                self.send_header("Cache-Control", "no-cache")
                self._send_cors_headers()
                self.end_headers()
                self.wfile.write(upstream.read())
        except Exception as e:
            invalidate_token()
            self.send_error(502, f"Camera snap error: {e}")

    def _proxy_flv(self):
        if CAM is None:
            return self.send_error(503, "Camera not configured")

        qs = urllib.parse.urlparse(self.path).query
        params = urllib.parse.parse_qs(qs)
        stream = (params.get("stream", ["sub"])[0]).lower()

        if stream == "main":
            # Main stream is H.265. HTTP-FLV path delivers no actual frames for HEVC,
            # and browsers can't decode HEVC reliably. Pull RTSP and transcode to H.264.
            if FFMPEG is None:
                return self.send_error(503, "ffmpeg required for HD stream")
            user = urllib.parse.quote(CAM["user"], safe="")
            pwd = urllib.parse.quote(CAM["password"], safe="")
            rtsp_url = f"rtsp://{user}:{pwd}@{CAM['host']}:554/h264Preview_01_main"
            try:
                max_h = int(params.get("max_height", ["0"])[0])
            except ValueError:
                max_h = 0
            audio = params.get("audio", ["0"])[0] == "1"
            return self._proxy_flv_transcode(rtsp_url, max_height=max_h, audio=audio)

        # Sub stream is H.264 over HTTP-FLV — pass through unchanged.
        try:
            token = get_camera_token()
            cam_url = (
                f"http://{CAM['host']}/flv?port=1935&app=bcs"
                f"&stream=channel0_sub.bcs&token={urllib.parse.quote(token)}"
            )
        except Exception as e:
            invalidate_token()
            return self.send_error(502, f"Camera login error: {e}")
        return self._proxy_flv_passthrough(cam_url)

    def _proxy_flv_passthrough(self, cam_url):
        try:
            upstream = urllib.request.urlopen(cam_url, timeout=15)
        except Exception as e:
            invalidate_token()
            return self.send_error(502, f"Camera open error: {e}")

        try:
            self.send_response(200)
            self.send_header("Content-Type", "video/x-flv")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Connection", "close")
            self._send_cors_headers()
            self.end_headers()
            while True:
                chunk = upstream.read(8192)
                if not chunk:
                    break
                try:
                    self.wfile.write(chunk)
                except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                    break
        finally:
            try:
                upstream.close()
            except Exception:
                pass

    def _proxy_flv_transcode(self, src_url, max_height=0, audio=False):
        # Pull RTSP HEVC, transcode to H.264 FLV.
        # Full GPU pipeline (NVDEC + NVENC) keeps it real-time with near-zero CPU.
        # max_height > 0 downscales on the GPU at decode time (cheap) — used so
        # the 1 GB Fire tablet doesn't OOM trying to decode native 4K H.264.
        decoder = ["-c:v", "hevc_cuvid"]
        if max_height > 0:
            # Source is 16:9; pick a width that keeps that ratio.
            w = int(max_height * 16 / 9)
            w = (w // 2) * 2  # even
            decoder += ["-resize", f"{w}x{max_height}"]
            bitrate = "2500k"; maxrate = "3500k"; bufsize = "5M"
        else:
            bitrate = "12M"; maxrate = "16M"; bufsize = "24M"

        audio_args = (
            ["-c:a", "aac", "-b:a", "32k", "-ac", "1", "-ar", "16000"]
            if audio else ["-an"]
        )

        args = [
            FFMPEG, "-hide_banner", "-loglevel", "error", "-nostats",
            "-fflags", "nobuffer",
            "-flags", "low_delay",
            "-rtsp_transport", "tcp",
            *decoder,
            "-i", src_url,
            *audio_args,
            "-c:v", "h264_nvenc",
            "-preset", "p1",
            "-tune", "ll",
            "-profile:v", "main",
            "-rc", "vbr",
            "-b:v", bitrate, "-maxrate", maxrate, "-bufsize", bufsize,
            "-g", "40", "-bf", "0",
            "-f", "flv",
            "pipe:1",
        ]
        try:
            proc = subprocess.Popen(
                args,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                bufsize=0,
            )
        except Exception as e:
            return self.send_error(500, f"ffmpeg start failed: {e}")

        # Drain stderr in a background thread so the ffmpeg process never blocks on it.
        def _drain_stderr():
            try:
                for line in iter(proc.stderr.readline, b""):
                    if line:
                        sys.stderr.write("[ffmpeg] " + line.decode("utf-8", "replace"))
            except Exception:
                pass
        threading.Thread(target=_drain_stderr, daemon=True).start()

        try:
            self.send_response(200)
            self.send_header("Content-Type", "video/x-flv")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Connection", "close")
            self._send_cors_headers()
            self.end_headers()
            self.wfile.flush()
            while True:
                chunk = proc.stdout.read(8192)
                if not chunk:
                    break
                try:
                    self.wfile.write(chunk)
                    self.wfile.flush()
                except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                    break
        finally:
            try:
                proc.terminate()
                try:
                    proc.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    proc.kill()
            except Exception:
                pass


class ThreadingServer(http.server.ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def main():
    print(f"Bubloo Clock server starting...")
    print(f"  App directory: {APP_DIR}")
    print(f"  URL:           http://localhost:{PORT}")
    if CAM:
        print(f"  Camera proxy:  ON  ({CAM.get('host')})")
    else:
        print(f"  Camera proxy:  OFF (create cam_config.json to enable)")
    if FFMPEG:
        print(f"  HD transcode:  ON  (ffmpeg: {FFMPEG})")
    else:
        print(f"  HD transcode:  OFF (install ffmpeg for HD/H.265)")

    server = ThreadingServer(("0.0.0.0", PORT), BublooHandler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down.")
        server.shutdown()


if __name__ == "__main__":
    main()
