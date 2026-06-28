/* ============================================
   Clock — Digital + 24-hour day timeline
   ============================================ */

const Clock = {

  _ringBuilt: false,

  init() {
    this._buildClockRing();
  },

  // ---- Digital ----
  updateDigital() {
    const now = new Date();
    const h = String(now.getHours()).padStart(2, '0');
    const m = String(now.getMinutes()).padStart(2, '0');
    document.getElementById('clock-time').textContent = `${h}:${m}`;
    this._updateDate(now);
  },

  _updateDate(now) {
    const options = { weekday: 'long', month: 'long', day: 'numeric' };
    document.getElementById('clock-date').textContent =
      now.toLocaleDateString('en-US', options);
  },

  // Helper: inward-pointing unit normal at a given perimeter distance
  _inwardAt(path, distance, totalLen) {
    const p = path.getPointAtLength(distance);
    const ahead = path.getPointAtLength((distance + 0.5) % totalLen);
    const dx = ahead.x - p.x;
    const dy = ahead.y - p.y;
    const len = Math.hypot(dx, dy) || 1;
    return { p, nx: -dy / len, ny: dx / len };
  },

  // ---- 24-hour day timeline as a perimeter ring around the clock card ----
  _buildClockRing() {
    const path = document.getElementById('perimeter-path');
    const ticksG = document.getElementById('perimeter-ticks');
    const labelsG = document.getElementById('perimeter-labels');
    if (!path || !ticksG || !labelsG || this._ringBuilt) return;
    this._ringBuilt = true;

    const totalLen = path.getTotalLength();

    // 24 hour ticks; majors every 4 hours (where labels appear)
    for (let i = 0; i < 24; i++) {
      const distance = (i / 24) * totalLen;
      const isMajor = i % 6 === 0;
      const { p, nx, ny } = this._inwardAt(path, distance, totalLen);
      const tickLen = isMajor ? 32 : 18;

      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', p.x);
      line.setAttribute('y1', p.y);
      line.setAttribute('x2', p.x + nx * tickLen);
      line.setAttribute('y2', p.y + ny * tickLen);
      line.setAttribute('class', isMajor ? 'perimeter-tick perimeter-tick-major' : 'perimeter-tick');
      ticksG.appendChild(line);
    }

    // Labels every 4 hours, inset from the edge
    const LABEL_INSET = 70;
    for (let i = 0; i < 24; i += 6) {
      const distance = (i / 24) * totalLen;
      const { p, nx, ny } = this._inwardAt(path, distance, totalLen);
      const cx = p.x + nx * LABEL_INSET;
      const cy = p.y + ny * LABEL_INSET;

      const h12 = (i % 12) === 0 ? 12 : (i % 12);
      const ampm = i < 12 ? 'AM' : 'PM';

      const num = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      num.setAttribute('x', cx);
      num.setAttribute('y', cy - 12);
      num.setAttribute('class', 'perimeter-label-num');
      num.textContent = h12;
      labelsG.appendChild(num);

      const period = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      period.setAttribute('x', cx);
      period.setAttribute('y', cy + 19);
      period.setAttribute('class', 'perimeter-label-period');
      period.textContent = ampm;
      labelsG.appendChild(period);
    }
  },

  updateClockRing(feedingTimes) {
    const path = document.getElementById('perimeter-path');
    const outerPath = document.getElementById('perimeter-outer');
    if (!path || !outerPath) return;
    const totalLen = path.getTotalLength();
    const outerLen = outerPath.getTotalLength();

    const now = new Date();
    const totalMinNow = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
    const dayFraction = totalMinNow / (24 * 60);

    // Day progress arc on outer ring
    const progressEl = document.getElementById('perimeter-progress');
    if (progressEl) {
      const dayLen = Math.max(0, dayFraction * outerLen - 10);
      const gap = outerLen - dayLen;
      progressEl.setAttribute('stroke-dasharray', `${dayLen} ${gap}`);
      progressEl.setAttribute('stroke-dashoffset', `${-10}`);
    }

    // "Now" dot at leading edge of progress
    const nowDot = document.getElementById('now-dot');
    const nowBorder = document.getElementById('now-dot-border');
    if (nowDot && outerPath.getTotalLength) {
      const nowPos = outerPath.getPointAtLength(dayFraction * outerLen);
      nowDot.setAttribute('cx', nowPos.x);
      nowDot.setAttribute('cy', nowPos.y);
      if (nowBorder) {
        nowBorder.setAttribute('cx', nowPos.x);
        nowBorder.setAttribute('cy', nowPos.y);
      }
    }

    // Feeding markers as colored arc segments on the outer progress ring
    const feedG = document.getElementById('perimeter-feed-markers');
    if (!feedG) return;
    feedG.innerHTML = '';
    if (!feedingTimes) return;

    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    const todayLog = Storage.getTodayLog();
    const outerPathD = outerPath.getAttribute('d');
    let foundNext = false;

    feedingTimes.forEach(time => {
      const [hh, mm] = time.split(':').map(Number);
      const timeMinutes = hh * 60 + mm;
      const distance = (timeMinutes / (24 * 60)) * outerLen;
      const isFed = todayLog[time] && todayLog[time].fed;

      let cls, segLen;
      if (isFed || timeMinutes < nowMinutes) {
        cls = 'feed-past';
        segLen = 46;
      } else if (!foundNext) {
        cls = 'feed-next';
        segLen = 56;
        foundNext = true;
      } else {
        cls = 'feed-upcoming';
        segLen = 46;
      }

      const center = ((distance) % outerLen + outerLen) % outerLen;

      const seg = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      seg.setAttribute('d', outerPathD);
      seg.setAttribute('fill', 'none');
      seg.setAttribute('stroke-dasharray', `${segLen} ${outerLen - segLen}`);
      seg.setAttribute('stroke-dashoffset', `${-center + segLen / 2}`);
      seg.setAttribute('class', `perimeter-feed-tick ${cls}`);
      feedG.appendChild(seg);
    });
  },

  getTimeString() {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  }
};
