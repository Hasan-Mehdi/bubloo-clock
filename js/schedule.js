/* ============================================
   Schedule — Time-based feeding schedule
   ============================================ */

const Schedule = {

  // Returns array of { time, status } for today
  // status: 'past' | 'next' | 'upcoming' | 'overdue'
  getTodaySchedule() {
    const settings = Storage.getSettings();
    const now = new Date();
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    const times = settings.feedingTimes.slice(0, settings.feedCount);
    const todayLog = Storage.getTodayLog();

    let foundNext = false;
    return times.map(time => {
      // If marked as fed (past or early), show as past
      if (todayLog[time] && todayLog[time].fed) {
        return { time, status: 'past' };
      }

      const [h, m] = time.split(':').map(Number);
      const timeMinutes = h * 60 + m;

      if (timeMinutes <= nowMinutes) {
        return { time, status: 'past' };
      }

      if (!foundNext) {
        foundNext = true;
        return { time, status: 'next' };
      }

      return { time, status: 'upcoming' };
    });
  },

  // Countdown to next feeding: { hours, minutes, seconds, overdue, allDone, nextTime }
  getCountdown() {
    const settings = Storage.getSettings();
    const times = settings.feedingTimes.slice(0, settings.feedCount);
    const now = new Date();
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    const todayLog = Storage.getTodayLog();

    // Find the next unfed future feeding
    let nextTime = null;
    for (const time of times) {
      if (todayLog[time] && todayLog[time].fed) continue;
      const [h, m] = time.split(':').map(Number);
      if (h * 60 + m > nowMinutes) {
        nextTime = time;
        break;
      }
    }

    if (!nextTime) {
      // No unfed future feeding. Check for recent unfed past feeding (overdue).
      let overdueTime = null;
      for (const time of times) {
        if (todayLog[time] && todayLog[time].fed) continue;
        const [h, m] = time.split(':').map(Number);
        const timeMinutes = h * 60 + m;
        if (timeMinutes <= nowMinutes) {
          if (nowMinutes - timeMinutes < 30) {
            overdueTime = time;
          } else {
            // Past the 30-min overdue window — auto-mark as fed
            Storage.markFed(time);
          }
        }
      }

      if (overdueTime) {
        const [lh, lm] = overdueTime.split(':').map(Number);
        const target = new Date();
        target.setHours(lh, lm, 0, 0);
        const diff = Math.abs(now.getTime() - target.getTime());
        const totalSec = Math.floor(diff / 1000);
        return {
          hours: Math.floor(totalSec / 3600),
          minutes: Math.floor((totalSec % 3600) / 60),
          seconds: totalSec % 60,
          overdue: true,
          allDone: false,
          nextTime: overdueTime,
        };
      }

      // All done — roll over to tomorrow's first feeding
      const firstTime = times[0];
      if (firstTime) {
        const [fh, fm] = firstTime.split(':').map(Number);
        const target = new Date();
        target.setDate(target.getDate() + 1);
        target.setHours(fh, fm, 0, 0);
        const diff = target.getTime() - now.getTime();
        const totalSec = Math.max(0, Math.floor(diff / 1000));
        return {
          hours: Math.floor(totalSec / 3600),
          minutes: Math.floor((totalSec % 3600) / 60),
          seconds: totalSec % 60,
          overdue: false,
          allDone: true,
          nextTime: firstTime,
        };
      }
      return { hours: 0, minutes: 0, seconds: 0, overdue: false, allDone: true };
    }

    const [h, m] = nextTime.split(':').map(Number);
    const target = new Date();
    target.setHours(h, m, 0, 0);
    const diff = target.getTime() - now.getTime();
    const totalSec = Math.max(0, Math.floor(diff / 1000));

    return {
      hours: Math.floor(totalSec / 3600),
      minutes: Math.floor((totalSec % 3600) / 60),
      seconds: totalSec % 60,
      overdue: false,
      allDone: false,
      nextTime,
    };
  },

  // Check if alarm should fire right now.
  // Returns the time slot if scheduled time has passed within the last 2 minutes
  // and not yet fed. App-level dedup (_alarmFiringFor + markFed) prevents repeats.
  // The 2-min window guards against missed ticks when Chrome throttles a backgrounded tab.
  shouldAlarm() {
    const settings = Storage.getSettings();
    if (!settings.alarmEnabled || settings.awayMode) return null;

    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const times = settings.feedingTimes.slice(0, settings.feedCount);
    const todayLog = Storage.getTodayLog();

    for (const time of times) {
      if (todayLog[time] && todayLog[time].fed) continue;
      const [h, m] = time.split(':').map(Number);
      const schedMin = h * 60 + m;
      if (nowMin >= schedMin && nowMin < schedMin + 2) {
        return time;
      }
    }
    return null;
  },

  formatTime(timeStr) {
    const [h, m] = timeStr.split(':').map(Number);
    const period = h >= 12 ? 'PM' : 'AM';
    const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
    return `${h12}:${String(m).padStart(2, '0')} ${period}`;
  },

  formatTimeShort(timeStr) {
    const [h, m] = timeStr.split(':').map(Number);
    const period = h >= 12 ? 'p' : 'a';
    const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
    if (m === 0) return `${h12}${period}`;
    return `${h12}:${String(m).padStart(2, '0')}${period}`;
  },

  formatCountdown(cd) {
    if (cd.allDone) return null;
    const h = String(cd.hours).padStart(2, '0');
    const m = String(cd.minutes).padStart(2, '0');
    const s = String(cd.seconds).padStart(2, '0');
    if (cd.hours > 0) return `${h}:${m}:${s}`;
    return `${m}:${s}`;
  }
};
