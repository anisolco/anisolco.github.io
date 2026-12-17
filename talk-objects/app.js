/* 말하면 사물이 뜨는 배경 — 1차 프로토타입
 * 말한 명사를 역방향 사전으로 찾아 이모지로 띄우고, 분류에 따라 배경 테마가 바뀝니다.
 */
(function () {
  'use strict';

  const NOUNS = window.TALK_NOUNS || [];
  const M = window.TalkMatch;
  const INDEX = M.buildIndex(NOUNS);
  const CAT_LABEL = {
    default: '기본', obj: '사물·도구', animal: '동물', food: '음식', nature: '자연',
    place: '장소·건물', transport: '교통', people: '사람·직업', body: '신체',
    feeling: '감정·상태', money: '돈·쇼핑', digital: '디지털·기기', sport: '스포츠·취미',
    school: '학교·수업', fashion: '의류·패션', abstract: '생각·추상'
  };
  /* 테마별로 아주 흐리게 깔 장식 모티프 */
  const MOTIFS = {
    default: ['✨', '☁️', '🌸', '·'],
    obj: ['✏️', '📎', '📌'],
    animal: ['🐾', '🌿', '☁️'],
    food: ['🍑', '🧈', '✦'],
    nature: ['🌿', '☁️', '🍃'],
    place: ['🏠', '🪟', '·'],
    transport: ['🚗', '☁️', '·'],
    people: ['🫶', '💬', '✦'],
    body: ['🫧', '💧', '·'],
    feeling: ['💗', '✨', '☁️'],
    money: ['🪙', '✦', '·'],
    digital: ['📱', '✨', '·'],
    sport: ['⚡', '🏃', '☁️'],
    school: ['📚', '✏️', '·'],
    fashion: ['👗', '✨', '·'],
    abstract: ['✦', '✧', '·', '✩']
  };

  const el = {
    app: document.getElementById('app'),
    stage: document.getElementById('stage'),
    motifs: document.getElementById('motifs'),
    badge: document.getElementById('badge'),
    badgeText: document.getElementById('badgeText'),
    topbar: document.getElementById('topbar'),
    pause: document.getElementById('btnPause'),
    clear: document.getElementById('btnClear'),
    theme: document.getElementById('btnTheme'),
    type: document.getElementById('btnType'),
    full: document.getElementById('btnFull'),
    start: document.getElementById('start'),
    startBtn: document.getElementById('btnStart'),
    startNote: document.getElementById('startNote'),
    sheet: document.getElementById('sheet'),
    sheetClose: document.getElementById('sheetClose'),
    typeInput: document.getElementById('typeInput'),
    typeSend: document.getElementById('typeSend'),
    typeClear: document.getElementById('typeClear'),
    themeMenu: document.getElementById('themeMenu'),
    focusDim: document.getElementById('focusDim'),
    toast: document.getElementById('toast'),
    bgs: [document.getElementById('bg0'), document.getElementById('bg1')]
  };

  const state = {
    items: new Map(),       // 표제어 → item
    order: [],
    recentCats: [],
    theme: 'default',
    manual: localStorage.getItem('talk.theme') || 'auto',
    started: false,
    paused: false,
    focus: null,
    level: -1,
    z: 10,
    bgActive: 0
  };

  const LEVELS = [
    { max: 3, r: 0.258 }, { max: 6, r: 0.232 }, { max: 10, r: 0.202 },
    { max: 16, r: 0.176 }, { max: 22, r: 0.155 }, { max: 30, r: 0.134 },
    { max: 40, r: 0.116 }, { max: 999, r: 0.101 }
  ];

  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

  /* ── 화면 크기 ─────────────────────────────── */
  function stageRect() {
    const r = el.stage.getBoundingClientRect();
    return { w: r.width, h: r.height, left: r.left, top: r.top };
  }
  function baseSize() {
    const { w, h } = stageRect();
    return Math.min(w, h * 0.5625);
  }
  function sizeFor(count) {
    const lv = LEVELS.findIndex((l) => count <= l.max);
    const base = baseSize();
    return { level: lv, sz: Math.round(base * LEVELS[lv].r) };
  }

  /* ── 배경 테마 ─────────────────────────────── */
  function applyTheme(cat, instant) {
    const key = MOTIFS[cat] ? cat : 'default';
    if (key === state.theme && !instant) return;
    state.theme = key;
    document.body.dataset.theme = key;

    const active = state.bgActive;
    const next = active === 0 ? 1 : 0;
    const a = el.bgs[active], b = el.bgs[next];
    b.className = 'bg t-' + key;
    b.classList.remove('is-on');
    // 강제 리플로우 후 크로스페이드
    void b.offsetWidth;
    b.classList.add('is-on');
    a.classList.remove('is-on');
    state.bgActive = next;

    renderMotifs(key, instant);
    markThemeMenu();
  }

  function renderMotifs(key, instant) {
    const paint = () => {
      const frag = document.createDocumentFragment();
      const set = MOTIFS[key] || MOTIFS.default;
      const n = key === 'abstract' ? 26 : 14;
      for (let i = 0; i < n; i++) {
        const s = document.createElement('span');
        s.textContent = pick(set);
        s.style.left = rand(2, 96).toFixed(2) + '%';
        s.style.top = rand(2, 94).toFixed(2) + '%';
        const big = key === 'abstract';
        s.style.fontSize = rand(big ? 9 : 12, big ? 22 : 30).toFixed(0) + 'px';
        s.style.setProperty('--mo', rand(big ? 0.35 : 0.04, big ? 0.7 : 0.09).toFixed(2));
        s.style.animationDuration = rand(11, 26).toFixed(1) + 's';
        s.style.animationDelay = '-' + rand(0, 12).toFixed(1) + 's';
        s.style.setProperty('--mx', rand(-14, 14).toFixed(1) + 'px');
        s.style.setProperty('--my', rand(-18, 18).toFixed(1) + 'px');
        frag.appendChild(s);
      }
      el.motifs.replaceChildren(frag);
      el.motifs.classList.toggle('abstract-mode', key === 'abstract');
      requestAnimationFrame(() => el.motifs.classList.remove('is-hidden'));
    };
    if (instant) { paint(); return; }
    el.motifs.classList.add('is-hidden');
    setTimeout(paint, 700);
  }

  /* ── 사물 띄우기 ───────────────────────────── */
  function currentLevel(count) { return sizeFor(count).level; }

  function addItem(n, provisional) {
    const key = n.w;
    const exist = state.items.get(key);
    if (exist) {
      exist.el.style.zIndex = ++state.z;
      if (exist.prov && !provisional) setProv(exist, false);
      popChip(exist, 1.16, 520);
      return exist;
    }

    const { level, sz } = sizeFor(state.items.size + 1);
    const drawSz = n.c === 'abstract' ? Math.round(sz * 0.9) : sz;
    const node = document.createElement('div');
    node.className = 'item' + (n.c === 'abstract' ? ' is-abstract' : '');
    node.dataset.key = key;
    node.style.setProperty('--sz', drawSz + 'px');
    node.style.setProperty('--dx', rand(-7, 7).toFixed(1) + 'px');
    node.style.setProperty('--dy', rand(-9, 9).toFixed(1) + 'px');
    node.style.setProperty('--dur', rand(5.5, 9.5).toFixed(2) + 's');
    node.style.setProperty('--delay', (-rand(0, 6)).toFixed(2) + 's');
    node.style.setProperty('--rot', rand(-7, 7).toFixed(1) + 'deg');
    node.style.zIndex = ++state.z;
    node.innerHTML =
      '<div class="float"><div class="chip">' +
      '<span class="emoji">' + n.e + '</span>' +
      '<span class="label">' + escapeHtml(n.said || n.w) + '</span>' +
      '</div></div>';
    el.stage.appendChild(node);

    const item = { key, el: node, sz: drawSz, prov: !!provisional, entry: n };
    state.items.set(key, item);
    state.order.push(key);

    if (provisional) setProv(item, true);
    placeNew(item);
    popChip(item, 1.14, 620);
    node.addEventListener('click', (ev) => { ev.stopPropagation(); toggleFocus(item); });

    const lv = currentLevel(state.items.size);
    el.stage.classList.toggle('dense', state.items.size > 14);
    if (lv !== state.level) { state.level = lv; relayout(); }
    return item;
  }

  function popChip(item, peak, ms) {
    const chip = item.el.querySelector('.chip');
    if (!chip || !chip.animate) return;
    chip.animate([
      { transform: 'scale(0.2)', opacity: 0 },
      { transform: 'scale(' + peak + ')', opacity: 1, offset: 0.55 },
      { transform: 'scale(0.96)', offset: 0.8 },
      { transform: 'scale(1)', opacity: 1 }
    ], { duration: ms, easing: 'cubic-bezier(.2,1.2,.32,1)' });
  }

  function setProv(item, on) {
    item.prov = on;
    item.el.classList.toggle('is-prov', on);
  }

  function removeItem(key, silent) {
    const it = state.items.get(key);
    if (!it) return;
    state.items.delete(key);
    state.order = state.order.filter((k) => k !== key);
    if (state.focus === it) state.focus = null;
    it.el.classList.add('is-gone');
    setTimeout(() => it.el.remove(), 420);
  }

  function bumpRecent(cat) {
    state.recentCats.push(cat);
    if (state.recentCats.length > 8) state.recentCats.shift();
  }

  function commit(list) {
    if (!list.length) return;
    for (const n of list) {
      addItem(n, false);
      bumpRecent(n.c);
    }
    updateTheme();
  }

  function updateTheme() {
    if (state.manual !== 'auto') { applyTheme(state.manual); return; }
    const cur = state.theme === 'default' ? null : state.theme;
    const next = M.pickThemeCategory(state.recentCats, cur);
    applyTheme(next || 'default');
  }

  /* ── 자유 배치 ─────────────────────────────── */
  function areaPx(count) {
    const { w, h } = stageRect();
    const n = count == null ? state.items.size : count;
    const shrinkY = n <= 3 ? 0.5 : n <= 6 ? 0.66 : n <= 10 ? 0.82 : 1;
    const shrinkX = n <= 3 ? 0.78 : n <= 6 ? 0.9 : 1;
    const cy = h * 0.49, cx = w * 0.5;
    return {
      x0: cx - w * 0.455 * shrinkX, x1: cx + w * 0.455 * shrinkX,
      y0: cy - h * 0.418 * shrinkY, y1: cy + h * 0.418 * shrinkY,
      w: w, h: h
    };
  }

  function itemSize(it) {
    const r = it.el.getBoundingClientRect();
    return { w: r.width || it.sz * 1.2, h: r.height || it.sz * 1.6 };
  }

  function radiusOf(it) {
    const s = itemSize(it);
    return Math.hypot(s.w, s.h) * 0.42;
  }

  function placeNew(it) {
    const a = areaPx(state.order.length);
    const r = radiusOf(it);
    const placed = [];
    for (const k of state.order) {
      const o = state.items.get(k);
      if (!o || o === it || !o.px) continue;
      placed.push({ x: o.px, y: o.py, r: radiusOf(o) });
    }
    const best = bestSpot(a, r, placed, state.order.length);
    it.px = best.x; it.py = best.y;
    it.el.style.left = ((best.x / a.w) * 100).toFixed(2) + '%';
    it.el.style.top = ((best.y / a.h) * 100).toFixed(2) + '%';
  }

  function bestSpot(a, r, placed, index) {
    let best = null, bestScore = -Infinity;
    const n = placed.length ? 44 : 1;
    for (let i = 0; i < n; i++) {
      const x = rand(a.x0 + r * 0.85, a.x1 - r * 0.85);
      const y = rand(a.y0 + r * 0.85, a.y1 - r * 0.85);
      let score = placed.length ? Infinity : 0;
      // 개수가 적을 땐 여유 있게, 많을 땐 살짝 겹치게
      const overlap = placed.length <= 8 ? 0.92 : placed.length <= 14 ? 0.78 : 0.64;
      for (const p of placed) {
        const d = Math.hypot(x - p.x, y - p.y) - (r + p.r) * overlap;
        if (d < score) score = d;
      }
      // 가운데로 모이게(가장자리 공백 방지)
      const cx = a.w / 2, cy = (a.y0 + a.y1) / 2;
      score -= Math.hypot(x - cx, y - cy) * 0.3;
      if (score > bestScore) { bestScore = score; best = { x, y }; }
    }
    if (!best) best = { x: (a.x0 + a.x1) / 2, y: (a.y0 + a.y1) / 2 };
    return best;
  }

  function relayout() {
    const a = areaPx(state.order.length);
    const placed = [];
    const list = state.order.map((k) => state.items.get(k)).filter(Boolean);
    // 새 크기 적용
    const { sz } = sizeFor(list.length);
    list.forEach((it) => {
      it.sz = sz;
      it.el.style.setProperty('--sz', sz + 'px');
    });
    void el.stage.offsetWidth;
    for (const it of list) {
      const r = radiusOf(it);
      const best = bestSpot(a, r, placed, placed.length);
      placed.push({ x: best.x, y: best.y, r });
      it.px = best.x; it.py = best.y;
      it.el.style.left = ((best.x / a.w) * 100).toFixed(2) + '%';
      it.el.style.top = ((best.y / a.h) * 100).toFixed(2) + '%';
    }
  }

  /* ── 톡 눌러 확대 ──────────────────────────── */
  function toggleFocus(item) {
    if (state.focus === item) { clearFocus(); return; }
    clearFocus();
    state.focus = item;
    const zoom = Math.max(2.6, Math.min(4.2, (baseSize() * 0.46) / item.sz));
    item.el.style.setProperty('--zoom', zoom.toFixed(2));
    item.el.classList.add('is-focus');
    item.el.style.zIndex = 9000;
    el.app.classList.add('has-focus');
  }

  function clearFocus() {
    if (!state.focus) return;
    const it = state.focus;
    it.el.classList.remove('is-focus');
    it.el.style.zIndex = ++state.z;
    state.focus = null;
    el.app.classList.remove('has-focus');
  }

  function clearAll() {
    clearFocus();
    const list = state.order.slice();
    list.forEach((k, i) => setTimeout(() => removeItem(k), i * 28));
    state.recentCats.length = 0;
    setTimeout(() => {
      if (!state.items.size) { state.level = -1; updateTheme(); }
    }, list.length * 28 + 460);
  }

  /* ── 음성 인식 ─────────────────────────────── */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let sr = null;
  let restartTimer = null;
  let provMap = new Map(); // resultIndex → Set(key)

  function setBadge(text, mode) {
    el.badgeText.textContent = text;
    el.badge.dataset.mode = mode || '';
  }

  function startRecognition() {
    if (!SR) {
      setBadge('텍스트 모드', 'warn');
      el.startNote.textContent = '이 브라우저는 음성 인식을 지원하지 않아요. ⌨️ 버튼으로 텍스트 테스트를 써 주세요.';
      return;
    }
    if (state.paused) return;
    if (!sr) {
      sr = new SR();
      sr.lang = 'ko-KR';
      sr.continuous = true;
      sr.interimResults = true;
      sr.maxAlternatives = 1;

      sr.onstart = () => setBadge('듣는 중', 'live');
      sr.onresult = onResult;
      sr.onerror = (ev) => {
        const e = ev.error;
        if (e === 'no-speech' || e === 'aborted') return;
        if (e === 'not-allowed' || e === 'service-not-allowed') {
          state.paused = true;
          setBadge('마이크 차단됨', 'warn');
          el.pause.textContent = '▶';
          showNote('마이크 권한이 꺼져 있어요. 주소창 자물쇠 → 마이크 허용 후 다시 시도해 주세요.');
        } else if (e === 'network') {
          setBadge('연결 오류 · 재시도', 'warn');
        } else {
          setBadge('인식 오류', 'warn');
        }
      };
      sr.onend = () => {
        if (!state.paused && state.started) {
          clearTimeout(restartTimer);
          restartTimer = setTimeout(() => { try { sr.start(); } catch (e) {} }, 320);
        } else if (state.paused) {
          setBadge('일시정지', 'paused');
        }
      };
    }
    try { sr.start(); } catch (e) { /* 이미 시작됨 */ }
    setBadge('듣는 중', 'live');
  }

  function onResult(ev) {
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const res = ev.results[i];
      const text = res[0] && res[0].transcript || '';
      const found = M.extract(text, INDEX);
      if (res.isFinal) {
        releaseProv(i, found);
        if (found.length) commit(found);
      } else {
        previewProv(i, found);
      }
    }
  }

  let provTimers = new Map();
  function previewProv(idx, found) {
    const keep = new Set();
    for (const n of found) {
      keep.add(n.w);
      if (!state.items.has(n.w)) addItem(n, true);
    }
    provMap.set(idx, keep);
    clearTimeout(provTimers.get(idx));
    provTimers.set(idx, setTimeout(() => {
      if (!provMap.has(idx)) return;
      const keys = provMap.get(idx) || new Set();
      for (const k of keys) {
        const it = state.items.get(k);
        if (it && it.prov) removeItem(k);
      }
      provMap.delete(idx);
    }, 5200));
  }

  function releaseProv(idx, found) {
    const keys = provMap.get(idx);
    if (keys) {
      const finalKeys = new Set(found.map((n) => n.w));
      for (const k of keys) {
        if (!finalKeys.has(k)) {
          const it = state.items.get(k);
          if (it && it.prov) removeItem(k);
        }
      }
      provMap.delete(idx);
      clearTimeout(provTimers.get(idx));
      provTimers.delete(idx);
    }
  }

  function stopRecognition() {
    clearTimeout(restartTimer);
    if (sr) { try { sr.stop(); } catch (e) {} }
  }

  /* ── UI ────────────────────────────────────── */
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  let noteTimer = null;
  function showNote(text) {
    if (el.startNote) {
      el.startNote.textContent = text;
      el.startNote.classList.add('is-visible');
    }
    if (el.toast) {
      el.toast.textContent = text;
      el.toast.classList.add('is-visible');
    }
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => {
      if (el.startNote) el.startNote.classList.remove('is-visible');
      if (el.toast) el.toast.classList.remove('is-visible');
    }, 6500);
  }

  function togglePause() {
    state.paused = !state.paused;
    if (state.paused) {
      stopRecognition();
      setBadge('일시정지', 'paused');
      el.pause.textContent = '▶';
    } else {
      startRecognition();
      el.pause.textContent = '⏸';
    }
  }

  function enterFullscreen() {
    const d = document.documentElement;
    if (document.fullscreenElement) {
      if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
      return;
    }
    const fn = d.requestFullscreen || d.webkitRequestFullscreen;
    if (!fn) return;
    try {
      const r = fn.call(d);
      if (r && r.catch) r.catch(() => {});
    } catch (e) { /* 무시 */ }
  }

  function buildThemeMenu() {
    const keys = ['auto'].concat(Object.keys(CAT_LABEL));
    el.themeMenu.innerHTML = keys.map((k) =>
      '<button class="theme-opt" data-theme="' + k + '">' +
      '<span class="sw t-' + (k === 'auto' ? 'default' : k) + '"></span>' +
      '<span>' + (k === 'auto' ? '자동 (말한 주제 따라)' : CAT_LABEL[k]) + '</span>' +
      '</button>').join('');
    el.themeMenu.addEventListener('click', (ev) => {
      const b = ev.target.closest('.theme-opt');
      if (!b) return;
      state.manual = b.dataset.theme;
      localStorage.setItem('talk.theme', state.manual);
      if (state.manual === 'auto') updateTheme(); else applyTheme(state.manual);
      el.themeMenu.hidden = true;
      markThemeMenu();
    });
  }
  function markThemeMenu() {
    el.themeMenu.querySelectorAll('.theme-opt').forEach((b) => {
      b.classList.toggle('on', b.dataset.theme === (state.manual === 'auto' ? 'auto' : state.theme));
    });
  }

  /* 상단 버튼 — 손이 닿으면 또렷하게, 4초 뒤 다시 반투명 */
  let dimTimer = null;
  function wake() {
    el.topbar.classList.add('awake');
    clearTimeout(dimTimer);
    dimTimer = setTimeout(() => el.topbar.classList.remove('awake'), 4000);
  }

  /* 길게 누르면 전체 지우기 */
  let pressTimer = null, pressed = false;
  function onDown(ev) {
    wake();
    if (ev.target.closest('.btn, .sheet, .theme-menu, .start, .item')) return;
    pressed = false;
    pressTimer = setTimeout(() => { pressed = true; clearAll(); }, 620);
  }
  function onUp() { clearTimeout(pressTimer); }

  function bind() {
    el.startBtn.addEventListener('click', () => {
      state.started = true;
      el.start.classList.add('is-hidden');
      enterFullscreen();
      setTimeout(() => startRecognition(), 120);
      wake();
    });

    el.pause.addEventListener('click', (e) => { e.stopPropagation(); togglePause(); wake(); });
    el.clear.addEventListener('click', (e) => { e.stopPropagation(); clearAll(); wake(); });
    el.full.addEventListener('click', (e) => { e.stopPropagation(); enterFullscreen(); wake(); });
    el.type.addEventListener('click', (e) => {
      e.stopPropagation();
      el.sheet.hidden = !el.sheet.hidden;
      if (!el.sheet.hidden) setTimeout(() => el.typeInput.focus(), 60);
      wake();
    });
    el.theme.addEventListener('click', (e) => {
      e.stopPropagation();
      el.themeMenu.hidden = !el.themeMenu.hidden;
      markThemeMenu();
      wake();
    });
    el.sheetClose.addEventListener('click', () => { el.sheet.hidden = true; });
    el.typeSend.addEventListener('click', () => { sendText(); });
    el.typeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendText(); });
    el.typeClear.addEventListener('click', () => clearAll());

    el.stage.addEventListener('pointerdown', onDown);
    el.stage.addEventListener('pointerup', onUp);
    el.stage.addEventListener('pointercancel', onUp);
    el.stage.addEventListener('pointermove', (e) => { if (Math.abs(e.movementX) + Math.abs(e.movementY) > 6) clearTimeout(pressTimer); });
    // 배경(사물 아닌 곳)을 누르면 확대 해제
    el.stage.addEventListener('click', () => { if (state.focus) clearFocus(); });

    document.addEventListener('click', (ev) => {
      if (!ev.target.closest('#themeMenu, #btnTheme')) el.themeMenu.hidden = true;
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && state.started && !state.paused) { /* 백그라운드에선 브라우저가 끊음 */ }
    });
    window.addEventListener('resize', () => { if (state.items.size) relayout(); });
    document.addEventListener('pointerdown', wake, { passive: true });
  }

  function sendText() {
    const text = el.typeInput.value.trim();
    if (!text) return;
    const found = M.extract(text, INDEX);
    if (found.length) commit(found);
    el.typeInput.value = '';
  }

  /* ── 첫 화면 안내 ──────────────────────────── */
  function init() {
    buildThemeMenu();
    bind();
    applyTheme(state.manual === 'auto' ? 'default' : state.manual, true);
    wake();

    const notes = [];
    if (!SR) notes.push('이 브라우저는 음성 인식을 지원하지 않아요. ⌨️ 버튼으로 텍스트 테스트를 써 주세요.');
    if (location.protocol === 'file:') notes.push('지금은 로컬 파일로 열려 있어 마이크가 동작하지 않을 수 있어요. HTTPS 주소로 열어 주세요.');
    if (!window.isSecureContext && location.protocol !== 'file:') notes.push('HTTPS에서만 마이크를 쓸 수 있어요.');
    el.startNote.textContent = notes[0] || '폰 크롬에서 열고 마이크를 허용해 주세요.';
    if (notes.length) el.startNote.classList.add('is-visible');
    if (!SR) setBadge('텍스트 모드', 'warn');

    window.__talk = {
      addText: (t) => { const f = M.extract(t, INDEX); if (f.length) commit(f); return f.map((x) => x.e); },
      clear: clearAll,
      pause: () => { if (!state.paused) togglePause(); },
      resume: () => { if (state.paused) togglePause(); },
      setTheme: (k) => {
        state.manual = k;
        if (k === 'auto') { updateTheme(); return state.theme; }
        applyTheme(k, true); return state.theme;
      },
      hideStart: () => el.start.classList.add('is-hidden'),
      showStart: () => el.start.classList.remove('is-hidden'),
      focusFirst: () => { const k = state.order[state.order.length - 1]; if (k) toggleFocus(state.items.get(k)); },
      unfocus: clearFocus,
      count: () => state.items.size,
      items: () => state.order.slice(),
      theme: () => state.theme,
      recentCats: () => state.recentCats.slice(),
      screenshotReady: true
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
