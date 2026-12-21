/* 수업관리 — 클라우드 동기화 (Google Apps Script 웹 앱 · JSONP 읽기 · text/plain POST 저장) */
(function () {
  const CC = window.CC;
  const U = CC.util;
  const C = CC.crypto;
  const CONFIG = CC.config;

  const LS_VAULT = 'cc_vault_v1';
  const LS_URL = 'cc_cloud_url';

  const S = CC.sync = {
    url: CONFIG.cloudUrl, key: CONFIG.syncKey, rev: 0,
    status: 'idle', lastSyncAt: 0, lastError: '',
    pushing: false, pending: false, pushTimer: null, persistTimer: null, pollTimer: null, retryTimer: null,
    pendingRemote: null, failCount: 0, started: false
  };
  try { const u = localStorage.getItem(LS_URL); if (u) S.url = u; } catch (_) {}

  // ---------- 이 기기의 암호화 보관함(localStorage) ----------
  S.loadLocal = function () {
    try {
      const raw = localStorage.getItem(LS_VAULT);
      if (!raw) return null;
      const o = JSON.parse(raw);
      if (o && o.env && typeof o.rev === 'number') return o;
    } catch (_) {}
    return null;
  };
  S.saveLocal = function (env, rev, dirty) {
    try { localStorage.setItem(LS_VAULT, JSON.stringify({ env: env, rev: rev, dirty: !!dirty, savedAt: Date.now() })); } catch (e) { console.warn('local save failed', e); }
  };
  S.clearLocal = function () { try { localStorage.removeItem(LS_VAULT); } catch (_) {} };
  S.setUrl = function (url) {
    S.url = String(url || '').trim();
    try { if (S.url) localStorage.setItem(LS_URL, S.url); else localStorage.removeItem(LS_URL); } catch (_) {}
  };

  // ---------- JSONP (읽기) ----------
  S.jsonp = function (params, timeoutMs) {
    return new Promise(function (resolve, reject) {
      if (!S.url) return reject(new Error('no-url'));
      const cb = '__cc_cb_' + Math.random().toString(36).slice(2, 10);
      const q = new URLSearchParams();
      Object.keys(params).forEach(function (k) { q.set(k, params[k]); });
      q.set('callback', cb);
      const s = document.createElement('script');
      let done = false;
      const timer = setTimeout(function () { if (!done) { done = true; cleanup(); reject(new Error('timeout')); } }, timeoutMs || 15000);
      function cleanup() {
        clearTimeout(timer);
        try { delete window[cb]; } catch (_) { window[cb] = undefined; }
        if (s.parentNode) s.parentNode.removeChild(s);
      }
      window[cb] = function (data) { if (done) return; done = true; cleanup(); resolve(data); };
      s.onerror = function () { if (done) return; done = true; cleanup(); reject(new Error('network')); };
      s.src = S.url + (S.url.indexOf('?') >= 0 ? '&' : '?') + q.toString();
      s.async = true;
      document.head.appendChild(s);
    });
  };

  // ---------- POST (저장 · 알림톡) ----------
  S.postJson = async function (payload, timeoutMs) {
    if (!S.url) throw new Error('no-url');
    const ctrl = new AbortController();
    const t = setTimeout(function () { ctrl.abort(); }, timeoutMs || 30000);
    try {
      const res = await fetch(S.url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
        redirect: 'follow', cache: 'no-store', signal: ctrl.signal
      });
      const txt = await res.text();
      try { return JSON.parse(txt); } catch (e) { throw new Error('bad-response'); }
    } finally { clearTimeout(t); }
  };

  S.ping = async function () {
    const r = await S.jsonp({ action: 'ping', _: Date.now() }, 12000);
    if (!r || !r.ok) throw new Error((r && r.error) || 'ping-failed');
    return r;
  };

  S.pullRemote = async function () {
    const r = await S.jsonp({ action: 'load', key: S.key, _: Date.now() }, 15000);
    if (!r || !r.ok) throw new Error((r && r.error) || 'load-failed');
    return r;
  };

  // ---------- 상태 표시 ----------
  S.setStatus = function (st) { S.status = st; S.refreshStatus(); };
  S.refreshStatus = function () { if (CC.app && CC.app.renderSyncPill) CC.app.renderSyncPill(); };
  S.statusText = function () {
    switch (S.status) {
      case 'syncing': return '☁ 저장 중…';
      case 'ok': return '☁ 동기화됨 · ' + (S.lastSyncAt ? U.relTime(S.lastSyncAt) : '방금');
      case 'offline': return '⚡ 오프라인 · 기기에 저장됨';
      case 'error': return '⚠ 동기화 오류 · 다시 시도';
      case 'pending': return '☁ 새 데이터 있어요 · 불러오기';
      case 'local': return '기기에만 저장';
      default: return '☁ 준비 중';
    }
  };

  // ---------- 원격 상태 적용(복호화 → 내 기기·화면 갱신) ----------
  S.applyRemote = async function (r) {
    const sess = CC.session;
    if (!sess) throw new Error('locked');
    if (!r || !r.rev || !r.blob) return false;
    const env = C.parseEnv(r.blob);
    if (!env) throw new Error('bad-blob');
    if (env.pinHash && env.pinHash !== sess.pinHash) { const e = new Error('pin-changed'); e.code = 'PIN_CHANGED'; throw e; }
    const tmp = await C.makeSession(sess.pin, env.salt);
    const st = await C.decryptWith(tmp, env);
    CC.session.salt = env.salt;
    CC.session.key = tmp.key;
    CC.session.pinHash = tmp.pinHash;
    CC.store.state = CC.store.normalize(st);
    S.rev = r.rev;
    S.status = 'ok'; S.lastSyncAt = Date.now(); S.lastError = ''; S.failCount = 0;
    S.saveLocal(env, r.rev, false);
    S.refreshStatus();
    return true;
  };

  S.handleServerAhead = async function () {
    const r = await S.pullRemote();
    if (r.rev > S.rev && r.blob) {
      await S.applyRemote(r);
      return true;
    }
    return false;
  };

  // ---------- 이 기기에 암호화 저장(디바운스) ----------
  S.schedulePersist = function () {
    clearTimeout(S.persistTimer);
    S.persistTimer = setTimeout(function () { S.persistNow(); }, 350);
  };

  S.persistNow = async function () {
    if (!CC.session || !CC.store.state) return null;
    try {
      const env = await C.encryptWith(CC.session, CC.store.state);
      S.saveLocal(env, S.rev, true);
      return env;
    } catch (e) { return null; }
  };

  // ---------- 저장(푸시) ----------
  S.schedulePush = function (delay) {
    clearTimeout(S.pushTimer);
    S.pushTimer = setTimeout(function () { S.push(); }, delay === undefined ? 900 : delay);
  };

  S.push = async function () {
    if (!CC.session || !CC.store.state) return;
    if (!S.url) { S.setStatus('local'); return; }
    if (S.pushing) { S.pending = true; return; }
    S.pushing = true; S.pending = false;
    clearTimeout(S.pushTimer); clearTimeout(S.retryTimer);
    S.setStatus('syncing');
    try {
      const env = await C.encryptWith(CC.session, CC.store.state);
      const blob = JSON.stringify(env);
      let summary = null;
      try { summary = CC.store.buildSummary(CC.store.state); } catch (_) {}
      const payload = { action: 'save', key: S.key, baseRev: S.rev, blob: blob, summary: summary, updatedAt: new Date().toISOString() };
      let res = null;
      try { res = await S.postJson(payload); } catch (e) { res = null; }

      if (res && res.ok) {
        S.rev = res.rev; S.failCount = 0; S.lastSyncAt = Date.now(); S.lastError = '';
        S.saveLocal(env, S.rev, false);
        S.setStatus('ok');
      } else if (res && res.conflict) {
        await S.handleServerAhead();
        CC.app && CC.app.onRemoteApplied && CC.app.onRemoteApplied(false);
        CC.app && CC.app.toast && CC.app.toast('다른 기기에서 수정한 최신 내용을 불러왔어요.', 'info');
      } else {
        // 응답을 못 읽었거나 실패 → 정말 저장됐는지 원격에서 확인
        const r = await S.pullRemote();
        if (r.rev > S.rev && r.blob === blob) {
          S.rev = r.rev; S.failCount = 0; S.lastSyncAt = Date.now(); S.lastError = '';
          S.saveLocal(env, S.rev, false);
          S.setStatus('ok');
        } else if (r.rev > S.rev) {
          await S.handleServerAhead();
          CC.app && CC.app.onRemoteApplied && CC.app.onRemoteApplied(false);
        } else {
          throw new Error((res && res.error) || 'save-failed');
        }
      }
    } catch (e) {
      if (e && e.code === 'PIN_CHANGED') {
        S.pushing = false;
        CC.app && CC.app.handlePinChanged && CC.app.handlePinChanged();
        return;
      }
      S.failCount++;
      S.lastError = String((e && e.message) || e);
      S.setStatus(navigator.onLine ? 'error' : 'offline');
      clearTimeout(S.retryTimer);
      S.retryTimer = setTimeout(function () { if (CC.session) S.push(); }, 6000);
    } finally {
      S.pushing = false;
      S.refreshStatus();
      if (S.pending) { S.pending = false; S.schedulePush(60); }
    }
  };

  // ---------- 주기적 읽기(다른 기기 변경 반영) ----------
  S.pollOnce = async function (manual) {
    if (!CC.session || !S.url || S.pushing) return;
    try {
      const r = await S.pullRemote();
      if (r.rev > S.rev) {
        if (!manual && CC.app && CC.app.isEditing && CC.app.isEditing()) {
          S.pendingRemote = r; S.setStatus('pending'); return;
        }
        await S.applyRemote(r);
        CC.app && CC.app.onRemoteApplied && CC.app.onRemoteApplied(!!manual);
      } else if (r.rev < S.rev) {
        S.schedulePush(50);
      } else {
        S.lastSyncAt = Date.now(); S.lastError = '';
        if (S.status !== 'syncing') S.setStatus('ok');
      }
    } catch (e) {
      if (e && e.code === 'PIN_CHANGED') { CC.app && CC.app.handlePinChanged && CC.app.handlePinChanged(); return; }
      S.lastError = String((e && e.message) || e);
      S.setStatus(navigator.onLine ? 'error' : 'offline');
    }
  };

  S.applyPendingRemote = async function () {
    if (!S.pendingRemote) return;
    const r = S.pendingRemote;
    S.pendingRemote = null;
    try {
      await S.applyRemote(r);
      CC.app && CC.app.onRemoteApplied && CC.app.onRemoteApplied(false);
      CC.app && CC.app.toast && CC.app.toast('다른 기기의 최신 내용을 불러왔어요.', 'info');
    } catch (e) {
      if (e && e.code === 'PIN_CHANGED') CC.app && CC.app.handlePinChanged && CC.app.handlePinChanged();
    }
  };

  // ---------- 폴링 / 이벤트 ----------
  S._wake = function () { if (!CC.session || document.hidden) return; S.pollOnce(false); };
  S._onVis = function () { if (!document.hidden) S._wake(); };
  S._onOnline = function () { if (!CC.session) return; if (S.status === 'offline' || S.status === 'error' || S.pending) S.push(); else S.pollOnce(false); };

  S.startPolling = function () {
    S.stopPolling();
    S.pollTimer = setInterval(function () { if (!document.hidden && CC.session && !S.pushing) S.pollOnce(false); }, 15000);
    window.addEventListener('focus', S._wake);
    document.addEventListener('visibilitychange', S._onVis);
    window.addEventListener('online', S._onOnline);
    S.started = true;
  };

  S.stopPolling = function () {
    if (S.pollTimer) clearInterval(S.pollTimer);
    S.pollTimer = null;
    clearTimeout(S.pushTimer); clearTimeout(S.retryTimer);
    window.removeEventListener('focus', S._wake);
    document.removeEventListener('visibilitychange', S._onVis);
    window.removeEventListener('online', S._onOnline);
    S.pending = false; S.pendingRemote = null; S.pushing = false;
    S.started = false;
  };

  // 다른 기기에서 PIN을 바꾼 경우: 새 PIN으로 원격을 열어 세션 갱신
  S.tryAdoptPin = async function (newPin) {
    let r;
    try { r = await S.pullRemote(); } catch (e) { return { ok: false, msg: '클라우드에 연결하지 못했어요.' }; }
    if (!r.blob) return { ok: false, msg: '클라우드에 저장된 데이터가 없어요.' };
    const env = C.parseEnv(r.blob);
    if (!env) return { ok: false, msg: '데이터를 읽지 못했어요.' };
    const h = await C.pinHashOf(newPin);
    if (h !== env.pinHash) return { ok: false, msg: '새 PIN이 맞지 않아요.' };
    let tmp;
    try {
      tmp = await C.makeSession(newPin, env.salt);
      await C.decryptWith(tmp, env);
    } catch (e) { return { ok: false, msg: 'PIN이 맞지 않아요.' }; }
    CC.session.pin = String(newPin); CC.session.salt = env.salt; CC.session.key = tmp.key; CC.session.pinHash = tmp.pinHash;
    await S.applyRemote(r);
    return { ok: true };
  };
})();
