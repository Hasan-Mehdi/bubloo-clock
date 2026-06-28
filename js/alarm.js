/* ============================================
   Alarm — Web Audio API chime + audio file support
   ============================================ */

const Alarm = {

  _ctx: null,
  _playing: false,
  _interval: null,
  _customAudio: null,
  _customAudioSrc: null,
  _stopTimer: null,     // auto-stop after 30 seconds
  _keepAlive: null,     // continuous sub-audible oscillator that holds audio focus

  init() {
    this._tryLoadCustomAudio();
    // Chrome on Android revokes audio focus from pages that go idle for
    // hours, so audio.play() silently rejects when the alarm fires later.
    // A muted/zero-volume element doesn't help — Chrome's IsAudible() check
    // measures actual output power and treats those as inaudible. Hold
    // focus permanently with a sub-audible oscillator: 20 Hz (below tablet
    // speaker response) at -80 dB (below the DAC noise floor) is inaudible
    // to humans but counts as actively-playing audio, so Android's
    // AudioManager keeps the page's audio session alive.
    const unlock = () => this._startKeepAlive();
    document.addEventListener('click', unlock, { once: true, capture: true });
    document.addEventListener('touchend', unlock, { once: true, capture: true });
  },

  _startKeepAlive() {
    if (this._keepAlive) return;
    try {
      const ctx = this._getContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 20;
      gain.gain.value = 0.0001;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      this._keepAlive = osc;
    } catch (e) {
      console.warn('Alarm keep-alive failed to start:', e);
    }
  },

  _getContext() {
    if (!this._ctx || this._ctx.state === 'closed') {
      this._ctx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (this._ctx.state === 'suspended') {
      this._ctx.resume();
    }
    return this._ctx;
  },

  _tryLoadCustomAudio() {
    const mp3 = new Audio();
    mp3.preload = 'auto';
    mp3.src = 'audio/alarm.mp3';
    mp3.addEventListener('canplaythrough', () => {
      this._customAudio = mp3;
      this._customAudioSrc = 'audio/alarm.mp3';
    }, { once: true });
    mp3.addEventListener('error', () => {
      const wav = new Audio();
      wav.preload = 'auto';
      wav.src = 'audio/alarm.wav';
      wav.addEventListener('canplaythrough', () => {
        this._customAudio = wav;
        this._customAudioSrc = 'audio/alarm.wav';
      }, { once: true });
      wav.load();
    }, { once: true });
    mp3.load();
  },

  // Play a single chime (ascending notes)
  _playChime() {
    const ctx = this._getContext();
    // C5, E5, G5, C6 — major arpeggio
    const notes = [523.25, 659.25, 783.99, 1046.50];
    const startTime = ctx.currentTime;

    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;

      const noteStart = startTime + i * 0.2;
      gain.gain.setValueAtTime(0, noteStart);
      gain.gain.linearRampToValueAtTime(0.25, noteStart + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, noteStart + 0.6);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(noteStart);
      osc.stop(noteStart + 0.7);
    });
  },

  // Start the alarm — repeats chime every 3 seconds, auto-stops after 30s
  start() {
    if (this._playing) return;

    const settings = Storage.getSettings();
    if (!settings.alarmEnabled) return;

    this._playing = true;
    this._stopTimer = setTimeout(() => this.stop(), 30000);

    if (this._customAudioSrc) {
      // Recreate the Audio element each time — Chrome on Fire OS evicts
      // idle media resources, so a long-lived element's play() can reject.
      const audio = new Audio(this._customAudioSrc);
      audio.loop = false;
      this._customAudio = audio;
      audio.play().catch(err => {
        console.warn('Custom alarm play() rejected, falling back to chime:', err && (err.name + ': ' + err.message));
        this._startWebAudio();
      });
    } else {
      this._startWebAudio();
    }
  },

  _startWebAudio() {
    this._playChime();
    this._interval = setInterval(() => {
      if (this._playing) this._playChime();
    }, 3000);
  },

  stop() {
    this._playing = false;
    if (this._stopTimer) {
      clearTimeout(this._stopTimer);
      this._stopTimer = null;
    }
    if (this._interval) {
      clearInterval(this._interval);
      this._interval = null;
    }
    if (this._customAudio) {
      this._customAudio.pause();
      this._customAudio.currentTime = 0;
    }
    if (this._ctx && this._ctx.state === 'running') {
      // Let current notes finish naturally
    }
  },

  isPlaying() {
    return this._playing;
  }
};
