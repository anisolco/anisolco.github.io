/* 수업관리 (Class Care) v2.0.0 — 화면 · 동작
 * Supabase 로그인 → 오늘의 T → 수업 입력(단어·리딩·문법 테스트, 빈칸 자동 100점) → 재시·보강
 * → 학부모 리포트(일일·월간, 카톡 문구+학부모 전용 링크) → 반·학생 관리 → 설정
 * (v1.0.10: 별도 '문법 시험' 메뉴 제거 — 문법 점수는 수업 입력의 테스트 칸에 기록)
 * (v2.0.0: PIN 잠금 → Supabase 이메일 로그인 · 선생님 초대 · 행 단위 동기화 · Realtime)
 */
(function () {
  const CC = window.CC;
  const U = CC.util;
  const C = CC.crypto;
  const S = CC.sync;
  const D = CC.store;
  const R = CC.report;
  const CFG = CC.config;

  CC.session = null;
  CC.ui = {
    view: 'today', dashDate: U.todayStr(),
    inputDate: U.todayStr(), inputClassId: null,
    retestTab: 'retest',
    reportTab: 'monthly', reportDate: U.todayStr(), reportClassId: '', reportUnsentOnly: false,
    monthReport: U.todayMonth(), monthClassId: '', monthStudentId: '',
    manageClassId: null, manageForm: null
  };

  let lastActivity = Date.now();
  let failCount = 0, lockCooldownUntil = 0;
  let modalBackResolve = null;

  // ---------- 아이콘 ----------
  const ICONS = {
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    spell: '<path d="M4 19.5V5a2 2 0 0 1 2-2h12v18H6a2 2 0 0 1-2-2Z"/><path d="M8 7h6M8 11h6M8 15h4"/>',
    repeat: '<path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/>',
    chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z"/>',
    users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>'
  };
  function icon(name) {
    return '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
  }

  function $(sel) { return document.querySelector(sel); }
  function $$(sel) { return Array.from(document.querySelectorAll(sel)); }

  // ---------- 토스트 · 모달 ----------
  function toast(msg, tone) {
    const el = $('#toast'); if (!el) return;
    el.textContent = msg; el.className = 'toast show ' + (tone || '');
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.className = 'toast'; setTimeout(function () { if (el.className === 'toast') el.hidden = true; }, 260); }, 3200);
  }

  function closeModal() {
    const back = $('#modal'); if (!back) return;
    back.hidden = true; modalBackResolve = null;
  }

  function openModal(opts) {
    const back = $('#modal');
    const card = back.querySelector('.modal-card');
    if (card) card.classList.toggle('wide', !!opts.wide);
    $('#mTitle').textContent = opts.title || '';
    $('#mBody').innerHTML = opts.html || '';
    const actions = $('#mActions'); actions.innerHTML = '';
    (opts.actions || [{ label: '닫기', kind: 'ghost' }]).forEach(function (a) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn ' + (a.kind === 'primary' ? 'btn-primary' : a.kind === 'danger' ? 'btn-danger' : a.kind === 'navy' ? 'btn-navy' : 'btn-ghost') + (a.align === 'left' ? ' align-left' : '');
      b.textContent = a.label;
      b.addEventListener('click', async function () {
        if (a.before) { const ok = await a.before(); if (ok === false) return; }
        closeModal();
        if (a.onClick) await a.onClick();
      });
      actions.appendChild(b);
    });
    back.hidden = false;
    const first = back.querySelector('input:not([type=hidden]), textarea, select');
    if (first) setTimeout(function () { try { first.focus(); } catch (_) {} }, 40);
    return back;
  }

  function uiConfirm(opts) {
    return new Promise(function (resolve) {
      let done = false;
      function fin(v) { if (done) return; done = true; modalBackResolve = null; resolve(v); }
      modalBackResolve = fin;
      openModal({
        title: opts.title || '확인',
        html: '<div class="confirm-body">' + (opts.html || '<p>' + U.esc(opts.message || '') + '</p>') + '</div>',
        actions: [
          { label: opts.cancelText || '취소', kind: 'ghost', onClick: function () { fin(false); } },
          { label: opts.okText || '확인', kind: opts.danger ? 'danger' : 'primary', onClick: function () { fin(true); } }
        ]
      });
    });
  }

  function uiFormModal(opts) {
    return new Promise(function (resolve) {
      let done = false;
      function fin(v) { if (done) return; done = true; modalBackResolve = null; resolve(v); }
      modalBackResolve = fin;
      let html = '';
      (opts.fields || []).forEach(function (f, i) {
        html += '<label class="field"><span>' + U.esc(f.label) + '</span><input class="text-inp" id="mf_' + i + '" type="' + (f.type || 'text') + '" value="' + U.esc(f.value || '') + '" placeholder="' + U.esc(f.placeholder || '') + '"></label>';
      });
      if (opts.note) html += '<p class="muted small">' + opts.note + '</p>';
      openModal({
        title: opts.title || '',
        html: html,
        actions: [
          { label: '취소', kind: 'ghost', onClick: function () { fin(null); } },
          { label: opts.okText || '저장', kind: 'primary', onClick: function () {
              const vals = {};
              (opts.fields || []).forEach(function (f, i) { const el = document.getElementById('mf_' + i); vals[f.key] = el ? el.value.trim() : ''; });
              fin(vals);
            } }
        ]
      });
    });
  }

  // ---------- 세션 (Supabase Auth) ----------
  function onSignedIn() {
    lastActivity = Date.now();
    const au = $('#auth'); if (au) au.hidden = true;
    const pa = $('#parent'); if (pa) pa.hidden = true;
    $('#app').hidden = false;
    CC.ui.view = CC.bootView || 'today';
    CC.bootView = null;
    ensureUiDefaults(true);
    render();
  }

  function onSignedOut() {
    const main = $('#main'); if (main) main.innerHTML = '';
    const nav = $('#nav'); if (nav) nav.innerHTML = '';
    const sf = $('#sideFoot'); if (sf) sf.innerHTML = '';
    $('#app').hidden = true;
    closeModal();
  }

  function logout() { S.signOut(); }

  function autoLockCheck() {
    if (!CC.session || !D.state) return;
    const min = Number(D.state.settings.autoLockMin) || 0;
    if (min > 0 && Date.now() - lastActivity > min * 60000) {
      toast('오래 입력이 없어 자동 로그아웃했어요.', 'info');
      logout();
    }
  }

  // ---------- 공통 데이터 변경 ----------
  function touch() {
    if (!D.state) return;
    D.state.updatedAt = new Date().toISOString();
    // v2.0.0: 바뀐 행(수업·기록·재시·보강·반·학생 등)만 골라 Supabase 에 upsert (supabase-sync.js)
    S.schedulePush();
  }

  function isEditing() {
    const a = document.activeElement;
    if (!a) return false;
    const main = $('#main');
    if (!main || !main.contains(a)) return false;
    if (a.tagName === 'INPUT' && a.type !== 'checkbox' && a.type !== 'radio') return true;
    if (a.tagName === 'TEXTAREA' || a.tagName === 'SELECT') return true;
    return false;
  }

  function onRemoteApplied(manual) {
    if (!D.state || !CC.session) return;
    ensureUiDefaults(false);
    render();
    if (manual) toast('최신 내용을 불러왔어요.', 'info');
  }

  function ensureUiDefaults(reset) {
    const st = D.state; if (!st) return;
    const today = U.todayStr();
    const has = function (id) { return !!(id && st.classes.some(function (c) { return c.id === id; })); };
    if (reset) {
      CC.ui.dashDate = today; CC.ui.inputDate = today; CC.ui.reportDate = today;
      CC.ui.monthReport = U.todayMonth();
      CC.ui.reportClassId = ''; CC.ui.monthClassId = ''; CC.ui.monthStudentId = '';
      CC.ui.manageForm = null; CC.ui.reportUnsentOnly = false; CC.ui.retestTab = 'retest'; CC.ui.reportTab = 'monthly';
    }
    // v1.0.10: 없어진 '문법 시험' 화면을 가리키면 수업 입력으로 보낸다
    if (CC.ui.view === 'grammar') CC.ui.view = 'input';
    if (!has(CC.ui.inputClassId)) {
      const t = st.classes.find(function (c) { return (c.days || []).indexOf(U.dow(CC.ui.inputDate)) >= 0; });
      CC.ui.inputClassId = t ? t.id : (st.classes[0] ? st.classes[0].id : null);
    }
    if (!has(CC.ui.manageClassId)) CC.ui.manageClassId = st.classes[0] ? st.classes[0].id : null;
    if (CC.ui.reportClassId && !has(CC.ui.reportClassId)) CC.ui.reportClassId = '';
    if (CC.ui.monthClassId && !has(CC.ui.monthClassId)) CC.ui.monthClassId = '';
    if (CC.ui.monthStudentId && !st.students.some(function (s) { return s.id === CC.ui.monthStudentId; })) CC.ui.monthStudentId = '';
  }

  // ---------- 내비게이션 ----------
  const NAV = [
    { id: 'today', label: '오늘의 T', icon: 'sun' },
    { id: 'input', label: '수업 입력', icon: 'edit' },
    { id: 'retest', label: '재시 · 보강', icon: 'repeat' },
    { id: 'report', label: '학부모 리포트', icon: 'chat' },
    { id: 'manage', label: '반 · 학생 관리', icon: 'users' },
    { id: 'settings', label: '설정', icon: 'gear' }
  ];
  const VIEW_TITLES = { today: '오늘의 T', input: '수업 입력', retest: '재시 · 보강', report: '학부모 리포트', manage: '반 · 학생 관리', settings: '설정' };

  function setView(view) {
    if (view === 'grammar') view = 'input'; // v1.0.10: 문법 시험 메뉴 제거 → 수업 입력으로
    CC.ui.view = view;
    CC.ui._resetScroll = true;
    render();
  }

  function navBadge(id) {
    const st = D.state; if (!st) return 0;
    if (id === 'retest') return D.openRetests().length + D.pendingMakeups().length;
    if (id === 'report') {
      const month = U.todayMonth();
      return D.monthlyTargets(month).filter(function (t) { return !D.isSent(D.mRepKey(t.cls.id, t.student.id, month)); }).length;
    }
    return 0;
  }

  function renderSidebar() {
    const nav = $('#nav'); if (!nav) return;
    nav.innerHTML = NAV.map(function (n) {
      const b = n.id === CC.ui.view ? '' : navBadge(n.id);
      return '<button type="button" class="nav-item ' + (n.id === CC.ui.view ? 'active' : '') + '" data-act="nav" data-view="' + n.id + '">' + icon(n.icon) + '<span class="nav-label">' + n.label + '</span>' + (b ? '<span class="nav-badge">' + b + '</span>' : '') + '</button>';
    }).join('');
    const st = D.state;
    const sf = $('#sideFoot');
    const prof = (CC.session && CC.session.profile) || {};
    const acad = (CC.session && CC.session.academy) || {};
    const isAdmin = !!(CC.session && CC.session.role === 'admin');
    const roleTxt = isAdmin ? '중등 담당선생님' : '선생님';
    const teacherNm = prof.display_name || st.settings.teacherName || '선생님';
    sf.innerHTML = '<div class="side-user"><span class="side-user-name">' + U.esc(teacherNm) + '</span> <span class="role-badge ' + (isAdmin ? 'admin' : 'teacher') + '">' + roleTxt + '</span></div>'
      + '<div class="side-academy">' + U.esc(acad.name || st.settings.academyName || '') + '</div>'
      + '<button type="button" class="side-lock" data-act="logout">↪ 로그아웃</button>'
      + '<div class="side-ver">Class Care v' + U.esc(CFG.appVersion) + ' · Supabase</div>';
    const tt = $('#topTitle'); if (tt) tt.textContent = VIEW_TITLES[CC.ui.view] || '수업관리';
  }

  function renderSyncPill() {
    const pill = $('#syncPill'); if (!pill || !CC.session) return;
    pill.textContent = S.statusText();
    const cls = S.status === 'ok' ? 'ok' : S.status === 'syncing' ? 'sync' : (S.status === 'error' || S.status === 'offline') ? 'err' : S.status === 'pending' ? 'pend' : '';
    pill.className = 'sync-pill ' + cls;
    pill.title = S.lastError ? ('마지막 오류: ' + S.lastError) : '클릭하면 지금 동기화해요';
  }

  function render() {
    if (!D.state || !CC.session) return;
    ensureUiDefaults(false);
    renderSidebar();
    renderSyncPill();
    const main = $('#main'); if (!main) return;
    const st = main.scrollTop;
    let html = '';
    switch (CC.ui.view) {
      case 'today': html = viewToday(); break;
      case 'input': html = viewInput(); break;
      case 'retest': html = viewRetest(); break;
      case 'report': html = viewReport(); break;
      case 'manage': html = viewManage(); break;
      case 'settings': html = viewSettings(); break;
      default: html = viewToday();
    }
    main.innerHTML = html;
    if (CC.ui._resetScroll) { main.scrollTop = 0; CC.ui._resetScroll = false; } else { main.scrollTop = st; }
    afterRender();
  }

  function afterRender() {
    $$('textarea.rep-text').forEach(autoGrow);
    $$('textarea.hw-textarea').forEach(autoGrowHw);
    if (CC.ui._focusId) {
      const el = document.getElementById(CC.ui._focusId);
      CC.ui._focusId = null;
      if (el) { try { el.focus(); } catch (_) {} }
    }
  }

  function autoGrow(ta) {
    if (!ta || !ta.style) return;
    ta.style.height = 'auto';
    ta.style.height = Math.min(Math.max(ta.scrollHeight + 4, 160), 900) + 'px';
  }

  function autoGrowHw(ta) {
    if (!ta || !ta.style) return;
    ta.style.height = 'auto';
    ta.style.height = Math.min(Math.max(ta.scrollHeight + 4, 172), 660) + 'px';
  }

  // ---------- 공통 HTML 조각 ----------
  function kpi(label, num, unit, sub, tone) {
    return '<div class="kpi ' + tone + '"><div class="kpi-label">' + label + '</div><div class="kpi-num">' + num + '<span>' + unit + '</span></div><div class="kpi-sub">' + U.esc(sub) + '</div></div>';
  }

  function classDayStats(cls, date, stu) {
    const recs = stu.map(function (s) { return D.getRecord(cls.id, s.id, date); }).filter(Boolean);
    const attN = recs.filter(function (r) { return r.status; }).length;
    const hwN = recs.filter(function (r) { return r.hw; }).length;
    const words = recs.filter(function (r) { return r.status !== 'absent' && U.isScore(r.word); }).map(function (r) { return Number(r.word); });
    const reads = recs.filter(function (r) { return r.status !== 'absent' && U.isScore(r.reading); }).map(function (r) { return Number(r.reading); });
    const grams = recs.filter(function (r) { return r.status !== 'absent' && U.isScore(r.grammar); }).map(function (r) { return Number(r.grammar); });
    const avg = function (a) { return a.length ? Math.round(a.reduce(function (x, y) { return x + y; }, 0) / a.length) : null; };
    let chips = '';
    chips += '<span class="stat-chip"><i>출결</i> ' + attN + '/' + stu.length + '</span>';
    chips += '<span class="stat-chip"><i>과제</i> ' + hwN + '/' + stu.length + '</span>';
    if (avg(words) !== null) chips += '<span class="stat-chip"><i>단어</i> 평균 ' + avg(words) + '점</span>';
    if (avg(reads) !== null) chips += '<span class="stat-chip"><i>리딩</i> 평균 ' + avg(reads) + '점</span>';
    if (avg(grams) !== null) chips += '<span class="stat-chip"><i>문법</i> 평균 ' + avg(grams) + '점</span>';
    return { chips: chips };
  }

  function emptyCard(emoji, title, sub, actionsHtml) {
    return '<div class="card empty-card"><div class="empty-emoji">' + emoji + '</div><div class="empty-title">' + title + '</div><div class="empty-sub">' + (sub || '') + '</div>' + (actionsHtml ? '<div class="empty-actions">' + actionsHtml + '</div>' : '') + '</div>';
  }

  function kindTag(kind) {
    const cls = kind === 'reading' ? 'blue' : kind === 'grammar' ? 'amber' : 'sage';
    return '<span class="kind-tag ' + cls + '">' + D.kindNameKo(kind) + '</span>';
  }

  // ============================================================
  // ① 오늘의 T
  // ============================================================
  function viewToday() {
    const st = D.state;
    const date = CC.ui.dashDate;
    const today = U.todayStr();
    const dow = U.dow(date);
    const todays = st.classes.filter(function (c) { return (c.days || []).indexOf(dow) >= 0; })
      .sort(function (a, b) { return String(a.time || '').localeCompare(String(b.time || '')); });
    const openRt = D.openRetests();
    const pendMk = D.pendingMakeups();
    const thisMonth = U.todayMonth();
    const unsentM = D.monthlyTargets(thisMonth).filter(function (t) { return !D.isSent(D.mRepKey(t.cls.id, t.student.id, thisMonth)); });
    const risks = D.riskStudents(today);
    const totalTodayStudents = todays.reduce(function (n, c) { return n + D.classStudents(c.id).length; }, 0);
    const sampleExists = st.classes.some(function (c) { return c.isSample; }) || st.students.some(function (s) { return s.isSample; });

    let h = '';
    h += '<div class="page-head"><div><h1>오늘의 T</h1><p class="subline">' + U.esc(U.fmtDateKo(date, true)) + ' · 오늘 챙길 것들을 한눈에 봐요.</p></div></div>';
    if (sampleExists) {
      h += '<div class="banner-sample">🌱 지금은 <b>예시 반과 예시 학생 3명</b>이 들어 있어요. 자유롭게 눌러 보시고, 실제 반을 시작할 때는 <button type="button" class="linklike strong" data-act="clear-sample">예시 데이터 비우기</button>를 눌러 주세요.</div>';
    }

    h += '<div class="kpi-grid">'
      + kpi('오늘 수업', todays.length, '개 반', totalTodayStudents + '명 · ' + U.daysLabel([dow]) + '요일', 'sage')
      + kpi('재시 대상', openRt.length, '명', openRt.length ? '단어·리딩·문법 재시 진행 중' : '모두 통과했어요', 'amber')
      + kpi('보강 대기', pendMk.length, '명', pendMk.length ? '일정 잡고 완료 처리' : '대기 중인 보강이 없어요', 'rose')
      + kpi('월간 리포트 미발송', unsentM.length, '명', unsentM.length ? U.monthLabel(thisMonth) + ' 월간 리포트' : '이번 달 리포트 모두 발송', 'blue')
      + '</div>';

    h += '<div class="date-strip"><button type="button" class="icon-btn" data-act="dash-prev" title="이전 날">‹</button><button type="button" class="btn btn-ghost btn-sm" data-act="dash-today">오늘로</button><button type="button" class="icon-btn" data-act="dash-next" title="다음 날">›</button></div>';

    h += '<section class="section"><div class="section-head"><h2>오늘 수업</h2><span class="section-sub">' + U.esc(U.fmtDateKo(date)) + '</span></div>';
    if (!todays.length) {
      h += emptyCard('☕', '오늘은 예정된 반 수업이 없어요.', st.classes.length ? '다른 날짜 수업을 준비하거나, 반 요일을 확인해 보세요.' : '반·학생 관리에서 첫 반을 만들어 보세요.',
        (st.classes.length ? '<button type="button" class="btn btn-outline btn-sm" data-act="goto" data-view="input">수업 입력 열기</button>' : '') + '<button type="button" class="btn btn-outline btn-sm" data-act="goto" data-view="manage">반 관리</button>');
    } else {
      h += '<div class="cls-grid">';
      todays.forEach(function (cls) {
        const stu = D.classStudents(cls.id);
        const les = D.getLesson(cls.id, date);
        const stats = classDayStats(cls, date, stu);
        const closed = les && les.closedAt;
        h += '<div class="card cls-card">'
          + '<div class="cls-top"><div><div class="cls-name">' + U.esc(cls.name) + (cls.isSample ? ' <span class="chip-sample">예시</span>' : '') + '</div><div class="cls-meta">' + U.esc(U.daysLabel(cls.days)) + ' · ' + U.esc(cls.time || '시간 미정') + ' · 학생 ' + stu.length + '명 · ' + D.classPassText(cls) + '</div></div>'
          + '<span class="pill ' + (closed ? 'sage' : 'neutral') + '">' + (closed ? '수업 마감 ✓' : '입력 전') + '</span></div>'
          + '<div class="cls-topic">' + (function () {
            const tp = les ? String(les.topic || '').trim() : '';
            const pf = les ? [['리딩', les.progressReading], ['문법', les.progressGrammar], ['영작', les.progressWriting]].filter(function (p) { return String(p[1] || '').trim(); }).map(function (p) { return p[0] + ' ' + String(p[1]).trim(); }).join(' · ') : '';
            const txt = tp || pf;
            return txt ? '<span class="cls-topic-label">오늘 진도</span> ' + U.esc(txt) : '<span class="muted">아직 오늘 진도를 입력하지 않았어요.</span>';
          })() + '</div>'
          + '<div class="cls-stats">' + stats.chips + '</div>'
          + '<div class="cls-actions"><button type="button" class="btn btn-primary btn-sm" data-act="view-input-for" data-cid="' + cls.id + '">수업 입력</button><button type="button" class="btn btn-outline btn-sm" data-act="view-report-for" data-cid="' + cls.id + '">리포트</button></div>'
          + '</div>';
      });
      h += '</div>';
    }
    h += '</section>';

    h += '<div class="grid-2">';
    // 재시 대상
    h += '<section class="card list-card"><div class="card-head"><h3>재시 대상</h3><span class="count-badge amber">' + openRt.length + '명</span></div>';
    if (!openRt.length) h += '<div class="empty-line">재시 대상이 없어요. 아주 좋아요! 👍</div>';
    else {
      h += '<div class="mini-list">';
      openRt.slice(0, 6).forEach(function (rt) {
        const stu = D.getStudent(rt.studentId), cls = D.getClass(rt.classId);
        const att = rt.attempts || [];
        const detail = rt.firstScore != null ? rt.firstScore + '점 · 기준 ' + (cls ? D.passScoreOf(cls, rt.testKind) : 80) : '미응시';
        h += '<div class="mini-row"><div class="mini-main"><b>' + U.esc(stu ? stu.name : '?') + '</b> ' + kindTag(rt.testKind) + ' <span class="sub">' + U.esc(cls ? cls.name : '') + ' · ' + detail + '</span></div><span class="mini-detail">' + (att.length ? att.map(function (a) { return a.round + '차 ' + a.score + '점'; }).join(' → ') : '재시 전') + '</span></div>';
      });
      h += '</div>';
      if (openRt.length > 6) h += '<div class="list-more">외 ' + (openRt.length - 6) + '명</div>';
      h += '<div class="list-foot"><button type="button" class="btn btn-ghost btn-sm" data-act="goto-retest" data-tab="retest">재시 관리 열기 →</button></div>';
    }
    h += '</section>';

    // 보강 대기
    h += '<section class="card list-card"><div class="card-head"><h3>보강 대기</h3><span class="count-badge rose">' + pendMk.length + '명</span></div>';
    if (!pendMk.length) h += '<div class="empty-line">대기 중인 보강이 없어요.</div>';
    else {
      h += '<div class="mini-list">';
      pendMk.slice(0, 6).forEach(function (mk) {
        const stu = D.getStudent(mk.studentId), cls = D.getClass(mk.classId);
        const detail = mk.scheduledAt ? U.fmtLocalDateTimeKo(mk.scheduledAt) + (mk.method ? ' · ' + mk.method : '') : '일정 미정';
        h += '<div class="mini-row"><div class="mini-main"><b>' + U.esc(stu ? stu.name : '?') + '</b> <span class="sub">' + U.esc(cls ? cls.name : '') + ' · 결석 ' + U.fmtShort(mk.absentDate) + '</span></div><span class="mini-detail">' + U.esc(detail) + '</span></div>';
      });
      h += '</div>';
      if (pendMk.length > 6) h += '<div class="list-more">외 ' + (pendMk.length - 6) + '명</div>';
      h += '<div class="list-foot"><button type="button" class="btn btn-ghost btn-sm" data-act="goto-retest" data-tab="makeup">보강 관리 열기 →</button></div>';
    }
    h += '</section>';

    // 위험 학생
    h += '<section class="card list-card"><div class="card-head"><h3>위험 학생 알림</h3><span class="count-badge red">' + risks.length + '명</span></div>';
    if (!risks.length) h += '<div class="empty-line">최근 60일 기준 3회 이상 누적된 학생이 없어요.</div>';
    else {
      h += '<div class="mini-list">';
      risks.slice(0, 6).forEach(function (rk) {
        h += '<div class="mini-row"><div class="mini-main"><b>' + U.esc(rk.student.name) + '</b> <span class="sub">' + U.esc(rk.cls ? rk.cls.name : '') + '</span><span class="risk-chips">'
          + (rk.absent ? '<i>결석 ' + rk.absent + '</i>' : '') + (rk.missHw ? '<i>숙제 미제출 ' + rk.missHw + '</i>' : '') + (rk.rtFail ? '<i>재시 미통과 ' + rk.rtFail + '</i>' : '')
          + '</span></div><span class="risk-total">' + rk.total + '회</span></div>';
      });
      h += '</div>';
    }
    h += '<div class="list-note">기준: 최근 60일 결석 · 숙제 미제출 · 재시 미통과 합 3회 이상</div></section>';

    // 월간 리포트 미발송 (이번 달)
    h += '<section class="card list-card"><div class="card-head"><h3>월간 리포트 미발송</h3><span class="count-badge blue">' + unsentM.length + '명</span></div>';
    if (!unsentM.length) h += '<div class="empty-line">' + U.monthLabel(thisMonth) + ' 월간 리포트를 모두 발송했어요. 👍</div>';
    else {
      h += '<div class="name-chips">';
      unsentM.slice(0, 12).forEach(function (t) { h += '<span class="name-chip">' + U.esc(t.student.name) + '<i>' + U.esc(t.cls.name) + '</i></span>'; });
      if (unsentM.length > 12) h += '<span class="name-chip more">외 ' + (unsentM.length - 12) + '명</span>';
      h += '</div><div class="list-foot"><button type="button" class="btn btn-ghost btn-sm" data-act="view-report-for" data-cid="">월간 리포트 쓰러 가기 →</button></div>';
    }
    h += '<div class="list-note">한 달에 한 번, 이번 달 점수와 기록을 모아 보내는 월간 리포트 기준이에요. 발송 완료로 표시하면 여기서 빠져요.</div></section>';
    h += '</div>';
    return h;
  }

  // ============================================================
  // ② 수업 입력 (단어 · 리딩 테스트 · 빈칸 자동 100점)
  // ============================================================
  function segStatus(v) {
    function b(val, label, color) { return '<button type="button" class="seg-btn ' + (v === val ? 'active ' + color : '') + '" data-act="set-status" data-v="' + val + '">' + label + '</button>'; }
    return '<div class="seg">' + b('present', '출석', 'green') + b('late', '지각', 'amber') + b('absent', '결석', 'red') + '</div>';
  }
  function segHw(v) {
    function b(val, label, color) { return '<button type="button" class="seg-btn ' + (v === val ? 'active ' + color : '') + '" data-act="set-hw" data-v="' + val + '">' + label + '</button>'; }
    return '<div class="seg">' + b('done', '완료', 'green') + b('partial', '미완', 'amber') + b('missing', '미제출', 'red') + '</div>';
  }
  function scoreCell(kind, value, absent, enabled, pass, sid) {
    if (!enabled) return '<span class="score-off">미시행</span>';
    if (absent) return '<span class="score-off">결석</span>';
    const has = U.isScore(value);
    const ok = has && Number(value) >= pass;
    const verdict = has ? (ok ? 'pass' : 'fail') : '';
    return '<div class="score-cell"><input class="score-inp' + (has ? '' : ' blank') + '" type="text" inputmode="numeric" maxlength="3" autocomplete="off" data-field="record.' + kind + '" data-sid="' + sid + '" value="' + (has ? U.esc(value) : '') + '" placeholder="100" title="클릭하면 비워져요 · 비운 채로 두면 100점"><span class="score-tag ' + verdict + '" data-tag="' + kind + '">' + (verdict === 'pass' ? '통과' : verdict === 'fail' ? '재시' : '') + '</span></div>';
  }

  // v2.1.4: 수업 입력 상단 통과 기준 안내 — 과목별로 다르면 '통과 기준: 단어 90 · 리딩 80 · 문법 70', 같으면 '통과 기준 80점'
  function passGuideText(cls) {
    const w = D.passScoreOf(cls, 'word'), r = D.passScoreOf(cls, 'reading'), g = D.passScoreOf(cls, 'grammar');
    if (w === r && r === g) return '통과 기준 <b>' + w + '점</b>';
    return '통과 기준: <b>단어 ' + w + '</b> · <b>리딩 ' + r + '</b> · <b>문법 ' + g + '</b>';
  }

  function inputSummaryHtml(cid, date) {
    const cls = D.getClass(cid); if (!cls) return '';
    const stu = D.classStudents(cid);
    const lesObj = D.getLesson(cid, date);
    const att = { present: 0, late: 0, absent: 0 }, hw = { done: 0, partial: 0, missing: 0 }, w = [], r = [], g = [];
    stu.forEach(function (s) {
      const rec = D.getRecord(cid, s.id, date) || {};
      // v2.1.1: 빈칸은 기본 출석(present)·과제 완료(done)로 센다
      const stK = D.statusOf(rec), hwK = D.hwOf(rec);
      att[stK]++; hw[hwK]++;
      if (stK !== 'absent') {
        if (U.isScore(rec.word)) w.push(Number(rec.word));
        if (U.isScore(rec.reading)) r.push(Number(rec.reading));
        if (U.isScore(rec.grammar)) g.push(Number(rec.grammar));
      }
    });
    const avg = function (a) { return a.length ? Math.round(a.reduce(function (x, y) { return x + y; }, 0) / a.length) : '-'; };
    const bits = [];
    bits.push('<span class="sum-chip"><i>출석</i> ' + att.present + '</span><span class="sum-chip"><i>지각</i> ' + att.late + '</span><span class="sum-chip"><i>결석</i> ' + att.absent + '</span>');
    bits.push('<span class="sum-sep"></span>');
    bits.push('<span class="sum-chip"><i>과제 완료</i> ' + hw.done + '</span><span class="sum-chip"><i>미완</i> ' + hw.partial + '</span><span class="sum-chip warn"><i>미제출</i> ' + hw.missing + '</span>');
    // 비워 둔(=이름 없는) 테스트는 평균 칸도 넣지 않는다
    const used = { word: D.lessonWordOn(lesObj) || w.length > 0, reading: D.lessonReadingOn(lesObj) || r.length > 0, grammar: D.lessonGrammarOn(lesObj) || g.length > 0 };
    const testBits = [];
    if (used.word) testBits.push('<span class="sum-chip"><i>단어 평균</i> ' + avg(w) + '</span>');
    if (used.reading) testBits.push('<span class="sum-chip"><i>리딩 평균</i> ' + avg(r) + '</span>');
    if (used.grammar) testBits.push('<span class="sum-chip"><i>문법 평균</i> ' + avg(g) + '</span>');
    if (testBits.length) { bits.push('<span class="sum-sep"></span>'); bits.push(testBits.join('')); }
    const fails = stu.filter(function (s) {
      const rec = D.getRecord(cid, s.id, date);
      if (!rec || D.statusOf(rec) === 'absent') return false;
      return D.kinds.some(function (k) { return U.isScore(rec[k]) && Number(rec[k]) < D.passScoreOf(cls, k); });
    }).length;
    if (fails) bits.push('<span class="sum-chip fail"><i>재시 대상</i> ' + fails + '명</span>');
    return bits.join('');
  }

  // ---------- 숙제 기본 양식 ----------
  // 테스트 요일 기본값: 수업 날짜 기준 다음 수업일(반 요일 기준). 반 요일이 없으면 금·토·일→월요일, 그 외 다음 날
  function defaultHwTestDay(date, cls) {
    const dow = U.dow(date);
    const days = (cls && cls.days) || [];
    if (days.length) {
      for (let k = 1; k <= 7; k++) {
        const d = (dow + k) % 7;
        if (days.indexOf(d) >= 0) return U.WEEK_FULL[d];
      }
    }
    if (dow === 5 || dow === 6 || dow === 0) return '월요일';
    return U.WEEK_FULL[(dow + 1) % 7];
  }

  function normHwProg(v, prefixRe) {
    let s = String(v == null ? '' : v).trim().replace(/\s+/g, ' ');
    if (prefixRe) s = s.replace(prefixRe, '');
    return s.trim();
  }

  function readHwQuick() {
    function val(field) { const el = document.querySelector('[data-field="' + field + '"]'); return el ? String(el.value || '') : ''; }
    const cid = CC.ui.inputClassId, date = CC.ui.inputDate;
    return {
      wordDay: normHwProg(val('lesson.hwWordDay'), /^day\s*/i),
      readingS: normHwProg(val('lesson.hwReadingS')),   // v2.1.8: S 자동 제거 없음 — 35 그대로 / S35 그대로
      grammarPages: normHwProg(val('lesson.hwGrammarPages'), /^p\.?\s*/i),
      writingPages: normHwProg(val('lesson.hwWritingPages'), /^p\.?\s*/i),
      testDay: val('lesson.hwTestDay').trim() || defaultHwTestDay(date, D.getClass(cid))
    };
  }

  // v1.0.9: 숙제 기본 양식 편집 — 기본 양식은 안이솔 님 원문(단어·리딩·문법 + 테스트),
  // 선생님이 [양식 편집]에서 고쳐 저장한 값은 state.settings.hwTemplate 에 저장한다.
  // 비어 있거나 없으면 항상 기본 양식을 쓴다.
  // v2.1.6: 영작 p. 추가 — 기본 양식에 '4. 영작' 칸을 넣는다. 저장된 커스텀 양식(hwTemplate)은 그대로 두고 덮어쓰지 않는다.
  // v2.1.7: 빈 과목 제외·번호 재정렬 — 숙제를 만들 때 값이 비어 있는 과목({단어DAY}·{리딩S}·{문법페이지}·{영작페이지})의
  // 블록·줄은 빼고 남은 번호를 1. 2. 3. …으로 다시 매긴다 (omitEmptyHwItems).
  // v2.1.8: 숙제 안내의 하드코딩된 '리딩 S' 에서 S 제거 — 기본 양식은 '2. 리딩 {리딩S}' / '2. 리딩 {리딩S} 해석 5문장…'.
  //   치환 변수 {리딩S} 와 저장 필드 lessons.hw_inputs.readingS 는 호환성을 위해 그대로 둔다.
  // 예전 14줄 기본 양식(영작 칸 없음 · S 포함)은 LEGACY_HW_TEMPLATE 로 따로 기억해 둔다.
  function hwTemplateText(withWriting, withS) {
    const lines = [
      '<{날짜} {요일} 숙제>',
      '1. 워드마스터 단어 day{단어DAY}외우기',
      ' 1) 영어 듣고 영, 뜻 2번씩 적기',
      '',
      withS ? '2. 리딩S{리딩S}' : '2. 리딩 {리딩S}',
      '1) 어려운 문장 2개 이상 골라서 영,뜻 쓰기',
      '2) 단어 모르는 것 5개 이상 골라서 영뜻 2번씩 쓰고 외우기',
      '3) 본문 소리내어 읽기 2번 연습하기',
      '',
      '3. 문법',
      '1) 본책 p.{문법페이지} 풀기'
    ];
    if (withWriting !== false) lines.push('', '4. 영작', '1) 본책 p.{영작페이지} 풀기', '');
    lines.push('[{테스트요일} 테스트]', '1. 단어 DAY{단어DAY} 영어 듣고 영,뜻 적기',
      withS ? '2. 리딩 S{리딩S} 해석 5문장, 단어 뜻 쓰기' : '2. 리딩 {리딩S} 해석 5문장, 단어 뜻 쓰기');
    return lines.join('\n');
  }
  function defaultHwTemplate(withWriting) { return hwTemplateText(withWriting, false); }
  const DEFAULT_HW_TEMPLATE = defaultHwTemplate(true);
  const LEGACY_HW_TEMPLATE = hwTemplateText(false, true);              // 예전 14줄 기본 양식(영작 없음 · S 포함)
  const LEGACY_HW_TEMPLATE_WITH_WRITING = hwTemplateText(true, true);  // v2.1.6~7 기본 양식(S 포함)
  const HW_TEMPLATE_VARS = ['{날짜}', '{요일}', '{단어DAY}', '{리딩S}', '{문법페이지}', '{영작페이지}', '{테스트요일}'];
  const HW_TEMPLATE_RE = /\{(날짜|요일|단어DAY|리딩S|문법페이지|영작페이지|테스트요일)\}/g;
  // v2.1.7: 값이 비면 그 항목을 빼는 치환 칸 (날짜·요일·테스트요일은 늘 값이 있어 빠지지 않는다)
  const HW_OMIT_VAR_SRC = '\\{(단어DAY|리딩S|문법페이지|영작페이지)\\}';  // 문자열 → 아래 정규식으로 쓴다

  function normHwTpl(t) {
    // 줄 앞뒤 공백·빈 줄 차이는 무시하고 '사실상 같은 양식'인지 본다
    return String(t == null ? '' : t).replace(/\r\n?/g, '\n').split('\n').map(function (l) { return l.trim(); }).filter(function (l) { return !!l; }).join('\n').trim();
  }

  function getHwTemplate() {
    const t = D.state && D.state.settings && D.state.settings.hwTemplate;
    return (typeof t === 'string' && t.trim()) ? t : DEFAULT_HW_TEMPLATE;
  }

  // 이번에 기본 양식 적용에 실제로 쓸 양식 — 저장된 양식이 있으면 그대로, 없으면 기본 양식.
  // v2.1.7: 예전 14줄 기본 양식(영작 칸 없음)이 그대로 저장돼 있으면 새 기본 양식을 쓰는 것처럼 다룬다.
  // (저장된 hwTemplate 값 자체는 건드리지 않는다 — 직접 고친 커스텀 양식도 그대로 둔다.)
  function hwTemplateFor(p) {
    const t = D.state && D.state.settings && D.state.settings.hwTemplate;
    if (typeof t === 'string' && t.trim()) {
      const nt = normHwTpl(t);
      if (nt === normHwTpl(LEGACY_HW_TEMPLATE) || nt === normHwTpl(LEGACY_HW_TEMPLATE_WITH_WRITING)) return DEFAULT_HW_TEMPLATE;
      return t;
    }
    return DEFAULT_HW_TEMPLATE;
  }

  function hwVarMap(date, p) {
    const d = U.parseDate(date);
    return {
      '날짜': (d.getMonth() + 1) + '/' + d.getDate(),
      '요일': U.WEEK_FULL[d.getDay()],
      '단어DAY': p && p.wordDay != null ? String(p.wordDay) : '',
      '리딩S': p && p.readingS != null ? String(p.readingS) : '',
      '문법페이지': p && p.grammarPages != null ? String(p.grammarPages) : '',
      '영작페이지': p && p.writingPages != null ? String(p.writingPages) : '',
      '테스트요일': p && p.testDay != null ? String(p.testDay) : ''
    };
  }

  function fillHwTemplate(tpl, vars) {
    return String(tpl == null ? '' : tpl).replace(HW_TEMPLATE_RE, function (_m, k) {
      return vars && vars[k] != null ? String(vars[k]) : '';
    });
  }

  // v2.1.7: 빈 치환 칸을 참조하는 항목을 빼고 번호를 다시 매긴다.
  //  · 과목 블록('1. …') 첫 줄이 빈 칸을 쓰면 블록 전체(하위 '1)' 줄 포함)를 뺀다. (예: 워드마스터 … day{단어DAY}외우기)
  //  · 첫 줄에 바뀌는 칸이 없는 블록('3. 문법')은 하위 줄이 모두 빠지면 머리글도 뺀다.
  //  · 블록 하위 줄('1) …')은 빈 칸을 쓰는 줄을 빼고 남은 줄을 1), 2), 3) …으로 다시 매긴다.
  //  · [테스트] 구역은 빈 칸을 쓰는 줄을 빼고 1., 2. …으로 다시 매기며, 남는 줄이 없으면 머리글까지 뺀다.
  //  · 과목 블록 번호는 남은 순서대로 1., 2., 3. … 다시 매기고, 빈 줄이 겹치면 한 줄로 줄인다.
  function hwLineHasEmptyVar(line, vars) {
    const re = new RegExp(HW_OMIT_VAR_SRC, 'g');
    let m;
    while ((m = re.exec(line))) {
      const val = vars && vars[m[1]] != null ? String(vars[m[1]]).trim() : '';
      if (!val) return true;
    }
    return false;
  }
  function hwLineHasVar(line) {
    return new RegExp(HW_OMIT_VAR_SRC).test(line);
  }
  function omitEmptyHwItems(tpl, vars) {
    const lines = String(tpl == null ? '' : tpl).replace(/\r\n?/g, '\n').split('\n');
    const TOP_RE = /^(\d+)\.(?:\s+(.*)|\s*)$/;
    const SUB_RE = /^\s*(\d+)\)\s*(.*)$/;
    const TEST_HEAD_RE = /^\s*\[.*\]\s*$/;
    const items = [];
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (TEST_HEAD_RE.test(line)) {
        const rows = [];
        i++;
        while (i < lines.length) {
          const l2 = lines[i];
          if (TEST_HEAD_RE.test(l2)) break;
          if (l2.trim()) rows.push(l2);
          i++;
        }
        items.push({ t: 'test', head: line, rows: rows });
        continue;
      }
      if (!/^\s/.test(line) && TOP_RE.test(line)) {
        const body = [];
        let hasSub = false;
        i++;
        while (i < lines.length) {
          const l2 = lines[i];
          if (!l2.trim()) break;
          if (TEST_HEAD_RE.test(l2)) break;
          if (!/^\s/.test(l2) && TOP_RE.test(l2)) break;
          if (SUB_RE.test(l2)) { hasSub = true; body.push({ s: l2, sub: true }); }
          else body.push({ s: l2, sub: false });
          i++;
        }
        items.push({ t: 'block', main: line, body: body, hasSub: hasSub });
        continue;
      }
      if (!line.trim()) items.push({ t: 'blank' });
      else items.push({ t: 'plain', s: line });
      i++;
    }

    const out = [];
    let blockNo = 0;
    let skipBlank = false;   // 항목을 빼면 그 뒤의 빈 줄 하나도 같이 뺀다 (머리글↔첫 블록 사이 빈 줄이 남지 않게)
    items.forEach(function (it) {
      if (it.t === 'blank') {
        if (skipBlank) { skipBlank = false; return; }
        out.push(''); return;
      }
      if (it.t === 'plain') {
        if (hwLineHasEmptyVar(it.s, vars)) { skipBlank = true; return; }
        skipBlank = false; out.push(it.s);
        return;
      }
      if (it.t === 'block') {
        if (hwLineHasEmptyVar(it.main, vars)) { skipBlank = true; return; }   // 첫 줄이 빈 칸 → 블록 전체 생략
        const body = it.body.filter(function (b) { return !hwLineHasEmptyVar(b.s, vars); });
        // 첫 줄에 값 칸이 없는데 하위 줄이 모두 빠진 블록('3. 문법')은 머리글도 생략
        if (it.hasSub && !body.some(function (b) { return b.sub; }) && !hwLineHasVar(it.main)) { skipBlank = true; return; }
        blockNo++;
        skipBlank = false;
        out.push(it.main.replace(/^(\d+)\./, blockNo + '.'));
        let subNo = 0;
        body.forEach(function (b) {
          if (b.sub) { subNo++; out.push(b.s.replace(/^\s*\d+\)\s*/, subNo + ') ')); }
          else out.push(b.s);
        });
        return;
      }
      if (it.t === 'test') {
        const rows = it.rows.filter(function (s) { return !hwLineHasEmptyVar(s, vars); });
        if (!rows.length) { skipBlank = true; return; }                       // 테스트 항목이 모두 빔 → 머리글까지 생략
        skipBlank = false;
        out.push(it.head);
        let no = 0;
        rows.forEach(function (s) {
          if (/^\s*\d+\.\s/.test(s)) { no++; out.push(s.replace(/^\s*\d+\.\s+/, no + '. ')); }
          else out.push(s);
        });
      }
    });

    // 빈 줄은 한 줄까지만, 앞뒤 빈 줄은 뺀다
    const cleaned = [];
    out.forEach(function (s) {
      if (!s.trim() && (!cleaned.length || !cleaned[cleaned.length - 1].trim())) return;
      cleaned.push(s);
    });
    while (cleaned.length && !cleaned[cleaned.length - 1].trim()) cleaned.pop();
    return cleaned.join('\n');
  }

  // 양식 → 빈 칸 항목 생략·번호 재정렬 → 치환
  function renderHwTemplate(tpl, vars) {
    return fillHwTemplate(omitEmptyHwItems(tpl, vars), vars);
  }

  // 수업 날짜(M/D 요일)·진도 값·테스트 요일만 바뀐다 — 양식은 저장된 hwTemplate(없으면 기본 양식)
  function buildHwTemplate(date, p) {
    return renderHwTemplate(hwTemplateFor(p), hwVarMap(date, p));
  }

  // 미리보기용 진도 값: 화면에 입력된 값, 비어 있으면 예시 값(11 · 1 · 21-23 · 42-45 · 금요일)
  function hwPreviewVars() {
    function val(field) { const el = document.querySelector('[data-field="' + field + '"]'); return el ? String(el.value || '').trim() : ''; }
    return {
      wordDay: normHwProg(val('lesson.hwWordDay'), /^day\s*/i) || '11',
      readingS: normHwProg(val('lesson.hwReadingS')) || '1',
      grammarPages: normHwProg(val('lesson.hwGrammarPages'), /^p\.?\s*/i) || '21-23',
      writingPages: normHwProg(val('lesson.hwWritingPages'), /^p\.?\s*/i) || '42-45',
      testDay: val('lesson.hwTestDay') || '금요일'
    };
  }

  function insertHwChip(ta, text) {
    if (!ta) return;
    const start = typeof ta.selectionStart === 'number' ? ta.selectionStart : ta.value.length;
    const end = typeof ta.selectionEnd === 'number' ? ta.selectionEnd : start;
    ta.value = ta.value.slice(0, start) + text + ta.value.slice(end);
    const pos = start + text.length;
    try { ta.focus(); ta.setSelectionRange(pos, pos); } catch (_) {}
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function openHwTemplateEditor() {
    const date = CC.ui.inputDate || U.todayStr();
    const chips = HW_TEMPLATE_VARS.map(function (v) {
      return '<button type="button" class="hw-tpl-chip" data-hw-chip="' + U.esc(v) + '">' + U.esc(v) + '</button>';
    }).join('');
    const html = '<div class="hw-tpl-editor">'
      + '<p class="hw-tpl-guide">원하는 문구로 고쳐 저장하세요. 아래 버튼을 누르면 현재 커서 위치에 바뀌는 칸이 들어가요.<br>숙제를 만들 때 값이 비어 있는 과목({단어DAY}·{리딩S}·{문법페이지}·{영작페이지})의 블록·줄은 빼고 번호를 1부터 다시 매겨요.</p>'
      + '<div class="hw-tpl-chips" role="group" aria-label="바뀌는 칸">' + chips + '</div>'
      + '<textarea id="hwTplInput" class="hw-tpl-textarea" rows="14" spellcheck="false" aria-label="숙제 기본 양식">' + U.esc(getHwTemplate()) + '</textarea>'
      + '<div class="hw-tpl-preview-head">미리보기<span>지금 진도 값으로 바뀐 모습</span></div>'
      + '<div id="hwTplPreview" class="hw-tpl-preview" aria-live="polite"></div>'
      + '</div>';

    let savedText = null;
    openModal({
      title: '숙제 기본 양식 편집',
      html: html,
      wide: true,
      actions: [
        { label: '기본값으로 되돌리기', kind: 'ghost', align: 'left', before: function () {
            const ta = document.getElementById('hwTplInput');
            if (ta) ta.value = DEFAULT_HW_TEMPLATE;
            updatePreview();
            toast('기본 숙제 양식으로 되돌렸어요. [저장]을 누르면 적용돼요.', 'info');
            return false;
          } },
        { label: '취소', kind: 'ghost' },
        { label: '저장', kind: 'primary', before: function () {
            const ta = document.getElementById('hwTplInput');
            const v = String(ta ? ta.value : '').replace(/\r\n/g, '\n');
            if (!v.trim()) {
              toast('양식을 비울 수 없어요. 기본 양식으로 되돌리려면 [기본값으로 되돌리기]를 눌러 주세요.', 'warn');
              return false;
            }
            savedText = v;
            return true;
          }, onClick: function () {
            const st = D.state;
            st.settings.hwTemplate = (savedText.trim() === DEFAULT_HW_TEMPLATE.trim()) ? '' : savedText;
            touch(); render();
            toast('기본 숙제 양식을 저장했어요.', 'ok');
          } }
      ]
    });

    const ta = document.getElementById('hwTplInput');
    const prev = document.getElementById('hwTplPreview');
    function updatePreview() {
      if (!prev) return;
      const text = renderHwTemplate(ta ? ta.value : '', hwVarMap(date, hwPreviewVars()));
      prev.textContent = text || '(내용이 비어 있어요)';
    }
    if (ta) ta.addEventListener('input', updatePreview);
    Array.prototype.forEach.call(document.querySelectorAll('#mBody [data-hw-chip]'), function (btn) {
      btn.addEventListener('click', function () {
        insertHwChip(ta, btn.getAttribute('data-hw-chip'));
        updatePreview();
      });
    });
    updatePreview();
    // 열리자마자 입력칸 끝에 커서를 둬서 칩을 누르면 이어서 들어가게
    setTimeout(function () {
      const t = document.getElementById('hwTplInput');
      if (t && document.activeElement === t) {
        try { t.setSelectionRange(t.value.length, t.value.length); t.scrollTop = t.scrollHeight; } catch (_) {}
      }
    }, 90);
  }

  async function applyHwTemplate() {
    const cid = CC.ui.inputClassId, date = CC.ui.inputDate;
    if (!cid) return;
    const l = D.ensureLesson(cid, date);
    const p = readHwQuick();
    if (!p.wordDay && !p.readingS && !p.grammarPages && !p.writingPages) {
      toast('단어 Day·리딩·문법 p.·영작 p. 값을 하나 이상 먼저 넣어 주세요.', 'warn');
      return;
    }
    const tplUsed = hwTemplateFor(p);
    const text = renderHwTemplate(tplUsed, hwVarMap(date, p));
    const cur = String(l.homework || '').trim();
    if (cur && cur !== text) {
      const ok = await uiConfirm({ title: '기본 양식 적용', html: '이미 적혀 있는 숙제 안내를 <b>새 기본 양식</b>으로 바꿀까요?', okText: '새 양식으로 바꾸기' });
      if (!ok) return;
    }
    l.homework = text;
    l.hwWordDay = p.wordDay; l.hwReadingS = p.readingS; l.hwGrammarPages = p.grammarPages; l.hwWritingPages = p.writingPages; l.hwTestDay = p.testDay;
    l.updatedAt = new Date().toISOString();
    touch(); render();
    // v2.1.7: 값이 비어서 뺀 과목을 알려 준다 (양식에 없는 치환 칸은 재촉하지 않게)
    const omitted = [];
    if (tplUsed.indexOf('{단어DAY}') >= 0 && !p.wordDay) omitted.push('단어');
    if (tplUsed.indexOf('{리딩S}') >= 0 && !p.readingS) omitted.push('리딩');
    if (tplUsed.indexOf('{문법페이지}') >= 0 && !p.grammarPages) omitted.push('문법');
    if (tplUsed.indexOf('{영작페이지}') >= 0 && !p.writingPages) omitted.push('영작');
    const noWritingVar = p.writingPages && tplUsed.indexOf('{영작페이지}') < 0;
    toast('기본 숙제 양식을 넣었어요.' + (omitted.length ? ' · 비어 있는 ' + omitted.join('·') + ' 칸은 빼고 번호를 다시 매겼어요.' : ' 필요하면 아래에서 고치고, [숙제만 복사]로 카톡에 바로 붙여넣어요.')
      + (noWritingVar ? ' · 저장한 양식에 {영작페이지} 칸이 없어 영작 p.는 빠졌어요 — [양식 편집]에서 넣을 수 있어요.' : ''), 'ok');
  }

  async function copyHwText() {
    const ta = document.querySelector('textarea.hw-textarea');
    let text = ta ? String(ta.value || '').trim() : '';
    if (!text) {
      const p = readHwQuick();
      if (!p.wordDay && !p.readingS && !p.grammarPages && !p.writingPages) { toast('복사할 숙제가 없어요. 진도 값을 넣고 [기본 양식 적용]을 먼저 눌러 주세요.', 'warn'); return; }
      text = buildHwTemplate(CC.ui.inputDate, p);
    }
    const ok = await copyText(text);
    toast(ok ? '숙제 안내를 복사했어요. 카톡 대화창에 붙여넣어 보내세요. 📋' : '복사하지 못했어요.', ok ? 'ok' : 'warn');
  }

  function viewInput() {
    const st = D.state;
    const date = CC.ui.inputDate;
    let cid = CC.ui.inputClassId;
    const cls = D.getClass(cid);

    let h = '<div class="page-head"><div><h1>수업 입력</h1><p class="subline">오늘의 진도·숙제 안내와 학생별 출결·과제·<b>단어·리딩·문법</b> 점수를 한 번에 남겨요. <b>테스트</b> 칸에 이름을 적은 테스트만 아래 점수표와 리포트에 들어가고, <b>점수 칸을 클릭하면 비워져</b> 바로 새 점수를 입력할 수 있고 <b>비운 채로 두면 100점</b>으로 저장돼요.</p></div></div>';

    h += '<div class="toolbar"><div class="date-nav">'
      + '<button type="button" class="icon-btn" data-act="inp-prev" title="이전 날">‹</button>'
      + '<input type="date" class="date-input" data-change="inputDate" value="' + date + '">'
      + '<button type="button" class="icon-btn" data-act="inp-next" title="다음 날">›</button>'
      + '<button type="button" class="btn btn-outline btn-sm" data-act="inp-today">오늘</button>'
      + '<span class="date-label">' + U.fmtDateKo(date) + '</span></div>'
      + '<div class="chips">' + st.classes.map(function (c) {
          const onDay = (c.days || []).indexOf(U.dow(date)) >= 0;
          return '<button type="button" class="chip ' + (c.id === cid ? 'active' : '') + '" data-act="inp-class" data-cid="' + c.id + '">' + U.esc(c.name) + (onDay ? '<i class="dot" title="오늘 수업 요일"></i>' : '') + '</button>';
        }).join('') + '</div></div>';

    if (!cls) {
      return h + emptyCard('📚', '아직 반이 없어요.', '반·학생 관리에서 반을 먼저 만들어 주세요.', '<button type="button" class="btn btn-primary btn-sm" data-act="goto" data-view="manage">반 만들러 가기</button>');
    }

    const lesObj = D.getLesson(cid, date);
    const les = lesObj || {};
    const wordOn = D.lessonWordOn(lesObj);
    const readingOn = D.lessonReadingOn(lesObj);
    const grammarOn = D.lessonGrammarOn(lesObj);
    const stu = D.classStudents(cid);
    const onDay = (cls.days || []).indexOf(U.dow(date)) >= 0;
    const closed = les.closedAt;

    h += '<section class="card lesson-card"><div class="card-head"><h3>오늘 수업 안내 <span class="chip-class">' + U.esc(cls.name) + '</span>' + (closed ? ' <span class="pill sage">✓ 마감 ' + U.fmtTimeHM(closed) + '</span>' : '') + '</h3><span class="autosave-note">✎ 입력하면 바로 자동 저장돼요</span></div>';
    if (!onDay) h += '<div class="hint-line">이 날은 ' + U.esc(cls.name) + ' 수업 요일(' + U.daysLabel(cls.days) + ')이 아니에요. 특강·보강 기록으로도 쓸 수 있어요.</div>';
    const hwWordDay = String(les.hwWordDay || '');
    const hwReadingS = String(les.hwReadingS || '');
    const hwGrammarPages = String(les.hwGrammarPages || '');
    const hwWritingPages = String(les.hwWritingPages || '');
    const hwTestDay = les.hwTestDay || defaultHwTestDay(date, cls);
    const HW_DAYS = ['월요일', '화요일', '수요일', '목요일', '금요일', '토요일', '일요일'];
    // v2.1.5: 오늘 진도 라벨 옆에 반 문제집 이름(bookReading · bookGrammar · bookWriting)을 작고 은은하게 표시. 비어 있으면 라벨만.
    const progLabel = function (text, book) {
      const b = String(book || '').trim();
      return '<span class="prog-label"><b>' + text + '</b>' + (b ? '<span class="prog-book" title="' + U.esc(b) + '">' + U.esc(b) + '</span>' : '') + '</span>';
    };
    h += '<div class="progress-group">'
      + '<div class="progress-row">'
      + '<span class="progress-group-title">오늘 진도</span>'
      + '<div class="progress-fields">'
      + '<label class="field">' + progLabel('리딩', cls.bookReading) + '<input type="text" data-field="lesson.progressReading" data-cid="' + cid + '" data-date="' + date + '" value="' + U.esc(les.progressReading || '') + '" placeholder="예: S1 본문 해석" autocomplete="off"></label>'
      + '<label class="field">' + progLabel('문법', cls.bookGrammar) + '<input type="text" data-field="lesson.progressGrammar" data-cid="' + cid + '" data-date="' + date + '" value="' + U.esc(les.progressGrammar || '') + '" placeholder="예: Unit 7. 관계대명사 who/which" autocomplete="off"></label>'
      + '<label class="field">' + progLabel('영작', cls.bookWriting) + '<input type="text" data-field="lesson.progressWriting" data-cid="' + cid + '" data-date="' + date + '" value="' + U.esc(les.progressWriting || '') + '" placeholder="예: 관계대명사 문장 5개" autocomplete="off"></label>'
      + '</div>'
      + '</div>'
      + '</div>'
      + '<div class="test-name-block">'
      + '<div class="test-name-row">'
      + '<span class="progress-group-title">테스트</span>'
      + '<div class="progress-fields test-name-grid">'
      + '<label class="field"><span>단어</span><input id="testName_word" type="text" data-field="lesson.wordName" data-on="' + (wordOn ? '1' : '0') + '" data-cid="' + cid + '" data-date="' + date + '" value="' + U.esc(les.wordName || '') + '" placeholder="예: Day 11 단어테스트" autocomplete="off"></label>'
      + '<label class="field"><span>리딩</span><input id="testName_reading" type="text" data-field="lesson.readingName" data-on="' + (readingOn ? '1' : '0') + '" data-cid="' + cid + '" data-date="' + date + '" value="' + U.esc(les.readingName || '') + '" placeholder="예: 리딩 S1" autocomplete="off"></label>'
      + '<label class="field"><span>문법</span><input id="testName_grammar" type="text" data-field="lesson.grammarName" data-on="' + (grammarOn ? '1' : '0') + '" data-cid="' + cid + '" data-date="' + date + '" value="' + U.esc(les.grammarName || '') + '" placeholder="예: 관계대명사 테스트" autocomplete="off"></label>'
      + '</div>'
      + '</div>'
      + '<div class="test-name-note">비워 둔 칸은 기록·리포트에 안 들어가요</div>'
      + '</div>';
    h += '<div class="hw-block">'
      + '<div class="hw-block-head"><span class="hw-block-title">다음 숙제 안내 <em>(공통)</em></span><span class="hw-block-note">진도만 넣고 <b>기본 양식 적용</b>을 누르면 숙제 양식이 자동으로 만들어져요 · 비워 둔 과목은 빼고 번호를 다시 매겨요</span></div>'
      + '<div class="hw-quick">'
      + '<label class="field sm"><span>단어 Day</span><input type="text" data-field="lesson.hwWordDay" data-cid="' + cid + '" data-date="' + date + '" value="' + U.esc(hwWordDay) + '" placeholder="예: 24" autocomplete="off"></label>'
      + '<label class="field sm"><span>리딩</span><input type="text" data-field="lesson.hwReadingS" data-cid="' + cid + '" data-date="' + date + '" value="' + U.esc(hwReadingS) + '" placeholder="예: 35" autocomplete="off"></label>'
      + '<label class="field sm"><span>문법 본책 p.</span><input type="text" data-field="lesson.hwGrammarPages" data-cid="' + cid + '" data-date="' + date + '" value="' + U.esc(hwGrammarPages) + '" placeholder="예: 52-57" autocomplete="off"></label>'
      + '<label class="field sm"><span>영작 p.</span><input type="text" data-field="lesson.hwWritingPages" data-cid="' + cid + '" data-date="' + date + '" value="' + U.esc(hwWritingPages) + '" placeholder="예: 42-45" autocomplete="off"></label>'
      + '<label class="field sm"><span>테스트 요일</span><select data-change="lesson.hwTestDay" data-field="lesson.hwTestDay" data-cid="' + cid + '" data-date="' + date + '">'
      + HW_DAYS.map(function (d) { return '<option value="' + d + '"' + (d === hwTestDay ? ' selected' : '') + '>' + d + '</option>'; }).join('')
      + '</select></label>'
      + '<div class="hw-quick-actions"><button type="button" class="btn btn-primary btn-sm" data-act="hw-apply">기본 양식 적용</button><button type="button" class="btn btn-outline btn-sm" data-act="hw-copy">숙제만 복사</button><button type="button" class="btn btn-ghost btn-sm" data-act="hw-template-edit">양식 편집</button></div>'
      + '</div>'
      + '<textarea class="hw-textarea" data-field="lesson.homework" data-cid="' + cid + '" data-date="' + date + '" rows="7" spellcheck="false" aria-label="다음 숙제 안내 (공통)" placeholder="예: 워크북 p.24~25 풀기, 단어 Day 12 30개 암기 (여러 줄로 써도 돼요)">' + U.esc(les.homework || '') + '</textarea>'
      + '<div class="hw-hint">줄바꿈 그대로 저장돼요 · 만든 뒤 여기서 직접 고쳐도 돼요 · 위 <b>테스트</b> 칸(단어·리딩·문법)에 이름을 적은 테스트만 기록되고, 비워 둔 칸은 기록·리포트에 안 들어가요.</div>'
      + '</div>';
    h += '<div class="lesson-foot">'
      + '<span class="hint">' + passGuideText(cls) + ' · <button type="button" class="linklike" data-act="goto" data-view="manage">반 관리에서 변경</button></span>'
      + '<span class="hint tip">💡 출결·과제는 기본 출석·완료(다르면 클릭) · 100점 칸을 클릭하면 비워져요 · 비운 채로 두면 100점 · <kbd>Enter</kbd>로 다음 학생!</span>'
      + '</div></section>';

    if (!stu.length) {
      h += emptyCard('👥', U.esc(cls.name) + '에 아직 학생이 없어요.', '반·학생 관리에서 이름 목록을 붙여넣어 한 번에 추가할 수 있어요.', '<button type="button" class="btn btn-primary btn-sm" data-act="goto" data-view="manage">학생 추가하러 가기</button>');
      return h;
    }

    h += '<div id="studentTableWrap">' + studentTableHtml(cid, date) + '</div>';
    return h;
  }

  // 학생 기록 표 — 테스트 칸(단어·리딩·문법)에 이름을 적은 과목만 입력 열이 살아난다.
  // 이름 없이 점수만 저장된 예전 기록은 그 학생 칸에 한해 "미시행" 대신 그대로 보이게 둔다.
  function studentTableHtml(cid, date) {
    const cls = D.getClass(cid); if (!cls) return '';
    const stu = D.classStudents(cid); if (!stu.length) return '';
    const lesObj = D.getLesson(cid, date);
    // v2.1.4: 과목별 통과 기준 점수 — 단어·리딩·문법 열마다 자기 기준을 쓴다
    const pPass = { word: D.passScoreOf(cls, 'word'), reading: D.passScoreOf(cls, 'reading'), grammar: D.passScoreOf(cls, 'grammar') };
    const closed = lesObj && lesObj.closedAt;
    const on = { word: D.lessonWordOn(lesObj), reading: D.lessonReadingOn(lesObj), grammar: D.lessonGrammarOn(lesObj) };
    const has = { word: false, reading: false, grammar: false };
    stu.forEach(function (s) {
      const r = D.getRecord(cid, s.id, date); if (!r) return;
      D.kinds.forEach(function (k) { if (U.isScore(r[k])) has[k] = true; });
    });
    const colOn = function (k) { return on[k] || has[k]; };

    let h = '<section class="card table-card"><div class="card-head"><h3>학생 기록 <span class="count-badge">' + stu.length + '명</span></h3><div class="head-actions">'
      + '<button type="button" class="btn btn-ghost btn-sm" data-act="fill-status" data-v="present">미입력 출석 채우기</button>'
      + '<button type="button" class="btn btn-ghost btn-sm" data-act="fill-hw" data-v="done">미입력 과제 완료 채우기</button>'
      + '</div></div>';
    h += '<div class="table-wrap"><table class="input-table"><thead><tr>'
      + '<th class="col-no">#</th><th class="col-name">학생</th><th>출결</th><th>과제</th>'
      + '<th class="col-score' + (colOn('word') ? '' : ' off') + '">단어 <span>/ ' + pPass.word + '</span></th>'
      + '<th class="col-score' + (colOn('reading') ? '' : ' off') + '">리딩 <span>/ ' + pPass.reading + '</span></th>'
      + '<th class="col-score' + (colOn('grammar') ? '' : ' off') + '">문법 <span>/ ' + pPass.grammar + '</span></th>'
      + '<th class="col-comment">한마디</th></tr></thead><tbody>';
    stu.forEach(function (s, i) {
      const r = D.getRecord(cid, s.id, date) || {};
      // v2.1.1: 출결·과제는 빈칸이면 기본값(출석·완료)이 선택된 것으로 보인다
      const stVal = D.statusOf(r), hwVal = D.hwOf(r);
      const absent = stVal === 'absent';
      h += '<tr data-sid="' + s.id + '" data-cid="' + cid + '">'
        + '<td class="col-no">' + (i + 1) + '</td>'
        + '<td class="col-name"><div class="stu-name">' + U.esc(s.name) + (s.isSample ? ' <span class="chip-sample">예시</span>' : '') + '</div>' + (s.phone ? '<div class="stu-phone">' + U.esc(s.phone) + '</div>' : '') + '</td>'
        + '<td>' + segStatus(stVal) + '</td>'
        + '<td>' + segHw(hwVal) + '</td>'
        + '<td class="col-score">' + scoreCell('word', r.word, absent, on.word || U.isScore(r.word), pPass.word, s.id) + '</td>'
        + '<td class="col-score">' + scoreCell('reading', r.reading, absent, on.reading || U.isScore(r.reading), pPass.reading, s.id) + '</td>'
        + '<td class="col-score">' + scoreCell('grammar', r.grammar, absent, on.grammar || U.isScore(r.grammar), pPass.grammar, s.id) + '</td>'
        + '<td class="col-comment"><input class="comment-inp" type="text" data-field="record.comment" data-cid="' + cid + '" data-sid="' + s.id + '" data-date="' + date + '" value="' + U.esc(r.comment || '') + '" placeholder="예: 발음을 정확히 고쳐 냄"></td>'
        + '</tr>';
    });
    h += '</tbody></table></div>';
    h += '<div class="table-foot"><div class="sum-chips" id="inputSummary">' + inputSummaryHtml(cid, date) + '</div>'
      + '<button type="button" class="btn btn-navy" data-act="close-lesson">' + (closed ? '오늘 수업 다시 마감 ✓' : '오늘 수업 마감 ✓') + '</button></div></section>';
    return h;
  }

  function refreshStudentTable() {
    const wrap = document.getElementById('studentTableWrap'); if (!wrap) return;
    wrap.innerHTML = studentTableHtml(CC.ui.inputClassId, CC.ui.inputDate);
  }

  function updateScoreTag(inputEl, value, cid) {
    const cls = D.getClass(cid);
    const kind = String(inputEl.dataset.field || '').replace('record.', '');
    const pass = D.passScoreOf(cls, kind);
    const cell = inputEl.closest('.score-cell'); if (!cell) return;
    const tag = cell.querySelector('.score-tag');
    const has = U.isScore(value);
    inputEl.classList.toggle('blank', !has);
    if (has) {
      const ok = Number(value) >= pass;
      inputEl.value = value;
      tag.textContent = ok ? '통과' : '재시';
      tag.className = 'score-tag ' + (ok ? 'pass' : 'fail');
    } else {
      inputEl.value = '';
      tag.textContent = '';
      tag.className = 'score-tag';
    }
  }

  async function closeLesson() {
    const cid = CC.ui.inputClassId, date = CC.ui.inputDate;
    const cls = D.getClass(cid); if (!cls) return;
    D.ensureLesson(cid, date);
    const l = D.getLesson(cid, date);
    const stu = D.classStudents(cid);
    let blanks = 0, defN = 0;
    stu.forEach(function (s) {
      const r = D.getRecord(cid, s.id, date);
      if (!r || !r.status || !r.hw) defN++;
      const st = D.statusOf(r);
      if (st === 'present' || st === 'late') {
        D.kinds.forEach(function (k) { if (D.lessonKindOn(l, k) && !U.isScore(r && r[k])) blanks++; });
      }
    });
    let msg = '';
    if (blanks) msg += '출석·지각 학생의 빈 점수 칸 <b>' + blanks + '개</b>는 <b>100점</b>으로 채워 저장할게요.<br>';
    if (defN) msg += '아직 비어 있는 학생 <b>' + defN + '명</b>은 <b>출석 · 과제 완료</b>로 저장할게요.<br>';
    const progAny = ['progressReading', 'progressGrammar', 'progressWriting', 'wordName', 'readingName', 'grammarName'].some(function (k) { return String(l[k] || '').trim(); });
    if (!(l.topic || '').trim() && !progAny && !(l.homework || '').trim()) msg += '오늘 진도와 숙제 안내가 비어 있어요.<br>';
    msg += '오늘 수업을 마감할까요?';
    const ok = await uiConfirm({ title: '오늘 수업 마감', html: msg, okText: '마감하기' });
    if (!ok) return;
    stu.forEach(function (s) {
      const rec = D.ensureRecord(cid, s.id, date);
      if (!rec.status) rec.status = 'present';
      if (!rec.hw) rec.hw = 'done';
    });
    const filled = D.autoFillScore(cid, date);
    stu.forEach(function (s) { D.reconcileRecord(cid, s.id, date); });
    l.closedAt = new Date().toISOString(); l.updatedAt = l.closedAt;
    touch(); render();
    const rtCount = D.openRetests().filter(function (x) { return x.classId === cid && x.examDate === date; }).length;
    const mkCount = D.pendingMakeups().filter(function (x) { return x.classId === cid && x.absentDate === date; }).length;
    toast('오늘 수업 마감 완료' + (filled ? ' · 빈칸 ' + filled + '개를 100점으로 채웠어요' : '') + (rtCount ? ' · 재시 ' + rtCount + '건' : '') + (mkCount ? ' · 보강 ' + mkCount + '건' : ''), 'ok');
  }

  // ============================================================
  // ③ 재시 · 보강
  // ============================================================
  function viewRetest() {
    const tab = CC.ui.retestTab;
    const openRt = D.openRetests(), passedRt = D.passedRetests();
    const pendMk = D.pendingMakeups(), doneMk = D.doneMakeups();

    let h = '<div class="page-head"><div><h1>재시 · 보강</h1><p class="subline">재시는 통과할 때까지, 보강은 완료할 때까지 끝까지 추적해요.</p></div></div>';
    h += '<div class="tabs"><button type="button" class="tab ' + (tab === 'retest' ? 'active' : '') + '" data-act="rt-tab" data-tab="retest">재시 관리 <span class="count-badge amber">' + openRt.length + '</span></button><button type="button" class="tab ' + (tab === 'makeup' ? 'active' : '') + '" data-act="rt-tab" data-tab="makeup">보강 관리 <span class="count-badge rose">' + pendMk.length + '</span></button></div>';

    if (tab === 'retest') {
      if (!openRt.length) h += emptyCard('🎉', '지금 재시 대상이 없어요.', '시험 점수가 기준보다 낮거나 출석 학생의 점수 칸이 비어 있으면(100점 처리 전) 여기에 자동으로 올라와요.');
      openRt.forEach(function (rt) {
        const stu = D.getStudent(rt.studentId), cls = D.getClass(rt.classId);
        if (!cls) return;
        const pass = D.passScoreOf(cls, rt.testKind);
        const att = rt.attempts || [];
        h += '<div class="card rt-card"><div class="rt-top"><div class="rt-who"><b>' + U.esc(stu ? stu.name : '?') + '</b> <span class="chip-class">' + U.esc(cls.name) + '</span> ' + kindTag(rt.testKind) + ' <span class="rt-exam">' + U.fmtShort(rt.examDate) + (rt.examName ? ' · ' + U.esc(rt.examName) : '') + '</span></div>'
          + '<div class="rt-score">최초 <b>' + (U.isScore(rt.firstScore) ? rt.firstScore + '점' : '미응시') + '</b> <span class="muted">/ 기준 ' + pass + '점</span></div></div>'
          + '<div class="rt-history">' + (att.length ? att.map(function (a) {
              return '<span class="attempt ' + (a.passed ? 'pass' : 'fail') + '"><i>' + a.round + '차</i> ' + (U.isScore(a.score) ? a.score + '점' : '통과') + ' <em>' + U.fmtShort(a.date) + '</em></span>';
            }).join('<span class="attempt-arrow">→</span>') : '<span class="rt-none">아직 재시 기록이 없어요. 점수를 넣으면 회차가 쌓여요.</span>') + '</div>'
          + '<div class="rt-form"><label class="rt-inp-wrap">' + (att.length + 1) + '차 재시 점수 <input class="rt-inp" type="text" inputmode="numeric" maxlength="3" data-rt-input="' + rt.id + '" placeholder="예: 85" autocomplete="off"> <span class="muted">/ ' + pass + '점 이상이면 통과</span></label>'
          + '<button type="button" class="btn btn-primary btn-sm" data-act="retest-record" data-rid="' + rt.id + '">기록 · 통과 판정</button>'
          + '<button type="button" class="btn btn-ghost btn-sm" data-act="retest-oral" data-rid="' + rt.id + '">점수 없이 통과</button>'
          + '<button type="button" class="icon-btn danger" data-act="retest-del" data-rid="' + rt.id + '" title="재시 삭제">✕</button></div></div>';
      });
      if (passedRt.length) {
        h += '<details class="card passed-box"><summary>통과 이력 <b>' + passedRt.length + '</b>건 <span class="muted">— ‘N차 통과’ 노력 기록</span></summary><div class="pass-list">';
        passedRt.forEach(function (rt) {
          const stu = D.getStudent(rt.studentId), cls = D.getClass(rt.classId);
          h += '<div class="mini-row"><div class="mini-main"><b>' + U.esc(stu ? stu.name : '?') + '</b> ' + kindTag(rt.testKind) + ' <span class="sub">' + U.esc(cls ? cls.name : '') + ' · ' + U.fmtShort(rt.examDate) + ' 시험</span></div><span class="pass-seq">' + R.seqText(rt.attempts) + '</span><span class="pill sage">' + rt.passedRound + '차 통과</span><span class="sub">' + (rt.passedDate ? U.fmtShort(rt.passedDate) : '') + '</span><button type="button" class="icon-btn danger" data-act="retest-del" data-rid="' + rt.id + '" title="이력 삭제">✕</button></div>';
        });
        h += '</div></details>';
      }
    } else {
      if (!pendMk.length) h += emptyCard('✅', '대기 중인 보강이 없어요.', '수업 입력에서 학생을 ‘결석’으로 표시하면 여기에 자동으로 올라와요.');
      pendMk.forEach(function (mk) {
        const stu = D.getStudent(mk.studentId), cls = D.getClass(mk.classId);
        h += '<div class="card mk-card"><div class="mk-top"><b>' + U.esc(stu ? stu.name : '?') + '</b> <span class="chip-class">' + U.esc(cls ? cls.name : '') + '</span> <span class="mk-abs">결석일 ' + U.fmtShort(mk.absentDate) + '</span></div>'
          + '<div class="mk-form">'
          + '<label class="field sm"><span>보강 일정</span><input type="datetime-local" data-field="makeup.scheduledAt" data-mid="' + mk.id + '" value="' + U.esc(mk.scheduledAt || '') + '"></label>'
          + '<label class="field sm"><span>방식</span><select data-change="makeup.method" data-mid="' + mk.id + '">' + ['', '방문 보강', '영상 보강', '온라인 보강', '기타'].map(function (o) { return '<option value="' + o + '" ' + ((mk.method || '') === o ? 'selected' : '') + '>' + (o || '선택 안 함') + '</option>'; }).join('') + '</select></label>'
          + '<label class="field grow"><span>보강 영상 · 메모</span><input type="text" data-field="makeup.memo" data-mid="' + mk.id + '" value="' + U.esc(mk.memo || '') + '" placeholder="예: 보강 영상 https://... 또는 Day 12 단어 다시 보기"></label>'
          + '<button type="button" class="btn btn-primary btn-sm" data-act="makeup-done" data-mid="' + mk.id + '">완료 ✓</button>'
          + '<button type="button" class="icon-btn danger" data-act="makeup-del" data-mid="' + mk.id + '" title="보강 건 삭제">✕</button>'
          + '</div></div>';
      });
      if (doneMk.length) {
        h += '<details class="card passed-box"><summary>보강 완료 이력 <b>' + doneMk.length + '</b>건</summary><div class="pass-list">';
        doneMk.forEach(function (mk) {
          const stu = D.getStudent(mk.studentId), cls = D.getClass(mk.classId);
          h += '<div class="mini-row"><div class="mini-main"><b>' + U.esc(stu ? stu.name : '?') + '</b> <span class="sub">' + U.esc(cls ? cls.name : '') + ' · 결석 ' + U.fmtShort(mk.absentDate) + '</span></div>'
            + '<span class="pass-seq">' + (mk.scheduledAt ? U.fmtLocalDateTimeKo(mk.scheduledAt) : '') + (mk.method ? ' ' + U.esc(mk.method) : '') + (mk.memo ? ' · ' + U.esc(mk.memo) : '') + '</span><span class="pill sage">완료 ' + (mk.doneDate ? U.fmtShort(mk.doneDate) : '') + '</span>'
            + '<button type="button" class="linklike" data-act="makeup-undo" data-mid="' + mk.id + '">되돌리기</button>'
            + '<button type="button" class="icon-btn danger" data-act="makeup-del" data-mid="' + mk.id + '" title="보강 이력 삭제">✕</button></div>';
        });
        h += '</div></details>';
      }
    }
    return h;
  }

  function retestRecord(rid) {
    const rt = D.state.retests.find(function (r) { return r.id === rid; });
    if (!rt) return;
    const cls = D.getClass(rt.classId); const pass = cls ? D.passScoreOf(cls, rt.testKind) : 80;
    const inp = document.querySelector('[data-rt-input="' + rid + '"]');
    const raw = inp ? inp.value.trim() : '';
    const sc = U.toScore(raw);
    if (sc === null) { toast('0~100 사이의 재시 점수를 넣어 주세요.', 'warn'); if (inp) inp.focus(); return; }
    const round = (rt.attempts ? rt.attempts.length : 0) + 1;
    const passed = sc >= pass;
    rt.attempts = rt.attempts || [];
    rt.attempts.push({ round: round, date: U.todayStr(), score: sc, passed: passed, at: new Date().toISOString() });
    const stu = D.getStudent(rt.studentId);
    if (passed) { rt.status = 'passed'; rt.passedRound = round; rt.passedAt = new Date().toISOString(); rt.passedDate = U.todayStr(); }
    touch(); render();
    if (passed) toast((stu ? stu.name : '') + ' 학생 ' + D.kindNameKo(rt.testKind) + ' ' + round + '차 통과! 👏', 'ok');
    else toast(round + '차 ' + sc + '점 기록 — 기준 ' + pass + '점까지 ' + (pass - sc) + '점 남았어요.', 'info');
  }

  function retestOral(rid) {
    const rt = D.state.retests.find(function (r) { return r.id === rid; });
    if (!rt) return;
    const round = (rt.attempts ? rt.attempts.length : 0) + 1;
    rt.attempts = rt.attempts || [];
    rt.attempts.push({ round: round, date: U.todayStr(), score: null, passed: true, at: new Date().toISOString() });
    rt.status = 'passed'; rt.passedRound = round; rt.passedAt = new Date().toISOString(); rt.passedDate = U.todayStr();
    const stu = D.getStudent(rt.studentId);
    touch(); render();
    toast((stu ? stu.name : '') + ' 학생 ' + round + '차 통과! 👏', 'ok');
  }

  async function retestDel(rid) {
    const rt = D.state.retests.find(function (r) { return r.id === rid; });
    if (!rt) return;
    const ok = await uiConfirm({ title: '재시 기록 삭제', html: '이 재시 기록' + (rt.status === 'passed' ? '과 ‘' + rt.passedRound + '차 통과’ 이력' : '') + '을 삭제할까요?', okText: '삭제', danger: true });
    if (!ok) return;
    D.state.retests = D.state.retests.filter(function (r) { return r.id !== rid; });
    touch(); render(); toast('재시 기록을 삭제했어요.', 'info');
  }

  // ============================================================
  // ④ 학부모 리포트 (일일 · 월간 · 카톡 링크 · 알림톡)
  // ============================================================
  function reportStudentFor(rkey) {
    const st = D.state; const p = String(rkey).split('|');
    const cls = D.getClass(p[0]), stu = D.getStudent(p[1]);
    if (!cls || !stu) return null;
    if ((p[2] || '').charAt(0) === 'M') return { kind: 'monthly', cls: cls, student: stu, month: p[2].slice(1), key: rkey };
    return { kind: 'daily', cls: cls, student: stu, date: p[2], key: rkey };
  }

  function currentReportText(rkey) {
    const st = D.state; const rep = st.reports[rkey] || {};
    if (rep.customText !== undefined && rep.customText !== null) return rep.customText;
    const info = reportStudentFor(rkey); if (!info) return '';
    if (info.kind === 'daily') return R.generateDaily(st, info.cls, info.student, info.date);
    return R.generateMonthly(st, info.cls, info.student, info.month);
  }

  function appBase() {
    if (S && typeof S.appBaseUrl === 'function') return S.appBaseUrl();
    const u = String(CFG.appUrl || '').trim();
    if (u) return u.replace(/[?#].*$/, '');
    return location.origin + location.pathname.replace(/[^/]*$/, '');
  }

  // 인라인 압축 링크 (토큰 저장 실패·오프라인일 때 대체 — ?report=z.<gzip> 또는 j.<base64>)
  async function buildInlineLink(payload) {
    const json = JSON.stringify(payload);
    const plain = 'j.' + C.toB64Url(C.enc.encode(json));
    const z = await C.gzipToB64Url(json);
    let token = plain;
    if (z && ('z.' + z).length < plain.length) token = 'z.' + z;
    return appBase() + '?report=' + token;
  }

  async function reportBundle(rkey) {
    const info = reportStudentFor(rkey);
    if (!info) throw new Error('report');
    const st = D.state;
    const text = currentReportText(rkey);
    let payload;
    if (info.kind === 'daily') payload = R.dailyPayload(st, info.cls, info.student, info.date, text);
    else payload = R.monthlyPayload(st, info.cls, info.student, info.month, D.monthStats(info.cls, info.student, info.month), text);
    // v2.0.0: Supabase report_tokens 에 저장해 짧은 토큰 링크(?report=r…)를 만든다. 실패하면 인라인 압축 링크로 대체.
    let link = null;
    try {
      if (S && typeof S.shareReport === 'function') {
        link = await S.shareReport(payload, {
          classId: info.cls.id, studentId: info.student.id, kind: info.kind,
          period: info.kind === 'monthly' ? info.month : info.date
        });
      }
    } catch (_) { link = null; }
    const serverBacked = !!link;
    if (!link) link = await buildInlineLink(payload);
    return { info: info, text: text, link: link, serverBacked: serverBacked };
  }

  function withLinkMessage(text, studentName, link) {
    return text + '\n\n📎 ' + studentName + ' 리포트 보기 (가입 없이 바로 열림)\n' + link;
  }

  function dailyChips(t, date) {
    const rec = t.rec; const cls = t.cls;
    let out = '';
    // v2.1.1: 기록이 있으면 빈칸도 기본값(출석·완료)으로 보여 준다
    const stK = rec ? D.statusOf(rec) : '';
    const hwK = rec ? D.hwOf(rec) : '';
    if (rec) out += '<span class="pill ' + (stK === 'present' ? 'sage' : stK === 'late' ? 'amber' : 'red') + '">' + ({ present: '출석', late: '지각', absent: '결석' }[stK]) + '</span>';
    if (rec) out += '<span class="pill ' + (hwK === 'done' ? 'sage' : hwK === 'partial' ? 'amber' : 'red') + '">과제 ' + ({ done: '완료', partial: '미완', missing: '미제출' }[hwK]) + '</span>';
    if (rec && stK !== 'absent') {
      D.kinds.forEach(function (k) {
        if (!U.isScore(rec[k])) return;
        const ok = Number(rec[k]) >= D.passScoreOf(cls, k);
        out += '<span class="pill ' + (ok ? 'sage' : 'amber') + '">' + D.kindNameKo(k) + ' ' + rec[k] + (ok ? ' 통과' : ' 재시') + '</span>';
      });
    }
    D.state.retests.filter(function (r) { return r.classId === cls.id && r.studentId === t.student.id && r.examDate === date; }).forEach(function (rt) {
      const k = D.kindNameKo(rt.testKind);
      if (rt.status === 'passed') out += '<span class="pill sage">' + k + ' ' + rt.passedRound + '차 통과</span>';
      else out += '<span class="pill amber">' + k + ' 재시 중</span>';
    });
    if (rec && stK === 'absent') {
      const mk = D.state.makeups.find(function (m) { return m.classId === cls.id && m.studentId === t.student.id && m.absentDate === date; });
      if (mk) out += '<span class="pill ' + (mk.status === 'done' ? 'sage' : 'rose') + '">' + (mk.status === 'done' ? '보강 완료' : mk.scheduledAt ? '보강 예정' : '보강 대기') + '</span>';
    }
    return out;
  }

  function viewReport() {
    const tab = CC.ui.reportTab === 'daily' ? 'daily' : 'monthly';
    let h = '<div class="page-head"><div><h1>학부모 리포트</h1><p class="subline">한 달에 한 번, 그 달의 점수와 기록을 모아 보내는 <b>월간 리포트</b>가 기본이에요. 단어·리딩·문법 테스트 점수, 출결·과제, 재시·보강 이력, 수업 진도가 한 번에 담겨요. 수업 당일 소식은 일일 리포트에서 보낼 수 있어요.</p></div></div>';
    h += '<div class="tabs big"><button type="button" class="tab ' + (tab === 'monthly' ? 'active' : '') + '" data-act="rep-tab" data-tab="monthly">월간 리포트 <span class="tab-note">기본 · 한 달에 한 번</span></button><button type="button" class="tab ' + (tab === 'daily' ? 'active' : '') + '" data-act="rep-tab" data-tab="daily">일일 리포트 <span class="tab-note">필요할 때만</span></button></div>';
    h += tab === 'daily' ? reportDailyHtml() : reportMonthlyHtml();
    return h;
  }

  function reportDailyHtml() {
    const st = D.state; const date = CC.ui.reportDate; const cid = CC.ui.reportClassId;
    const targets = D.reportTargets(date, cid);
    const unsent = targets.filter(function (t) { return !D.isSent(D.repKey(t.cls.id, t.student.id, date)); });
    const sentCount = targets.length - unsent.length;
    const kakaoOn = !!(st.settings.kakao && st.settings.kakao.enabled);

    let h = '<div class="toolbar report-toolbar"><div class="date-nav">'
      + '<button type="button" class="icon-btn" data-act="rep-prev" title="이전 날">‹</button><input type="date" class="date-input" data-change="reportDate" value="' + date + '"><button type="button" class="icon-btn" data-act="rep-next" title="다음 날">›</button><button type="button" class="btn btn-outline btn-sm" data-act="rep-today">오늘</button><span class="date-label">' + U.fmtDateKo(date) + '</span></div>'
      + '<div class="chips"><button type="button" class="chip ' + (cid === '' ? 'active' : '') + '" data-act="rep-class" data-cid="">전체 반</button>' + st.classes.map(function (c) { return '<button type="button" class="chip ' + (cid === c.id ? 'active' : '') + '" data-act="rep-class" data-cid="' + c.id + '">' + U.esc(c.name) + '</button>'; }).join('') + '</div></div>';

    h += '<div class="rep-bar"><div class="rep-counts"><span class="pill sage">대상 ' + targets.length + '명</span><span class="pill neutral">발송 완료 ' + sentCount + '</span><span class="pill amber">미발송 ' + unsent.length + '</span>'
      + '<label class="check-inline"><input type="checkbox" data-change="reportUnsentOnly" ' + (CC.ui.reportUnsentOnly ? 'checked' : '') + '> 미발송만 보기</label></div>'
      + '<div class="rep-bar-actions"><button type="button" class="btn btn-outline btn-sm" data-act="rep-copy-all">📋 전체 문구+링크 복사</button><button type="button" class="btn btn-navy btn-sm" data-act="rep-send-all">전체 발송 완료 처리</button></div></div>';

    const shown = CC.ui.reportUnsentOnly ? unsent : targets;
    if (!shown.length) {
      return h + emptyCard(targets.length ? '📨' : '📝', targets.length ? '조건에 맞는 학생이 없어요.' : '이 날은 아직 기록이 없어요.',
        targets.length ? '모두 발송 완료했어요. 👏' : '수업 입력에서 오늘 기록을 남기면 여기에 리포트가 자동으로 만들어져요.',
        targets.length ? '' : '<button type="button" class="btn btn-primary btn-sm" data-act="goto" data-view="input">수업 입력하러 가기</button>');
    }

    shown.forEach(function (t) {
      const rkey = D.repKey(t.cls.id, t.student.id, date);
      const rep = st.reports[rkey] || {};
      const sent = !!rep.sent;
      const autoText = R.generateDaily(st, t.cls, t.student, date);
      const text = (rep.customText !== undefined && rep.customText !== null) ? rep.customText : autoText;
      h += '<div class="card rep-card" data-rkey="' + rkey + '"><div class="rep-head"><div class="rep-who"><b>' + U.esc(t.student.name) + '</b><span class="chip-class">' + U.esc(t.cls.name) + '</span>' + dailyChips(t, date) + '</div>'
        + '<label class="sent-check ' + (sent ? 'on' : '') + '"><input type="checkbox" data-change="report-sent" data-key="' + rkey + '" ' + (sent ? 'checked' : '') + '><span>' + (sent ? '발송 완료 ✓' + (rep.sentAt ? ' <em>' + U.fmtTimeHM(rep.sentAt) + '</em>' : '') : '발송 완료로 표시') + '</span></label></div>'
        + '<textarea class="rep-text" data-field="report-text" data-rkey="' + rkey + '" spellcheck="false">' + U.esc(text) + '</textarea>'
        + '<div class="rep-foot"><button type="button" class="btn btn-primary btn-sm" data-act="rep-copy-link" data-rkey="' + rkey + '">💬 카톡용 문구+링크 복사</button>'
        + '<button type="button" class="btn btn-outline btn-sm" data-act="rep-share" data-rkey="' + rkey + '">📤 카카오톡 공유</button>'
        + '<button type="button" class="btn btn-ghost btn-sm" data-act="rep-copy-plain" data-rkey="' + rkey + '">문구만 복사</button>'
        + '<button type="button" class="btn btn-ghost btn-sm" data-act="rep-link" data-rkey="' + rkey + '">🔗 링크 보기</button>'
        + '<button type="button" class="btn btn-ghost btn-sm" data-act="rep-regen" data-rkey="' + rkey + '">↺ 자동 문구로</button>'
        + (kakaoOn ? '<button type="button" class="btn btn-outline btn-sm kakao-btn" data-act="rep-alimtalk" data-rkey="' + rkey + '">💛 카톡 알림톡</button>' : '')
        + '<span class="rep-meta">' + (rep.customText !== undefined && rep.customText !== null ? '✎ 직접 수정한 문구' : '자동 생성 문구') + '</span></div></div>';
    });
    return h;
  }

  function statTile(label, num, unit, sub, tone) {
    const none = (num === null || num === undefined);
    return '<div class="mtile ' + (tone || '') + '"><div class="mtile-label">' + label + '</div><div class="mtile-num">' + (none ? '—' : num) + '<span>' + (none ? '' : unit) + '</span></div><div class="mtile-sub">' + sub + '</div></div>';
  }

  function monthlyTiles(s) {
    let h = '<div class="mtiles">';
    h += statTile('출석률', s.attRate, '%', '출석 ' + s.att.present + ' · 지각 ' + s.att.late + ' · 결석 ' + s.att.absent, 'sage');
    h += statTile('숙제 수행률', s.hwRate, '%', '완료 ' + s.hw.done + ' · 미완 ' + s.hw.partial + ' · 미제출 ' + s.hw.missing, 'sage');
    h += statTile('단어 테스트 평균', s.word.avg, '점', s.word.count ? '응시 ' + s.word.count + '회 · 최고 ' + s.word.max + ' · 최저 ' + s.word.min : '응시 기록 없음', 'amber');
    h += statTile('리딩 테스트 평균', s.reading.avg, '점', s.reading.count ? '응시 ' + s.reading.count + '회 · 최고 ' + s.reading.max + ' · 최저 ' + s.reading.min : '응시 기록 없음', 'amber');
    const gd = s.grammarDaily || { count: 0 };
    h += statTile('문법 테스트 평균', gd.avg, '점', gd.count ? '응시 ' + gd.count + '회 · 최고 ' + gd.max + ' · 최저 ' + gd.min : '응시 기록 없음', 'blue');
    // 예전 월 1~4회차 문법 시험(state.grammar) 기록이 남아 있을 때만 타일을 하나 더 보인다
    if (s.gAvg !== null && s.gAvg !== undefined) {
      h += statTile('문법 시험 평균', s.gAvg, '점', '이전 회차 · ' + s.grammar.map(function (v, i) { return (i + 1) + '회 ' + (U.isScore(v) ? v : '—'); }).join(' · '), 'blue');
    }
    h += '</div>';
    return h;
  }

  // v2.0.2: 월간 성적표 시트(3단 표 + 선생님 한마디) → 그 아래 요약 타일 → 상세 블록 순서
  function monthlyCtx(t) {
    const set = (D.state && D.state.settings) || {};
    return {
      n: t.student.name, cn: t.cls.name, m: CC.ui.monthReport,
      tn: String(set.teacherName || '').trim(), ac: String(set.academyName || '').trim()
    };
  }
  function monthlySheet(t) {
    const ctx = monthlyCtx(t);
    return R.monthlySheetHtml(R.monthlyDetail(t.stats, ctx), ctx);
  }
  function monthlyBody(t) {
    return R.monthlyBodyHtml(R.monthlyDetail(t.stats));
  }

  function reportMonthlyHtml() {
    const st = D.state; const month = CC.ui.monthReport; const cid = CC.ui.monthClassId;
    let targets = D.monthlyTargets(month, cid);
    const sid = CC.ui.monthStudentId;
    if (sid) targets = targets.filter(function (t) { return t.student.id === sid; });
    const kakaoOn = !!(st.settings.kakao && st.settings.kakao.enabled);
    const allStudents = cid ? D.classStudents(cid) : st.students;
    let sentCount = 0;
    targets.forEach(function (t) { if (D.isSent(D.mRepKey(t.cls.id, t.student.id, month))) sentCount++; });

    let h = '<div class="toolbar report-toolbar"><div class="date-nav">'
      + '<button type="button" class="icon-btn" data-act="m-prev" title="이전 달">‹</button><input type="month" class="date-input" data-change="monthReport" value="' + month + '"><button type="button" class="icon-btn" data-act="m-next" title="다음 달">›</button><button type="button" class="btn btn-outline btn-sm" data-act="m-this">이번 달</button><span class="date-label">' + U.monthLabel(month) + '</span></div>'
      + '<div class="chips"><button type="button" class="chip ' + (cid === '' ? 'active' : '') + '" data-act="m-class" data-cid="">전체 반</button>' + st.classes.map(function (c) { return '<button type="button" class="chip ' + (cid === c.id ? 'active' : '') + '" data-act="m-class" data-cid="' + c.id + '">' + U.esc(c.name) + '</button>'; }).join('') + '</div></div>';

    h += '<div class="rep-bar"><div class="rep-counts"><span class="pill sage">대상 ' + targets.length + '명</span><span class="pill neutral">발송 완료 ' + sentCount + '</span><span class="pill amber">미발송 ' + (targets.length - sentCount) + '</span>'
      + '<label class="select-inline">학생 <select data-change="monthStudent" class="mini-select"><option value="">전체 학생</option>' + allStudents.map(function (s) { return '<option value="' + s.id + '" ' + (s.id === sid ? 'selected' : '') + '>' + U.esc(s.name) + '</option>'; }).join('') + '</select></label></div>'
      + '<div class="rep-bar-actions"><button type="button" class="btn btn-outline btn-sm" data-act="rep-copy-all" data-scope="monthly">📋 전체 문구+링크 복사</button><button type="button" class="btn btn-navy btn-sm" data-act="rep-send-all" data-scope="monthly">전체 발송 완료 처리</button></div></div>';

    if (!targets.length) {
      return h + emptyCard('🗓', U.monthLabel(month) + '에는 아직 기록이 없어요.', '수업 입력에서 기록을 남기면 그 달의 성적 요약과 월간 리포트가 자동으로 만들어져요.',
        '<button type="button" class="btn btn-primary btn-sm" data-act="goto" data-view="input">수업 입력하러 가기</button>');
    }

    targets.forEach(function (t) {
      const mkey = D.mRepKey(t.cls.id, t.student.id, month);
      const rep = st.reports[mkey] || {};
      const sent = !!rep.sent;
      const autoText = R.generateMonthly(st, t.cls, t.student, month, t.stats);
      const text = (rep.customText !== undefined && rep.customText !== null) ? rep.customText : autoText;
      h += '<div class="card rep-card mrep-card" data-rkey="' + mkey + '"><div class="rep-head"><div class="rep-who"><b>' + U.esc(t.student.name) + '</b><span class="chip-class">' + U.esc(t.cls.name) + '</span><span class="pill neutral">' + U.monthLabel(month) + '</span></div>'
        + '<label class="sent-check ' + (sent ? 'on' : '') + '"><input type="checkbox" data-change="report-sent" data-key="' + mkey + '" ' + (sent ? 'checked' : '') + '><span>' + (sent ? '발송 완료 ✓' + (rep.sentAt ? ' <em>' + U.fmtTimeHM(rep.sentAt) + '</em>' : '') : '발송 완료로 표시') + '</span></label></div>'
        + monthlySheet(t) + monthlyTiles(t.stats) + monthlyBody(t)
        + '<textarea class="rep-text" data-field="report-text" data-rkey="' + mkey + '" spellcheck="false">' + U.esc(text) + '</textarea>'
        + '<div class="rep-foot"><button type="button" class="btn btn-primary btn-sm" data-act="rep-copy-link" data-rkey="' + mkey + '">💬 카톡용 문구+링크 복사</button>'
        + '<button type="button" class="btn btn-outline btn-sm" data-act="rep-share" data-rkey="' + mkey + '">📤 카카오톡 공유</button>'
        + '<button type="button" class="btn btn-ghost btn-sm" data-act="rep-copy-plain" data-rkey="' + mkey + '">문구만 복사</button>'
        + '<button type="button" class="btn btn-ghost btn-sm" data-act="rep-link" data-rkey="' + mkey + '">🔗 링크 보기</button>'
        + '<button type="button" class="btn btn-ghost btn-sm" data-act="rep-regen" data-rkey="' + mkey + '">↺ 자동 문구로</button>'
        + (kakaoOn ? '<button type="button" class="btn btn-outline btn-sm kakao-btn" data-act="rep-alimtalk" data-rkey="' + mkey + '">💛 카톡 알림톡</button>' : '')
        + '<span class="rep-meta">' + (rep.customText !== undefined && rep.customText !== null ? '✎ 직접 수정한 문구' : '자동 생성 문구') + '</span></div></div>';
    });
    return h;
  }

  // 화면에 현재 보이는 리포트 대상 목록 → [{key, kind, student, cls}]
  function currentReportTargets() {
    const st = D.state;
    if (CC.ui.reportTab === 'daily') {
      return D.reportTargets(CC.ui.reportDate, CC.ui.reportClassId).map(function (t) {
        return { key: D.repKey(t.cls.id, t.student.id, CC.ui.reportDate), kind: 'daily', student: t.student, cls: t.cls };
      });
    }
    let arr = D.monthlyTargets(CC.ui.monthReport, CC.ui.monthClassId);
    if (CC.ui.monthStudentId) arr = arr.filter(function (t) { return t.student.id === CC.ui.monthStudentId; });
    return arr.map(function (t) {
      return { key: D.mRepKey(t.cls.id, t.student.id, CC.ui.monthReport), kind: 'monthly', student: t.student, cls: t.cls };
    });
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
    } catch (_) {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.style.top = '0';
      document.body.appendChild(ta); ta.focus(); ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (_) { return false; }
  }

  async function copyReportWithLink(rkey) {
    let b;
    try { b = await reportBundle(rkey); } catch (e) { toast('리포트 링크를 만들지 못했어요.', 'warn'); return; }
    const msg = withLinkMessage(b.text, b.info.student.name, b.link);
    const ok = await copyText(msg);
    toast(ok ? '카톡용 문구와 리포트 링크를 복사했어요! 카톡 대화창에 붙여넣어 주세요. 💬' : '복사하지 못했어요. 문구를 직접 선택해 복사해 주세요.', ok ? 'ok' : 'warn');
  }

  async function copyReportPlain(rkey) {
    const text = currentReportText(rkey);
    const ok = await copyText(text);
    toast(ok ? '리포트 문구를 복사했어요.' : '복사하지 못했어요.', ok ? 'ok' : 'warn');
  }

  function isMobileish() {
    return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && window.innerWidth < 900);
  }

  async function showReportLink(rkey) {
    let b;
    try { b = await reportBundle(rkey); } catch (e) { toast('리포트 링크를 만들지 못했어요.', 'warn'); return; }
    const info = b.info;
    openModal({
      title: '🔗 학부모 전용 리포트 링크',
      html: '<p>' + U.esc(info.student.name) + ' 학생의 ' + (info.kind === 'monthly' ? U.monthLabel(info.month) + ' 월간 리포트' : U.fmtDateKo(info.date) + ' 일일 리포트') + ' 링크예요. 학부모님은 가입 없이 이 링크만으로 <b>' + U.esc(info.student.name) + ' 학생 리포트만</b> 열람할 수 있어요.</p>'
        + '<textarea id="repLinkBox" class="bulk-ta" rows="4" readonly style="font-size:12px;word-break:break-all">' + U.esc(b.link) + '</textarea>'
        + '<p style="margin:8px 0 0"><a class="btn btn-outline btn-sm" href="' + U.esc(b.link) + '" target="_blank" rel="noopener">↗ 학부모 화면 미리 열어보기</a></p>'
        + '<p class="muted small">길이 ' + b.link.length + '자 · 링크를 아는 사람은 누구나 열람할 수 있으니 학부모님께만 전달해 주세요.</p>',
      actions: [
        { label: '닫기', kind: 'ghost' },
        { label: '📋 링크 복사', kind: 'primary', onClick: async function () { const ok = await copyText(b.link); toast(ok ? '리포트 링크를 복사했어요.' : '복사하지 못했어요.', ok ? 'ok' : 'warn'); } }
      ]
    });
  }

  async function shareReport(rkey) {
    let b;
    try { b = await reportBundle(rkey); } catch (e) { toast('리포트 링크를 만들지 못했어요.', 'warn'); return; }
    if (isMobileish() && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: b.info.student.name + ' 수업 리포트', text: b.text, url: b.link });
        toast('공유 창을 열었어요.', 'ok');
      } catch (e) { if (!(e && e.name === 'AbortError')) toast('공유 창을 열지 못했어요. 문구+링크 복사를 이용해 주세요.', 'warn'); }
      return;
    }
    openModal({
      title: '📤 카카오톡으로 공유하기',
      html: '<p>PC 브라우저에서는 카카오톡 공유 창을 바로 띄울 수 없어요.<br><b>[카톡용 문구+링크 복사]</b>를 누른 뒤 <b>카카오톡 대화창에 붙여넣기(Ctrl+V)</b> 하면 링크 미리보기까지 바로 전해져요.</p><p class="muted small">폰·태블릿에서는 이 버튼을 누르면 카카오톡이 포함된 공유 창이 열려요.</p>',
      actions: [
        { label: '닫기', kind: 'ghost' },
        { label: '📋 문구+링크 복사', kind: 'primary', onClick: function () { copyReportWithLink(rkey); } }
      ]
    });
  }

  async function copyAllReports() {
    const list = currentReportTargets();
    if (!list.length) { toast('복사할 리포트가 없어요.', 'info'); return; }
    const parts = [];
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      try {
        const b = await reportBundle(it.key);
        parts.push('■ ' + it.student.name + ' (' + it.cls.name + ')\n' + withLinkMessage(b.text, it.student.name, b.link));
      } catch (_) {}
    }
    if (!parts.length) { toast('복사할 리포트를 만들지 못했어요.', 'warn'); return; }
    const ok = await copyText(parts.join('\n\n━━━━━━━━━━━━━━━━━━\n\n'));
    toast(ok ? list.length + '명의 문구+링크를 한 번에 복사했어요. 💬' : '복사하지 못했어요.', ok ? 'ok' : 'warn');
  }

  async function markAllSent() {
    const list = currentReportTargets();
    const pending = list.filter(function (it) { return !D.isSent(it.key); });
    if (!pending.length) { toast('이미 모두 발송 완료로 표시되어 있어요.', 'info'); return; }
    const ok = await uiConfirm({ title: '전체 발송 완료 처리', html: '<b>' + pending.length + '명</b>의 리포트를 ‘발송 완료’로 표시할까요?', okText: '발송 완료 처리' });
    if (!ok) return;
    const now = new Date().toISOString();
    pending.forEach(function (it) {
      D.state.reports[it.key] = Object.assign({}, D.state.reports[it.key] || {}, { sent: true, sentAt: now });
    });
    touch(); render();
    toast(pending.length + '명 발송 완료로 표시했어요.', 'ok');
  }

  async function openAlimtalkModal(rkey) {
    let b;
    try { b = await reportBundle(rkey); } catch (e) { toast('리포트를 만들지 못했어요.', 'warn'); return; }
    const st = D.state;
    const cfg = st.settings.kakao || D.defaultKakao();
    const stu = b.info.student, cls = b.info.cls;
    const kind = b.info.kind;
    const tplId = kind === 'daily' ? (cfg.templateDaily || '') : (cfg.templateMonthly || '');
    const isLive = false; // v2.0.0: 알림톡 실제 발송은 아직 미연결 — 미리보기·테스트 모드만 지원
    const vars = R.alimtalkVars(st, cls, stu, b.text, b.link);
    const varHtml = Object.keys(vars).map(function (k) { return '<span class="var-chip">' + U.esc(k) + '</span>'; }).join(' ');
    const html = '<div class="ali-note ' + (isLive ? 'live' : 'test') + '">' + (isLive ? '실제 발송 모드 — 승인된 템플릿으로 알림톡이 발송돼요. (발송 요금 발생)' : '테스트(미리보기) 모드 — 실제로 발송되지 않고 요금도 나가지 않아요.') + '</div>'
      + '<label class="field"><span>받는 분 연락처</span><input id="aliTo" class="text-inp" type="tel" value="' + U.esc(stu.phone || '') + '" placeholder="예: 010-1234-5678"></label>'
      + '<div class="ali-preview"><div class="ali-preview-head">💛 알림톡 미리보기' + (tplId ? ' <span class="muted">· 템플릿 ' + U.esc(tplId) + '</span>' : '') + '</div><div class="ali-preview-body">' + U.esc(b.text) + '\n\n📎 리포트 링크\n' + U.esc(b.link) + '</div><div class="ali-vars">치환 변수: ' + varHtml + '</div></div>'
      + '<div id="aliMsg" class="pin-msg"></div>';
    openModal({
      title: '💛 카카오 알림톡 ' + (isLive ? '발송' : '미리보기 · 테스트'),
      html: html,
      actions: [
        { label: '닫기', kind: 'ghost' },
        { label: isLive ? '알림톡 발송' : '테스트 발송 (실제 발송 안 됨)', kind: 'primary', before: async function () {
            const toEl = document.getElementById('aliTo'); const msg = document.getElementById('aliMsg');
            const to = U.digitsOnly(toEl && toEl.value);
            if (!to || to.length < 9) { if (msg) { msg.textContent = '받는 분 연락처를 확인해 주세요.'; msg.className = 'pin-msg err'; } return false; }
            if (!isLive) {
              if (msg) { msg.textContent = '테스트 모드: 실제 발송하지 않았어요. 미리보기 화면이며 요금이 발생하지 않습니다. 알림톡 실제 발송은 아직 연결 전이라 [카톡용 문구+링크 복사]를 이용해 주세요.'; msg.className = 'pin-msg ok'; }
              return false;
            }
            // v2.0.0: 알림톡 실제 발송 API 는 아직 연결되지 않았어요.
            if (msg) { msg.textContent = '알림톡 실제 발송은 아직 연결되지 않았어요. [카톡용 문구+링크 복사]를 이용해 주세요.'; msg.className = 'pin-msg err'; }
            return false;
          } }
      ]
    });
  }

  // ============================================================
  // ⑤ 반 · 학생 관리
  // ============================================================
  function parseNames(text) {
    const out = [];
    String(text || '').split(/\r?\n|;/).forEach(function (rawLine) {
      let line = rawLine.replace(/\u00a0/g, ' ').trim();
      if (!line) return;
      let phone = '';
      const pm = line.match(/(01\d)[\s.-]?(\d{3,4})[\s.-]?(\d{4})/);
      if (pm) { phone = pm[1] + '-' + pm[2] + '-' + pm[3]; line = line.replace(pm[0], ' '); }
      line = line.replace(/^[\s•·\-*]+/, '').replace(/^\d+\s*[.)]\s*/, '').trim();
      // 쉼표·탭으로 이름이 여러 개 나열된 경우도 각각 처리
      const parts = line.split(/[\t,/|]+/).map(function (s) { return s.trim(); }).filter(Boolean);
      let lineFound = false;
      parts.forEach(function (part, pi) {
        const p = part.replace(/\([^)]*\)/g, '').trim();
        if (!p || /^[\d\s\-.\.]+$/.test(p)) return;
        const tokens = p.split(/\s+/).filter(Boolean);
        let name = '';
        for (let i = 0; i < tokens.length; i++) {
          if (/^[가-힣A-Za-z]{2,12}$/.test(tokens[i])) { name = tokens[i]; break; }
        }
        if (!name) name = p.replace(/\s+/g, ' ').slice(0, 20);
        if (!name) return;
        lineFound = true;
        out.push({ name: name, phone: pi === 0 ? phone : '' });
      });
      if (!lineFound) {
        const fb = line.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
        if (fb && !/^[\d\s\-.\.]+$/.test(fb)) out.push({ name: fb.slice(0, 20), phone: phone });
      }
    });
    const seen = {}; const res = [];
    out.forEach(function (o) { if (seen[o.name]) return; seen[o.name] = 1; res.push(o); });
    return res;
  }

  function bulkPreviewText(clsId) {
    const ta = document.getElementById('bulkNames'); if (!ta) return { html: '붙여넣으면 추가될 이름을 미리 보여드려요. (줄바꿈·쉼표·탭 모두 OK)', add: [], dup: [] };
    const parsed = parseNames(ta.value);
    const existing = {};
    D.classStudents(clsId).forEach(function (s) { existing[s.name] = 1; });
    const add = parsed.filter(function (p) { return !existing[p.name]; });
    const dup = parsed.filter(function (p) { return existing[p.name]; });
    if (!parsed.length) return { html: '붙여넣으면 추가될 이름을 미리 보여드려요. (줄바꿈·쉼표·탭 모두 OK)', add: [], dup: [] };
    let html = '<b>' + add.length + '명</b>을 추가할게요: ' + U.esc(add.slice(0, 12).map(function (p) { return p.name; }).join(', ')) + (add.length > 12 ? ' 외 ' + (add.length - 12) + '명' : '');
    if (dup.length) html += ' <span class="dup">· 이미 있는 이름 ' + dup.length + '명은 건너뛰어요</span>';
    return { html: html, add: add, dup: dup };
  }

  function updateBulkPreview() {
    const el = document.getElementById('bulkPreview'); if (!el) return;
    const r = bulkPreviewText(CC.ui.manageClassId);
    el.innerHTML = r.html;
  }

  function classFormHtml(f) {
    const names = ['일', '월', '화', '수', '목', '금', '토'];
    const days = Array.isArray(f.days) ? f.days : [];
    return '<div class="card class-form"><h3>' + (f.mode === 'edit' ? '반 수정' : '새 반 추가') + '</h3>'
      + '<label class="field"><span>반 이름</span><input type="text" data-mform="name" value="' + U.esc(f.name || '') + '" placeholder="예: 중2 영어 화목반"></label>'
      + '<div class="field"><span>수업 요일</span><div class="day-picker">'
      + U.WEEK_ORDER.map(function (d) { return '<button type="button" class="day-btn ' + (days.indexOf(d) >= 0 ? 'active' : '') + '" data-act="cf-day" data-d="' + d + '">' + names[d] + '</button>'; }).join('')
      + '</div></div>'
      + '<div class="row2"><label class="field"><span>수업 시간</span><input type="text" data-mform="time" value="' + U.esc(f.time || '') + '" placeholder="17:00"></label></div>'
      // v2.1.4: 과목별 통과 기준 점수 3칸(단어·리딩·문법) — 3열 그리드, 좁은 화면에서도 카드 밖으로 넘치지 않는다
      + '<div class="pass-grid">' + D.passDefs.map(function (b) {
        const v = f[b.key];
        return '<label class="field"><span>' + b.field + '</span><input type="number" min="0" max="100" data-mform="' + b.key + '" value="' + (v === '' || v === undefined || v === null ? 80 : v) + '"></label>';
      }).join('') + '</div>'
      // v2.1.2: 문제집 이름 4칸(단어·리딩·문법·영작) — 2×2 그리드, 메모는 그대로 아래에
      + '<div class="book-grid">' + D.bookDefs.map(function (b) {
        return '<label class="field"><span>' + b.field + '</span><input type="text" data-mform="' + b.key + '" value="' + U.esc(f[b.key] || '') + '" placeholder="' + b.ph + '"></label>';
      }).join('') + '</div>'
      + '<label class="field"><span>메모 (선택)</span><input type="text" data-mform="memo" value="' + U.esc(f.memo || '') + '" placeholder="예: 교재 / 특이사항"></label>'
      + '<div class="form-actions"><button type="button" class="btn btn-primary" data-act="class-save">' + (f.mode === 'edit' ? '수정 저장' : '반 만들기') + '</button><button type="button" class="btn btn-ghost" data-act="class-cancel">취소</button></div>'
      + '</div>';
  }

  function viewManage() {
    const st = D.state; const sel = D.getClass(CC.ui.manageClassId);
    let h = '<div class="page-head"><div><h1>반 · 학생 관리</h1><p class="subline">반의 요일·시간·통과 기준을 정하고, 학생 이름은 카톡이나 엑셀에서 한 번에 붙여넣어 등록할 수 있어요.</p></div>'
      + '<div class="page-actions">' + (st.classes.some(function (c) { return c.isSample; }) ? '<button type="button" class="btn btn-ghost btn-sm" data-act="clear-sample">예시 데이터 비우기</button>' : '<button type="button" class="btn btn-ghost btn-sm" data-act="restore-sample">예시 데이터 넣기</button>') + '<button type="button" class="btn btn-primary" data-act="class-new">＋ 반 추가</button></div></div>';

    h += '<div class="manage-grid"><div class="manage-left">';
    if (CC.ui.manageForm) h += classFormHtml(CC.ui.manageForm);
    h += '<div class="class-list">';
    if (!st.classes.length) h += '<div class="card empty-card small"><div class="empty-emoji">📚</div><div class="empty-title">아직 반이 없어요.</div><div class="empty-sub">[＋ 반 추가]로 첫 반을 만들어 보세요.</div></div>';
    st.classes.forEach(function (c) {
      const n = D.classStudents(c.id).length;
      const books = D.classBooksText(c);
      h += '<div class="card class-item ' + (sel && sel.id === c.id ? 'selected' : '') + '" data-act="class-select" data-cid="' + c.id + '">'
        + '<div class="class-item-top"><div class="cls-name">' + U.esc(c.name) + (c.isSample ? ' <span class="chip-sample">예시</span>' : '') + '</div></div>'
        + '<div class="cls-meta">' + U.esc(U.daysLabel(c.days)) + ' · ' + U.esc(c.time || '시간 미정') + ' · ' + D.classPassText(c) + ' · 학생 ' + n + '명</div>'
        + (books ? '<div class="cls-books">' + U.esc(books) + '</div>' : '')
        + (c.memo ? '<div class="cls-memo">' + U.esc(c.memo) + '</div>' : '')
        + '<div class="class-item-actions"><button type="button" class="linklike" data-act="class-edit" data-cid="' + c.id + '">수정</button><button type="button" class="linklike danger" data-act="class-del" data-cid="' + c.id + '">삭제</button></div>'
        + '</div>';
    });
    h += '</div></div>';

    h += '<div class="manage-right">';
    if (!sel) h += emptyCard('👥', '반을 선택하면 학생 명단을 관리할 수 있어요.', '');
    else {
      const stu = D.classStudents(sel.id);
      h += '<section class="card stu-card"><div class="card-head"><h3>학생 <span class="count-badge">' + stu.length + '명</span> <span class="chip-class">' + U.esc(sel.name) + '</span></h3></div>'
        + '<div class="stu-add"><input id="newStuName" class="text-inp" placeholder="학생 이름 (Enter로 추가)"><input id="newStuPhone" class="text-inp phone" placeholder="학부모 연락처 (선택)"><button type="button" class="btn btn-primary btn-sm" data-act="student-add">추가</button></div>';
      if (!stu.length) h += '<div class="empty-line">아직 학생이 없어요. 아래에 이름 목록을 붙여넣어 한 번에 추가해 보세요.</div>';
      else {
        h += '<ul class="stu-list">';
        stu.forEach(function (s, i) {
          h += '<li><span class="stu-idx">' + (i + 1) + '</span><span class="stu-name">' + U.esc(s.name) + '</span>' + (s.isSample ? '<span class="chip-sample">예시</span>' : '') + (s.phone ? '<span class="stu-phone">' + U.esc(s.phone) + '</span>' : '') + '<span class="grow"></span><button type="button" class="linklike" data-act="student-edit" data-sid="' + s.id + '">수정</button><button type="button" class="linklike danger" data-act="student-del" data-sid="' + s.id + '">삭제</button></li>';
        });
        h += '</ul>';
      }
      h += '<div class="bulk"><div class="bulk-title">📋 이름 목록 한 번에 붙여넣기</div>'
        + '<textarea id="bulkNames" class="bulk-ta" rows="6" placeholder="카톡이나 엑셀에서 이름 목록을 그대로 붙여넣으세요.\n예)\n1. 김민준\n이서연\n박지훈\t010-1234-5678\n홍길동 (어머니)"></textarea>'
        + '<div class="bulk-foot"><span id="bulkPreview" class="bulk-preview">붙여넣으면 추가될 이름을 미리 보여드려요. (줄바꿈·쉼표·탭 모두 OK)</span><button type="button" class="btn btn-primary btn-sm" data-act="bulk-add">이름으로 추가</button></div></div>'
        + '</section>';
    }
    h += '</div></div>';
    return h;
  }

  function purgeClasses(classIds) {
    const st = D.state; const idSet = {}; classIds.forEach(function (id) { idSet[id] = 1; });
    const stuIds = {}; st.students.forEach(function (s) { if (idSet[s.classId]) stuIds[s.id] = 1; });
    st.classes = st.classes.filter(function (c) { return !idSet[c.id]; });
    st.students = st.students.filter(function (s) { return !idSet[s.classId]; });
    Object.keys(st.lessons).forEach(function (k) { if (idSet[k.split('|')[0]]) delete st.lessons[k]; });
    Object.keys(st.records).forEach(function (k) { if (idSet[k.split('|')[0]]) delete st.records[k]; });
    st.retests = st.retests.filter(function (r) { return !idSet[r.classId]; });
    st.makeups = st.makeups.filter(function (m) { return !idSet[m.classId]; });
    Object.keys(st.grammar).forEach(function (k) { if (idSet[k.split('|')[0]]) delete st.grammar[k]; });
    Object.keys(st.reports).forEach(function (k) { if (idSet[k.split('|')[0]]) delete st.reports[k]; });
  }

  function purgeStudent(sid) {
    const st = D.state;
    const stu = D.getStudent(sid); if (!stu) return;
    st.students = st.students.filter(function (s) { return s.id !== sid; });
    Object.keys(st.records).forEach(function (k) { const p = k.split('|'); if (p[1] === sid) delete st.records[k]; });
    st.retests = st.retests.filter(function (r) { return r.studentId !== sid; });
    st.makeups = st.makeups.filter(function (m) { return m.studentId !== sid; });
    Object.keys(st.grammar).forEach(function (k) { const p = k.split('|'); if (p[1] === sid) delete st.grammar[k]; });
    Object.keys(st.reports).forEach(function (k) { const p = k.split('|'); if (p[1] === sid) delete st.reports[k]; });
  }

  // ============================================================
  // ⑥ 설정
  // ============================================================
  function activeInvites() {
    const now = Date.now();
    return (S.admin.invites || []).filter(function (iv) {
      if (iv.used_by || iv.used_at) return false;
      if (iv.expires_at && Date.parse(iv.expires_at) <= now) return false;
      return true;
    });
  }
  function classNameById(cid) { const c = D.getClass(cid); return c ? c.name : ''; }

  function teacherAdminHtml() {
    const ad = S.admin || {};
    let h = '<section class="card set-card" id="teacherAdminCard"><div class="card-head"><h3>선생님 관리 <em class="opt">중등 담당선생님 전용</em></h3><span class="pill neutral">계정 ' + (ad.teachers ? ad.teachers.length : 0) + '개</span></div>'
      + '<p class="set-desc">선생님은 이메일로 직접 가입하고, 중등 담당선생님이 만든 <b>일회용 초대 코드</b>로 합류해요. 초대 코드에 <b>배정한 반</b>만 그 선생님에게 보이고 다른 반·학생은 열람·수정할 수 없어요. (데이터베이스 RLS 로 강제)</p>';
    if (ad.error) h += '<div class="set-note warn">불러오지 못했어요: ' + U.esc(ad.error) + '</div>';
    if (!ad.loaded) {
      h += '<div class="set-row"><span class="hint">' + (ad.loading ? '불러오는 중…' : '선생님 목록을 불러오는 중이에요.') + '</span><button type="button" class="btn btn-outline btn-sm" data-act="admin-refresh">↻ 새로고침</button></div></section>';
      if (!ad.loading && !ad.error) setTimeout(function () { S.refreshAdminData(); }, 0);
      return h;
    }

    // 초대 코드
    const invs = activeInvites();
    h += '<div class="set-sub-head"><b>초대 코드</b><span class="muted small">미사용 · 유효한 코드 ' + invs.length + '개</span><button type="button" class="btn btn-primary btn-sm" data-act="invite-new">＋ 초대 코드 만들기</button></div>';
    if (!invs.length) h += '<div class="empty-line">사용할 수 있는 초대 코드가 없어요. [＋ 초대 코드 만들기]로 선생님을 초대해 보세요.</div>';
    else {
      h += '<div class="teacher-list">';
      invs.forEach(function (iv) {
        const cnames = (iv.class_ids || []).map(classNameById).filter(Boolean);
        const roleTxt = iv.role === 'admin' ? '중등 담당선생님' : '선생님';
        const exp = iv.expires_at ? U.relTime(iv.expires_at) + ' 만료' : '만료 없음';
        const link = S.appBaseUrl() + '?invite=' + encodeURIComponent(iv.code);
        h += '<div class="teacher-row"><div class="teacher-main"><b class="invite-code">' + U.esc(iv.code) + '</b> <span class="role-badge ' + (iv.role === 'admin' ? 'admin' : 'teacher') + '">' + roleTxt + '</span>'
          + '<div class="teacher-sub">' + (iv.role === 'admin' ? '학원 전체 열람' : (cnames.length ? '배정 반: ' + U.esc(cnames.join(', ')) : '배정된 반 없음')) + ' · ' + U.esc(exp) + '</div></div>'
          + '<div class="teacher-actions"><button type="button" class="btn btn-outline btn-sm" data-act="invite-copy" data-code="' + U.esc(iv.code) + '" data-link="' + U.esc(link) + '">코드·링크 복사</button>'
          + '<button type="button" class="icon-btn danger" data-act="invite-del" data-code="' + U.esc(iv.code) + '" title="초대 코드 삭제">✕</button></div></div>';
      });
      h += '</div>';
    }

    // 선생님 목록
    h += '<div class="set-sub-head"><b>선생님 목록</b><span class="muted small">반 배정을 바꾸면 선생님 화면은 새로고침·동기화 때 반영돼요</span><button type="button" class="btn btn-ghost btn-sm" data-act="admin-refresh">↻ 새로고침</button></div>';
    h += '<div class="teacher-list">';
    (ad.teachers || []).forEach(function (t) {
      const isMe = S.profile && t.id === S.profile.id;
      const isAdminT = t.role === 'admin';
      const assigns = (ad.assignments || []).filter(function (a) { return a.teacher_id === t.id; }).map(function (a) { return a.class_id; });
      const cnames = assigns.map(classNameById).filter(Boolean);
      h += '<div class="teacher-row' + (t.active ? '' : ' inactive') + '"><div class="teacher-main"><b>' + U.esc(t.display_name || '(이름 없음)') + '</b>'
        + ' <span class="role-badge ' + (isAdminT ? 'admin' : 'teacher') + '">' + (isAdminT ? '중등 담당선생님' : '선생님') + '</span>'
        + (isMe ? ' <span class="pill neutral">나</span>' : '') + (t.active ? '' : ' <span class="pill red">비활성</span>')
        + '<div class="teacher-sub">' + U.esc(t.email || '') + ' · ' + (isAdminT ? '학원 전체 열람' : (cnames.length ? '배정 반: ' + U.esc(cnames.join(', ')) : '배정된 반 없음')) + '</div></div>'
        + '<div class="teacher-actions">'
        + (!isAdminT ? '<button type="button" class="btn btn-outline btn-sm" data-act="teacher-classes" data-tid="' + U.esc(t.id) + '">반 배정</button>' : '')
        + (!isMe ? '<button type="button" class="btn btn-ghost btn-sm" data-act="teacher-active" data-tid="' + U.esc(t.id) + '" data-active="' + (t.active ? '0' : '1') + '">' + (t.active ? '비활성으로' : '다시 활성') + '</button>' : '')
        + '</div></div>';
    });
    h += '</div>';
    h += '<p class="muted small">쓰지 않는 초대 코드는 ✕ 로 지워서 링크가 새는 걸 막아 주세요. 초대 코드는 한 번 쓰면 다시 못 써요.</p>';
    h += '</section>';
    return h;
  }

  function viewSettings() {
    const st = D.state; const set = st.settings;
    const isAdmin = !!(CC.session && CC.session.role === 'admin');
    const prof = (CC.session && CC.session.profile) || {};
    const acad = (CC.session && CC.session.academy) || {};
    const host = String(S.url || '').replace(/^https:\/\//, '');
    let h = '<div class="page-head"><div><h1>설정</h1><p class="subline">계정·동기화·선생님 관리·백업을 관리해요.</p></div></div>';

    // 학원 정보
    h += '<section class="card set-card"><div class="card-head"><h3>학원 정보</h3><span class="pill neutral">리포트 서명에 사용</span></div>'
      + '<div class="set-grid">'
      + '<label class="field"><span>학원 이름' + (isAdmin ? '' : ' <em>(중등 담당선생님만 변경)</em>') + '</span><input type="text" data-field="settings.academyName" value="' + U.esc(set.academyName || '') + '" placeholder="예: 프라우드 2관학원"' + (isAdmin ? '' : ' disabled') + '></label>'
      + '<label class="field"><span>내 이름 (선생님 이름)</span><input type="text" data-field="settings.teacherName" value="' + U.esc(set.teacherName || '') + '" placeholder="예: 박건민"></label>'
      + '</div>'
      + '<div class="set-row"><span class="hint">다음 숙제 안내의 <b>기본 양식</b>을 고쳐 저장해 둘 수 있어요.' + (isAdmin ? ' (학원 공통 양식)' : ' (내 양식 — 중등 담당선생님 공통 양식 위에 적용)') + '</span><button type="button" class="btn btn-outline btn-sm" data-act="hw-template-edit">양식 편집</button></div></section>';

    // 계정 · 로그인
    h += '<section class="card set-card"><div class="card-head"><h3>계정 · 로그인</h3><span class="pill ' + (isAdmin ? 'sage' : 'blue') + '">' + (isAdmin ? '중등 담당선생님' : '선생님') + '</span></div>'
      + '<div class="set-row"><span class="kv">이메일 <b>' + U.esc(prof.email || (CC.session && CC.session.user && CC.session.user.email) || '') + '</b></span><span class="kv">학원 <b>' + U.esc(acad.name || set.academyName || '') + '</b></span></div>'
      + '<div class="set-row"><button type="button" class="btn btn-outline btn-sm" data-act="account-reset-pw">✉ 비밀번호 재설정 메일 받기</button><button type="button" class="btn btn-ghost btn-sm" data-act="logout">↪ 로그아웃</button><span id="pwResetMsg" class="pin-msg"></span></div>'
      + '<div class="set-row"><label class="field inline"><span>자동 로그아웃</span><select data-change="autoLock" class="mini-select">'
      + [['0', '사용 안 함'], ['10', '10분 동안 입력 없으면'], ['20', '20분 동안 입력 없으면'], ['30', '30분 동안 입력 없으면'], ['60', '1시간 동안 입력 없으면'], ['120', '2시간 동안 입력 없으면']].map(function (o) { return '<option value="' + o[0] + '" ' + (String(set.autoLockMin) === o[0] ? 'selected' : '') + '>' + o[1] + '</option>'; }).join('')
      + '</select></label><span class="hint">입력이 없으면 자동으로 로그아웃해요. 사용 후에는 상단 <b>로그아웃</b> 버튼을 눌러 주세요.</span></div></section>';

    // Supabase 연결
    h += '<section class="card set-card"><div class="card-head"><h3>Supabase 클라우드 동기화</h3><span class="pill ' + (S.status === 'ok' ? 'sage' : (S.status === 'error' || S.status === 'offline') ? 'red' : 'neutral') + '">' + U.esc(S.statusText()) + '</span></div>'
      + '<p class="set-desc">모든 선생님이 같은 Supabase 프로젝트에 연결돼요. 수업·학생 기록은 <b>행(row) 단위로 바로 저장</b>되고, 다른 선생님이 입력하면 화면에 <b>실시간</b>으로 반영돼요. 통째로 덮어쓰지 않아요.</p>'
      + '<div class="set-row"><span class="kv">프로젝트 <b>' + U.esc(host || '—') + '</b></span><span class="kv">마지막 동기화 <b>' + (S.lastSyncAt ? U.relTime(S.lastSyncAt) : '—') + '</b></span><span class="kv">실시간 <b>' + U.esc(S.realtime === 'SUBSCRIBED' ? '연결됨' : (S.realtime || '연결 중')) + '</b></span></div>'
      + '<div class="set-row"><button type="button" class="btn btn-primary btn-sm" data-act="sync-now">지금 동기화</button><button type="button" class="btn btn-outline btn-sm" data-act="sync-test">연결 테스트</button><span id="cloudTestMsg" class="pin-msg"></span></div>'
      + '<div class="set-note">🔐 브라우저에는 공개용 <b>anon(publishable) 키</b>만 들어 있어요. 실제 접근 권한은 Supabase <b>RLS</b> 가 계정·학원·배정 반 단위로 막아 줍니다. (service_role 키는 어디에도 쓰지 않아요)</div></section>';

    // 선생님 관리 (원장 전용)
    if (isAdmin) h += teacherAdminHtml();

    // 카카오 알림톡 (원장만 편집)
    const k = set.kakao || D.defaultKakao();
    if (isAdmin) {
      h += '<section class="card set-card"><div class="card-head"><h3>카카오 알림톡 연동 <em class="opt">선택 · 유료 API 키 입력 시 사용</em></h3>' + (k.live ? '<span class="pill red">실제 발송 사용 중</span>' : '<span class="pill sage">미리보기 · 테스트 모드</span>') + '</div>'
        + '<p class="set-desc">사업자등록·카카오톡 채널 승인과 발송대행사(솔라피 등) 템플릿 검수가 끝나면 여기에 API 키·발신번호·템플릿 ID를 넣어 알림톡을 보낼 수 있어요. <b>v2.0.0 에서는 미리보기·테스트 모드</b>까지 지원하고, 실제 발송은 문구+링크 복사를 이용해 주세요. 입력한 값은 학원 설정(Supabase, RLS 보호)에 저장돼요.</p>'
        + '<div class="set-grid">'
        + '<div class="field"><span>알림톡 버튼 표시</span><label class="switch"><input type="checkbox" data-change="kakao-field" data-k="enabled" ' + (k.enabled ? 'checked' : '') + '><span>' + (k.enabled ? '리포트에 [카톡 알림톡] 버튼 보임' : '꺼짐 (기본)') + '</span></label></div>'
        + '<label class="field"><span>발송 대행사</span><select data-change="kakao-field" data-k="provider"><option value="solapi" ' + (k.provider === 'solapi' ? 'selected' : '') + '>솔라피 (Solapi) — 연동 준비됨</option><option value="bizmsg" ' + (k.provider === 'bizmsg' ? 'selected' : '') + '>비즈메시지 — 준비 중</option></select></label>'
        + '<label class="field"><span>API Key</span><input type="text" data-field="settings.kakao.apiKey" value="' + U.esc(k.apiKey || '') + '" placeholder="솔라피 API Key" autocomplete="off"></label>'
        + '<label class="field"><span>API Secret</span><input type="password" data-field="settings.kakao.apiSecret" value="' + U.esc(k.apiSecret || '') + '" placeholder="솔라피 API Secret" autocomplete="new-password"></label>'
        + '<label class="field"><span>발신번호 <em>(사전 등록)</em></span><input type="text" data-field="settings.kakao.sender" value="' + U.esc(k.sender || '') + '" placeholder="예: 051-000-0000"></label>'
        + '<label class="field"><span>카카오 채널 ID (pfId)</span><input type="text" data-field="settings.kakao.pfId" value="' + U.esc(k.pfId || '') + '" placeholder="예: @프라우드2관학원"></label>'
        + '<label class="field"><span>일일 리포트 템플릿 ID</span><input type="text" data-field="settings.kakao.templateDaily" value="' + U.esc(k.templateDaily || '') + '" placeholder="예: KA01TP..."></label>'
        + '<label class="field"><span>월간 리포트 템플릿 ID</span><input type="text" data-field="settings.kakao.templateMonthly" value="' + U.esc(k.templateMonthly || '') + '" placeholder="예: KA01TP..."></label>'
        + '</div>'
        + '<div class="set-row"><label class="switch danger"><input type="checkbox" data-change="kakao-field" data-k="live" ' + (k.live ? 'checked' : '') + '><span>실제 발송 사용 (테스트 모드 끄기 — 승인 후에만 켜세요)</span></label></div>'
        + '<div class="set-note">💡 알림톡 템플릿 변수: <code>#{학생명}</code> <code>#{반}</code> <code>#{학원명}</code> <code>#{선생님}</code> <code>#{내용}</code> <code>#{링크}</code> — 리포트 화면의 [💛 카톡 알림톡] 버튼에서 받는 분 연락처를 확인하고 미리보기·테스트할 수 있어요.</div></section>';
    } else {
      h += '<section class="card set-card"><div class="card-head"><h3>카카오 알림톡 연동 <em class="opt">선택</em></h3><span class="pill sage">미리보기 · 테스트 모드</span></div>'
        + '<p class="set-desc">카카오 알림톡 설정은 <b>중등 담당선생님</b>이 바꿀 수 있어요. 리포트 화면의 [💛 카톡 알림톡] 버튼으로 미리보기·테스트는 누구나 사용할 수 있어요.</p></section>';
    }

    // 데이터
    h += '<section class="card set-card"><div class="card-head"><h3>데이터 · 백업</h3></div>'
      + '<div class="set-row wrap"><button type="button" class="btn btn-outline btn-sm" data-act="export-json">⬇ JSON 백업 내려받기</button>'
      + (isAdmin ? '<button type="button" class="btn btn-outline btn-sm" data-act="import-json-btn">⬆ 기존 v1 데이터 가져오기</button><input type="file" id="importFile" accept="application/json,.json" hidden data-change="import-json">' : '')
      + (st.classes.some(function (c) { return c.isSample; }) ? '<button type="button" class="btn btn-ghost btn-sm" data-act="clear-sample">예시 데이터 비우기</button>' : '<button type="button" class="btn btn-ghost btn-sm" data-act="restore-sample">예시 데이터 넣기</button>')
      + (isAdmin ? '<button type="button" class="btn btn-ghost btn-sm danger-text" data-act="reset-all">모든 데이터 초기화</button>' : '')
      + '</div>'
      + (isAdmin ? '<div class="set-note">⬆ <b>기존 v1 데이터 가져오기</b>: v1.0.10의 [JSON 백업 내려받기] 파일을 넣으면 반·학생·수업 기록·재시·보강·리포트를 Supabase 표에 <b>중복 없이</b> 합쳐요. 같은 반 이름·같은 학생 이름·같은 날짜는 기존 행에 빈 칸만 채워요.</div>' : '')
      + '<div class="set-note">백업 파일에는 학생 이름·기록이 들어 있어요. 안전한 곳에 보관해 주세요.</div></section>';

    // 사용 팁
    h += '<section class="card set-card tips"><div class="card-head"><h3>사용 팁</h3><span class="pill neutral">Class Care v' + U.esc(CFG.appVersion) + '</span></div>'
      + '<ul class="tips-list">'
      + '<li><b>수업 입력</b>에서 100점으로 들어 있는 점수 칸을 <b>클릭하면 빈칸</b>이 돼서 바로 새 점수를 넣을 수 있어요. 빈칸으로 넘어가면 다시 <b>100점</b>으로 저장돼요. 감점·미통과 학생만 점수를 넣으세요.</li>'
      + '<li>점수 입력 후 <kbd>Enter</kbd>를 누르면 <b>다음 학생</b>의 같은 점수 칸으로 넘어가요.</li>'
      + '<li>수업 입력의 <b>테스트</b> 칸(단어·리딩·문법)에 이름을 적은 테스트만 기록돼요. 칸을 비워 두면 그 테스트는 점수표·일일 리포트·재시·자동 100점에서 빠지고, 이름을 적으면 바로 켜져요.</li>'
      + '<li>기준 점수 미만이면 <b>재시 대상</b>에 자동 등록되고, 통과할 때까지 ‘1차 70점 → 2차 85점 → 2차 통과’처럼 이력이 남아요.</li>'
      + '<li><b>결석</b>으로 표시하면 <b>보강 대기</b>에 자동 등록돼요.</li>'
      + '<li><b>문법</b> 점수는 <b>수업 입력 → 테스트 → 문법</b> 칸에 이름을 적고 입력하면 <b>월간 리포트</b>와 <b>재시</b>에 자동으로 들어가요. (별도 문법 시험 메뉴는 없어요)</li>'
      + '<li><b>학부모 리포트</b>는 한 달에 한 번 보내는 <b>월간 리포트</b>가 기본이에요. [카톡용 문구+링크 복사]를 누르면 그 달의 단어·리딩·문법 테스트 점수 목록, 출결·과제, 재시·보강 이력, 수업 진도가 문구와 함께 복사되고, 링크를 받은 학부모님은 가입 없이 그 학생 리포트만 볼 수 있어요. (리포트 링크는 <b>report_tokens</b> 토큰으로 열리고 180일 뒤 만료돼요)</li>'
      + '<li><b>선생님 초대</b>(중등 담당선생님): 설정 → 선생님 관리 → [＋ 초대 코드 만들기]에서 반을 고르고 코드를 만들어 선생님께 보내면, 선생님이 그 코드로 가입해 <b>배정된 반만</b> 보며 함께 입력해요.</li>'
      + '<li>다른 선생님이 같은 반을 입력하면 <b>실시간</b>으로 화면이 갱신돼요. 내가 입력 중인 칸은 입력을 마치고 나가면 최신 내용이 반영돼요.</li>'
      + '</ul></section>';

    return h;
  }

  // ============================================================
  // 이벤트
  // ============================================================
  const main = function () { return $('#main'); };

  async function onClick(e) {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    const ui = CC.ui;
    const st = D.state;

    switch (act) {
      case 'nav': if (el.dataset.view) setView(el.dataset.view); return;
      case 'goto': if (el.dataset.view) setView(el.dataset.view); return;
      case 'lock': logout(); return;
      case 'logout': logout(); return;
      case 'goto-retest': ui.retestTab = el.dataset.tab || 'retest'; setView('retest'); return;

      // --- 오늘의 T
      case 'dash-prev': ui.dashDate = U.addDays(ui.dashDate, -1); render(); return;
      case 'dash-next': ui.dashDate = U.addDays(ui.dashDate, 1); render(); return;
      case 'dash-today': ui.dashDate = U.todayStr(); render(); return;
      case 'view-input-for': if (el.dataset.cid) ui.inputClassId = el.dataset.cid; ui.inputDate = ui.dashDate; setView('input'); return;
      case 'view-report-for': ui.reportTab = 'monthly'; ui.monthReport = U.monthOf(ui.dashDate) || U.todayMonth(); ui.monthClassId = el.dataset.cid || ''; ui.monthStudentId = ''; setView('report'); return;

      // --- 수업 입력
      case 'inp-prev': ui.inputDate = U.addDays(ui.inputDate, -1); ensureUiDefaults(false); render(); return;
      case 'inp-next': ui.inputDate = U.addDays(ui.inputDate, 1); ensureUiDefaults(false); render(); return;
      case 'inp-today': ui.inputDate = U.todayStr(); ensureUiDefaults(false); render(); return;
      case 'inp-class': ui.inputClassId = el.dataset.cid; render(); return;
      case 'set-status': {
        const tr = el.closest('tr'); const sid = tr && tr.dataset.sid; const cid = ui.inputClassId, date = ui.inputDate;
        if (!sid || !cid) return;
        const rec = D.ensureRecord(cid, sid, date);
        const v = el.dataset.v;
        // v2.1.1: 빈칸은 출석으로 본다. 같은 버튼을 다시 누르면 기본값(출석)으로 돌아가고, 출석 버튼은 빈칸으로 풀지 않는다.
        const cur = D.statusOf(rec);
        rec.status = (cur === v) ? 'present' : v;
        if (rec.status === 'absent') { rec.word = null; rec.reading = null; rec.grammar = null; }
        rec.updatedAt = new Date().toISOString();
        if (rec.status === 'present' || rec.status === 'late') D.autoFillScore(cid, date, sid);
        D.reconcileRecord(cid, sid, date);
        touch(); render(); return;
      }
      case 'set-hw': {
        const tr = el.closest('tr'); const sid = tr && tr.dataset.sid; const cid = ui.inputClassId, date = ui.inputDate;
        if (!sid || !cid) return;
        const rec = D.ensureRecord(cid, sid, date);
        const v = el.dataset.v;
        // v2.1.1: 빈칸은 완료로 본다. 같은 버튼을 다시 누르면 기본값(완료)으로, 완료 버튼은 빈칸으로 풀지 않는다.
        const cur = D.hwOf(rec);
        rec.hw = (cur === v) ? 'done' : v;
        rec.updatedAt = new Date().toISOString();
        touch(); render(); return;
      }
      case 'fill-status': {
        const cid = ui.inputClassId, date = ui.inputDate; let n = 0;
        D.classStudents(cid).forEach(function (s) {
          const rec = D.ensureRecord(cid, s.id, date);
          if (!rec.status) { rec.status = 'present'; n++; }
        });
        if (n) { D.autoFillScore(cid, date); D.reconcileClassDate(cid, date); touch(); render(); toast('미입력 ' + n + '명을 출석으로 채웠어요.' + (D.lessonWordOn(D.getLesson(cid, date)) || D.lessonReadingOn(D.getLesson(cid, date)) || D.lessonGrammarOn(D.getLesson(cid, date)) ? ' 시행 중인 테스트의 빈 점수는 100점 처리됐어요.' : ' 테스트 칸이 비어 있어 점수는 기록하지 않았어요.'), 'ok'); }
        else toast('이미 모든 학생의 출결이 입력되어 있어요.', 'info');
        return;
      }
      case 'fill-hw': {
        const cid = ui.inputClassId, date = ui.inputDate; let n = 0;
        D.classStudents(cid).forEach(function (s) {
          const rec = D.ensureRecord(cid, s.id, date);
          if (!rec.hw) { rec.hw = 'done'; n++; }
        });
        if (n) { touch(); render(); toast('미입력 ' + n + '명을 과제 완료로 채웠어요.', 'ok'); }
        else toast('이미 모든 학생의 과제가 입력되어 있어요.', 'info');
        return;
      }
      case 'close-lesson': closeLesson(); return;
      case 'hw-apply': await applyHwTemplate(); return;
      case 'hw-copy': await copyHwText(); return;
      case 'hw-template-edit': openHwTemplateEditor(); return;

      // --- 재시 · 보강
      case 'rt-tab': ui.retestTab = el.dataset.tab || 'retest'; render(); return;
      case 'retest-record': retestRecord(el.dataset.rid); return;
      case 'retest-oral': retestOral(el.dataset.rid); return;
      case 'retest-del': retestDel(el.dataset.rid); return;
      case 'makeup-done': {
        const mk = st.makeups.find(function (m) { return m.id === el.dataset.mid; }); if (!mk) return;
        mk.status = 'done'; mk.doneAt = new Date().toISOString(); mk.doneDate = U.todayStr();
        touch(); render(); toast('보강 완료로 표시했어요. ✅', 'ok'); return;
      }
      case 'makeup-undo': {
        const mk = st.makeups.find(function (m) { return m.id === el.dataset.mid; }); if (!mk) return;
        mk.status = 'pending'; mk.doneAt = null; mk.doneDate = null;
        touch(); render(); toast('보강을 대기 상태로 되돌렸어요.', 'info'); return;
      }
      case 'makeup-del': {
        const mk = st.makeups.find(function (m) { return m.id === el.dataset.mid; }); if (!mk) return;
        const ok = await uiConfirm({ title: '보강 기록 삭제', html: '이 보강 기록을 삭제할까요?', okText: '삭제', danger: true });
        if (!ok) return;
        st.makeups = st.makeups.filter(function (m) { return m.id !== mk.id; });
        touch(); render(); toast('보강 기록을 삭제했어요.', 'info'); return;
      }

      // --- 리포트
      case 'rep-tab': ui.reportTab = el.dataset.tab || 'monthly'; render(); return;
      case 'rep-prev': ui.reportDate = U.addDays(ui.reportDate, -1); render(); return;
      case 'rep-next': ui.reportDate = U.addDays(ui.reportDate, 1); render(); return;
      case 'rep-today': ui.reportDate = U.todayStr(); render(); return;
      case 'rep-class': ui.reportClassId = el.dataset.cid || ''; render(); return;
      case 'm-prev': ui.monthReport = U.addMonths(ui.monthReport, -1); render(); return;
      case 'm-next': ui.monthReport = U.addMonths(ui.monthReport, 1); render(); return;
      case 'm-this': ui.monthReport = U.todayMonth(); render(); return;
      case 'm-class': ui.monthClassId = el.dataset.cid || ''; ui.monthStudentId = ''; render(); return;
      case 'rep-copy-link': await copyReportWithLink(el.dataset.rkey); return;
      case 'rep-copy-plain': await copyReportPlain(el.dataset.rkey); return;
      case 'rep-link': await showReportLink(el.dataset.rkey); return;
      case 'rep-share': await shareReport(el.dataset.rkey); return;
      case 'rep-regen': {
        const rk = el.dataset.rkey; const rep = st.reports[rk];
        if (rep) { delete rep.customText; touch(); }
        render(); toast('자동 문구로 되돌렸어요.', 'info'); return;
      }
      case 'rep-alimtalk': await openAlimtalkModal(el.dataset.rkey); return;
      case 'rep-copy-all': await copyAllReports(); return;
      case 'rep-send-all': await markAllSent(); return;

      // --- 반 · 학생 관리
      case 'class-new': ui.manageForm = { mode: 'new', name: '', days: [], time: '', passWord: 80, passReading: 80, passGrammar: 80, memo: '', bookWord: '', bookReading: '', bookGrammar: '', bookWriting: '' }; render(); return;
      case 'class-edit': {
        const c = D.getClass(el.dataset.cid); if (!c) return;
        ui.manageForm = { mode: 'edit', id: c.id, name: c.name, days: (c.days || []).slice(), time: c.time || '', passWord: D.passScoreOf(c, 'word'), passReading: D.passScoreOf(c, 'reading'), passGrammar: D.passScoreOf(c, 'grammar'), memo: c.memo || '', bookWord: c.bookWord || '', bookReading: c.bookReading || '', bookGrammar: c.bookGrammar || '', bookWriting: c.bookWriting || '' };
        render(); return;
      }
      case 'class-select': ui.manageClassId = el.dataset.cid; if (ui.manageForm && ui.manageForm.mode === 'edit') ui.manageForm = null; render(); return;
      case 'class-cancel': ui.manageForm = null; render(); return;
      case 'cf-day': {
        const f = ui.manageForm; if (!f) return;
        const d = Number(el.dataset.d);
        f.days = f.days || [];
        const i = f.days.indexOf(d); if (i >= 0) f.days.splice(i, 1); else f.days.push(d);
        render(); return;
      }
      case 'class-save': {
        const f = ui.manageForm; if (!f) return;
        const name = String(f.name || '').trim();
        if (!name) { toast('반 이름을 입력해 주세요.', 'warn'); const elN = document.querySelector('[data-mform="name"]'); if (elN) elN.focus(); return; }
        let ps = Number(f.passScore); if (!isFinite(ps) || ps < 0 || ps > 100) ps = 80;
        // v2.1.4: 과목별 통과 기준 점수 — 빈칸·범위 밖은 80. passScore에는 단어 기준을 함께 남긴다(예전 데이터 호환).
        const passNums = {};
        D.passDefs.forEach(function (b) {
          const v = f[b.key]; const n = Number(v);
          passNums[b.key] = (v !== '' && v !== null && v !== undefined && isFinite(n) && n >= 0 && n <= 100) ? n : 80;
        });
        ps = passNums.passWord;
        // v2.1.2: 문제집 이름 4칸(빈칸은 빈 문자열로 유지)
        const books = {};
        D.bookDefs.forEach(function (b) { books[b.key] = String(f[b.key] || '').trim(); });
        if (f.mode === 'edit') {
          const c = D.getClass(f.id); if (!c) return;
          const oldPass = [D.passScoreOf(c, 'word'), D.passScoreOf(c, 'reading'), D.passScoreOf(c, 'grammar')].join('|');
          c.name = name; c.days = (f.days || []).slice(); c.time = String(f.time || '').trim(); c.passScore = ps; c.memo = String(f.memo || '').trim();
          D.passDefs.forEach(function (b) { c[b.key] = passNums[b.key]; });
          D.bookDefs.forEach(function (b) { c[b.key] = books[b.key]; });
          if (oldPass !== [passNums.passWord, passNums.passReading, passNums.passGrammar].join('|')) D.reconcileClassAll(c.id);
          touch(); ui.manageForm = null; render(); toast('반 정보를 수정했어요.', 'ok');
        } else {
          const cid = U.uid('cls');
          st.classes.push({ id: cid, name: name, days: (f.days || []).slice(), time: String(f.time || '').trim(), passScore: ps, passWord: passNums.passWord, passReading: passNums.passReading, passGrammar: passNums.passGrammar, memo: String(f.memo || '').trim(), bookWord: books.bookWord, bookReading: books.bookReading, bookGrammar: books.bookGrammar, bookWriting: books.bookWriting, createdAt: new Date().toISOString() });
          ui.manageForm = null; ui.manageClassId = cid;
          ui._focusId = 'newStuName';
          touch(); render(); toast('반을 만들었어요. 학생 이름을 추가해 보세요.', 'ok');
        }
        return;
      }
      case 'class-del': {
        const c = D.getClass(el.dataset.cid); if (!c) return;
        const n = D.classStudents(c.id).length;
        const ok = await uiConfirm({ title: '반 삭제', html: '반 <b>' + U.esc(c.name) + '</b>과 학생 ' + n + '명, 이 반의 지난 기록·재시·보강·리포트까지 모두 삭제될까요?', okText: '삭제', danger: true });
        if (!ok) return;
        purgeClasses([c.id]);
        if (ui.manageClassId === c.id) ui.manageClassId = null;
        if (ui.inputClassId === c.id) ui.inputClassId = null;
        if (ui.reportClassId === c.id) ui.reportClassId = '';
        if (ui.monthClassId === c.id) { ui.monthClassId = ''; ui.monthStudentId = ''; }
        touch(); ensureUiDefaults(false); render(); toast('반을 삭제했어요.', 'info'); return;
      }
      case 'student-add': {
        const cid = ui.manageClassId; if (!cid) return;
        const nEl = document.getElementById('newStuName'), pEl = document.getElementById('newStuPhone');
        const name = (nEl && nEl.value || '').trim();
        if (!name) { toast('학생 이름을 입력해 주세요.', 'warn'); if (nEl) nEl.focus(); return; }
        if (D.classStudents(cid).some(function (s) { return s.name === name; })) { toast('이미 같은 이름의 학생이 있어요.', 'warn'); return; }
        st.students.push({ id: U.uid('stu'), classId: cid, name: name, phone: U.fmtPhone((pEl && pEl.value || '').trim()), createdAt: new Date().toISOString() });
        touch(); ui._focusId = 'newStuName'; render(); toast(name + ' 학생을 추가했어요.', 'ok'); return;
      }
      case 'student-edit': {
        const s = D.getStudent(el.dataset.sid); if (!s) return;
        const vals = await uiFormModal({ title: '학생 정보 수정', fields: [{ key: 'name', label: '이름', value: s.name }, { key: 'phone', label: '학부모 연락처 (선택)', value: s.phone || '', placeholder: '010-1234-5678' }], okText: '저장' });
        if (!vals) return;
        if (!vals.name) { toast('이름을 비울 수 없어요.', 'warn'); return; }
        s.name = vals.name; s.phone = U.fmtPhone(vals.phone || '');
        touch(); render(); toast('학생 정보를 수정했어요.', 'ok'); return;
      }
      case 'student-del': {
        const s = D.getStudent(el.dataset.sid); if (!s) return;
        const ok = await uiConfirm({ title: '학생 삭제', html: '<b>' + U.esc(s.name) + '</b> 학생과 이 학생의 모든 기록·재시·보강을 삭제할까요?', okText: '삭제', danger: true });
        if (!ok) return;
        purgeStudent(s.id);
        touch(); render(); toast('학생을 삭제했어요.', 'info'); return;
      }
      case 'bulk-add': {
        const cid = ui.manageClassId; if (!cid) return;
        const r = bulkPreviewText(cid);
        if (!r.add.length) { toast(r.dup.length ? '이미 모두 있는 이름이에요.' : '추가할 이름을 붙여넣어 주세요.', 'info'); return; }
        r.add.forEach(function (p) { st.students.push({ id: U.uid('stu'), classId: cid, name: p.name, phone: p.phone || '', createdAt: new Date().toISOString() }); });
        touch(); render();
        toast(r.add.length + '명을 한 번에 추가했어요.' + (r.dup.length ? ' (중복 ' + r.dup.length + '명 건너뜀)' : ''), 'ok');
        return;
      }
      case 'clear-sample': {
        const sids = st.classes.filter(function (c) { return c.isSample; }).map(function (c) { return c.id; });
        const ok = await uiConfirm({ title: '예시 데이터 비우기', html: '예시 반·예시 학생 3명과 그 반에 쌓인 기록을 모두 지울까요?<br>(직접 만든 반과 학생은 그대로 남아요)', okText: '비우기', danger: true });
        if (!ok) return;
        purgeClasses(sids);
        st.students = st.students.filter(function (s) { return !s.isSample; });
        touch(); ensureUiDefaults(false); render(); toast('예시 데이터를 비웠어요. 이제 실제 반과 학생을 등록해 보세요.', 'ok'); return;
      }
      case 'restore-sample': {
        const cid = D.seedAdd(st);
        ui.manageClassId = cid;
        touch(); render(); toast('예시 반과 학생 3명을 넣었어요.', 'ok'); return;
      }

      // --- 설정
      case 'account-reset-pw': resetPasswordEmail(); return;
      case 'sync-now': syncNow(); return;
      case 'sync-test': syncTest(); return;
      case 'export-json': exportJson(); return;
      case 'import-json-btn': { const f = document.getElementById('importFile'); if (f) f.click(); return; }
      case 'reset-all': resetAll(); return;

      // --- 설정 · 선생님 관리 (원장 전용)
      case 'admin-refresh': S.refreshAdminData(); return;
      case 'invite-new': openInviteModal(); return;
      case 'invite-copy': copyInviteCode(el.dataset.code, el.dataset.link); return;
      case 'invite-del': deleteInviteFlow(el.dataset.code); return;
      case 'teacher-classes': openAssignModal(el.dataset.tid); return;
      case 'teacher-active': toggleTeacherActive(el.dataset.tid, el.dataset.active === '1'); return;
    }
  }

  function onInput(e) {
    const t = e.target; if (!t || !t.dataset) return;
    if (t.dataset.mform) { if (CC.ui.manageForm) CC.ui.manageForm[t.dataset.mform] = t.value; return; }
    const field = t.dataset.field;
    if (!field) { if (t.id === 'bulkNames') updateBulkPreview(); return; }
    if (t.tagName === 'SELECT') return;

    const st = D.state;

    if (field.indexOf('lesson.') === 0) {
      const cid = t.dataset.cid, date = t.dataset.date;
      const key = field.split('.')[1];
      const l = D.ensureLesson(cid, date);
      l[key] = t.value;
      l.updatedAt = new Date().toISOString();
      if (key === 'wordName' || key === 'readingName' || key === 'grammarName') {
        // 테스트 칸: 이름을 적으면 바로 켜지고(빈 점수는 100점), 비우면 꺼진다.
        // 기록 정리(점수 비우기)는 칸을 완전히 비운 채로 나갈 때(onChange) 한다.
        const kind = key.slice(0, -4);
        const nowOn = String(t.value || '').trim() !== '';
        const prevOn = t.dataset.on === '1';
        if (nowOn !== prevOn) {
          t.dataset.on = nowOn ? '1' : '0';
          if (nowOn) {
            const filled = D.autoFillScore(cid, date);
            D.reconcileClassDate(cid, date);
            refreshStudentTable();
            toast(D.kindNameKo(kind) + ' 테스트를 켰어요' + (filled ? ' · 빈칸 ' + filled + '개를 100점으로 채웠어요' : ' · 아래 점수표에 열렸어요'), 'info');
          } else {
            D.reconcileClassDate(cid, date);
            refreshStudentTable();
          }
        }
      }
      touch();
      if (t.classList && t.classList.contains('hw-textarea')) autoGrowHw(t);
      return;
    }

    if (field === 'record.word' || field === 'record.reading' || field === 'record.grammar') {
      const kind = field.split('.')[1];
      const sid = t.dataset.sid; const cid = CC.ui.inputClassId, date = CC.ui.inputDate;
      if (!sid || !cid) return;
      const rec = D.ensureRecord(cid, sid, date);
      const raw = t.value.trim();
      if (raw === '') rec[kind] = null;
      else { const sc = U.toScore(raw); if (sc !== null) rec[kind] = sc; }
      rec.updatedAt = new Date().toISOString();
      D.reconcileRecord(cid, sid, date);
      touch();
      const has = U.isScore(rec[kind]);
      t.classList.toggle('blank', !has);
      updateScoreTag(t, rec[kind], cid);
      if (raw !== '' && U.toScore(raw) === null) { t.classList.add('invalid'); } else { t.classList.remove('invalid'); }
      const sum = document.getElementById('inputSummary'); if (sum) sum.innerHTML = inputSummaryHtml(cid, date);
      return;
    }

    if (field === 'record.comment') {
      const cid = t.dataset.cid || CC.ui.inputClassId, sid = t.dataset.sid, date = t.dataset.date || CC.ui.inputDate;
      if (!cid || !sid) return;
      const rec = D.ensureRecord(cid, sid, date);
      rec.comment = t.value; rec.updatedAt = new Date().toISOString();
      touch(); return;
    }

    if (field.indexOf('makeup.') === 0) {
      const mk = st.makeups.find(function (m) { return m.id === t.dataset.mid; }); if (!mk) return;
      mk[field.split('.')[1]] = t.value;
      touch(); return;
    }

    if (field.indexOf('settings.') === 0) {
      U.setPath(st, field, t.value);
      touch(); return;
    }

    if (field === 'report-text') {
      const rkey = t.dataset.rkey; if (!rkey) return;
      st.reports[rkey] = Object.assign({}, st.reports[rkey] || {}, { customText: t.value });
      touch(); autoGrow(t);
      return;
    }
  }

  function onChange(e) {
    const t = e.target; if (!t || !t.dataset) return;
    const ch = t.dataset.change;
    const st = D.state;

    if (ch) {
      switch (ch) {
        case 'inputDate': CC.ui.inputDate = t.value || U.todayStr(); ensureUiDefaults(false); render(); return;
        case 'reportDate': CC.ui.reportDate = t.value || U.todayStr(); render(); return;
        case 'monthReport': CC.ui.monthReport = t.value || U.todayMonth(); render(); return;
        case 'reportUnsentOnly': CC.ui.reportUnsentOnly = t.checked; render(); return;
        case 'report-sent': {
          const rk = t.dataset.key; if (!rk) return;
          const rep = Object.assign({}, st.reports[rk] || {});
          rep.sent = t.checked; rep.sentAt = t.checked ? new Date().toISOString() : null;
          st.reports[rk] = rep; touch(); render();
          toast(t.checked ? '발송 완료로 표시했어요.' : '발송 완료를 해제했어요.', t.checked ? 'ok' : 'info');
          return;
        }
        case 'makeup.method': {
          const mk = st.makeups.find(function (m) { return m.id === t.dataset.mid; }); if (!mk) return;
          mk.method = t.value; touch(); return;
        }
        case 'monthStudent': CC.ui.monthStudentId = t.value; render(); return;
        case 'autoLock': st.settings.autoLockMin = Number(t.value) || 0; touch(); toast(Number(t.value) ? '자동 로그아웃: ' + t.value + '분' : '자동 로그아웃을 껐어요.', 'info'); return;
        case 'lesson.hwTestDay': {
          const l = D.ensureLesson(t.dataset.cid, t.dataset.date);
          l.hwTestDay = t.value; l.updatedAt = new Date().toISOString();
          touch(); return;
        }
        case 'kakao-field': {
          const cfg = st.settings.kakao || (st.settings.kakao = D.defaultKakao());
          const k = t.dataset.k;
          cfg[k] = (t.type === 'checkbox') ? t.checked : t.value;
          touch(); render(); return;
        }
        case 'import-json': if (t.files && t.files[0]) importV1File(t.files[0]); return;
      }
    }
    const field = t.dataset.field;
    // 테스트 칸(단어·리딩·문법 이름)을 완전히 비운 채로 나가면 그 테스트의 점수·재시를 기록에서 뺀다
    if (field === 'lesson.wordName' || field === 'lesson.readingName' || field === 'lesson.grammarName') {
      const cid = t.dataset.cid, date = t.dataset.date;
      const kind = field.split('.')[1].slice(0, -4);
      const l = D.ensureLesson(cid, date);
      l[field.split('.')[1]] = t.value;
      l.updatedAt = new Date().toISOString();
      if (!String(t.value || '').trim()) {
        let cleared = 0;
        D.classStudents(cid).forEach(function (s) {
          const r = D.getRecord(cid, s.id, date);
          if (r && U.isScore(r[kind])) { r[kind] = null; r.updatedAt = new Date().toISOString(); cleared++; }
        });
        if (cleared) toast('빈 칸으로 둔 ' + D.kindNameKo(kind) + ' 테스트는 기록에서 뺐어요.', 'info');
        D.reconcileClassDate(cid, date);
        touch();
        if (cleared) refreshStudentTable();
        return;
      }
      // 이름을 고친 경우에는 표 모양이 달라지지 않으므로 표를 다시 그리지 않는다 (클릭이 씹히지 않게)
      D.reconcileClassDate(cid, date);
      touch();
      return;
    }
    if (field && t.tagName === 'SELECT') {
      if (field.indexOf('settings.') === 0) { U.setPath(st, field, t.value); touch(); }
      return;
    }
    if (field === 'settings.kakao.enabled' || field === 'settings.kakao.live') {
      U.setPath(st, field, t.checked); touch(); render(); return;
    }
    if (field && field.indexOf('settings.') === 0 && t.type === 'checkbox') {
      U.setPath(st, field, t.checked); touch(); return;
    }
  }

  function onKeydown(e) {
    const t = e.target; if (!t || !t.dataset) return;
    if (e.key !== 'Enter') return;

    if (t.classList.contains('score-inp') && t.dataset.field && t.dataset.field.indexOf('record.') === 0) {
      e.preventDefault();
      const inputs = $$('.score-inp[data-field="' + t.dataset.field + '"]');
      const i = inputs.indexOf(t);
      if (i >= 0 && i + 1 < inputs.length) { const nx = inputs[i + 1]; nx.focus(); nx.select(); }
      else { t.blur(); toast('마지막 학생까지 점수를 입력했어요. 👏', 'info'); }
      return;
    }
    if (t.classList.contains('rt-inp')) {
      e.preventDefault();
      const btn = document.querySelector('[data-act="retest-record"][data-rid="' + t.dataset.rtInput + '"]');
      if (btn) btn.click();
      return;
    }
    if (t.id === 'newStuName' || t.id === 'newStuPhone') {
      e.preventDefault();
      const btn = document.querySelector('[data-act="student-add"]'); if (btn) btn.click();
      return;
    }
    if (t.id === 'bulkNames' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      const btn = document.querySelector('[data-act="bulk-add"]'); if (btn) btn.click();
      return;
    }
  }

  function isRecordScoreField(field) {
    return field === 'record.word' || field === 'record.reading' || field === 'record.grammar';
  }

  // 점수 칸(단어·리딩·문법)을 클릭/포커스하면: 자동 기본값 100은 즉시 빈칸으로 비우고,
  // 그 밖의 점수(예: 75)는 실수로 지우지 않도록 전체 선택만 해 둔다.
  function onFocusIn(e) {
    const t = e.target; if (!t || !t.dataset) return;
    if (!isRecordScoreField(t.dataset.field)) return;
    if (t.value.trim() === '100') {
      t.value = '';
      t.classList.add('blank');
      t.classList.remove('invalid');
      const cell = t.closest('.score-cell');
      const tag = cell && cell.querySelector('.score-tag');
      if (tag) { tag.textContent = ''; tag.className = 'score-tag'; }
    } else if (t.value !== '') {
      setTimeout(function () { if (document.activeElement === t) { try { t.select(); } catch (_) {} } }, 0);
    }
  }

  function onFocusOut(e) {
    const t = e.target; if (!t || !t.dataset) return;

    if (isRecordScoreField(t.dataset.field)) {
      const kind = t.dataset.field.split('.')[1];
      const sid = t.dataset.sid; const cid = CC.ui.inputClassId, date = CC.ui.inputDate;
      if (!sid || !cid) return;
      const raw = t.value.trim();
      if (raw === '') {
        const filled = D.autoFillOne(cid, sid, date, kind);
        const r2 = D.getRecord(cid, sid, date);
        if (filled) { touch(); updateScoreTag(t, r2[kind], cid); toast('빈칸이라 100점으로 채웠어요.', 'info'); }
        else updateScoreTag(t, r2 ? r2[kind] : null, cid);
      } else {
        const sc = U.toScore(raw);
        const rec = D.getRecord(cid, sid, date);
        if (sc === null) {
          if (rec && U.isScore(rec[kind])) updateScoreTag(t, rec[kind], cid);
          else { t.value = ''; updateScoreTag(t, null, cid); }
          t.classList.remove('invalid');
          if (raw !== '') toast('0~100 사이의 숫자만 넣어 주세요.', 'warn');
        } else {
          t.classList.remove('invalid');
          if (rec) { rec[kind] = sc; rec.updatedAt = new Date().toISOString(); touch(); }
          updateScoreTag(t, sc, cid);
        }
      }
      const sum = document.getElementById('inputSummary'); if (sum) sum.innerHTML = inputSummaryHtml(cid, date);
    }

    if (S.pendingRemote) setTimeout(function () { if (!isEditing()) S.applyPendingRemote(); }, 80);
  }

  // ---------- 설정 동작 ----------
  async function resetPasswordEmail() {
    const msgEl = document.getElementById('pwResetMsg');
    const show = function (txt, ok) { if (msgEl) { msgEl.textContent = txt; msgEl.className = 'pin-msg ' + (ok ? 'ok' : 'err'); } };
    const email = ((CC.session && CC.session.profile && CC.session.profile.email) || (CC.session && CC.session.user && CC.session.user.email) || '').trim();
    if (!email) return show('계정 이메일을 찾지 못했어요.', false);
    show('보내는 중…', false);
    try {
      await S.resetPassword(email);
      show('비밀번호 재설정 메일을 보냈어요. 메일함을 확인해 주세요.', true);
      toast('비밀번호 재설정 메일을 보냈어요.', 'ok');
    } catch (e) { show('보내지 못했어요: ' + (e.message || e), false); }
  }

  async function syncNow() {
    if (!CC.session) return;
    if (S.pendingRemote) await S.applyPendingRemote();
    const ok = await S.pollOnce(true);
    if (ok) toast('동기화 확인 완료 · 최신 내용을 불러왔어요.', 'ok');
    else if (S.status === 'syncing') toast('저장 중이에요…', 'info');
    else toast('동기화하지 못했어요: ' + (S.lastError || '네트워크 오류'), 'warn');
  }

  async function syncTest() {
    const el = document.getElementById('cloudTestMsg');
    if (el) { el.textContent = '연결 확인 중…'; el.className = 'pin-msg'; }
    try {
      await S.ping();
      if (el) { el.textContent = '연결 성공! Supabase 응답 정상'; el.className = 'pin-msg ok'; }
      toast('Supabase 연결 성공!', 'ok');
    } catch (e) {
      if (el) { el.textContent = '연결 실패: ' + (e.message || e); el.className = 'pin-msg err'; }
      toast('연결하지 못했어요: ' + (e.message || e), 'warn');
    }
  }

  function exportJson() {
    const blob = new Blob([JSON.stringify(D.state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'class-care-backup-' + U.todayStr().replace(/-/g, '') + '.json';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 600);
    toast('백업 파일을 내려받았어요. (학생 정보가 들어 있으니 안전하게 보관하세요)', 'info');
  }

  // 원장 전용: v1.0.10 JSON 백업을 Supabase 표에 중복 없이 합친다
  async function importV1File(file) {
    try {
      if (!CC.session || CC.session.role !== 'admin') { toast('기존 v1 데이터 가져오기는 중등 담당선생님만 할 수 있어요.', 'warn'); return; }
      const text = await file.text();
      const obj = JSON.parse(text);
      if (!obj || !Array.isArray(obj.classes) || !Array.isArray(obj.students)) throw new Error('v1 백업 형식이 맞지 않아요');
      const ok = await uiConfirm({ title: '기존 v1 데이터 가져오기', html: 'v1.0.10 백업을 지금 학원 데이터에 <b>중복 없이 합칠게요.</b><br>(반 ' + obj.classes.length + '개 · 학생 ' + obj.students.length + '명 · 같은 반 이름·학생 이름·날짜는 기존 행에 빈 칸만 채워요)', okText: '가져오기' });
      if (!ok) return;
      toast('가져오는 중…', 'info');
      const sum = await S.importV1(obj);
      ensureUiDefaults(true); render();
      toast('가져오기 완료 · 반 ' + sum.classes + ' · 학생 ' + sum.students + ' · 수업 ' + sum.lessons + ' · 기록 ' + sum.records + ' · 재시 ' + sum.retests + ' · 보강 ' + sum.makeups + '건', 'ok');
      if (S.profile && S.profile.role === 'admin') S.refreshAdminData();
    } catch (e) {
      toast('가져오지 못했어요: ' + (e.message || e), 'warn');
    }
    const f = document.getElementById('importFile'); if (f) f.value = '';
  }

  async function resetAll() {
    if (!CC.session || CC.session.role !== 'admin') { toast('중등 담당선생님만 초기화할 수 있어요.', 'warn'); return; }
    const ok = await uiConfirm({ title: '모든 데이터 초기화', html: '학원의 모든 반·학생·기록·재시·보강·리포트를 <b>Supabase 에서 삭제하고 빈 상태로</b> 되돌릴까요?<br>되돌릴 수 없어요. 먼저 [JSON 백업]을 받아 두시길 권해요.', okText: '모두 삭제', danger: true });
    if (!ok) return;
    try {
      await S.resetAcademyData();
      ensureUiDefaults(true); render();
      toast('모든 데이터를 초기화했어요.', 'info');
    } catch (e) { toast('초기화하지 못했어요: ' + (e.message || e), 'warn'); }
  }

  // ---------- 선생님 관리 모달 (원장 전용) ----------
  function openInviteModal() {
    const classes = D.state.classes;
    const clsHtml = classes.length
      ? classes.map(function (c) {
          return '<label class="check-row"><input type="checkbox" class="inv-cls" value="' + U.esc(c.id) + '"><span>' + U.esc(c.name) + ' <em>' + U.esc(U.daysLabel(c.days)) + ' · ' + U.esc(c.time || '시간 미정') + '</em></span></label>';
        }).join('')
      : '<div class="muted small">아직 반이 없어요. 반을 먼저 만들면 초대할 때 배정할 수 있어요.</div>';
    openModal({
      title: '＋ 선생님 초대 코드 만들기',
      wide: true,
      html: '<p>일회용 초대 코드를 만들어 선생님께 보내세요. 선생님은 그 코드로 직접 가입하고, <b>배정된 반만</b> 보며 함께 입력해요.</p>'
        + '<div class="set-grid">'
        + '<label class="field"><span>권한</span><select id="invRole" class="mini-select"><option value="teacher">선생님 (배정된 반만)</option><option value="admin">중등 담당선생님 (학원 전체)</option></select></label>'
        + '<label class="field"><span>유효 기간</span><select id="invDays" class="mini-select"><option value="1">1일</option><option value="7" selected>7일</option><option value="30">30일</option><option value="0">무기한 (직접 지울 때까지)</option></select></label>'
        + '</div>'
        + '<div class="field"><span>함께 배정할 반 <em>(선생님 권한일 때만 적용 · 나중에 바꿀 수 있어요)</em></span><div class="check-list" id="invClasses">' + clsHtml + '</div></div>'
        + '<div id="invMsg" class="pin-msg"></div>',
      actions: [
        { label: '취소', kind: 'ghost' },
        { label: '초대 코드 만들기', kind: 'primary', before: async function () {
            const role = (document.getElementById('invRole') || {}).value || 'teacher';
            const days = Number((document.getElementById('invDays') || {}).value || 7);
            const ids = Array.prototype.slice.call(document.querySelectorAll('#invClasses .inv-cls')).filter(function (x) { return x.checked; }).map(function (x) { return x.value; });
            if (role === 'teacher' && !ids.length) {
              const m = document.getElementById('invMsg'); if (m) { m.textContent = '선생님에게 배정할 반을 하나 이상 골라 주세요. (반 없이 만들면 아무것도 안 보여요)'; m.className = 'pin-msg err'; }
              return false;
            }
            try {
              const inv = await S.createInvite({ role: role, classIds: ids, days: days });
              setTimeout(function () { showInviteCreated(inv); }, 60);
              return true;
            } catch (e) {
              const m = document.getElementById('invMsg'); if (m) { m.textContent = '만들지 못했어요: ' + (e.message || e); m.className = 'pin-msg err'; }
              return false;
            }
          } }
      ]
    });
  }

  function showInviteCreated(inv) {
    const link = S.appBaseUrl() + '?invite=' + encodeURIComponent(inv.code);
    const cnames = (inv.class_ids || []).map(classNameById).filter(Boolean);
    openModal({
      title: '🎉 초대 코드가 만들어졌어요',
      html: '<div class="invite-box"><div class="invite-code-big">' + U.esc(inv.code) + '</div>'
        + '<div class="muted small">' + (inv.role === 'admin' ? '중등 담당선생님 권한 · 학원 전체 열람' : '선생님 권한 · 배정 반: ' + U.esc(cnames.join(', ') || '없음')) + ' · ' + (inv.expires_at ? U.fmtDateKo(String(inv.expires_at).slice(0, 10), true) + '까지' : '직접 지울 때까지') + '</div></div>'
        + '<p>선생님께 아래 <b>초대 링크</b>를 보내면 가입 화면에 코드가 자동으로 채워져요.</p>'
        + '<textarea class="bulk-ta" rows="3" readonly style="font-size:12px;word-break:break-all">' + U.esc(link) + '</textarea>'
        + '<p class="muted small">링크를 받은 사람은 누구나 이 학원에 합류할 수 있어요. 학부모·외부에 공유하지 말고 선생님께만 보내 주세요. 한 번 사용하면 코드는 끝나요.</p>',
      actions: [
        { label: '닫기', kind: 'ghost' },
        { label: '📋 코드+링크 복사', kind: 'primary', onClick: async function () {
            const txt = '수업관리 선생님 초대\n· 초대 코드: ' + inv.code + '\n· 가입 링크: ' + link + '\n(링크를 열고 이메일로 가입하면 자동으로 합류돼요)';
            const ok = await copyText(txt);
            toast(ok ? '초대 코드와 링크를 복사했어요.' : '복사하지 못했어요.', ok ? 'ok' : 'warn');
          } }
      ]
    });
  }

  async function copyInviteCode(code, link) {
    const txt = '수업관리 선생님 초대\n· 초대 코드: ' + code + '\n· 가입 링크: ' + link;
    const ok = await copyText(txt);
    toast(ok ? '초대 코드와 링크를 복사했어요.' : '복사하지 못했어요.', ok ? 'ok' : 'warn');
  }

  async function deleteInviteFlow(code) {
    const ok = await uiConfirm({ title: '초대 코드 삭제', html: '초대 코드 <b>' + U.esc(code) + '</b>를 삭제할까요? 이 링크로는 더 이상 가입할 수 없어요.', okText: '삭제', danger: true });
    if (!ok) return;
    try { await S.deleteInvite(code); render(); toast('초대 코드를 삭제했어요.', 'info'); }
    catch (e) { toast('삭제하지 못했어요: ' + (e.message || e), 'warn'); }
  }

  function openAssignModal(teacherId) {
    const t = (S.admin.teachers || []).find(function (x) { return x.id === teacherId; });
    if (!t) return;
    const cur = (S.admin.assignments || []).filter(function (a) { return a.teacher_id === teacherId; }).map(function (a) { return a.class_id; });
    const classes = D.state.classes;
    const html = '<p><b>' + U.esc(t.display_name || '(이름 없음)') + '</b> 선생님에게 보여 줄 반을 고르세요. 고른 반의 학생·수업·기록만 이 선생님에게 보이고 수정할 수 있어요.</p>'
      + (classes.length
        ? '<div class="check-list">' + classes.map(function (c) {
            return '<label class="check-row"><input type="checkbox" class="asg-cls" value="' + U.esc(c.id) + '"' + (cur.indexOf(c.id) >= 0 ? ' checked' : '') + '><span>' + U.esc(c.name) + ' <em>' + U.esc(U.daysLabel(c.days)) + ' · ' + U.esc(c.time || '시간 미정') + ' · 학생 ' + D.classStudents(c.id).length + '명</em></span></label>';
          }).join('') + '</div>'
        : '<div class="muted small">아직 반이 없어요.</div>')
      + '<div id="asgMsg" class="pin-msg"></div>';
    openModal({
      title: '반 배정 · ' + (t.display_name || '선생님'),
      wide: true,
      html: html,
      actions: [
        { label: '취소', kind: 'ghost' },
        { label: '저장', kind: 'primary', before: async function () {
            const ids = Array.prototype.slice.call(document.querySelectorAll('.asg-cls')).filter(function (x) { return x.checked; }).map(function (x) { return x.value; });
            try {
              const r = await S.assignTeacherClasses(teacherId, ids);
              toast('반 배정을 저장했어요.' + (r.added || r.removed ? ' (추가 ' + r.added + ' · 해제 ' + r.removed + ')' : ''), 'ok');
              render();
              return true;
            } catch (e) {
              const m = document.getElementById('asgMsg'); if (m) { m.textContent = '저장하지 못했어요: ' + (e.message || e); m.className = 'pin-msg err'; }
              return false;
            }
          } }
      ]
    });
  }

  async function toggleTeacherActive(teacherId, active) {
    try { await S.setTeacherActive(teacherId, active); render(); toast(active ? '계정을 다시 활성화했어요.' : '계정을 비활성화했어요. 다음 로그인부터 막혀요.', 'info'); }
    catch (e) { toast('변경하지 못했어요: ' + (e.message || e), 'warn'); }
  }

  // ============================================================
  // 학부모 전용 리포트 (?report=...) — PIN·다른 학생 정보 없음
  // ============================================================
  const DEMO_PAYLOAD = {
    "v": 1,
    "k": "m",
    "ac": "프라우드 2관학원 (예시)",
    "tn": "박건민",
    "cn": "중2 영어 월수금반",
    "n": "김민준",
    "m": "2026-12",
    "text": "안녕하세요, 김민준 학부모님! 🌿\n프라우드 2관학원 (예시) 중2 영어 월수금반 · 2026년 12월 한 달 동안의 수업 이야기를 정리해 전해드립니다.\n\n📊 2026년 12월 한 달 요약\n· 출석 : 출석 7회 · 지각 1회 · 결석 0회 (출석률 88%)\n· 숙제 : 완료 6회 · 미완 1회 · 미제출 1회 (수행률 81%)\n\n📝 단어 테스트\n· 평균 86점 (응시 8회 · 최고 100점 · 최저 65점 · 통과 기준 80점)\n· 12/2 (수) 92점 → 12/4 (금) 85점 → 12/7 (월) 100점 → 12/9 (수) 65점 → 12/11 (금) 90점 → 12/14 (월) 95점 → 12/16 (수) 72점 → 12/18 (금) 88점\n\n📖 리딩 테스트\n· 평균 82점 (응시 6회 · 최고 100점 · 최저 60점 · 통과 기준 80점)\n· 12/2 (수) 80점 → 12/4 (금) 90점 → 12/9 (수) 60점 → 12/11 (금) 85점 → 12/14 (월) 100점 → 12/18 (금) 75점\n\n✏️ 문법 테스트\n· 평균 87점 (응시 6회 · 최고 100점 · 최저 70점 · 통과 기준 80점)\n· 12/7 (월) 90점 → 12/9 (수) 85점 → 12/11 (금) 100점 → 12/14 (월) 80점 → 12/16 (수) 95점 → 12/18 (금) 70점\n\n✨ 재시와 보강\n· 단어 재시 : 12/9 (수) 시험 — 1차 88점, 1차 만에 통과! 👏\n· 리딩 재시 : 12/9 (수) 시험 — 1차 65점 → 2차 88점, 2차 만에 통과! 👏\n· 진행 중인 재시 : 3건 — 다음 달에도 끝까지 함께 챙기겠습니다.\n\n📚 이번 달 수업 진도\n· 12/2 (수) Unit 5 시작 · 요약문 쓰기\n· 12/4 (금) 리딩 S 45-48 해석\n· 12/7 (월) 문법 관계대명사 정리\n· 12/9 (수) 단어 Day 13 재시 · 관계대명사 문제\n· 12/11 (금) S 49-52 독해\n· 12/14 (월) 문법 p.56-57\n· 12/16 (수) Day 16 · p.60-61\n· 12/18 (금) S 61-64 빈칸 채우기\n\n재시도 포기하지 않고 끝까지 마무리해 준 모습이 정말 대견합니다. 아직 마무리 중인 재시는 다음 달에도 선생님이 함께 챙기겠습니다. 따뜻한 관심과 응원 보내주셔서 늘 감사드립니다. 궁금하신 점은 언제든 편하게 연락 주세요. 😊\n\n프라우드 2관학원 (예시) · 박건민 선생님 드림",
    "s": {"at":[7,1,0,88],"hw":[6,1,1,81],"w":[8,86,100,65],"r":[6,82,100,60],"gd":[6,87,100,70],"g":[null,null,null,null],"ga":null,"pr":2,"or":3,"md":0,"mp":0},
    "d": {"pass":80,"at":{"p":7,"l":1,"a":0,"r":88},"hw":{"d":6,"p":1,"m":1,"r":81},"word":{"c":8,"avg":86,"max":100,"min":65,"items":[{"d":"2026-12-02","s":92,"ok":true,"n":"Day 10","rt":""},{"d":"2026-12-04","s":85,"ok":true,"n":"Day 11","rt":""},{"d":"2026-12-07","s":100,"ok":true,"n":"Day 12","rt":""},{"d":"2026-12-09","s":65,"ok":false,"n":"Day 13","rt":"88 통과"},{"d":"2026-12-11","s":90,"ok":true,"n":"Day 14","rt":""},{"d":"2026-12-14","s":95,"ok":true,"n":"Day 15","rt":""},{"d":"2026-12-16","s":72,"ok":false,"n":"Day 16","rt":"70 (진행중)"},{"d":"2026-12-18","s":88,"ok":true,"n":"Day 17","rt":""}]},"reading":{"c":6,"avg":82,"max":100,"min":60,"items":[{"d":"2026-12-02","s":80,"ok":true,"n":"S 41-44","rt":""},{"d":"2026-12-04","s":90,"ok":true,"n":"S 45-48","rt":""},{"d":"2026-12-09","s":60,"ok":false,"n":"S 49-52","rt":"65→88 통과"},{"d":"2026-12-11","s":85,"ok":true,"n":"S 53-56","rt":""},{"d":"2026-12-14","s":100,"ok":true,"n":"S 57-60","rt":""},{"d":"2026-12-18","s":75,"ok":false,"n":"S 61-64","rt":"(진행중)"}]},"grammarDaily":{"c":6,"avg":87,"max":100,"min":70,"items":[{"d":"2026-12-07","s":90,"ok":true,"n":"p.52-53","rt":""},{"d":"2026-12-09","s":85,"ok":true,"n":"p.54-55","rt":""},{"d":"2026-12-11","s":100,"ok":true,"n":"p.56-57","rt":""},{"d":"2026-12-14","s":80,"ok":true,"n":"p.58-59","rt":""},{"d":"2026-12-16","s":95,"ok":true,"n":"p.60-61","rt":""},{"d":"2026-12-18","s":70,"ok":false,"n":"p.62-63","rt":"(진행중)"}]},"grammar":[null,null,null,null],"gAvg":null,"passedRt":[{"k":"단어","d":"2026-12-09","t":"1차 88점","r":1},{"k":"리딩","d":"2026-12-09","t":"1차 65점 → 2차 88점","r":2}],"openRt":[{"k":"단어","d":"2026-12-16","t":"1차 70점"},{"k":"리딩","d":"2026-12-18","t":"재시 전"},{"k":"문법","d":"2026-12-18","t":"재시 전"}],"mkDone":[],"mkPending":[],"lessons":[{"d":"2026-12-02","t":"Unit 5 시작 · 요약문 쓰기"},{"d":"2026-12-04","t":"리딩 S 45-48 해석"},{"d":"2026-12-07","t":"문법 관계대명사 정리"},{"d":"2026-12-09","t":"단어 Day 13 재시 · 관계대명사 문제"},{"d":"2026-12-11","t":"S 49-52 독해"},{"d":"2026-12-14","t":"문법 p.56-57"},{"d":"2026-12-16","t":"Day 16 · p.60-61"},{"d":"2026-12-18","t":"S 61-64 빈칸 채우기"}],"h":{"n":"김민준","cn":"중2 영어 월수금반","m":"2026-12","tn":"박건민","ac":"프라우드 2관학원 (예시)"}},
  };

  // v2.0.3: 짧은 예시 링크 ?demo=1 — 위 고정 샘플만으로 그린다(로그인·Supabase 조회·저장 없음)
  function demoPayload() { return JSON.parse(JSON.stringify(DEMO_PAYLOAD)); }
  function bootDemo() {
    const au = document.getElementById('auth'); if (au) au.hidden = true;
    $('#app').hidden = true;
    renderParent(demoPayload());
  }

  function showParentError(msg) {
    const root = $('#parent'); root.hidden = false;
    root.innerHTML = '<div class="p-wrap"><main class="p-card p-error"><div class="p-emoji">🔗</div><h1>리포트를 열 수 없어요</h1><p>' + U.esc(msg) + '</p></main></div>';
  }

  async function decodeReportParam(token) {
    const i = token.indexOf('.');
    if (i < 0) throw new Error('bad');
    const tag = token.slice(0, i), body = token.slice(i + 1);
    let json;
    if (tag === 'z') json = await C.gunzipFromB64Url(body);
    else if (tag === 'j') json = C.dec.decode(C.fromB64Url(body));
    else throw new Error('bad');
    const obj = JSON.parse(json);
    if (!obj || obj.v !== 1 || !obj.n || !obj.text) throw new Error('bad');
    return obj;
  }

  function parentTiles(s) {
    if (!s) return '';
    const at = s.at || [0, 0, 0, null], hw = s.hw || [0, 0, 0, null], w = s.w || [0, null, null, null], r = s.r || [0, null, null, null];
    const g = s.g || [null, null, null, null];
    function tile(label, num, unit, sub) {
      const none = (num === null || num === undefined);
      return '<div class="ptile"><div class="ptile-label">' + label + '</div><div class="ptile-num">' + (none ? '—' : num) + '<span>' + (none ? '' : unit) + '</span></div><div class="ptile-sub">' + sub + '</div></div>';
    }
    let h = '<div class="ptiles">';
    h += tile('출석률', at[3], '%', '출석 ' + at[0] + ' · 지각 ' + at[1] + ' · 결석 ' + at[2]);
    h += tile('숙제 수행률', hw[3], '%', '완료 ' + hw[0] + ' · 미완 ' + hw[1] + ' · 미제출 ' + hw[2]);
    h += tile('단어 테스트', w[1], '점', w[0] ? '응시 ' + w[0] + '회 · 최고 ' + w[2] + ' · 최저 ' + w[3] : '응시 기록 없음');
    h += tile('리딩 테스트', r[1], '점', r[0] ? '응시 ' + r[0] + '회 · 최고 ' + r[2] + ' · 최저 ' + r[3] : '응시 기록 없음');
    const gd = s.gd;
    const hasLegacyG = g.some(function (v) { return U.isScore(v); });
    if (gd) h += tile('문법 테스트', gd[1], '점', gd[0] ? '응시 ' + gd[0] + '회 · 최고 ' + gd[2] + ' · 최저 ' + gd[3] : '응시 기록 없음');
    if (hasLegacyG) h += tile('문법 시험', s.ga, '점', g.map(function (v, i) { return (i + 1) + '회 ' + (U.isScore(v) ? v : '—'); }).join(' · '));
    if (!gd && !hasLegacyG) h += tile('문법 테스트', null, '점', '응시 기록 없음');
    h += '</div>';
    return h;
  }

  function renderParent(p) {
    document.title = p.n + ' · 수업 리포트';
    const root = $('#parent');
    const isM = p.k === 'm';
    let h = '<div class="p-wrap">';
    h += '<header class="p-top"><div class="p-brand"><div class="brand-mark lg"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.2 4.2L19 6.5"/></svg></div><div><div class="p-brand-name">수업관리</div><div class="p-brand-sub">' + U.esc(p.ac || '학부모 리포트') + '</div></div></div><button type="button" class="btn btn-outline btn-sm" id="btnPrint">🖨 인쇄 · PDF 저장</button></header>';
    h += '<main class="p-card"><div class="p-hero"><span class="p-pill">' + (isM ? '월간 성적 리포트' : '오늘의 수업 안내') + '</span><h1>' + U.esc(p.n) + ' 학부모님께</h1><div class="p-meta">' + U.esc(p.cn || '') + (isM ? ' · ' + U.monthLabel(p.m) : ' · ' + U.fmtDateKo(p.d, true)) + '</div></div>';
    if (isM) {
      if (p.d) {
        // v2.0.1: 성적표 시트가 맨 위, 그 아래 요약 타일과 상세 기록
        h += R.monthlySheetHtml(p.d, { n: p.n, cn: p.cn, m: p.m, tn: p.tn, ac: p.ac });
        h += '<div class="p-sec-title">📊 한 달 기록 자세히</div>';
        h += parentTiles(p.s);
        h += R.monthlyBodyHtml(p.d);
      } else {
        h += parentTiles(p.s);
      }
    }
    h += '<div class="p-text">' + U.esc(p.text) + '</div>';
    h += '<div class="p-foot">' + (p.ac ? U.esc(p.ac) : '수업관리') + (p.tn ? ' · ' + U.esc(p.tn) + ' 선생님' : '') + '<br>이 리포트는 담임 선생님이 보낸 <b>' + U.esc(p.n) + '</b> 학생 개인 안내입니다. 다른 학생의 정보는 포함되지 않아요.</div>';
    h += '</main></div>';
    root.innerHTML = h; root.hidden = false;
    const bp = document.getElementById('btnPrint');
    if (bp) bp.addEventListener('click', function () { window.print(); });
  }

  async function bootParent(token) {
    const au = document.getElementById('auth'); if (au) au.hidden = true;
    $('#app').hidden = true;
    let payload = null;
    try {
      if (/^[jz]\./.test(String(token || ''))) {
        // 예전 인라인 압축 링크 (?report=z… / j…) — 그대로 열기
        payload = await decodeReportParam(token);
      } else {
        // v2.0.0: Supabase report_tokens 토큰 → get_shared_report RPC (로그인 없이 이 리포트 1건만)
        payload = await CC.sb.fetchSharedReport(token);
        if (!payload) throw new Error('notfound');
      }
      renderParent(payload);
    } catch (err) {
      const em = String((err && err.message) || err || '');
      // v2.0.3: 인라인 링크(z.·j.)가 잘리거나 깨졌을 때는 '만료'라고 하지 않고 '읽을 수 없다'고 안내한다
      let msg = '리포트 링크를 읽을 수 없어요. 링크가 잘렸다면 선생님께 다시 받아 주세요.';
      if (/no-decompress/.test(em)) msg = '이 브라우저에서는 리포트를 압축 해제할 수 없어요. 크롬·사파리 최신 버전이나 카카오톡 내 브라우저로 다시 열어 주세요.';
      else if (/notfound/.test(em)) msg = '리포트 링크가 만료됐거나 없는 링크예요. 선생님께 새 링크를 요청해 주세요. (링크는 만든 날부터 180일 동안 열려요)';
      showParentError(msg);
    }
  }

  // ============================================================
  // 부팅 · 이벤트 연결
  // ============================================================
  function bindEvents() {
    const lt = $('#btnLockTop'); if (lt) lt.addEventListener('click', function () { logout(); });
    const sp = $('#syncPill'); if (sp) sp.addEventListener('click', syncNow);
    window.addEventListener('hashchange', function () {
      // v1.0.10: 예전 #grammar 주소로 들어와도 수업 입력으로
      if ((location.hash || '').replace(/^#\/?/, '') === 'grammar' && CC.session && D.state) { CC.ui.view = 'input'; render(); }
    });

    const m = $('#main');
    m.addEventListener('click', onClick);
    m.addEventListener('input', onInput);
    m.addEventListener('change', onChange);
    m.addEventListener('keydown', onKeydown);
    m.addEventListener('focusin', onFocusIn);
    m.addEventListener('focusout', onFocusOut);
    const sb = $('#sidebar');
    if (sb) sb.addEventListener('click', onClick);

    $('#modal').addEventListener('click', function (e) {
      if (e.target && e.target.id === 'modal') {
        if (modalBackResolve) { const r = modalBackResolve; modalBackResolve = null; r(false); }
        closeModal();
      }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !$('#modal').hidden) {
        if (modalBackResolve) { const r = modalBackResolve; modalBackResolve = null; r(false); }
        closeModal();
      }
    });
    ['pointerdown', 'keydown', 'touchstart'].forEach(function (ev) {
      document.addEventListener(ev, function () { lastActivity = Date.now(); }, { passive: true, capture: true });
    });
    setInterval(autoLockCheck, 20000);
    window.addEventListener('online', function () { S.refreshStatus(); });
    window.addEventListener('offline', function () { S.refreshStatus(); });
  }

  async function boot() {
    const qs = new URLSearchParams(location.search);
    const rp = qs.get('report');
    if (rp) { await bootParent(rp); return; }
    // v2.0.3: 짧은 예시 링크 — https://anisolco.github.io/class-care-v2/?demo=1
    const dm = qs.get('demo');
    if (dm === '1' || dm === 'true') { bootDemo(); return; }
    // v1.0.10: 없어진 '문법 시험' 화면으로 들어오는 예전 주소(?view=grammar / #grammar)는 수업 입력으로 보낸다
    const wantView = qs.get('view') || (location.hash || '').replace(/^#\/?/, '');
    if (wantView === 'grammar') CC.bootView = 'input';
    bindEvents();
    // v2.1.0: Supabase 설정 확인 → 로그인/개인용 시작하기/초대 코드로 합류 화면 (supabase-sync.js)
    await CC.sb.bootAuth(qs.get('invite') || '');
  }

  CC.app = {
    render: render, renderSyncPill: renderSyncPill, toast: toast, isEditing: isEditing,
    onRemoteApplied: onRemoteApplied, onSignedIn: onSignedIn, onSignedOut: onSignedOut,
    lock: logout, logout: logout, setView: setView, syncNow: syncNow
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
