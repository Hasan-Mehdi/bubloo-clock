/* ============================================
   Storage — localStorage wrapper
   ============================================ */

const Storage = {

  KEYS: {
    SETTINGS: 'bubloo_settings',
    FEEDING_LOG: 'bubloo_feeding_log',
  },

  _defaults: {
    catName: 'Bubloo',
    feedCount: 6,
    feedingTimes: ['05:45', '09:00', '12:00', '15:00', '18:00', '20:30'],
    alarmEnabled: true,
    autoNight: true,
    nightStart: '22:00',
    nightEnd: '06:00',
    slideshowInterval: 10,
    photoDir: '/home/pi/cat-photos',
    awayMode: false,
    themeMode: 'auto',
  },

  getSettings() {
    try {
      const raw = localStorage.getItem(this.KEYS.SETTINGS);
      if (!raw) return { ...this._defaults };
      return { ...this._defaults, ...JSON.parse(raw) };
    } catch {
      return { ...this._defaults };
    }
  },

  saveSettings(settings) {
    // Always keep feeding times in chronological order
    if (settings.feedingTimes) {
      settings.feedingTimes.sort((a, b) => {
        const [ah, am] = a.split(':').map(Number);
        const [bh, bm] = b.split(':').map(Number);
        return (ah * 60 + am) - (bh * 60 + bm);
      });
    }
    localStorage.setItem(this.KEYS.SETTINGS, JSON.stringify(settings));
  },

  updateSetting(key, value) {
    const s = this.getSettings();
    s[key] = value;
    this.saveSettings(s);
    return s;
  },

  // Feeding log: { "2024-01-15": { "07:00": { fed: true, fedAt: "07:05:23" }, ... } }
  getFeedingLog() {
    try {
      const raw = localStorage.getItem(this.KEYS.FEEDING_LOG);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  },

  _saveFeedingLog(log) {
    localStorage.setItem(this.KEYS.FEEDING_LOG, JSON.stringify(log));
  },

  getTodayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  },

  getTodayLog() {
    const log = this.getFeedingLog();
    const today = this.getTodayKey();
    return log[today] || {};
  },

  markFed(timeSlot) {
    const log = this.getFeedingLog();
    const today = this.getTodayKey();
    if (!log[today]) log[today] = {};
    const now = new Date();
    const stamp = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
    log[today][timeSlot] = { fed: true, fedAt: stamp };
    this._saveFeedingLog(log);
  },

  clearTodayLog() {
    const log = this.getFeedingLog();
    const today = this.getTodayKey();
    delete log[today];
    this._saveFeedingLog(log);
  },

  resetAll() {
    localStorage.removeItem(this.KEYS.SETTINGS);
    localStorage.removeItem(this.KEYS.FEEDING_LOG);
  },

  // Prune logs older than 30 days
  pruneOldLogs() {
    const log = this.getFeedingLog();
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 30);
    const cutoffKey = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, '0')}-${String(cutoff.getDate()).padStart(2, '0')}`;
    let changed = false;
    for (const key of Object.keys(log)) {
      if (key < cutoffKey) {
        delete log[key];
        changed = true;
      }
    }
    if (changed) this._saveFeedingLog(log);
  }
};
