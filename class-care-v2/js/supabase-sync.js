/* 수업관리 (Class Care) v2.1.0 — Supabase 다중 사용자 동기화
 * ----------------------------------------------------------------------------
 *  · 이메일/비밀번호 로그인 · 개인용 시작하기(초대 코드 없이 새 공간) · 초대 코드로 선생님 가입 (auth)
 *  · 행(row) 단위 upsert / delete 동기화 — 통째 JSON 덮어쓰기 없음
 *      (classes · students · lessons · records · retests · makeups · grammar_exams · report_states)
 *  · Supabase Realtime 구독 — 다른 선생님이 입력하면 현재 화면에 실시간 반영
 *  · RLS 보호 — 원장(admin)은 학원 전체 / 선생님(teacher)은 배정된 반만 (전부 schema.sql 정책으로 강제)
 *  · service_role 키는 쓰지 않습니다. 브라우저에는 anon(publishable) 키만.
 * ----------------------------------------------------------------------------
 *  전역으로 CC.sb(= CC.sync) 를 제공합니다. app.js 는 CC.sync 로 사용.
 */
(function () {
  const CC = window.CC = window.CC || {};
  const U = CC.util;
  const D = CC.store;
  const CFG = CC.config;

  const LS_CFG = 'cc_sb_config_v1';
  const LS_PENDING = 'cc_sb_pending_v1';
  const SB_CDN = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js';
  const TABLES = ['classes', 'students', 'lessons', 'records', 'retests', 'makeups', 'grammar_exams', 'report_states'];

  // 테이블별 upsert 충돌 기준과 기준 키(자연키) — 행 단위 동기화의 열쇠
  const TABLE_CFG = {
    classes:      { conflict: 'id', key: function (r) { return r.id; }, updated: true },
    students:     { conflict: 'id', key: function (r) { return r.id; }, updated: true },
    lessons:      { conflict: 'class_id,lesson_date', key: function (r) { return r.class_id + '|' + r.lesson_date; }, updated: true, by: true },
    records:      { conflict: 'class_id,student_id,lesson_date', key: function (r) { return r.class_id + '|' + r.student_id + '|' + r.lesson_date; }, updated: true, by: true },
    retests:      { conflict: 'class_id,student_id,lesson_date,test_kind', key: function (r) { return r.class_id + '|' + r.student_id + '|' + r.lesson_date + '|' + r.test_kind; }, updated: true, by: true },
    makeups:      { conflict: 'class_id,student_id,absent_date', key: function (r) { return r.class_id + '|' + r.student_id + '|' + r.absent_date; }, updated: true, by: true },
    grammar_exams:{ conflict: 'class_id,student_id,month_key,exam_no', key: function (r) { return r.class_id + '|' + r.student_id + '|' + r.month_key + '|' + r.exam_no; }, updated: true },
    report_states:{ conflict: 'class_id,student_id,kind,period_key', key: function (r) { return r.class_id + '|' + r.student_id + '|' + r.kind + '|' + r.period_key; }, updated: true, by: true }
  };

  const S = CC.sb = CC.sync = {
    client: null, url: '', key: '',
    user: null, profile: null, academy: null,
    ready: false,
    status: 'idle', lastSyncAt: 0, lastError: '', realtime: '',
    pushing: false, pending: false, pushTimer: null, retryTimer: null, pollTimer: null,
    pendingRemote: false, remoteQueue: [],
    baseline: null, channel: null, started: false,
    admin: { loaded: false, loading: false, error: '', teachers: [], assignments: [], invites: [] }
  };

  const esc = U.esc;

  function nowIso() { return new Date().toISOString(); }
  function myId() { return S.profile ? S.profile.id : null; }
  function myAcademy() { return S.profile ? S.profile.academy_id : null; }
  function byId(id) { return document.getElementById(id); }

  // ==========================================================================
  // 1. 설정 (config.js 또는 이 브라우저에 저장한 값)
  // ==========================================================================
  function readCfg() {
    let url = String(CFG.supabaseUrl || '').trim();
    let key = String(CFG.supabaseAnonKey || '').trim();
    try {
      const raw = localStorage.getItem(LS_CFG);
      if (raw) {
        const o = JSON.parse(raw);
        if (!url && o && o.url) url = String(o.url).trim();
        if (!key && o && o.key) key = String(o.key).trim();
      }
    } catch (_) {}
    url = url.replace(/\/+$/, '');
    return { url: url, key: key, configured: !!(url && key) };
  }

  function saveCfg(url, key) {
    try { localStorage.setItem(LS_CFG, JSON.stringify({ url: url, key: key, savedAt: Date.now() })); } catch (_) {}
  }

  function jwtRole(key) {
    try {
      const parts = String(key).split('.');
      if (parts.length !== 3) return '';
      let b = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      while (b.length % 4) b += '=';
      const json = JSON.parse(atob(b));
      return json && json.role ? String(json.role) : '';
    } catch (_) { return ''; }
  }

  function validateCfgInput(url, key) {
    url = String(url || '').trim().replace(/\/+$/, '');
    key = String(key || '').trim();
    if (!/^https:\/\/[a-z0-9][a-z0-9-]*\.supabase\.co$/i.test(url)) {
      return { ok: false, msg: 'Project URL 형식이 아니에요. https://xxxxx.supabase.co 를 넣어 주세요.' };
    }
    if (!key) return { ok: false, msg: 'anon / publishable key 를 넣어 주세요.' };
    if (jwtRole(key) === 'service_role' || /service_role/i.test(key)) {
      return { ok: false, msg: 'service_role (secret) 키예요! 공개용 anon / publishable 키를 넣어 주세요.' };
    }
    return { ok: true, url: url, key: key };
  }

  // ==========================================================================
  // 2. SDK 로드 · 클라이언트 생성
  // ==========================================================================
  function loadSdk() {
    if (window.supabase && typeof window.supabase.createClient === 'function') return Promise.resolve();
    return new Promise(function (resolve, reject) {
      const s = document.createElement('script');
      s.src = SB_CDN;
      s.async = true;
      s.onload = function () {
        if (window.supabase && typeof window.supabase.createClient === 'function') resolve();
        else reject(new Error('SDK_LOAD_FAILED'));
      };
      s.onerror = function () { reject(new Error('SDK_LOAD_FAILED')); };
      document.head.appendChild(s);
    });
  }

  async function initClient() {
    if (S.client) return S.client;
    const c = readCfg();
    if (!c.configured) return null;
    await loadSdk();
    S.url = c.url; S.key = c.key;
    S.client = window.supabase.createClient(c.url, c.key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    return S.client;
  }

  // ==========================================================================
  // 3. 상태 표시 (app.js 상단 '☁ 동기화' 알약)
  // ==========================================================================
  function setStatus(st) { S.status = st; refreshStatus(); }
  function refreshStatus() {
    if (CC.app && typeof CC.app.renderSyncPill === 'function') CC.app.renderSyncPill();
  }
  S.setStatus = setStatus;
  S.refreshStatus = refreshStatus;
  S.statusText = function () {
    switch (S.status) {
      case 'syncing': return '☁ 저장 중…';
      case 'ok': return '☁ 동기화됨 · ' + (S.lastSyncAt ? U.relTime(S.lastSyncAt) : '방금');
      case 'offline': return '⚡ 오프라인 · 다시 연결되면 저장';
      case 'error': return '⚠ 동기화 오류 · 다시 시도';
      case 'pending': return '☁ 새 데이터 있어요 · 반영 대기';
      default: return '☁ 준비 중';
    }
  };

  // ==========================================================================
  // 4. 인증 화면 (설정 안내 · 로그인 · 초대 가입 · 학원 만들기 · 온보딩 · 비밀번호 재설정)
  // ==========================================================================
  function brandHtml() {
    return '<div class="lock-brand">'
      + '<div class="brand-mark lg" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.2 4.2L19 6.5"/></svg></div>'
      + '<div><div class="lock-name">수업관리</div><div class="lock-sub">CLASS CARE · v' + esc(CFG.appVersion) + '</div></div></div>';
  }

  function authShell(inner, foot) {
    const el = byId('auth'); if (!el) return;
    el.innerHTML = '<div class="lock-deco d1"></div><div class="lock-deco d2"></div>'
      + '<div class="lock-card auth-card">' + brandHtml() + inner + '</div>'
      + '<div class="lock-copy">' + (foot || '학원 PC · 집 · 폰 어디서 열어도 같은 데이터 · 선생님별 계정으로 안전하게') + '</div>';
    el.hidden = false;
  }

  function hideAuth() {
    const el = byId('auth');
    if (el) { el.hidden = true; el.innerHTML = ''; }
  }

  function setAuthMsg(msg, ok) {
    const el = byId('authMsg');
    if (!el) return;
    el.textContent = msg || '';
    el.className = 'lock-msg' + (ok ? ' ok' : '');
  }

  function busy(btn, on, busyText) {
    if (!btn) return;
    if (on) { btn.dataset.label = btn.textContent; btn.disabled = true; btn.textContent = busyText || '처리 중…'; }
    else { btn.disabled = false; btn.textContent = btn.dataset.label || btn.textContent; }
  }

  function mapAuthError(err) {
    const raw = String((err && (err.message || err.error_description || err.msg)) || err || '');
    const m = raw.toLowerCase();
    if (m.indexOf('invalid login credentials') >= 0) return '이메일 또는 비밀번호가 맞지 않아요.';
    if (m.indexOf('email not confirmed') >= 0) return '이메일 인증을 먼저 해 주세요. 받은 메일함의 확인 링크를 눌러 주세요.';
    if (m.indexOf('user already registered') >= 0 || m.indexOf('already been registered') >= 0) return '이미 가입된 이메일이에요. [로그인]으로 들어와 주세요.';
    if (m.indexOf('password should be at least') >= 0 || m.indexOf('password is too short') >= 0) return '비밀번호는 6자 이상으로 정해 주세요.';
    if (m.indexOf('unable to validate email') >= 0 || m.indexOf('invalid email') >= 0 || m.indexOf('email address is invalid') >= 0) return '이메일 주소 형식을 확인해 주세요.';
    if (m.indexOf('rate limit') >= 0 || m.indexOf('too many') >= 0 || m.indexOf('over_email_send_rate_limit') >= 0) return '요청이 잠시 제한됐어요. 1분 뒤 다시 시도해 주세요.';
    if (m.indexOf('invalid_code') >= 0) return '초대 코드가 맞지 않아요. 코드를 다시 확인해 주세요.';
    if (m.indexOf('code_used') >= 0) return '이미 사용된 초대 코드예요. 중등 담당선생님께 새 코드를 받아 주세요.';
    if (m.indexOf('code_expired') >= 0) return '초대 코드가 만료됐어요. 중등 담당선생님께 새 코드를 받아 주세요.';
    if (m.indexOf('already_profile') >= 0) return '이미 공간에 연결된 계정이에요.';
    if (m.indexOf('academy_name_required') >= 0) return '공간 이름을 입력해 주세요.';
    if (m.indexOf('weak_password') >= 0) return '비밀번호는 6자 이상으로 정해 주세요.';
    if (m.indexOf('could not find the table') >= 0 || m.indexOf('pgrst205') >= 0) return 'Supabase 에 아직 표(schema.sql)가 없어요. SQL Editor 에서 supabase/schema.sql 을 먼저 실행해 주세요.';
    if (m.indexOf('could not find the function') >= 0 || m.indexOf('pgrst202') >= 0) return 'Supabase 함수(schema.sql)가 아직 없어요. SQL Editor 에서 supabase/schema.sql 을 먼저 실행해 주세요.';
    if (m.indexOf('failed to fetch') >= 0 || m.indexOf('networkerror') >= 0 || m.indexOf('load failed') >= 0) return '서버에 연결하지 못했어요. 인터넷과 Supabase 설정을 확인해 주세요.';
    return raw || '문제가 생겼어요. 다시 시도해 주세요.';
  }

  // ---------- 4.1 Supabase 첫 설정 안내 (config 비어 있을 때) ----------
  function renderConfigAuth(msg) {
    authShell(
      '<h1 class="lock-title">Supabase 연결만 하면 시작할 수 있어요</h1>'
      + '<p class="lock-desc">수업관리 v2 는 <b>Supabase 무료 프로젝트</b>에 학원 데이터를 저장해요.<br>아래 두 값을 한 번만 넣어 주세요.</p>'
      + '<ol class="auth-steps">'
      + '<li><b>supabase.com</b> → New project → 플랜 <b>Free</b> · 리전 <b>Northeast Asia (Seoul)</b></li>'
      + '<li>SQL Editor 에 <code>supabase/schema.sql</code> 전체를 붙여넣고 <b>Run</b></li>'
      + '<li>Project Settings → API 에서 <b>Project URL</b> 과 <b>anon / publishable key</b> 복사</li>'
      + '</ol>'
      + '<form id="cfgForm" autocomplete="off">'
      + '<label class="auth-field"><span>Project URL</span><input id="cfgUrl" class="auth-inp" type="url" placeholder="https://xxxxxxxx.supabase.co" spellcheck="false" autocomplete="off"></label>'
      + '<label class="auth-field"><span>anon / publishable key</span><input id="cfgKey" class="auth-inp" type="text" placeholder="eyJhbGciOi… 또는 sb_publishable_…" spellcheck="false" autocomplete="off"></label>'
      + '<div id="authMsg" class="lock-msg" role="alert">' + esc(msg || '') + '</div>'
      + '<button type="submit" class="btn btn-sage btn-lg lock-btn" id="cfgSubmit">저장하고 시작</button>'
      + '</form>'
      + '<div class="lock-foot auth-links"><button type="button" class="linklike" id="cfgCopy">config.js 에 붙여넣을 코드 복사</button><span class="dot-sep">·</span><a class="linklike" href="SUPABASE_SETUP.md" target="_blank" rel="noopener">설치 안내 보기</a></div>'
      + '<p class="auth-warn">⚠️ <b>service_role (secret)</b> 키는 절대 넣지 마세요. 공개용 <b>anon / publishable</b> 키만 필요해요.</p>',
      '값은 이 브라우저에만 저장되거나 config.js 에 넣을 수 있어요 · 나중에 배포할 때 config.js 에 같은 값을 넣으면 모든 선생님이 함께 써요'
    );

    const form = byId('cfgForm');
    if (form) form.addEventListener('submit', function (e) {
      e.preventDefault();
      const url = (byId('cfgUrl') || {}).value || '';
      const key = (byId('cfgKey') || {}).value || '';
      const v = validateCfgInput(url, key);
      if (!v.ok) { setAuthMsg(v.msg); return; }
      saveCfg(v.url, v.key);
      location.reload();
    });
    const cp = byId('cfgCopy');
    if (cp) cp.addEventListener('click', async function () {
      const url = (byId('cfgUrl') || {}).value || '';
      const key = (byId('cfgKey') || {}).value || '';
      const v = validateCfgInput(url, key);
      if (!v.ok) { setAuthMsg(v.msg); return; }
      const snippet = "  supabaseUrl: '" + v.url + "',\n  supabaseAnonKey: '" + v.key + "',";
      let ok = false;
      try { await navigator.clipboard.writeText(snippet); ok = true; } catch (_) {}
      if (!ok) {
        const ta = document.createElement('textarea'); ta.value = snippet; ta.style.position = 'fixed'; ta.style.left = '-9999px';
        document.body.appendChild(ta); ta.select();
        try { ok = document.execCommand('copy'); } catch (_) {}
        document.body.removeChild(ta);
      }
      setAuthMsg(ok ? 'config.js 에 붙여넣을 두 줄을 복사했어요.' : '복사하지 못했어요. 직접 선택해 복사해 주세요.', ok);
    });
  }

  function renderSdkFail(msg) {
    authShell(
      '<h1 class="lock-title">연결 프로그램을 불러오지 못했어요</h1>'
      + '<p class="lock-desc">Supabase 라이브러리(CDN)를 불러오지 못했어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.</p>'
      + '<div id="authMsg" class="lock-msg" role="alert">' + esc(msg || '') + '</div>'
      + '<button type="button" class="btn btn-sage btn-lg lock-btn" id="sdkRetry">다시 시도</button>'
    );
    const b = byId('sdkRetry');
    if (b) b.addEventListener('click', function () { location.reload(); });
  }

  // ---------- 4.2 로그인 · 개인용 시작하기 · 초대 코드로 합류 (v2.1.0) ----------
  function tabBtn(key, label, cur) {
    return '<button type="button" class="auth-tab' + (cur === key ? ' active' : '') + '" data-authtab="' + key + '">' + label + '</button>';
  }

  // v2.1.0: 개인용 시작하기 — 공간 이름을 비워 두면 '{이름}의 수업관리' 로 만든다 (RPC 는 이름이 꼭 필요해서 기본값을 채워 보낸다)
  function personalAcademyName(typed, name) {
    const t = String(typed || '').trim();
    if (t) return t;
    const n = String(name || '').trim();
    return n ? (n + '의 수업관리') : '내 수업관리';
  }

  function demoLinkHtml() {
    return '<a class="linklike" href="?demo=1" target="_blank" rel="noopener">예시 화면 먼저 보기</a>';
  }

  function renderLoginAuth(opts) {
    opts = opts || {};
    let tab = opts.tab || 'login';
    if (tab === 'create') tab = 'personal'; // v2.0.x 의 '학원 만들기' 탭 이름 호환
    const pre = opts.prefill || {};
    let inner = '<h1 class="lock-title">선생님, 반가워요.</h1>'
      + '<p class="lock-desc">이메일과 비밀번호로 로그인해요. 처음이면 <b>개인용 시작하기</b>로 내 공간을 만들고, 같은 학원 선생님은 <b>초대 코드</b>로 합류해요.</p>'
      + '<div class="auth-tabs" role="tablist">' + tabBtn('login', '로그인', tab) + tabBtn('personal', '개인용 시작하기', tab) + tabBtn('join', '초대 코드로 합류', tab) + '</div>';

    if (tab === 'login') {
      inner += '<form id="loginForm" autocomplete="on">'
        + '<label class="auth-field"><span>이메일</span><input id="loginEmail" class="auth-inp" type="email" autocomplete="username" placeholder="teacher@example.com" value="' + esc(pre.email || '') + '"></label>'
        + '<label class="auth-field"><span>비밀번호</span><input id="loginPw" class="auth-inp" type="password" autocomplete="current-password" placeholder="비밀번호"></label>'
        + '<div id="authMsg" class="lock-msg" role="alert">' + esc(opts.msg || '') + '</div>'
        + '<button type="submit" class="btn btn-sage btn-lg lock-btn" id="loginSubmit">로그인</button>'
        + '</form>'
        + '<p class="auth-hint">처음이면 <b>[개인용 시작하기]</b>로 내 공간을 만들고, 같은 학원 선생님은 <b>[초대 코드로 합류]</b>로 들어와요.</p>';
    } else if (tab === 'join') {
      inner += '<form id="joinForm" autocomplete="on">'
        + '<label class="auth-field"><span>초대 코드</span><input id="joinCode" class="auth-inp code" type="text" spellcheck="false" autocomplete="off" placeholder="예: CC-7K3M-9QDX" value="' + esc(pre.code || opts.inviteCode || '') + '"></label>'
        + '<label class="auth-field"><span>선생님 이름 (표시 이름)</span><input id="joinName" class="auth-inp" type="text" placeholder="예: 김하늘" value="' + esc(pre.displayName || '') + '"></label>'
        + '<label class="auth-field"><span>이메일</span><input id="joinEmail" class="auth-inp" type="email" autocomplete="username" placeholder="teacher@example.com" value="' + esc(pre.email || '') + '"></label>'
        + '<label class="auth-field"><span>비밀번호 (6자 이상)</span><input id="joinPw" class="auth-inp" type="password" autocomplete="new-password" placeholder="6자 이상"></label>'
        + '<label class="auth-field"><span>비밀번호 확인</span><input id="joinPw2" class="auth-inp" type="password" autocomplete="new-password" placeholder="한 번 더 입력"></label>'
        + '<div id="authMsg" class="lock-msg" role="alert">' + esc(opts.msg || '') + '</div>'
        + '<button type="submit" class="btn btn-sage btn-lg lock-btn" id="joinSubmit">가입하고 합류하기</button>'
        + '</form>'
        + '<p class="auth-hint">같은 학원 선생님용이에요. 초대 코드에 <b>배정된 반</b>만 보여요. 학원의 다른 반·학생 정보는 열람·수정할 수 없어요.</p>';
    } else {
      inner += '<form id="personalForm" autocomplete="on">'
        + '<div class="auth-lead"><b>개인용 시작하기</b> · 초대 코드 없이 내 공간을 새로 만들어요</div>'
        + '<label class="auth-field"><span>이름 (표시 이름)</span><input id="personalName" class="auth-inp" type="text" placeholder="예: 김하늘" value="' + esc(pre.displayName || '') + '"></label>'
        + '<label class="auth-field"><span>이메일</span><input id="personalEmail" class="auth-inp" type="email" autocomplete="username" placeholder="teacher@example.com" value="' + esc(pre.email || '') + '"></label>'
        + '<label class="auth-field"><span>비밀번호 (6자 이상)</span><input id="personalPw" class="auth-inp" type="password" autocomplete="new-password" placeholder="6자 이상"></label>'
        + '<label class="auth-field"><span>비밀번호 확인</span><input id="personalPw2" class="auth-inp" type="password" autocomplete="new-password" placeholder="한 번 더 입력"></label>'
        + '<label class="auth-field"><span>공간 이름 <em>(선택)</em></span><input id="personalSpace" class="auth-inp" type="text" placeholder="비워 두면 \'' + esc(personalAcademyName('', pre.displayName || '')) + '\'" value="' + esc(pre.academyName || '') + '"></label>'
        + '<div id="authMsg" class="lock-msg" role="alert">' + esc(opts.msg || '') + '</div>'
        + '<button type="submit" class="btn btn-sage btn-lg lock-btn" id="personalSubmit">내 공간 만들고 시작하기</button>'
        + '</form>'
        + '<p class="auth-hint">초대 코드가 필요 없어요. 내 공간이 따로 만들어지고 <b>내 반·학생·점수</b>는 다른 사람에게 보이지 않아요.</p>';
    }

    inner += '<div class="lock-foot auth-links">'
      + (tab === 'login' ? '<button type="button" class="linklike" id="btnForgot">비밀번호를 잊었나요?</button><span class="dot-sep">·</span>' : '')
      + demoLinkHtml() + '</div>';

    const host = esc(String(S.url || '').replace(/^https:\/\//, ''));
    authShell(inner, (host ? '연결됨 · ' + host + ' · ' : '') + 'Class Care v' + esc(CFG.appVersion));

    Array.prototype.forEach.call(document.querySelectorAll('#auth [data-authtab]'), function (b) {
      b.addEventListener('click', function () { renderLoginAuth({ tab: b.getAttribute('data-authtab'), inviteCode: opts.inviteCode, msg: '' }); });
    });

    if (tab === 'login') {
      const form = byId('loginForm');
      form.addEventListener('submit', async function (e) {
        e.preventDefault();
        const email = ((byId('loginEmail') || {}).value || '').trim();
        const pw = (byId('loginPw') || {}).value || '';
        if (!email) { setAuthMsg('이메일을 입력해 주세요.'); return; }
        if (!pw) { setAuthMsg('비밀번호를 입력해 주세요.'); return; }
        const btn = byId('loginSubmit'); busy(btn, true, '로그인 중…'); setAuthMsg('');
        try {
          const res = await S.client.auth.signInWithPassword({ email: email, password: pw });
          if (res.error) throw res.error;
          await bootstrapUser();
        } catch (err) { setAuthMsg(mapAuthError(err)); busy(btn, false); }
      });
      const fg = byId('btnForgot');
      fg.addEventListener('click', async function () {
        const email = ((byId('loginEmail') || {}).value || '').trim();
        if (!email) { setAuthMsg('비밀번호를 찾을 이메일을 먼저 입력해 주세요.'); return; }
        setAuthMsg('');
        try {
          await S.resetPassword(email);
          setAuthMsg('비밀번호 재설정 메일을 보냈어요. 메일함의 링크를 눌러 새 비밀번호를 정해 주세요.', true);
        } catch (err) { setAuthMsg(mapAuthError(err)); }
      });
    } else if (tab === 'join') {
      const form = byId('joinForm');
      form.addEventListener('submit', async function (e) {
        e.preventDefault();
        const code = ((byId('joinCode') || {}).value || '').trim().toUpperCase();
        const name = ((byId('joinName') || {}).value || '').trim();
        const email = ((byId('joinEmail') || {}).value || '').trim();
        const pw = (byId('joinPw') || {}).value || '';
        const pw2 = (byId('joinPw2') || {}).value || '';
        if (!/^[A-Z0-9-]{6,24}$/.test(code)) { setAuthMsg('초대 코드를 확인해 주세요. (예: CC-7K3M-9QDX)'); return; }
        if (!name) { setAuthMsg('선생님 이름을 입력해 주세요.'); return; }
        if (!email) { setAuthMsg('이메일을 입력해 주세요.'); return; }
        if (pw.length < 6) { setAuthMsg('비밀번호는 6자 이상으로 정해 주세요.'); return; }
        if (pw !== pw2) { setAuthMsg('비밀번호 확인이 서로 달라요.'); return; }
        const btn = byId('joinSubmit'); busy(btn, true, '가입 중…'); setAuthMsg('');
        try {
          savePending({ mode: 'join', code: code, displayName: name });
          const res = await S.client.auth.signUp({ email: email, password: pw });
          if (res.error) throw res.error;
          if (!res.data || !res.data.session) {
            renderLoginAuth({ tab: 'login', prefill: { email: email }, msg: '확인 메일을 보냈어요. 메일함의 링크를 누른 뒤 이 화면에서 로그인하면 초대 코드로 합류돼요.' });
            return;
          }
          await acceptInviteWithSession(code, name);
        } catch (err) { setAuthMsg(mapAuthError(err)); busy(btn, false); }
      });
    } else {
      const nmEl = byId('personalName');
      const spEl = byId('personalSpace');
      if (nmEl && spEl) nmEl.addEventListener('input', function () {
        spEl.placeholder = '비워 두면 \'' + personalAcademyName('', nmEl.value) + '\'';
      });
      const form = byId('personalForm');
      form.addEventListener('submit', async function (e) {
        e.preventDefault();
        const name = ((byId('personalName') || {}).value || '').trim();
        const email = ((byId('personalEmail') || {}).value || '').trim();
        const pw = (byId('personalPw') || {}).value || '';
        const pw2 = (byId('personalPw2') || {}).value || '';
        const space = ((byId('personalSpace') || {}).value || '').trim();
        if (!name) { setAuthMsg('이름을 입력해 주세요.'); return; }
        if (!email) { setAuthMsg('이메일을 입력해 주세요.'); return; }
        if (pw.length < 6) { setAuthMsg('비밀번호는 6자 이상으로 정해 주세요.'); return; }
        if (pw !== pw2) { setAuthMsg('비밀번호 확인이 서로 달라요.'); return; }
        const academyName = personalAcademyName(space, name);
        const btn = byId('personalSubmit'); busy(btn, true, '만드는 중…'); setAuthMsg('');
        try {
          savePending({ mode: 'personal', academyName: space, displayName: name });
          const res = await S.client.auth.signUp({ email: email, password: pw });
          if (res.error) throw res.error;
          if (!res.data || !res.data.session) {
            renderLoginAuth({ tab: 'login', prefill: { email: email }, msg: '확인 메일을 보냈어요. 메일함의 링크를 누른 뒤 이 화면에서 로그인하면 내 공간 만들기가 이어져요.' });
            return;
          }
          await createAcademyWithSession(academyName, name);
        } catch (err) { setAuthMsg(mapAuthError(err)); busy(btn, false); }
      });
    }
  }

  function savePending(obj) { try { localStorage.setItem(LS_PENDING, JSON.stringify(obj || {})); } catch (_) {} }
  function loadPending() { try { const r = localStorage.getItem(LS_PENDING); return r ? JSON.parse(r) : null; } catch (_) { return null; } }
  function clearPending() { try { localStorage.removeItem(LS_PENDING); } catch (_) {} }

  // ---------- 4.3 로그인은 됐지만 아직 profile 이 없을 때: 개인용 시작하기(새 공간) / 초대 코드로 합류 ----------
  function renderOnboarding(msg) {
    const pend = loadPending() || {};
    const email = (S.user && S.user.email) || '';
    const isPersonal = pend.mode === 'personal' || pend.mode === 'create';
    const preName = isPersonal ? (pend.displayName || '') : '';
    authShell(
      '<h1 class="lock-title">공간 설정을 마무리해요</h1>'
      + '<p class="lock-desc"><b>' + esc(email || '') + '</b> 계정으로 로그인했어요.<br>혼자 쓰면 <b>개인용</b>으로 새 공간을 만들고, 같은 학원 선생님이면 초대 코드로 합류하세요.</p>'
      + '<div class="auth-onboard">'
      + '<div class="auth-onboard-box"><h4>① 개인용 시작하기 · 새 공간 만들기</h4>'
      + '<label class="auth-field"><span>이름 (표시 이름)</span><input id="obAdminName" class="auth-inp" type="text" placeholder="예: 김하늘" value="' + esc(preName) + '"></label>'
      + '<label class="auth-field"><span>공간 이름 <em>(선택)</em></span><input id="obAcademy" class="auth-inp" type="text" placeholder="비워 두면 \'' + esc(personalAcademyName('', preName)) + '\'" value="' + esc(isPersonal ? (pend.academyName || '') : '') + '"></label>'
      + '<button type="button" class="btn btn-sage auth-block-btn" id="obCreateBtn">내 공간 만들고 시작하기</button></div>'
      + '<div class="auth-onboard-box"><h4>② 같은 학원 선생님 · 초대 코드로 합류</h4>'
      + '<label class="auth-field"><span>초대 코드</span><input id="obCode" class="auth-inp code" type="text" spellcheck="false" placeholder="예: CC-7K3M-9QDX" value="' + esc(pend.mode === 'join' ? (pend.code || '') : '') + '"></label>'
      + '<label class="auth-field"><span>선생님 이름</span><input id="obName" class="auth-inp" type="text" placeholder="예: 김하늘" value="' + esc(pend.mode === 'join' ? (pend.displayName || '') : '') + '"></label>'
      + '<button type="button" class="btn btn-navy auth-block-btn" id="obJoinBtn">초대 코드로 합류하기</button></div>'
      + '</div>'
      + '<div id="authMsg" class="lock-msg" role="alert">' + esc(msg || '') + '</div>'
      + '<div class="lock-foot auth-links"><button type="button" class="linklike" id="obLogout">다른 계정으로 로그인</button><span class="dot-sep">·</span>' + demoLinkHtml() + '</div>'
    );

    const obNm = byId('obAdminName');
    const obSp = byId('obAcademy');
    if (obNm && obSp) obNm.addEventListener('input', function () {
      obSp.placeholder = '비워 두면 \'' + personalAcademyName('', obNm.value) + '\'';
    });
    const cb = byId('obCreateBtn');
    cb.addEventListener('click', async function () {
      const name = ((byId('obAdminName') || {}).value || '').trim();
      const space = ((byId('obAcademy') || {}).value || '').trim();
      if (!name) { setAuthMsg('이름을 입력해 주세요.'); return; }
      busy(cb, true, '만드는 중…'); setAuthMsg('');
      try { await createAcademyWithSession(personalAcademyName(space, name), name); }
      catch (err) { setAuthMsg(mapAuthError(err)); busy(cb, false); }
    });
    const jb = byId('obJoinBtn');
    jb.addEventListener('click', async function () {
      const code = ((byId('obCode') || {}).value || '').trim().toUpperCase();
      const name = ((byId('obName') || {}).value || '').trim();
      if (!/^[A-Z0-9-]{6,24}$/.test(code)) { setAuthMsg('초대 코드를 확인해 주세요. (예: CC-7K3M-9QDX)'); return; }
      if (!name) { setAuthMsg('선생님 이름을 입력해 주세요.'); return; }
      busy(jb, true, '합류하는 중…'); setAuthMsg('');
      try { await acceptInviteWithSession(code, name); }
      catch (err) { setAuthMsg(mapAuthError(err)); busy(jb, false); }
    });
    const lo = byId('obLogout');
    lo.addEventListener('click', async function () {
      try { await S.client.auth.signOut(); } catch (_) {}
      S.user = null;
      renderLoginAuth({ msg: '' });
    });
  }

  // ---------- 4.4 비밀번호 재설정 링크로 들어왔을 때 ----------
  function renderRecovery() {
    authShell(
      '<h1 class="lock-title">새 비밀번호를 정해 주세요</h1>'
      + '<p class="lock-desc">이메일로 받은 링크로 들어왔어요. 앞으로 쓸 새 비밀번호를 입력해 주세요.</p>'
      + '<form id="recoverForm" autocomplete="off">'
      + '<label class="auth-field"><span>새 비밀번호 (6자 이상)</span><input id="recPw" class="auth-inp" type="password" autocomplete="new-password" placeholder="6자 이상"></label>'
      + '<label class="auth-field"><span>새 비밀번호 확인</span><input id="recPw2" class="auth-inp" type="password" autocomplete="new-password" placeholder="한 번 더 입력"></label>'
      + '<div id="authMsg" class="lock-msg" role="alert"></div>'
      + '<button type="submit" class="btn btn-sage btn-lg lock-btn" id="recSubmit">비밀번호 바꾸고 시작</button>'
      + '</form>'
    );
    const form = byId('recoverForm');
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      const pw = (byId('recPw') || {}).value || '';
      const pw2 = (byId('recPw2') || {}).value || '';
      if (pw.length < 6) { setAuthMsg('비밀번호는 6자 이상으로 정해 주세요.'); return; }
      if (pw !== pw2) { setAuthMsg('비밀번호 확인이 서로 달라요.'); return; }
      const btn = byId('recSubmit'); busy(btn, true, '바꾸는 중…'); setAuthMsg('');
      try {
        const res = await S.client.auth.updateUser({ password: pw });
        if (res.error) throw res.error;
        try { history.replaceState(null, '', location.pathname + location.search); } catch (_) {}
        await bootstrapUser();
      } catch (err) { setAuthMsg(mapAuthError(err)); busy(btn, false); }
    });
  }

  // ---------- 4.5 인증 후 부트스트랩 ----------
  async function createAcademyWithSession(academyName, name) {
    const r = await S.client.rpc('create_academy_and_admin', { p_academy_name: academyName, p_display_name: name });
    if (r.error) throw r.error;
    await bootstrapUser();
  }

  async function acceptInviteWithSession(code, name) {
    const r = await S.client.rpc('accept_teacher_invite', { p_code: String(code || '').trim().toUpperCase(), p_display_name: name });
    if (r.error) throw r.error;
    await bootstrapUser();
  }

  async function bootstrapUser() {
    const ures = await S.client.auth.getUser();
    if (ures.error || !ures.data || !ures.data.user) {
      renderLoginAuth({ msg: '로그인 정보를 확인하지 못했어요. 다시 로그인해 주세요.' });
      return false;
    }
    S.user = ures.data.user;
    const pres = await S.client.from('profiles').select('*').eq('id', S.user.id).maybeSingle();
    if (pres.error) throw pres.error;
    if (!pres.data) { renderOnboarding(''); return false; }
    if (pres.data.active === false) {
      try { await S.client.auth.signOut(); } catch (_) {}
      S.user = null;
      renderLoginAuth({ msg: '비활성화된 계정이에요. 중등 담당선생님께 문의해 주세요.' });
      return false;
    }
    const ares = await S.client.from('academies').select('*').eq('id', pres.data.academy_id).single();
    if (ares.error) throw ares.error;
    S.profile = pres.data;
    S.academy = ares.data;
    CC.session = { user: S.user, profile: S.profile, academy: S.academy, role: S.profile.role };
    await S.loadAll();
    S.ready = true;
    S.pendingRemote = false; S.remoteQueue = [];
    S.subscribeRealtime();
    startAutoRefresh();
    hideAuth();
    clearPending();
    setStatus('ok');
    if (CC.app && typeof CC.app.onSignedIn === 'function') CC.app.onSignedIn();
    if (S.profile.role === 'admin') setTimeout(function () { S.refreshAdminData(); }, 250);
    return true;
  }

  S.bootAuth = async function (inviteCode) {
    try { await initClient(); }
    catch (e) { renderSdkFail(mapAuthError(e)); return; }
    const c = readCfg();
    if (!c.configured || !S.client) { renderConfigAuth(''); return; }

    const isRecovery = /type=recovery/.test(location.hash || '');
    try {
      const { data } = await S.client.auth.getSession();
      if (isRecovery && data && data.session) { renderRecovery(); return; }
      if (data && data.session && data.session.user) {
        await bootstrapUser();
        return;
      }
    } catch (e) { console.warn('session check failed', e); }

    if (inviteCode) renderLoginAuth({ tab: 'join', inviteCode: String(inviteCode).toUpperCase() });
    else renderLoginAuth({ tab: 'login' });
  };

  // ==========================================================================
  // 5. 행(row) ↔ 앱 상태(state) 변환
  // ==========================================================================
  function numOrNull(v) { return U.isScore(v) ? Number(v) : null; }

  function classFromRow(r) {
    const sc = r.schedule_json || {}; const meta = r.meta || {};
    const ps = meta.passScore === undefined || meta.passScore === null ? 80 : meta.passScore;
    return {
      id: r.id, name: r.name || '', days: Array.isArray(sc.days) ? sc.days.map(Number) : [], time: sc.time || '',
      passScore: ps,
      // v2.1.4: 과목별 통과 기준 점수 — classes.meta(jsonb) 안에 함께 저장하므로 DB 스키마 변경 없음.
      //   예전 반(meta에 passScore만 있음)은 세 과목 모두 passScore로 시작한다.
      passWord: meta.passWord === undefined || meta.passWord === null ? ps : meta.passWord,
      passReading: meta.passReading === undefined || meta.passReading === null ? ps : meta.passReading,
      passGrammar: meta.passGrammar === undefined || meta.passGrammar === null ? ps : meta.passGrammar,
      memo: meta.memo || '', isSample: !!meta.isSample,
      // v2.1.2: 문제집 이름 4칸 — classes.meta(jsonb) 안에 함께 저장하므로 DB 스키마 변경 없음
      bookWord: String(meta.bookWord || ''), bookReading: String(meta.bookReading || ''), bookGrammar: String(meta.bookGrammar || ''), bookWriting: String(meta.bookWriting || ''),
      createdAt: r.created_at, updatedAt: r.updated_at
    };
  }
  function studentFromRow(r) {
    const meta = r.meta || {};
    return {
      id: r.id, classId: r.class_id, name: r.name || '', phone: r.parent_phone || '', note: r.note || '',
      active: r.active !== false, isSample: !!meta.isSample, createdAt: r.created_at, updatedAt: r.updated_at
    };
  }
  function lessonFromRow(r) {
    const hw = r.hw_inputs || {};
    return {
      id: r.id,
      topic: r.legacy_topic || '',
      homework: r.homework_text || '',
      progressReading: r.progress_reading || '', progressGrammar: r.progress_grammar || '', progressWriting: r.progress_writing || '',
      wordName: r.word_test_name || '', readingName: r.reading_test_name || '', grammarName: r.grammar_test_name || '',
      hwWordDay: hw.wordDay || '', hwReadingS: hw.readingS || '', hwGrammarPages: hw.grammarPages || '', hwWritingPages: hw.writingPages || '', hwTestDay: hw.testDay || '',
      closedAt: r.closed_at || null, updatedAt: r.updated_at
    };
  }
  function recordFromRow(r) {
    return {
      id: r.id, date: r.lesson_date, classId: r.class_id, studentId: r.student_id,
      status: r.attendance || '', hw: r.hw_status || '',
      word: r.word_score === null || r.word_score === undefined ? null : Number(r.word_score),
      reading: r.reading_score === null || r.reading_score === undefined ? null : Number(r.reading_score),
      grammar: r.grammar_score === null || r.grammar_score === undefined ? null : Number(r.grammar_score),
      comment: r.note || '', updatedAt: r.updated_at
    };
  }
  function retestFromRow(r) {
    return {
      id: r.id, classId: r.class_id, studentId: r.student_id, examDate: r.lesson_date, testKind: r.test_kind,
      examName: r.exam_name || '', reason: r.reason || 'below',
      firstScore: r.first_score === null || r.first_score === undefined ? null : Number(r.first_score),
      attempts: Array.isArray(r.attempts) ? r.attempts : [],
      status: r.status || 'open',
      passedRound: r.passed_round === null || r.passed_round === undefined ? null : Number(r.passed_round),
      passedAt: r.passed_at || null, passedDate: r.passed_date || null,
      scheduledDate: r.scheduled_date || null, note: r.note || '',
      createdAt: r.created_at, updatedAt: r.updated_at
    };
  }
  function makeupFromRow(r) {
    return {
      id: r.id, classId: r.class_id, studentId: r.student_id, absentDate: r.absent_date,
      scheduledAt: r.scheduled_at || '', method: r.method || '', memo: r.memo || '',
      status: r.status || 'pending', doneAt: r.done_at || null, doneDate: r.done_date || null,
      createdAt: r.created_at, updatedAt: r.updated_at
    };
  }
  function reportKeyFromRow(r) {
    return r.class_id + '|' + r.student_id + '|' + (r.kind === 'monthly' ? 'M' + r.period_key : r.period_key);
  }
  function reportFromRow(r) {
    const rep = { id: r.id, sent: !!r.sent, sentAt: r.sent_at || null, via: r.via || null };
    if (r.custom_text !== null && r.custom_text !== undefined) rep.customText = r.custom_text;
    return rep;
  }

  // ---------- 비교용 정규화(키 정렬 · 타임스탬프를 ISO 로 통일 · 변경시각/ID 제외) ----------
  function normScalar(v) {
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(v)) {
      const t = Date.parse(v);
      if (!isNaN(t)) return 'T:' + new Date(t).toISOString();
    }
    return v;
  }
  function canon(v) {
    if (v === null || v === undefined) return 'null';
    if (typeof v !== 'object') return JSON.stringify(normScalar(v));
    if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
    const keys = Object.keys(v).filter(function (k) { return v[k] !== undefined; }).sort();
    return '{' + keys.map(function (k) { return JSON.stringify(k) + ':' + canon(v[k]); }).join(',') + '}';
  }
  const STABLE_SKIP = { id: 1, created_at: 1, updated_at: 1, updated_by: 1 };
  function stable(row) {
    const o = {};
    if (!row) return '';
    Object.keys(row).forEach(function (k) { if (!STABLE_SKIP[k] && row[k] !== undefined) o[k] = row[k]; });
    return canon(o);
  }

  // ---------- 앱 상태 → 현재 행 집합 ----------
  function buildCurrent() {
    const st = D.state;
    const aid = myAcademy();
    const out = { classes: {}, students: {}, lessons: {}, records: {}, retests: {}, makeups: {}, grammar_exams: {}, report_states: {} };

    st.classes.forEach(function (c, i) {
      if (!c.id) c.id = U.uid('cls');
      out.classes[c.id] = {
        id: c.id, academy_id: aid, name: c.name || '',
        schedule_json: { days: Array.isArray(c.days) ? c.days.slice() : [], time: c.time || '' },
        sort_order: i,
        meta: { passScore: D.passScoreOf(c, 'word'), passWord: D.passScoreOf(c, 'word'), passReading: D.passScoreOf(c, 'reading'), passGrammar: D.passScoreOf(c, 'grammar'), memo: c.memo || '', isSample: !!c.isSample,
          bookWord: String(c.bookWord || '').trim(), bookReading: String(c.bookReading || '').trim(), bookGrammar: String(c.bookGrammar || '').trim(), bookWriting: String(c.bookWriting || '').trim() }
      };
    });

    st.students.forEach(function (s) {
      if (!s.id) s.id = U.uid('stu');
      out.students[s.id] = {
        id: s.id, academy_id: aid, class_id: s.classId, name: s.name || '',
        parent_phone: s.phone || '', note: s.note || null, active: s.active !== false,
        meta: { isSample: !!s.isSample }
      };
    });

    // 기록이 있는데 수업 행이 없는 (날짜, 반) 은 빈 수업 행을 만들어 연결한다
    Object.keys(st.records).forEach(function (k) {
      const r = st.records[k]; if (!r) return;
      const cid = r.classId, date = r.date;
      if (cid && date && !st.lessons[D.lessonKey(cid, date)]) D.ensureLesson(cid, date);
    });

    Object.keys(st.lessons).forEach(function (k) {
      const p = k.split('|'); const cid = p[0], date = p[1]; const l = st.lessons[k]; if (!l) return;
      if (!l.id) l.id = U.uid('lsn');
      out.lessons[cid + '|' + date] = {
        id: l.id, academy_id: aid, class_id: cid, lesson_date: date,
        progress_reading: l.progressReading || '', progress_grammar: l.progressGrammar || '', progress_writing: l.progressWriting || '',
        legacy_topic: l.topic || '',
        word_test_name: l.wordName || '', reading_test_name: l.readingName || '', grammar_test_name: l.grammarName || '',
        homework_text: l.homework || '',
        // v2.1.6: 영작 p.(writingPages) 추가 — lessons.hw_inputs jsonb 안에 같이 저장하므로 DB 스키마 변경 없음
        hw_inputs: { wordDay: l.hwWordDay || '', readingS: l.hwReadingS || '', grammarPages: l.hwGrammarPages || '', writingPages: l.hwWritingPages || '', testDay: l.hwTestDay || '' },
        closed_at: l.closedAt || null
      };
    });

    Object.keys(st.records).forEach(function (k) {
      const r = st.records[k]; if (!r) return;
      const cid = r.classId || k.split('|')[0], sid = r.studentId || k.split('|')[1], date = r.date || k.split('|')[2];
      if (!cid || !sid || !date) return;
      const les = st.lessons[D.lessonKey(cid, date)] || D.ensureLesson(cid, date);
      if (!les.id) les.id = U.uid('lsn');
      if (!r.id) r.id = U.uid('rec');
      out.records[cid + '|' + sid + '|' + date] = {
        id: r.id, academy_id: aid, lesson_id: les.id, student_id: sid, class_id: cid, lesson_date: date,
        attendance: r.status || null, hw_status: r.hw || null,
        word_score: numOrNull(r.word), reading_score: numOrNull(r.reading), grammar_score: numOrNull(r.grammar),
        note: r.comment || ''
      };
    });

    st.retests.forEach(function (rt) {
      if (!rt.id) rt.id = U.uid('rt');
      const att = Array.isArray(rt.attempts) ? rt.attempts : [];
      let retake = null;
      for (let i = att.length - 1; i >= 0; i--) { if (att[i] && U.isScore(att[i].score)) { retake = Number(att[i].score); break; } }
      out.retests[rt.classId + '|' + rt.studentId + '|' + rt.examDate + '|' + rt.testKind] = {
        id: rt.id, academy_id: aid, student_id: rt.studentId, class_id: rt.classId, lesson_date: rt.examDate,
        test_kind: rt.testKind,
        first_score: numOrNull(rt.firstScore), retake_score: retake,
        status: rt.status || 'open', scheduled_date: rt.scheduledDate || null, note: rt.note || null,
        exam_name: rt.examName || '', reason: rt.reason || '', attempts: att,
        passed_round: rt.passedRound === null || rt.passedRound === undefined ? null : Number(rt.passedRound),
        passed_at: rt.passedAt || null, passed_date: rt.passedDate || null
      };
    });

    st.makeups.forEach(function (mk) {
      if (!mk.id) mk.id = U.uid('mk');
      out.makeups[mk.classId + '|' + mk.studentId + '|' + mk.absentDate] = {
        id: mk.id, academy_id: aid, student_id: mk.studentId, class_id: mk.classId, absent_date: mk.absentDate,
        scheduled_at: mk.scheduledAt || '', method: mk.method || '', memo: mk.memo || '',
        status: mk.status || 'pending', done_at: mk.doneAt || null, done_date: mk.doneDate || null
      };
    });

    Object.keys(st.grammar).forEach(function (k) {
      const p = k.split('|'); const cid = p[0], sid = p[1], month = p[2];
      const arr = st.grammar[k] || [];
      for (let i = 0; i < 4; i++) {
        if (!U.isScore(arr[i])) continue;
        out.grammar_exams[cid + '|' + sid + '|' + month + '|' + (i + 1)] = {
          academy_id: aid, class_id: cid, student_id: sid, month_key: month, exam_no: i + 1, score: Number(arr[i])
        };
      }
    });

    Object.keys(st.reports).forEach(function (k) {
      const p = k.split('|'); const cid = p[0], sid = p[1], raw = p[2] || '';
      const kind = raw.charAt(0) === 'M' ? 'monthly' : 'daily';
      const period = kind === 'monthly' ? raw.slice(1) : raw;
      const rep = st.reports[k] || {};
      if (rep.sent === undefined && rep.customText === undefined && !rep.sentAt && !rep.via) return;
      const row = {
        academy_id: aid, class_id: cid, student_id: sid, kind: kind, period_key: period,
        sent: !!rep.sent, sent_at: rep.sentAt || null,
        custom_text: rep.customText === undefined || rep.customText === null ? null : rep.customText,
        via: rep.via || null
      };
      if (rep.id) row.id = rep.id;
      out.report_states[cid + '|' + sid + '|' + kind + '|' + period] = row;
    });

    return out;
  }

  function currentAcademy() {
    if (!S.academy || !S.profile) return null;
    const baseSet = (S.academy.settings && typeof S.academy.settings === 'object') ? S.academy.settings : {};
    const set = Object.assign({}, baseSet);
    if (CC.session && CC.session.role === 'admin') {
      set.hwTemplate = D.state.settings.hwTemplate || '';
      set.kakao = D.state.settings.kakao || D.defaultKakao();
    }
    return { id: S.academy.id, name: D.state.settings.academyName || S.academy.name || '', settings: set };
  }

  function currentProfile() {
    if (!S.profile) return null;
    const baseSet = (S.profile.settings && typeof S.profile.settings === 'object') ? S.profile.settings : {};
    const set = Object.assign({}, baseSet);
    set.autoLockMin = Number(D.state.settings.autoLockMin) || 0;
    if (S.profile.role !== 'admin') {
      // 선생님의 숙제 양식: 직접 고친 경우에만 본인 설정(profiles.settings.hwTemplate)에 저장.
      // 아직 안 고쳤으면 학원 공통 양식(academies.settings.hwTemplate)을 그대로 따라간다.
      const acadTpl = (S.academy && S.academy.settings && S.academy.settings.hwTemplate) || '';
      const curTpl = D.state.settings.hwTemplate || '';
      if (baseSet.hwTemplate !== undefined || curTpl !== acadTpl) set.hwTemplate = curTpl;
    }
    return { display_name: D.state.settings.teacherName || S.profile.display_name || '', settings: set };
  }

  function emptyBaseline() {
    return { classes: {}, students: {}, lessons: {}, records: {}, retests: {}, makeups: {}, grammar_exams: {}, report_states: {}, academy: null, profile: null };
  }

  function buildBaselineFromRows(rows) {
    const base = emptyBaseline();
    Object.keys(TABLE_CFG).forEach(function (t) {
      (rows[t] || []).forEach(function (r) { base[t][TABLE_CFG[t].key(r)] = r; });
    });
    base.academy = { name: S.academy.name, settings: S.academy.settings || {} };
    base.profile = { display_name: S.profile.display_name, settings: S.profile.settings || {} };
    return base;
  }

  function loadStateFromRows(rows) {
    const st = D.newState();
    const acadSet = (S.academy && S.academy.settings) || {};
    const profSet = (S.profile && S.profile.settings) || {};
    st.settings.academyName = (S.academy && S.academy.name) || '';
    st.settings.teacherName = (S.profile && S.profile.display_name) || '';
    st.settings.autoLockMin = profSet.autoLockMin !== undefined ? Number(profSet.autoLockMin) : (acadSet.autoLockMin !== undefined ? Number(acadSet.autoLockMin) : 20);
    st.settings.hwTemplate = S.profile.role === 'admin' ? (acadSet.hwTemplate || '') : (profSet.hwTemplate || acadSet.hwTemplate || '');
    st.settings.kakao = Object.assign(D.defaultKakao(), acadSet.kakao || {});

    st.classes = (rows.classes || []).slice().sort(function (a, b) {
      return (a.sort_order || 0) - (b.sort_order || 0) || String(a.created_at || '').localeCompare(String(b.created_at || ''));
    }).map(classFromRow);
    st.students = (rows.students || []).slice().sort(function (a, b) {
      return String(a.created_at || '').localeCompare(String(b.created_at || ''));
    }).map(studentFromRow);
    (rows.lessons || []).forEach(function (r) { st.lessons[D.lessonKey(r.class_id, r.lesson_date)] = lessonFromRow(r); });
    (rows.records || []).forEach(function (r) { st.records[D.recKey(r.class_id, r.student_id, r.lesson_date)] = recordFromRow(r); });
    st.retests = (rows.retests || []).map(retestFromRow);
    st.makeups = (rows.makeups || []).map(makeupFromRow);
    (rows.grammar_exams || []).forEach(function (r) {
      const k = r.class_id + '|' + r.student_id + '|' + r.month_key;
      if (!st.grammar[k]) st.grammar[k] = [null, null, null, null];
      if (r.exam_no >= 1 && r.exam_no <= 4) st.grammar[k][r.exam_no - 1] = (r.score === null || r.score === undefined) ? null : Number(r.score);
    });
    (rows.report_states || []).forEach(function (r) { st.reports[reportKeyFromRow(r)] = reportFromRow(r); });
    return st;
  }

  // ==========================================================================
  // 6. 불러오기 · 저장(행 단위 upsert/delete)
  // ==========================================================================
  S.loadAll = async function () {
    const resList = await Promise.all(TABLES.map(function (t) { return S.client.from(t).select('*'); }));
    const rows = {};
    TABLES.forEach(function (t, i) {
      const res = resList[i];
      if (res.error) throw new Error(t + ': ' + res.error.message);
      rows[t] = res.data || [];
    });
    D.state = loadStateFromRows(rows);
    S.baseline = buildBaselineFromRows(rows);
    S.lastSyncAt = Date.now(); S.lastError = ''; S.status = 'ok';
    return true;
  };

  function scheduleRetry() {
    clearTimeout(S.retryTimer);
    S.retryTimer = setTimeout(function () {
      if (S.ready && CC.session) S.push();
    }, 6000);
  }

  S.schedulePush = function (delay) {
    if (!S.ready || !CC.session) return;
    clearTimeout(S.pushTimer);
    S.pushTimer = setTimeout(function () { S.pushTimer = null; S.push(); }, delay === undefined ? 600 : delay);
  };

  function adoptServerRow(t, s, sent) {
    // id 는 upsert 시 보낸 값이 그대로 유지되지만, 혹시 달라졌으면 상태에도 반영
    if (!sent || !s || !sent.id || sent.id === s.id) return;
    const st = D.state; if (!st) return;
    const nid = s.id;
    if (t === 'lessons') { const l = st.lessons[s.class_id + '|' + s.lesson_date]; if (l) l.id = nid; }
    else if (t === 'records') { const r = st.records[s.class_id + '|' + s.student_id + '|' + s.lesson_date]; if (r) r.id = nid; }
    else if (t === 'retests') {
      const rt = st.retests.find(function (x) { return x.classId === s.class_id && x.studentId === s.student_id && x.examDate === s.lesson_date && x.testKind === s.test_kind; });
      if (rt) rt.id = nid;
    } else if (t === 'makeups') {
      const mk = st.makeups.find(function (x) { return x.classId === s.class_id && x.studentId === s.student_id && x.absentDate === s.absent_date; });
      if (mk) mk.id = nid;
    } else if (t === 'report_states') {
      const key = s.class_id + '|' + s.student_id + '|' + (s.kind === 'monthly' ? 'M' + s.period_key : s.period_key);
      if (st.reports[key]) st.reports[key].id = nid;
    }
  }

  async function pushTable(t, cur, base) {
    const cfgT = TABLE_CFG[t];
    const upserts = [], ukeys = [], prev = {};
    Object.keys(cur).forEach(function (k) {
      const row = cur[k]; const b = base[k];
      if (!b || stable(row) !== stable(b)) {
        const outRow = Object.assign({}, row);
        if (b) {
          outRow.id = b.id || row.id;
          outRow.created_at = b.created_at || nowIso();
        } else {
          if (!outRow.id) outRow.id = U.uid('row');
          outRow.created_at = nowIso();
        }
        if (cfgT.by) outRow.updated_by = myId();
        outRow.updated_at = nowIso();
        upserts.push(outRow); ukeys.push(k);
      }
    });
    const dels = [];
    Object.keys(base).forEach(function (k) { if (!(k in cur)) dels.push({ key: k, row: base[k] }); });
    if (!upserts.length && !dels.length) return;

    // 낙관적 기준선 갱신 → 내가 저장한 행의 Realtime 메아리를 '변경 없음'으로 무시
    upserts.forEach(function (row, i) { const k = ukeys[i]; prev[k] = base[k]; base[k] = row; });
    dels.forEach(function (d) { prev[d.key] = base[d.key]; delete base[d.key]; });

    try {
      if (upserts.length) {
        const res = await S.client.from(t).upsert(upserts, { onConflict: cfgT.conflict }).select();
        if (res.error) throw new Error(t + ': ' + res.error.message);
        const byKey = {};
        (res.data || []).forEach(function (r) { byKey[cfgT.key(r)] = r; });
        ukeys.forEach(function (k, i) {
          const rr = byKey[k];
          if (rr) { base[k] = rr; adoptServerRow(t, rr, upserts[i]); }
        });
      }
      if (dels.length) {
        const ids = dels.map(function (d) { return d.row.id; }).filter(Boolean);
        if (ids.length) {
          const res = await S.client.from(t).delete().in('id', ids);
          if (res.error) throw new Error(t + ': ' + res.error.message);
        }
      }
    } catch (e) {
      // 실패한 테이블은 기준선을 되돌려 다음 재시도에서 다시 저장되게
      Object.keys(prev).forEach(function (k) { if (prev[k] === undefined) delete base[k]; else base[k] = prev[k]; });
      throw e;
    }
  }

  S.push = async function () {
    if (!S.ready || !S.client || !CC.session || !D.state) return false;
    if (S.pushing) { S.pending = true; return false; }
    S.pushing = true; S.pending = false;
    clearTimeout(S.pushTimer); S.pushTimer = null;
    clearTimeout(S.retryTimer);
    setStatus('syncing');
    let hadError = null;
    try {
      const cur = buildCurrent();
      const base = S.baseline || (S.baseline = emptyBaseline());

      // 학원 설정(원장만) · 내 프로필(이름 · 개인 설정)
      if (CC.session.role === 'admin') {
        const a = currentAcademy();
        if (a && stable(a) !== stable(base.academy || null)) {
          const res = await S.client.from('academies').update({ name: a.name, settings: a.settings }).eq('id', a.id).select().single();
          if (res.error) throw new Error('academies: ' + res.error.message);
          S.academy = res.data; CC.session.academy = res.data;
          base.academy = { name: res.data.name, settings: res.data.settings || {} };
        }
      }
      const pr = currentProfile();
      if (pr && stable(pr) !== stable(base.profile || null)) {
        const res = await S.client.from('profiles').update({ display_name: pr.display_name, settings: pr.settings }).eq('id', S.profile.id).select().single();
        if (res.error) throw new Error('profiles: ' + res.error.message);
        S.profile = res.data; CC.session.profile = res.data;
        base.profile = { display_name: res.data.display_name, settings: res.data.settings || {} };
      }

      for (let i = 0; i < TABLES.length; i++) {
        const t = TABLES[i];
        try { await pushTable(t, cur[t] || {}, base[t] || (base[t] = {})); }
        catch (e) { hadError = e; console.warn('[supabase-sync] table failed:', t, e); }
      }

      if (hadError) {
        S.lastError = String(hadError.message || hadError);
        setStatus(navigator.onLine ? 'error' : 'offline');
        scheduleRetry();
        return false;
      }
      S.lastSyncAt = Date.now(); S.lastError = '';
      setStatus('ok');
      return true;
    } catch (e) {
      S.lastError = String((e && e.message) || e);
      setStatus(navigator.onLine ? 'error' : 'offline');
      scheduleRetry();
      return false;
    } finally {
      S.pushing = false;
      refreshStatus();
      if (S.pending) { S.pending = false; S.schedulePush(40); }
    }
  };

  S.pollOnce = async function (manual) {
    if (!S.ready || !S.client || !CC.session || S.pushing) return false;
    try {
      if (S.pendingRemote) await S.applyPendingRemote();
      if (S.pushTimer) { clearTimeout(S.pushTimer); S.pushTimer = null; await S.push(); }
      const pres = await S.client.from('profiles').select('*').eq('id', S.profile.id).maybeSingle();
      if (pres.error) throw pres.error;
      if (!pres.data || pres.data.active === false) { await S.signOut('계정이 비활성화되어 로그아웃됐어요.'); return false; }
      S.profile = pres.data; CC.session.profile = pres.data;
      const ares = await S.client.from('academies').select('*').eq('id', S.profile.academy_id).single();
      if (ares.error) throw ares.error;
      S.academy = ares.data; CC.session.academy = ares.data;
      await S.loadAll();
      if (CC.app && typeof CC.app.render === 'function') CC.app.render();
      if (S.profile.role === 'admin' && CC.ui && CC.ui.view === 'settings') S.refreshAdminData();
      S.lastSyncAt = Date.now(); S.lastError = '';
      setStatus('ok');
      return true;
    } catch (e) {
      S.lastError = String((e && e.message) || e);
      setStatus(navigator.onLine ? 'error' : 'offline');
      return false;
    }
  };

  S.ping = async function () {
    if (!S.client) throw new Error('Supabase 설정이 없어요.');
    const res = await S.client.from('academies').select('id,name').limit(1);
    if (res.error) throw res.error;
    return { ok: true, count: (res.data || []).length };
  };

  // ==========================================================================
  // 7. Realtime
  // ==========================================================================
  function applyRowToState(t, row) {
    const st = D.state; if (!st) return;
    if (t === 'classes') {
      const c = classFromRow(row);
      const i = st.classes.findIndex(function (x) { return x.id === c.id; });
      if (i >= 0) st.classes[i] = c; else st.classes.push(c);
      st.classes.sort(function (a, b) {
        // 행의 sort_order 는 서버값을 그대로 반영하기 어렵기 때문에 기존 순서를 유지한 채 새 반만 뒤에 둔다
        return 0;
      });
    } else if (t === 'students') {
      const s = studentFromRow(row);
      const i = st.students.findIndex(function (x) { return x.id === s.id; });
      if (i >= 0) st.students[i] = s; else st.students.push(s);
    } else if (t === 'lessons') {
      st.lessons[D.lessonKey(row.class_id, row.lesson_date)] = lessonFromRow(row);
    } else if (t === 'records') {
      st.records[D.recKey(row.class_id, row.student_id, row.lesson_date)] = recordFromRow(row);
    } else if (t === 'retests') {
      const rt = retestFromRow(row);
      const i = st.retests.findIndex(function (x) { return x.id === rt.id || (x.classId === rt.classId && x.studentId === rt.studentId && x.examDate === rt.examDate && x.testKind === rt.testKind); });
      if (i >= 0) st.retests[i] = rt; else st.retests.push(rt);
    } else if (t === 'makeups') {
      const mk = makeupFromRow(row);
      const i = st.makeups.findIndex(function (x) { return x.id === mk.id || (x.classId === mk.classId && x.studentId === mk.studentId && x.absentDate === mk.absentDate); });
      if (i >= 0) st.makeups[i] = mk; else st.makeups.push(mk);
    } else if (t === 'grammar_exams') {
      const k = row.class_id + '|' + row.student_id + '|' + row.month_key;
      if (!st.grammar[k]) st.grammar[k] = [null, null, null, null];
      if (row.exam_no >= 1 && row.exam_no <= 4) st.grammar[k][row.exam_no - 1] = (row.score === null || row.score === undefined) ? null : Number(row.score);
      if (st.grammar[k].every(function (v) { return !U.isScore(v); })) delete st.grammar[k];
    } else if (t === 'report_states') {
      st.reports[reportKeyFromRow(row)] = reportFromRow(row);
    }
  }

  function purgeClassState(cid) {
    const st = D.state; if (!st) return;
    st.classes = st.classes.filter(function (c) { return c.id !== cid; });
    const sids = {}; st.students.forEach(function (s) { if (s.classId === cid) sids[s.id] = 1; });
    st.students = st.students.filter(function (s) { return s.classId !== cid; });
    Object.keys(st.lessons).forEach(function (k) { if (k.split('|')[0] === cid) delete st.lessons[k]; });
    Object.keys(st.records).forEach(function (k) { if (k.split('|')[0] === cid) delete st.records[k]; });
    st.retests = st.retests.filter(function (x) { return x.classId !== cid; });
    st.makeups = st.makeups.filter(function (x) { return x.classId !== cid; });
    Object.keys(st.grammar).forEach(function (k) { if (k.split('|')[0] === cid) delete st.grammar[k]; });
    Object.keys(st.reports).forEach(function (k) { if (k.split('|')[0] === cid) delete st.reports[k]; });
  }

  function purgeStudentState(sid) {
    const st = D.state; if (!st) return;
    st.students = st.students.filter(function (s) { return s.id !== sid; });
    Object.keys(st.records).forEach(function (k) { if (k.split('|')[1] === sid) delete st.records[k]; });
    st.retests = st.retests.filter(function (x) { return x.studentId !== sid; });
    st.makeups = st.makeups.filter(function (x) { return x.studentId !== sid; });
    Object.keys(st.grammar).forEach(function (k) { if (k.split('|')[1] === sid) delete st.grammar[k]; });
    Object.keys(st.reports).forEach(function (k) { if (k.split('|')[1] === sid) delete st.reports[k]; });
  }

  function removeRowFromState(t, row) {
    const st = D.state; if (!st || !row) return;
    if (t === 'classes') { purgeClassState(row.id); }
    else if (t === 'students') { purgeStudentState(row.id); }
    else if (t === 'lessons') {
      const cid = row.class_id, date = row.lesson_date;
      delete st.lessons[D.lessonKey(cid, date)];
      Object.keys(st.records).forEach(function (k) {
        const r = st.records[k]; if (r && r.classId === cid && r.date === date) delete st.records[k];
      });
    } else if (t === 'records') {
      delete st.records[D.recKey(row.class_id, row.student_id, row.lesson_date)];
    } else if (t === 'retests') {
      st.retests = st.retests.filter(function (x) { return !(x.id === row.id || (x.classId === row.class_id && x.studentId === row.student_id && x.examDate === row.lesson_date && x.testKind === row.test_kind)); });
    } else if (t === 'makeups') {
      st.makeups = st.makeups.filter(function (x) { return !(x.id === row.id || (x.classId === row.class_id && x.studentId === row.student_id && x.absentDate === row.absent_date)); });
    } else if (t === 'grammar_exams') {
      const k = row.class_id + '|' + row.student_id + '|' + row.month_key;
      if (st.grammar[k] && row.exam_no >= 1 && row.exam_no <= 4) {
        st.grammar[k][row.exam_no - 1] = null;
        if (st.grammar[k].every(function (v) { return !U.isScore(v); })) delete st.grammar[k];
      }
    } else if (t === 'report_states') {
      delete st.reports[reportKeyFromRow(row)];
    }
  }

  // Realtime 행 1건을 상태에 반영. 실제로 화면이 바뀌어야 하면 true.
  function applyRemoteRow(t, ev, row) {
    if (!D.state || !S.baseline) return false;
    const base = S.baseline[t] || (S.baseline[t] = {});
    const cfgT = TABLE_CFG[t];
    if (ev === 'DELETE') {
      if (!row) return false;
      let key = cfgT.key(row);
      let full = base[key];
      if (!full && row.id) {
        // old 행에는 기본키(id)만 오므로 기준선에서 같은 id 를 찾아 자연키를 복원
        Object.keys(base).forEach(function (k) { if (!full && base[k] && base[k].id === row.id) { key = k; full = base[k]; } });
      }
      if (!full) return false;
      delete base[key];
      removeRowFromState(t, full);
      return true;
    }
    if (!row) return false;
    const key = cfgT.key(row);
    const cur = base[key];
    if (cur) {
      const curTs = Date.parse(cur.updated_at || 0) || 0;
      const rowTs = Date.parse(row.updated_at || 0) || 0;
      if (rowTs && curTs && rowTs + 2000 < curTs) return false; // 내 저장이 더 최신 → 낡은 이벤트 무시(시계 오차 2초 허용)
      if (stable(cur) === stable(row)) { base[key] = row; return false; } // 내가 보낸 메아리 / 변화 없음
    }
    base[key] = row;
    applyRowToState(t, row);
    return true;
  }

  let remoteRenderTimer = null;
  function scheduleRemoteRender() {
    clearTimeout(remoteRenderTimer);
    remoteRenderTimer = setTimeout(function () {
      if (!CC.session || !D.state) return;
      if (CC.app && typeof CC.app.isEditing === 'function' && CC.app.isEditing()) return; // 편집 중이면 focusout 뒤 applyPendingRemote 에서
      if (CC.app && typeof CC.app.onRemoteApplied === 'function') CC.app.onRemoteApplied(false);
    }, 140);
  }

  function handleRealtime(table, payload) {
    if (!S.ready || !D.state) return;
    const ev = payload && payload.eventType;
    const row = ev === 'DELETE' ? payload.old : payload.new;
    if (!ev || !row) return;
    if (CC.app && typeof CC.app.isEditing === 'function' && CC.app.isEditing()) {
      S.remoteQueue.push({ table: table, ev: ev, row: row });
      S.pendingRemote = true;
      if (S.status === 'ok') setStatus('pending');
      return;
    }
    if (applyRemoteRow(table, ev, row)) scheduleRemoteRender();
  }

  S.applyPendingRemote = async function () {
    if (!S.pendingRemote) return;
    const q = S.remoteQueue || [];
    S.remoteQueue = []; S.pendingRemote = false;
    let changed = false;
    q.forEach(function (it) { if (applyRemoteRow(it.table, it.ev, it.row)) changed = true; });
    if (S.status === 'pending') setStatus('ok');
    if (changed && CC.app && typeof CC.app.onRemoteApplied === 'function') CC.app.onRemoteApplied(false);
  };

  S.subscribeRealtime = function () {
    if (!S.client || S.channel || !S.profile) return;
    const aid = myAcademy(); if (!aid) return;
    try {
      let ch = S.client.channel('cc_academy_' + aid);
      TABLES.forEach(function (t) {
        ch = ch.on('postgres_changes', { event: '*', schema: 'public', table: t, filter: 'academy_id=eq.' + aid }, function (payload) { handleRealtime(t, payload); });
      });
      S.channel = ch;
      ch.subscribe(function (st) { S.realtime = st; refreshStatus(); });
    } catch (e) { console.warn('realtime subscribe failed', e); }
  };

  S.unsubscribeRealtime = function () {
    try { if (S.channel && S.client) S.client.removeChannel(S.channel); } catch (_) {}
    S.channel = null; S.realtime = '';
  };

  // ---------- 자동 새로고침(Realtime 이 붙지 않은 환경 보완) ----------
  function onOnline() { if (S.ready && CC.session) S.pollOnce(false); }
  function onVisible() {
    if (document.hidden || !S.ready || !CC.session) return;
    if (S.realtime !== 'SUBSCRIBED') S.pollOnce(false);
  }
  function startAutoRefresh() {
    stopAutoRefresh();
    S.pollTimer = setInterval(function () {
      if (document.hidden || !S.ready || !CC.session || S.pushing) return;
      if (S.realtime !== 'SUBSCRIBED') S.pollOnce(false);
    }, 45000);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    S.started = true;
  }
  function stopAutoRefresh() {
    clearInterval(S.pollTimer); S.pollTimer = null;
    window.removeEventListener('online', onOnline);
    document.removeEventListener('visibilitychange', onVisible);
    S.started = false;
  }

  // ==========================================================================
  // 8. 로그아웃 · 비밀번호 재설정
  // ==========================================================================
  S.signOut = async function (reason) {
    try { S.unsubscribeRealtime(); } catch (_) {}
    stopAutoRefresh();
    clearTimeout(S.pushTimer); clearTimeout(S.retryTimer); S.pushTimer = null;
    S.ready = false; S.pushing = false; S.pending = false;
    S.profile = null; S.academy = null; S.user = null;
    S.baseline = emptyBaseline(); S.remoteQueue = []; S.pendingRemote = false;
    S.admin = { loaded: false, loading: false, error: '', teachers: [], assignments: [], invites: [] };
    CC.session = null;
    if (CC.store) CC.store.state = null;
    try { if (S.client) await S.client.auth.signOut(); } catch (_) {}
    if (CC.app && typeof CC.app.onSignedOut === 'function') CC.app.onSignedOut();
    if (reason) renderLoginAuth({ msg: reason });
    else renderLoginAuth({ tab: 'login' });
  };

  S.resetPassword = async function (email) {
    if (!S.client) throw new Error('Supabase 설정이 없어요.');
    if (!email) throw new Error('이메일을 먼저 입력해 주세요.');
    const res = await S.client.auth.resetPasswordForEmail(email, { redirectTo: appBaseUrl() });
    if (res.error) throw res.error;
    return true;
  };

  // ==========================================================================
  // 9. 학부모 공유 리포트 (report_tokens + get_shared_report RPC · 실패 시 호출부가 인라인 링크로 대체)
  // ==========================================================================
  function appBaseUrl() {
    const u = String(CFG.appUrl || '').trim();
    if (u) return u.replace(/[?#].*$/, '');
    return location.origin + location.pathname.replace(/[^/]*$/, '');
  }
  S.appBaseUrl = appBaseUrl;

  function randomToken(len) {
    const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
    const b = new Uint8Array(len);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(b);
    else { for (let i = 0; i < len; i++) b[i] = Math.floor(Math.random() * 256); }
    let s = 'r';
    for (let i = 0; i < len; i++) s += chars[b[i] % chars.length];
    return s;
  }

  S.shareReport = async function (payload, ctx) {
    if (!S.client || !S.ready || !S.profile || !ctx) return null;
    try {
      const token = randomToken(20);
      const row = {
        token: token, academy_id: myAcademy(),
        student_id: ctx.studentId || null, class_id: ctx.classId || null,
        month_key: ctx.period || null,
        kind: ctx.kind === 'daily' ? 'daily' : 'monthly',
        payload: payload, created_by: myId(),
        expires_at: new Date(Date.now() + 180 * 86400000).toISOString()
      };
      const res = await S.client.from('report_tokens').insert(row);
      if (res.error) { console.warn('[supabase-sync] report_tokens insert failed', res.error); return null; }
      return appBaseUrl() + '?report=' + token;
    } catch (e) { console.warn('[supabase-sync] shareReport failed', e); return null; }
  };

  S.fetchSharedReport = async function (token) {
    const c = readCfg();
    if (!c.configured) return null;
    try { if (!S.client) await initClient(); } catch (_) { return null; }
    if (!S.client) return null;
    const res = await S.client.rpc('get_shared_report', { p_token: String(token || '') });
    if (res.error) throw res.error;
    return res.data || null;
  };

  // ==========================================================================
  // 10. v1.0.10 JSON 백업 가져오기 (원장 전용) — 자연키 병합으로 중복 없이
  // ==========================================================================
  S.importV1 = async function (obj) {
    if (!S.ready || !D.state) throw new Error('로그인이 필요해요.');
    if (!obj || !Array.isArray(obj.classes) || !Array.isArray(obj.students)) throw new Error('v1 백업 형식이 맞지 않아요.');
    const src = D.normalize(U.clone(obj));
    const st = D.state;
    const summary = { classes: 0, students: 0, lessons: 0, records: 0, retests: 0, makeups: 0, grammar: 0, reports: 0 };
    const cidMap = {}, sidMap = {};

    src.classes.forEach(function (c) {
      if (!c || !c.id) return;
      let ex = st.classes.find(function (x) { return x.name === c.name; });
      if (!ex) {
        ex = {
          id: U.uid('cls'), name: c.name || '반', days: Array.isArray(c.days) ? c.days.map(Number) : [],
          time: c.time || '', passScore: D.passScoreOf(c, 'word'), passWord: D.passScoreOf(c, 'word'), passReading: D.passScoreOf(c, 'reading'), passGrammar: D.passScoreOf(c, 'grammar'), memo: c.memo || '', isSample: false,
          bookWord: String(c.bookWord || '').trim(), bookReading: String(c.bookReading || '').trim(), bookGrammar: String(c.bookGrammar || '').trim(), bookWriting: String(c.bookWriting || '').trim(),
          createdAt: c.createdAt || nowIso(), updatedAt: nowIso()
        };
        st.classes.push(ex); summary.classes++;
      }
      cidMap[c.id] = ex.id;
    });

    src.students.forEach(function (s) {
      if (!s || !s.id) return;
      const newCid = cidMap[s.classId]; if (!newCid) return;
      let ex = st.students.find(function (x) { return x.classId === newCid && x.name === s.name; });
      if (!ex) {
        ex = { id: U.uid('stu'), classId: newCid, name: s.name || '', phone: U.fmtPhone(s.phone || ''), isSample: false, createdAt: s.createdAt || nowIso(), updatedAt: nowIso() };
        st.students.push(ex); summary.students++;
      }
      sidMap[s.id] = ex.id;
    });

    Object.keys(src.lessons || {}).forEach(function (k) {
      const p = k.split('|'); const cid = cidMap[p[0]], date = p[1]; if (!cid || !date) return;
      const sl = src.lessons[k]; if (!sl) return;
      const key = D.lessonKey(cid, date);
      let ex = st.lessons[key]; let isNew = false;
      if (!ex) { ex = D.ensureLesson(cid, date); isNew = true; }
      const fields = ['topic', 'homework', 'progressReading', 'progressGrammar', 'progressWriting', 'wordName', 'readingName', 'grammarName', 'hwWordDay', 'hwReadingS', 'hwGrammarPages', 'hwWritingPages', 'hwTestDay'];
      let filled = false;
      fields.forEach(function (f) {
        if ((ex[f] === undefined || ex[f] === '' || ex[f] === null) && sl[f]) { ex[f] = sl[f]; filled = true; }
      });
      if (!ex.closedAt && sl.closedAt) ex.closedAt = sl.closedAt;
      if (isNew || filled) summary.lessons++;
    });

    Object.keys(src.records || {}).forEach(function (k) {
      const r = src.records[k]; if (!r) return;
      const parts = k.split('|');
      const cid = cidMap[r.classId || parts[0]], sid = sidMap[r.studentId || parts[1]], date = r.date || parts[2];
      if (!cid || !sid || !date) return;
      const key = D.recKey(cid, sid, date);
      let ex = st.records[key]; let isNew = false;
      if (!ex) { ex = D.ensureRecord(cid, sid, date); isNew = true; }
      let filled = false;
      ['status', 'hw'].forEach(function (f) { if (!ex[f] && r[f]) { ex[f] = r[f]; filled = true; } });
      ['word', 'reading', 'grammar'].forEach(function (f) { if (!U.isScore(ex[f]) && U.isScore(r[f])) { ex[f] = Number(r[f]); filled = true; } });
      if (!(ex.comment || '').trim() && (r.comment || '').trim()) { ex.comment = r.comment; filled = true; }
      if (isNew) { D.ensureLesson(cid, date); summary.records++; }
      else if (filled) summary.records++;
    });

    (src.retests || []).forEach(function (rt) {
      if (!rt) return;
      const cid = cidMap[rt.classId], sid = sidMap[rt.studentId];
      if (!cid || !sid || !rt.examDate || !rt.testKind) return;
      const ex = st.retests.find(function (x) { return x.classId === cid && x.studentId === sid && x.examDate === rt.examDate && x.testKind === rt.testKind; });
      if (ex) return;
      const copy = Object.assign({}, rt, { id: U.uid('rt'), classId: cid, studentId: sid, createdAt: rt.createdAt || nowIso() });
      st.retests.push(copy); summary.retests++;
    });

    (src.makeups || []).forEach(function (mk) {
      if (!mk) return;
      const cid = cidMap[mk.classId], sid = sidMap[mk.studentId];
      if (!cid || !sid || !mk.absentDate) return;
      const ex = st.makeups.find(function (x) { return x.classId === cid && x.studentId === sid && x.absentDate === mk.absentDate; });
      if (ex) return;
      const copy = Object.assign({}, mk, { id: U.uid('mk'), classId: cid, studentId: sid, createdAt: mk.createdAt || nowIso() });
      st.makeups.push(copy); summary.makeups++;
    });

    Object.keys(src.grammar || {}).forEach(function (k) {
      const p = k.split('|'); const cid = cidMap[p[0]], sid = sidMap[p[1]], month = p[2];
      if (!cid || !sid || !month) return;
      const arr = src.grammar[k]; if (!Array.isArray(arr)) return;
      const tk = cid + '|' + sid + '|' + month;
      if (!st.grammar[tk]) st.grammar[tk] = [null, null, null, null];
      arr.forEach(function (v, i) {
        if (i < 4 && U.isScore(v) && !U.isScore(st.grammar[tk][i])) { st.grammar[tk][i] = Number(v); summary.grammar++; }
      });
    });

    Object.keys(src.reports || {}).forEach(function (k) {
      const p = k.split('|'); const cid = cidMap[p[0]], sid = sidMap[p[1]], raw = p[2];
      if (!cid || !sid || !raw) return;
      const srep = src.reports[k]; if (!srep) return;
      const nk = cid + '|' + sid + '|' + raw;
      const cur = st.reports[nk];
      if (!cur || (cur.sent === undefined && cur.customText === undefined)) {
        const copy = Object.assign({}, srep);
        delete copy.id;
        st.reports[nk] = copy; summary.reports++;
      }
    });

    if (!st.settings.hwTemplate && src.settings && src.settings.hwTemplate) st.settings.hwTemplate = src.settings.hwTemplate;

    D.state.updatedAt = nowIso();
    let pushed = await S.push();
    if (!pushed && S.pushing) { await new Promise(function (r) { setTimeout(r, 900); }); pushed = await S.push(); }
    if (!pushed) throw new Error('Supabase 저장 실패: ' + (S.lastError || '잠시 후 [지금 동기화]를 눌러 주세요.'));
    return summary;
  };

  // 원장 전용: 학원 전체 데이터 비우기
  S.resetAcademyData = async function () {
    if (!S.profile || S.profile.role !== 'admin') throw new Error('중등 담당선생님만 초기화할 수 있어요.');
    const order = ['report_states', 'report_tokens', 'retests', 'makeups', 'records', 'grammar_exams', 'lessons', 'students', 'classes'];
    for (let i = 0; i < order.length; i++) {
      const t = order[i];
      const res = await S.client.from(t).delete().eq('academy_id', myAcademy());
      if (res.error) throw new Error(t + ': ' + res.error.message);
    }
    await S.loadAll();
    return true;
  };

  // ==========================================================================
  // 11. 선생님 관리 (원장 전용) — 초대 코드 · 반 배정 · 활성/비활성
  // ==========================================================================
  S.refreshAdminData = async function () {
    if (!S.client || !S.profile || S.profile.role !== 'admin' || S.admin.loading) return;
    S.admin.loading = true; S.admin.error = '';
    try {
      const aid = myAcademy();
      const out = await Promise.all([
        S.client.from('profiles').select('id,display_name,email,role,active,created_at').eq('academy_id', aid).order('created_at'),
        S.client.from('class_teachers').select('class_id,teacher_id,created_at'),
        S.client.from('invites').select('*').eq('academy_id', aid).order('created_at', { ascending: false })
      ]);
      if (out[0].error) throw out[0].error;
      if (out[1].error) throw out[1].error;
      if (out[2].error) throw out[2].error;
      S.admin.teachers = out[0].data || [];
      S.admin.assignments = out[1].data || [];
      S.admin.invites = out[2].data || [];
      S.admin.loaded = true;
    } catch (e) {
      S.admin.error = String((e && e.message) || e);
    } finally {
      S.admin.loading = false;
      if (CC.app && typeof CC.app.render === 'function' && CC.ui && CC.ui.view === 'settings') CC.app.render();
    }
  };

  function genInviteCode() {
    const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    const b = new Uint8Array(8);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(b);
    else { for (let i = 0; i < 8; i++) b[i] = Math.floor(Math.random() * 256); }
    let s = '';
    for (let i = 0; i < 8; i++) s += chars[b[i] % chars.length];
    return 'CC-' + s.slice(0, 4) + '-' + s.slice(4);
  }

  S.createInvite = async function (opts) {
    if (!S.profile || S.profile.role !== 'admin') throw new Error('중등 담당선생님만 초대 코드를 만들 수 있어요.');
    opts = opts || {};
    const role = opts.role === 'admin' ? 'admin' : 'teacher';
    let classIds = (opts.classIds || []).filter(function (c) { return U.isUuid(c); });
    if (role === 'admin') classIds = []; // 원장은 학원 전체 반을 보므로 배정 불필요
    const days = Number(opts.days) || 0;
    let lastErr = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = genInviteCode();
      const row = {
        code: code, academy_id: myAcademy(), role: role, class_ids: classIds,
        created_by: myId(),
        expires_at: days > 0 ? new Date(Date.now() + days * 86400000).toISOString() : null
      };
      const res = await S.client.from('invites').insert(row).select().single();
      if (!res.error) { await S.refreshAdminData(); return res.data; }
      lastErr = res.error;
      if (!/duplicate key/i.test(res.error.message || '') && (res.error.code || '') !== '23505') break;
    }
    throw new Error((lastErr && lastErr.message) || '초대 코드를 만들지 못했어요.');
  };

  S.deleteInvite = async function (code) {
    const res = await S.client.from('invites').delete().eq('code', code);
    if (res.error) throw res.error;
    await S.refreshAdminData();
  };

  S.assignTeacherClasses = async function (teacherId, classIds) {
    if (!S.profile || S.profile.role !== 'admin') throw new Error('중등 담당선생님만 반을 배정할 수 있어요.');
    const wanted = (classIds || []).filter(function (c) { return U.isUuid(c); });
    const curIds = (S.admin.assignments || []).filter(function (a) { return a.teacher_id === teacherId; }).map(function (a) { return a.class_id; });
    const toAdd = wanted.filter(function (c) { return curIds.indexOf(c) < 0; });
    const toDel = curIds.filter(function (c) { return wanted.indexOf(c) < 0; });
    if (toDel.length) {
      const res = await S.client.from('class_teachers').delete().eq('teacher_id', teacherId).in('class_id', toDel);
      if (res.error) throw res.error;
    }
    if (toAdd.length) {
      const res = await S.client.from('class_teachers').insert(toAdd.map(function (c) { return { class_id: c, teacher_id: teacherId }; }));
      if (res.error) throw res.error;
    }
    await S.refreshAdminData();
    return { added: toAdd.length, removed: toDel.length };
  };

  S.setTeacherActive = async function (teacherId, active) {
    if (!S.profile || S.profile.role !== 'admin') throw new Error('중등 담당선생님만 변경할 수 있어요.');
    if (teacherId === S.profile.id) throw new Error('내 계정은 비활성화할 수 없어요.');
    const res = await S.client.from('profiles').update({ active: !!active }).eq('id', teacherId).select().single();
    if (res.error) throw res.error;
    await S.refreshAdminData();
    return res.data;
  };

  // ---------- 내보내기 ----------
  S._cfg = readCfg;
  S._validateCfg = validateCfgInput;
  S._mapAuthError = mapAuthError;
})();
