/* ============================================
   BirdCam — live HTTP-FLV stream from the Reolink
   bird-feeder camera, via the /cam/flv proxy.
   Uses mpegts.js (drop-in successor to flv.js) so
   both H.264 (sub) and H.265 (main) work.
   ============================================ */

// ── CONFIG ──────────────────────────────────────────────────────────
// LAN address (host:port) of the PC running server.py — the camera proxy
// + ffmpeg transcode. Set this to your own PC's LAN IP and port.
// The tablet's static server (lWS) can't proxy the camera itself, so the
// browser always calls back to this address for the bird-cam stream.
// If you don't run the bird cam, leave it — the overlay just stays closed.
const PC_PROXY_HOST = '192.168.1.50:8080';   // <-- change to your PC's LAN IP:port
// ────────────────────────────────────────────────────────────────────

// We always go through the proxy — works whether the page is loaded from
// the PC (same machine, cross-origin to itself, CORS allows) or from the
// tablet served by lWS.
const PC_PROXY = `http://${PC_PROXY_HOST}`;

function _camBase() {
  // Same-origin only when the page is literally served from the PC itself.
  if (location.host === PC_PROXY_HOST) return '';
  return PC_PROXY;
}

const BirdCam = {

  _player: null,
  _video: null,
  _overlay: null,
  _stream: 'sub',  // 'main' (4K H.265) or 'sub' (~640px H.264). Default sub for fast start + tablet compat.
  _isAuto: false,  // true when opened by the auto-show-when-idle scheduler (vs user tap)
  _onAutoFail: null,  // callback the App registers; fires on auto-mode stream failure
  _audio: false,   // remembered across plays via localStorage

  init() {
    this._video = document.getElementById('birdcam-video');
    this._overlay = document.getElementById('birdcam-overlay');
    this._audio = localStorage.getItem('bubloo_birdcam_audio') === '1';
    this._reflectAudioButton();
  },

  toggleAudio() {
    this._audio = !this._audio;
    localStorage.setItem('bubloo_birdcam_audio', this._audio ? '1' : '0');
    this._reflectAudioButton();
    if (this.isOpen() && this._player) {
      // Restart so the URL changes (audio query param) and the new track flows.
      this._stop();
      this._setStatus('Switching audio...');
      this._start();
    }
  },

  _reflectAudioButton() {
    const btn = document.getElementById('btn-birdcam-audio');
    if (btn) btn.classList.toggle('active', this._audio);
    if (this._video) this._video.muted = !this._audio;
  },

  available() {
    return typeof mpegts !== 'undefined' && mpegts.getFeatureList().mseLivePlayback;
  },

  isOpen() {
    return !!this._overlay && !this._overlay.classList.contains('hidden');
  },

  isAutoOpen() {
    return this._isAuto;
  },

  async open(stream) {
    // Manual open — always shows the overlay (with "offline" message if PC is down).
    if (!this._video) this.init();
    if (!this.available()) {
      console.warn('BirdCam: mpegts.js not supported in this browser');
      return;
    }
    this._isAuto = false;
    if (stream) this._stream = stream;
    this._overlay.classList.remove('hidden');
    this._setStatus('Connecting...');
    const ok = await this._pingProxy();
    if (!ok) {
      this._setStatus('Bird cam offline — start the PC server');
      return;
    }
    this._start();
  },

  async openAuto() {
    // Auto open — pings first; if PC is unreachable, returns false silently
    // so the main clock screen stays visible.
    if (!this._video) this.init();
    if (!this.available()) return false;
    const ok = await this._pingProxy();
    if (!ok) return false;
    this._isAuto = true;
    this._stream = 'main';  // HD; tablet path gets downscaled to 720p server-side
    this._overlay.classList.remove('hidden');
    this._setStatus('Connecting...');
    this._start();
    return true;
  },

  _pingProxy() {
    return new Promise((resolve) => {
      const ctrl = new AbortController();
      const t = setTimeout(() => { ctrl.abort(); resolve(false); }, 3000);
      fetch(`${_camBase()}/cam/status`, { signal: ctrl.signal, cache: 'no-store' })
        .then(r => { clearTimeout(t); resolve(r.ok); })
        .catch(() => { clearTimeout(t); resolve(false); });
    });
  },

  close() {
    this._stop();
    if (this._overlay) this._overlay.classList.add('hidden');
    this._isAuto = false;
  },

  switchStream(stream) {
    if (stream === this._stream) return;
    this._stream = stream;
    this._stop();
    this._setStatus('Switching...');
    this._start();
    document.querySelectorAll('.birdcam-stream-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.stream === stream);
    });
  },

  _start() {
    // Tablet (anything reaching back to the PC) gets a 720p downscale
    // on the GPU before the wire so it doesn't OOM Chrome 95 / 1 GB RAM.
    // PC same-origin gets full native quality.
    const params = [`stream=${this._stream}`, `t=${Date.now()}`];
    if (this._stream === 'main' && _camBase() !== '') params.push('max_height=720');
    if (this._audio) params.push('audio=1');
    const url = `${_camBase()}/cam/flv?${params.join('&')}`;
    if (this._video) this._video.muted = !this._audio;
    this._player = mpegts.createPlayer({
      type: 'flv',
      url: url,
      isLive: true,
      hasAudio: this._audio,
      hasVideo: true,
    }, {
      enableWorker: false,
      enableStashBuffer: false,
      stashInitialSize: 128,
      autoCleanupSourceBuffer: true,
      autoCleanupMaxBackwardDuration: 6,
      autoCleanupMinBackwardDuration: 3,
      lazyLoad: false,
      liveBufferLatencyChasing: true,
      liveBufferLatencyMaxLatency: 1.5,
      liveBufferLatencyMinRemain: 0.4,
    });

    this._player.on(mpegts.Events.ERROR, (errType, errDetail) => {
      console.warn('BirdCam error:', errType, errDetail);
      if (this._isAuto) {
        // Silent close in auto mode: revert to the regular clock screen
        // and let App apply a retry cooldown so we don't spin.
        const cb = this._onAutoFail;
        this.close();
        if (cb) cb();
      } else {
        this._setStatus('Stream error — tap retry');
      }
    });
    this._player.on(mpegts.Events.MEDIA_INFO, () => {
      this._setStatus('');
    });

    this._player.attachMediaElement(this._video);
    this._player.load();
    const playPromise = this._player.play();
    if (playPromise && playPromise.catch) {
      playPromise.catch(err => {
        console.warn('BirdCam play() rejected:', err);
        this._setStatus('Tap video to start');
      });
    }
  },

  _stop() {
    if (this._player) {
      try { this._player.pause(); } catch (e) {}
      try { this._player.unload(); } catch (e) {}
      try { this._player.detachMediaElement(); } catch (e) {}
      try { this._player.destroy(); } catch (e) {}
      this._player = null;
    }
    if (this._video) {
      this._video.removeAttribute('src');
      try { this._video.load(); } catch (e) {}
    }
  },

  async retry() {
    this._stop();
    this._setStatus('Reconnecting...');
    const ok = await this._pingProxy();
    if (!ok) {
      this._setStatus('Bird cam offline — start the PC server');
      return;
    }
    this._start();
  },

  _setStatus(msg) {
    const el = document.getElementById('birdcam-status');
    if (el) {
      el.textContent = msg || '';
      el.style.display = msg ? 'block' : 'none';
    }
  },
};
