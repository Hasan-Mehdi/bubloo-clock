/* ============================================
   Slideshow — Cat photo slideshow
   ============================================ */

const Slideshow = {

  _photos: [],
  _currentIndex: 0,
  _interval: null,
  _active: false,

  async loadPhotos() {
    try {
      const res = await fetch('photos.json');
      if (res.ok) {
        const data = await res.json();
        this._photos = data.photos || [];
      } else {
        this._photos = [];
      }
    } catch {
      this._photos = [];
    }
    return this._photos;
  },

  async start() {
    this._active = true;
    await this.loadPhotos();

    const imgEl = document.getElementById('slideshow-image');
    const emptyEl = document.getElementById('slideshow-empty');
    const counterEl = document.getElementById('slideshow-counter');

    if (this._photos.length === 0) {
      imgEl.style.backgroundImage = '';
      emptyEl.classList.add('visible');
      return;
    }

    emptyEl.classList.remove('visible');
    this._currentIndex = 0;
    this._showCurrent();

    const settings = Storage.getSettings();
    const interval = (settings.slideshowInterval || 10) * 1000;

    this._interval = setInterval(() => {
      if (!this._active) return;
      this._currentIndex = (this._currentIndex + 1) % this._photos.length;
      this._showCurrent();
    }, interval);
  },

  _showCurrent() {
    const imgEl = document.getElementById('slideshow-image');
    const counterEl = document.getElementById('slideshow-counter');
    if (!imgEl) return;

    const photo = this._photos[this._currentIndex];
    imgEl.style.opacity = '0';
    setTimeout(() => {
      imgEl.style.backgroundImage = `url("${photo}")`;
      imgEl.style.opacity = '1';
    }, 300);

    if (counterEl) {
      counterEl.textContent = `${this._currentIndex + 1} / ${this._photos.length}`;
    }
  },

  stop() {
    this._active = false;
    if (this._interval) {
      clearInterval(this._interval);
      this._interval = null;
    }
  },

  isActive() {
    return this._active;
  }
};
