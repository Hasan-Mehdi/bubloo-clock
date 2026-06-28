/* ============================================
   App — Main controller
   ============================================ */

const App = {

  _currentScreen: 'main',
  _alarmFiringFor: null,
  _lastAlarmCheck: '',
  _settingsTimer: null,
  _settingsVisible: false,
  _mainPhotos: [],
  _mainPhotoIdx: 0,
  _mainPhotoTimer: null,

  init() {
    Storage.pruneOldLogs();
    Clock.init();
    Alarm.init();
    this._ensureDefaults();
    this._applyTheme();
    this._bindEvents();
    this._updateMainScreen();
    this._startLoop();
    this._initMainPhotos();
    // When the auto-opened bird cam fails (PC died, stream dropped, etc.),
    // back off for a bit before retrying so we don't loop on errors.
    if (typeof BirdCam !== 'undefined') {
      BirdCam._onAutoFail = () => { this._birdCamRetryAfter = Date.now() + 30000; };
    }
  },

  // ---- Screens ----
  showScreen(name) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    const el = document.getElementById(`screen-${name}`);
    if (el) el.classList.add('active');
    this._currentScreen = name;

    if (name === 'settings') this._populateSettings();
    if (name === 'slideshow') Slideshow.start();
    if (name !== 'slideshow') Slideshow.stop();
  },

  // ---- Theme ----
  _applyTheme() {
    const settings = Storage.getSettings();
    document.body.classList.remove('theme-light', 'theme-dark');
    if (settings.themeMode === 'dark') {
      document.body.classList.add('theme-dark');
    } else if (settings.themeMode === 'light') {
      document.body.classList.add('theme-light');
    } else {
      // auto — use nightMode flag set by _checkAutoNight
      document.body.classList.add(settings.nightMode ? 'theme-dark' : 'theme-light');
    }
  },

  // ---- Main photo slideshow ----
  async _initMainPhotos() {
    try {
      const res = await fetch('photos.json');
      if (res.ok) {
        const data = await res.json();
        this._mainPhotos = data.photos || [];
      }
    } catch {}

    if (this._mainPhotos.length > 0) {
      this._showMainPhoto(0);
    }
    // Cycle every 10 minutes
    this._mainPhotoTimer = setInterval(() => {
      if (this._mainPhotos.length < 2) return;
      this._mainPhotoIdx = (this._mainPhotoIdx + 1) % this._mainPhotos.length;
      this._showMainPhoto(this._mainPhotoIdx);
    }, 10 * 60 * 1000);
  },

  _showMainPhoto(idx) {
    const el = document.getElementById('main-photo');
    if (!el || !this._mainPhotos[idx]) return;
    el.style.opacity = '0';
    setTimeout(() => {
      el.style.backgroundImage = `url("${this._mainPhotos[idx]}")`;
      el.style.opacity = '1';
    }, 400);
  },

  // ---- Update loop ----
  _startLoop() {
    setInterval(() => this._tick(), 1000);
  },

  _tick() {
    const settings = Storage.getSettings();

    // Always update clock ring
    const feedTimes = settings.feedingTimes.slice(0, settings.feedCount);
    Clock.updateClockRing(feedTimes);

    Clock.updateDigital();

    if (this._currentScreen === 'main') {
      this._updateCountdown(settings);
      this._updateChips(settings);
      this._updateRingState(settings);
    }

    if (this._currentScreen === 'slideshow') {
      const el = document.getElementById('slideshow-clock');
      if (el) el.textContent = Clock.getTimeString();
    }

    if (this._previewAlarmAt && !this._alarmFiringFor) {
      // Fire the preview alarm when the fake countdown hits zero, and skip
      // the real alarm check while a preview is active.
      if (Date.now() >= this._previewAlarmAt) {
        this._alarmIsPreview = true;
        this._fireAlarm(this._previewTimeSlot, settings);
      }
    } else {
      this._checkAlarm(settings);
    }
    this._checkAutoNight(settings);
    this._checkBirdCamAuto(settings);
  },

  // ---- Auto bird-cam ----
  // Show the bird cam between feeds (when > 30 minutes left), close it as
  // the next feed approaches so the countdown screen is visible. Fails
  // silent if the PC proxy is unreachable.
  _checkBirdCamAuto(settings) {
    if (typeof BirdCam === 'undefined') return;
    if (settings.awayMode) return;
    if (this._previewAlarmAt) return;
    if (this._alarmFiringFor) return;
    if (this._currentScreen !== 'main') return;

    const cd = Schedule.getCountdown();
    const cycleKey = cd.allDone ? '__done__' : (cd.nextTime || '__none__');

    // Reset per-cycle dismissal when the next-feed slot changes
    if (cycleKey !== this._birdCamCycle) {
      this._birdCamCycle = cycleKey;
      this._birdCamUserDismissed = false;
      this._birdCamRetryAfter = 0;
    }

    if (this._birdCamUserDismissed) return;

    const minsLeft = cd.allDone ? 9999 : (cd.hours * 60 + cd.minutes);
    const shouldShow = !cd.overdue && minsLeft > 30;

    if (shouldShow) {
      if (BirdCam.isOpen()) return;
      if (Date.now() < (this._birdCamRetryAfter || 0)) return;
      // Throttle attempts so a failed ping doesn't fire every second
      this._birdCamRetryAfter = Date.now() + 5000;
      BirdCam.openAuto().then(ok => {
        if (!ok) this._birdCamRetryAfter = Date.now() + 30000;
      });
    } else {
      // Inside the 30-minute pre-feed window; close auto-opened cam.
      if (BirdCam.isOpen() && BirdCam.isAutoOpen()) {
        BirdCam.close();
      }
    }
  },

  _updateMainScreen() {
    const settings = Storage.getSettings();

    // Update cat name
    const nameEl = document.getElementById('cat-name-display');
    if (nameEl) nameEl.textContent = (settings.catName || 'Bubloo').toUpperCase();

    Clock.updateDigital();

    const feedTimes = settings.feedingTimes.slice(0, settings.feedCount);
    Clock.updateClockRing(feedTimes);
    this._updateCountdown(settings);
    this._updateChips(settings);
    this._updateRingState(settings);
    this._applyTheme();
  },

  // ---- Countdown ----
  _updateCountdown(settings) {
    const labelEl = document.getElementById('countdown-label');
    const timeEl = document.getElementById('countdown-time');
    const fedEarlyBtn = document.getElementById('btn-fed-early');

    if (settings.awayMode && !this._previewAlarmAt) {
      labelEl.textContent = 'SCHEDULE PAUSED';
      timeEl.innerHTML = 'AWAY';
      timeEl.className = 'countdown-time state-away';
      fedEarlyBtn.classList.add('hidden');
      return;
    }

    let cd;
    if (this._previewAlarmAt) {
      const ms = Math.max(0, this._previewAlarmAt - Date.now());
      const total = Math.ceil(ms / 1000);
      cd = {
        hours: 0,
        minutes: Math.floor(total / 60),
        seconds: total % 60,
        overdue: false,
        allDone: false,
        nextTime: this._previewTimeSlot,
      };
    } else {
      cd = Schedule.getCountdown();
    }

    if (cd.allDone) {
      labelEl.textContent = 'DONE FOR TODAY';
      timeEl.innerHTML = 'All Fed!';
      timeEl.className = 'countdown-time state-done';
      fedEarlyBtn.classList.add('hidden');
      document.querySelector('.info-panel').classList.add('info-relaxed');
      return;
    }
    document.querySelector('.info-panel').classList.remove('info-relaxed');

    let formatted;
    if (cd.hours > 0) {
      formatted = `${cd.hours}<span class="cd-unit">h</span> ${String(cd.minutes).padStart(2, '0')}<span class="cd-unit">m</span>`;
    } else {
      formatted = `${cd.minutes}<span class="cd-unit">m</span> ${String(cd.seconds).padStart(2, '0')}<span class="cd-unit">s</span>`;
    }

    const remaining = cd.hours * 60 + cd.minutes;

    if (cd.overdue) {
      labelEl.textContent = `${Schedule.formatTime(cd.nextTime)} OVERDUE`;
      timeEl.innerHTML = `+${formatted}`;
      timeEl.className = 'countdown-time state-overdue';
      fedEarlyBtn.textContent = 'Mark as Fed';
      fedEarlyBtn.classList.remove('hidden');
    } else if (remaining < 15) {
      labelEl.textContent = 'ALMOST TIME';
      timeEl.innerHTML = formatted;
      timeEl.className = 'countdown-time state-soon';
      fedEarlyBtn.textContent = 'Fed Early';
      fedEarlyBtn.classList.remove('hidden');
    } else {
      labelEl.textContent = 'UNTIL NEXT FEED';
      timeEl.innerHTML = formatted;
      timeEl.className = 'countdown-time state-ok';
      fedEarlyBtn.textContent = 'Fed Early';
      fedEarlyBtn.classList.remove('hidden');
    }
  },

  // ---- Chips with fish icons ----
  _updateChips(settings) {
    const container = document.getElementById('schedule-chips');
    if (settings.awayMode) { container.innerHTML = ''; return; }

    const schedule = Schedule.getTodaySchedule();
    const dense = schedule.length >= 5;
    container.innerHTML = schedule.map(item => {
      const fishId = item.status === 'past' ? '#fish-outline' : '#fish';
      const { num, period } = this._formatChipTimeParts(item.time);
      const timeHtml = `<span class="chip-time"><span class="chip-num">${num}</span><span class="chip-period">${period}</span></span>`;
      return `<div class="chip chip-${item.status}">
        <svg class="chip-icon" viewBox="0 0 38 26"><use href="${fishId}"/></svg>
        ${timeHtml}
      </div>`;
    }).join('');
    container.classList.toggle('chips-dense', dense);
  },

  // Compact chip label: "7AM", "12PM", "6:30PM" — no space, drop ":00" for round hours
  _formatChipTime(timeStr) {
    const p = this._formatChipTimeParts(timeStr);
    return p.num + p.period;
  },

  _formatChipTimeParts(timeStr) {
    const [h, m] = timeStr.split(':').map(Number);
    const period = h >= 12 ? 'PM' : 'AM';
    const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
    const num = m === 0 ? '' + h12 : h12 + ':' + String(m).padStart(2, '0');
    return { num: num, period: period };
  },

  // ---- Ring glow state ----
  _updateRingState(settings) {
    const container = document.getElementById('clock-container');
    container.classList.remove('ring-soon', 'ring-overdue', 'ring-done');

    if (settings.awayMode) return;

    const cd = Schedule.getCountdown();
    if (cd.allDone) {
      container.classList.add('ring-done');
    } else if (cd.overdue) {
      container.classList.add('ring-overdue');
    } else if (cd.hours === 0 && cd.minutes < 15) {
      container.classList.add('ring-soon');
    }
  },

  // ---- Settings gear + bird cam button (revealed together on tap) ----
  _showSettingsGear() {
    document.getElementById('btn-settings').classList.add('visible');
    document.getElementById('btn-birdcam')?.classList.add('visible');
    this._settingsVisible = true;
    clearTimeout(this._settingsTimer);
    this._settingsTimer = setTimeout(() => this._hideSettingsGear(), 4000);
  },

  _hideSettingsGear() {
    document.getElementById('btn-settings').classList.remove('visible');
    document.getElementById('btn-birdcam')?.classList.remove('visible');
    this._settingsVisible = false;
  },

  // ---- Alarm ----
  _checkAlarm(settings) {
    if (this._alarmFiringFor) return;
    const trigger = Schedule.shouldAlarm();
    if (!trigger) return;
    const key = `${Storage.getTodayKey()}_${trigger}`;
    if (this._lastAlarmCheck === key) return;
    this._lastAlarmCheck = key;
    this._fireAlarm(trigger, settings);
  },

  _fireAlarm(timeSlot, settings) {
    this._alarmFiringFor = timeSlot;
    const catName = settings.catName || 'Your cat';
    document.getElementById('alarm-detail').textContent =
      `${catName}, it's time for food!`;
    const timeEl = document.getElementById('alarm-time');
    if (timeEl) timeEl.textContent = this._formatAlarmTime(timeSlot);
    document.getElementById('alarm-overlay').classList.remove('hidden');
    Alarm.start();
  },

  _formatAlarmTime(timeStr) {
    const [h, m] = timeStr.split(':').map(Number);
    const period = h >= 12 ? 'PM' : 'AM';
    const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
    return `${h12}:${String(m).padStart(2, '0')} ${period}`;
  },

  _startPreviewCountdown(seconds) {
    // Hijack the real "Until Next Feed" timer for N seconds, then fire the alarm.
    // _updateCountdown / _tick check _previewAlarmAt and feed the UI fake countdown
    // values so the user sees the actual main-screen timer count down.
    const cd = Schedule.getCountdown();
    const s = Storage.getSettings();
    this._previewTimeSlot = (cd && cd.nextTime) || (s.feedingTimes[0] || '12:00');
    this._previewAlarmAt = Date.now() + seconds * 1000;
    this._updateMainScreen();
  },

  _dismissAlarm() {
    if (this._alarmFiringFor && !this._alarmIsPreview) {
      Storage.markFed(this._alarmFiringFor);
    }
    this._alarmFiringFor = null;
    this._alarmIsPreview = false;
    this._previewAlarmAt = null;
    this._previewTimeSlot = null;
    document.getElementById('alarm-overlay').classList.add('hidden');
    Alarm.stop();
    this._updateMainScreen();
  },

  // ---- Auto night ----
  _checkAutoNight(settings) {
    if (settings.themeMode !== 'auto') return;
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const [sh, sm] = settings.nightStart.split(':').map(Number);
    const [eh, em] = settings.nightEnd.split(':').map(Number);
    const startMin = sh * 60 + sm;
    const endMin = eh * 60 + em;

    let isNight;
    if (startMin > endMin) {
      isNight = nowMin >= startMin || nowMin < endMin;
    } else {
      isNight = nowMin >= startMin && nowMin < endMin;
    }

    if (isNight !== settings.nightMode) {
      Storage.updateSetting('nightMode', isNight);
      this._applyTheme();
    }
  },

  // ---- Settings ----
  _ensureDefaults() {
    const settings = Storage.getSettings();
    // Pad feeding times to 6 slots so the steeper +/- never hits an undefined index.
    const padTimes = ['05:45', '09:00', '12:00', '15:00', '18:00', '20:30'];
    while (settings.feedingTimes.length < 6) {
      settings.feedingTimes.push(padTimes[settings.feedingTimes.length] || '12:00');
    }
    Storage.saveSettings(settings);
  },

  _populateSettings() {
    const s = Storage.getSettings();
    document.getElementById('setting-cat-name').value = s.catName;
    document.getElementById('setting-feed-count').textContent = s.feedCount;
    document.getElementById('setting-alarm-enabled').checked = s.alarmEnabled;
    document.getElementById('setting-away-mode').checked = s.awayMode;
    this._updateThemePicker(s.themeMode || 'auto');
    document.getElementById('night-times-row').style.display = (s.themeMode || 'auto') === 'auto' ? '' : 'none';
    document.getElementById('setting-night-start').value = s.nightStart;
    document.getElementById('setting-night-end').value = s.nightEnd;
    document.getElementById('setting-slideshow-interval').textContent = s.slideshowInterval;
    document.getElementById('setting-photo-dir').value = s.photoDir;
    this._renderFeedingTimes(s);
  },

  _renderFeedingTimes(settings) {
    const container = document.getElementById('feeding-times-list');
    container.innerHTML = '';
    for (let i = 0; i < settings.feedCount; i++) {
      const time = settings.feedingTimes[i] || '12:00';
      const row = document.createElement('div');
      row.className = 'feeding-time-row';
      row.dataset.index = i;
      row.innerHTML = `
        <span class="drag-handle" aria-label="Drag to reorder">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/></svg>
        </span>
        <span class="feeding-time-label">Feeding ${i + 1}</span>
        <input type="time" class="setting-time feeding-time-input" value="${time}" data-index="${i}">
        ${settings.feedCount > 1 ? `<button class="btn-remove-feed" data-index="${i}" aria-label="Remove">&times;</button>` : ''}`;
      container.appendChild(row);
    }
    container.querySelectorAll('.feeding-time-input').forEach(input => {
      input.addEventListener('change', () => {
        const s = Storage.getSettings();
        s.feedingTimes[parseInt(input.dataset.index)] = input.value;
        Storage.saveSettings(s);  // saveSettings sorts in place
        this._renderFeedingTimes(Storage.getSettings());  // re-render so the row jumps to the right position
      });
    });
    container.querySelectorAll('.btn-remove-feed').forEach(btn => {
      btn.addEventListener('click', () => {
        const s = Storage.getSettings();
        const idx = parseInt(btn.dataset.index);
        s.feedingTimes.splice(idx, 1);
        s.feedCount--;
        Storage.saveSettings(s);
        document.getElementById('setting-feed-count').textContent = s.feedCount;
        this._renderFeedingTimes(s);
      });
    });
    this._initDragReorder(container);
  },

  _initDragReorder(container) {
    // Clean up old document-level listeners
    if (this._dragCleanup) this._dragCleanup();

    const self = this;
    let dragRow = null;
    let startY = 0;
    let rowH = 0;
    let startIdx = 0;

    const getY = (e) => (e.touches ? e.touches[0].clientY : e.clientY);

    const onDocMove = (e) => {
      if (!dragRow) return;
      e.preventDefault();
      const dy = getY(e) - startY;
      dragRow.style.transform = 'translateY(' + dy + 'px)';

      const rows = Array.from(container.querySelectorAll('.feeding-time-row'));
      rows.forEach(r => r.classList.remove('drag-over'));
      const offset = Math.round(dy / rowH);
      const targetIdx = Math.max(0, Math.min(rows.length - 1, startIdx + offset));
      if (targetIdx !== startIdx) {
        rows[targetIdx].classList.add('drag-over');
      }
    };

    const onDocEnd = (e) => {
      if (!dragRow) return;
      const dy = (e.changedTouches ? e.changedTouches[0].clientY : e.clientY) - startY;
      const offset = Math.round(dy / rowH);
      const rows = Array.from(container.querySelectorAll('.feeding-time-row'));
      const targetIdx = Math.max(0, Math.min(rows.length - 1, startIdx + offset));

      dragRow.classList.remove('dragging');
      dragRow.style.transform = '';
      rows.forEach(r => r.classList.remove('drag-over'));

      if (targetIdx !== startIdx) {
        const s = Storage.getSettings();
        const moved = s.feedingTimes.splice(startIdx, 1)[0];
        s.feedingTimes.splice(targetIdx, 0, moved);
        Storage.saveSettings(s);
        self._renderFeedingTimes(s);
      }
      dragRow = null;
    };

    document.addEventListener('mousemove', onDocMove);
    document.addEventListener('mouseup', onDocEnd);
    document.addEventListener('touchmove', onDocMove, { passive: false });
    document.addEventListener('touchend', onDocEnd);

    this._dragCleanup = () => {
      document.removeEventListener('mousemove', onDocMove);
      document.removeEventListener('mouseup', onDocEnd);
      document.removeEventListener('touchmove', onDocMove);
      document.removeEventListener('touchend', onDocEnd);
    };

    // Attach start listeners directly to each drag handle
    container.querySelectorAll('.drag-handle').forEach(handle => {
      const startDrag = (e) => {
        dragRow = handle.closest('.feeding-time-row');
        if (!dragRow) return;
        startIdx = parseInt(dragRow.dataset.index);
        startY = getY(e);
        rowH = dragRow.offsetHeight + 6;
        dragRow.classList.add('dragging');
      };
      handle.addEventListener('mousedown', startDrag);
      handle.addEventListener('touchstart', startDrag, { passive: true });
    });
  },

  _updateThemePicker(mode) {
    document.querySelectorAll('.theme-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.theme === mode);
    });
    this._currentThemeMode = mode;
  },

  _saveFromUI() {
    const s = Storage.getSettings();
    const wasAway = s.awayMode;
    s.catName = document.getElementById('setting-cat-name').value.trim() || 'Bubloo';
    s.alarmEnabled = document.getElementById('setting-alarm-enabled').checked;
    s.awayMode = document.getElementById('setting-away-mode').checked;
    s.themeMode = this._currentThemeMode || s.themeMode || 'auto';
    s.nightStart = document.getElementById('setting-night-start').value;
    s.nightEnd = document.getElementById('setting-night-end').value;
    s.photoDir = document.getElementById('setting-photo-dir').value.trim();
    Storage.saveSettings(s);

    // When turning off away mode, mark all past feeding times as fed
    // so nothing shows as overdue from while we were away
    if (wasAway && !s.awayMode) {
      const now = new Date();
      const nowMinutes = now.getHours() * 60 + now.getMinutes();
      const times = s.feedingTimes.slice(0, s.feedCount);
      times.forEach(time => {
        const [h, m] = time.split(':').map(Number);
        if (h * 60 + m <= nowMinutes) {
          Storage.markFed(time);
        }
      });
    }
  },

  _confirm(message) {
    return new Promise(resolve => {
      const overlay = document.createElement('div');
      overlay.className = 'confirm-overlay';
      overlay.innerHTML = `
        <div class="confirm-box">
          <div class="confirm-text">${message}</div>
          <div class="confirm-buttons">
            <button class="btn btn-soft" id="confirm-no">Cancel</button>
            <button class="btn btn-accent" id="confirm-yes">Confirm</button>
          </div>
        </div>`;
      document.body.appendChild(overlay);
      overlay.querySelector('#confirm-yes').onclick = () => { document.body.removeChild(overlay); resolve(true); };
      overlay.querySelector('#confirm-no').onclick = () => { document.body.removeChild(overlay); resolve(false); };
    });
  },

  // ---- Events ----
  _bindEvents() {
    document.getElementById('screen-main').addEventListener('click', (e) => {
      if (e.target.closest('.settings-gear')) return;
      if (e.target.closest('.birdcam-btn')) return;
      this._showSettingsGear();
    });

    document.getElementById('btn-settings').addEventListener('click', (e) => {
      e.stopPropagation();
      this._hideSettingsGear();
      this.showScreen('settings');
    });

    // Bird Cam button
    const birdCamBtn = document.getElementById('btn-birdcam');
    if (birdCamBtn) {
      birdCamBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        BirdCam.open();
      });
    }
    document.getElementById('btn-birdcam-close')?.addEventListener('click', () => {
      // If the auto-show opened it, treat manual close as "not now" — don't
      // reopen until the next feed cycle starts.
      if (BirdCam.isAutoOpen()) this._birdCamUserDismissed = true;
      BirdCam.close();
    });
    document.getElementById('btn-birdcam-retry')?.addEventListener('click', () => BirdCam.retry());
    document.getElementById('btn-birdcam-audio')?.addEventListener('click', (e) => {
      e.stopPropagation();
      BirdCam.toggleAudio();
    });
    document.querySelectorAll('.birdcam-stream-btn').forEach(b => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        BirdCam.switchStream(b.dataset.stream);
      });
    });
    // Tap the video itself to start playback if autoplay was blocked
    document.getElementById('birdcam-video')?.addEventListener('click', (e) => {
      const v = e.currentTarget;
      if (v.paused) v.play().catch(() => {});
    });

    document.getElementById('btn-settings-back').addEventListener('click', () => {
      this._saveFromUI();
      this.showScreen('main');
      this._updateMainScreen();
    });

    document.getElementById('btn-dismiss').addEventListener('click', () => this._dismissAlarm());

    document.getElementById('btn-fed-early').addEventListener('click', (e) => {
      e.stopPropagation();
      const cd = Schedule.getCountdown();
      if (cd.nextTime && !cd.allDone) {
        Storage.markFed(cd.nextTime);
        this._updateMainScreen();
      }
    });

    document.getElementById('btn-feed-count-minus').addEventListener('click', () => {
      const s = Storage.getSettings();
      if (s.feedCount > 1) { s.feedCount--; Storage.saveSettings(s); document.getElementById('setting-feed-count').textContent = s.feedCount; this._renderFeedingTimes(s); }
    });
    document.getElementById('btn-feed-count-plus').addEventListener('click', () => {
      const s = Storage.getSettings();
      if (s.feedCount < 6) {
        s.feedingTimes.splice(0, 0, '00:00');
        s.feedCount++;
        Storage.saveSettings(s);
        document.getElementById('setting-feed-count').textContent = s.feedCount;
        this._renderFeedingTimes(s);
      }
    });
    document.getElementById('btn-slide-minus').addEventListener('click', () => {
      const s = Storage.getSettings();
      if (s.slideshowInterval > 3) { s.slideshowInterval -= (s.slideshowInterval > 10 ? 5 : 1); Storage.saveSettings(s); document.getElementById('setting-slideshow-interval').textContent = s.slideshowInterval; }
    });
    document.getElementById('btn-slide-plus').addEventListener('click', () => {
      const s = Storage.getSettings();
      if (s.slideshowInterval < 60) { s.slideshowInterval += (s.slideshowInterval >= 10 ? 5 : 1); Storage.saveSettings(s); document.getElementById('setting-slideshow-interval').textContent = s.slideshowInterval; }
    });

    document.getElementById('btn-start-slideshow').addEventListener('click', () => {
      this._saveFromUI();
      this.showScreen('slideshow');
    });
    document.getElementById('slideshow-image').addEventListener('click', () => this.showScreen('main'));
    document.getElementById('slideshow-empty')?.addEventListener('click', () => this.showScreen('main'));

    ['setting-alarm-enabled', 'setting-away-mode'].forEach(id => {
      document.getElementById(id).addEventListener('change', () => this._saveFromUI());
    });

    // Theme picker buttons
    document.querySelectorAll('.theme-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.theme;
        this._currentThemeMode = mode;
        this._updateThemePicker(mode);
        document.getElementById('night-times-row').style.display = mode === 'auto' ? '' : 'none';
        this._saveFromUI();
        this._applyTheme();
      });
    });
    ['setting-cat-name', 'setting-night-start', 'setting-night-end', 'setting-photo-dir'].forEach(id => {
      document.getElementById(id).addEventListener('change', () => this._saveFromUI());
    });

    document.getElementById('btn-preview-alarm')?.addEventListener('click', () => {
      this.showScreen('main');
      this._startPreviewCountdown(5);
    });

    document.getElementById('btn-reset-all').addEventListener('click', async () => {
      if (await this._confirm('Reset ALL settings to defaults?')) {
        Storage.resetAll();
        this._ensureDefaults();
        this._populateSettings();
        this._updateMainScreen();
      }
    });
  }
};

document.addEventListener('DOMContentLoaded', () => App.init());
