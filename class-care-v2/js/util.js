/* 수업관리 — 공통 유틸 */
(function () {
  const CC = (window.CC = window.CC || {});

  const WEEK_KO = ['일', '월', '화', '수', '목', '금', '토'];
  const WEEK_FULL = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];
  const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]; // 월~일

  function pad2(n) { return String(n).padStart(2, '0'); }

  function todayStr(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function isDateStr(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')); }
  function isMonthStr(s) { return /^\d{4}-\d{2}$/.test(String(s || '')); }

  function parseDate(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    if (!m) return new Date();
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }

  function addDays(s, n) {
    const d = parseDate(s);
    d.setDate(d.getDate() + n);
    return todayStr(d);
  }

  function dow(s) { return parseDate(s).getDay(); }

  function daysBetween(a, b) {
    const da = parseDate(a), db = parseDate(b);
    return Math.round((db - da) / 86400000);
  }

  function fmtDateKo(s, withYear) {
    const d = parseDate(s);
    const base = (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + WEEK_FULL[d.getDay()];
    return withYear ? d.getFullYear() + '년 ' + base : base;
  }

  function fmtShort(s) {
    const d = parseDate(s);
    return (d.getMonth() + 1) + '/' + d.getDate() + ' (' + WEEK_KO[d.getDay()] + ')';
  }

  function fmtDateDot(s) {
    const d = parseDate(s);
    return d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate());
  }

  function monthOf(dateStr) { return String(dateStr || '').slice(0, 7); }
  function todayMonth() { return todayStr().slice(0, 7); }

  function addMonths(month, n) {
    const y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7));
    const d = new Date(y, m - 1 + n, 1);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1);
  }

  function monthLabel(month) {
    return month.slice(0, 4) + '년 ' + Number(month.slice(5, 7)) + '월';
  }

  function daysLabel(days) {
    const set = Array.isArray(days) ? days : [];
    const arr = WEEK_ORDER.filter(function (d) { return set.indexOf(d) >= 0; });
    return arr.length ? arr.map(function (d) { return WEEK_KO[d]; }).join('·') : '요일 미정';
  }

  function isScore(v) {
    return v !== null && v !== undefined && v !== '' && isFinite(Number(v));
  }

  function toScore(text) {
    const t = String(text == null ? '' : text).trim().replace(/점$/, '');
    if (!t) return null;
    if (!/^\d{1,3}(\.\d+)?$/.test(t)) return null;
    const n = Number(t);
    if (n < 0 || n > 100) return null;
    return n;
  }

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  // v2.0.0: Supabase 테이블의 uuid 기본키와 같은 형식의 UUID v4 를 만든다.
  function uuid4() {
    try {
      if (window.crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    } catch (_) {}
    const b = new Uint8Array(16);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(b);
    else { for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256); }
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = Array.from(b).map(function (x) { return x.toString(16).padStart(2, '0'); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  function isUuid(s) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s || ''));
  }

  function uid(prefix) { return uuid4(); }

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function debounce(fn, ms) {
    let t = null;
    return function () {
      const args = arguments, ctx = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(ctx, args); }, ms);
    };
  }

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function fmtTimeHM(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function relTime(iso) {
    if (!iso) return '';
    const t = (typeof iso === 'number') ? iso : new Date(iso).getTime();
    if (!t || isNaN(t)) return '';
    const diff = Date.now() - t;
    if (diff < 45000) return '방금';
    if (diff < 3600000) return Math.max(1, Math.round(diff / 60000)) + '분 전';
    const d = new Date(t);
    const now = new Date();
    if (todayStr(d) === todayStr(now)) return fmtTimeHM(iso);
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + fmtTimeHM(iso);
  }

  // datetime-local 값(2026-12-24T17:00) → '12월 24일 (목) 17:00'
  function fmtLocalDateTimeKo(v) {
    if (!v) return '';
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(v));
    if (!m) return String(v);
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return (Number(m[2])) + '월 ' + Number(m[3]) + '일 (' + WEEK_KO[d.getDay()] + ') ' + m[4] + ':' + m[5];
  }

  // 학부모 연락처에서 숫자만 정리
  function digitsOnly(s) { return String(s || '').replace(/[^0-9]/g, ''); }

  // 01012345678 → 010-1234-5678
  function fmtPhone(s) {
    let d = digitsOnly(s);
    if (d.length === 11) return d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7);
    if (d.length === 10) return d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6);
    return s || '';
  }

  // 중첩 경로 값 설정/조회: setPath(obj, 'a.b.c', v)
  function setPath(obj, path, value) {
    const parts = String(path).split('.');
    let cur = obj;
    for (let i = 0; i < parts.length - 1; i++) {
      if (typeof cur[parts[i]] !== 'object' || cur[parts[i]] === null) cur[parts[i]] = {};
      cur = cur[parts[i]];
    }
    cur[parts[parts.length - 1]] = value;
  }
  function getPath(obj, path) {
    const parts = String(path).split('.');
    let cur = obj;
    for (let i = 0; i < parts.length; i++) {
      if (cur == null) return undefined;
      cur = cur[parts[i]];
    }
    return cur;
  }

  CC.util = {
    WEEK_KO, WEEK_FULL, WEEK_ORDER, pad2, todayStr, isDateStr, isMonthStr, parseDate, addDays, dow, daysBetween,
    fmtDateKo, fmtShort, fmtDateDot, monthOf, todayMonth, addMonths, monthLabel, daysLabel,
    isScore, toScore, esc, uid, uuid4, isUuid, clone, debounce, fmtTimeHM, relTime, fmtLocalDateTimeKo,
    digitsOnly, fmtPhone, setPath, getPath
  };
})();
