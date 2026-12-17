/* 말로그 — 앱 셸
 * 화면 6개: 홈 / 대화 / 정리(요약) / 이번 달 / 주제 상세 / 다시 대화 / 설정
 * AI 두뇌는 ai.js 에 따로 있어서, 나중에 LLM으로 갈아끼울 때 이 파일은 그대로 쓴다.
 * 데이터는 localStorage 한 곳에만 저장된다. 서버 없음.
 */
(function () {
  'use strict';

  // ── 앱 이름은 여기 한 곳 ─────────────────────────────────────────────
  var APP_NAME = '말로그';
  var BUILD = '20261217a';
  var STORE_KEY = 'mindtalk.v1';
  var AI = window.MT_AI;
  var TOPIC_DATA = window.MT_TOPICS;

  var el = document.getElementById('app');
  var toastEl = document.getElementById('toast');

  var state = {
    view: 'home',
    store: null,
    session: null,
    monthCursor: null,     // 'YYYY-MM'
    topicFilter: null,     // { month, topic }
    aiTyping: false,
    listening: false,
    interim: '',
    inputMode: 'voice',
    busy: false
  };

  // ═══════════════════════════════════════════════════════════════════
  //  저장소
  // ═══════════════════════════════════════════════════════════════════
  function emptyStore() {
    return {
      version: 1,
      createdAt: new Date().toISOString(),
      sessions: {},
      recentQuestionIds: [],
      recentTemplateIds: [],
      prefs: { inputMode: 'voice' }
    };
  }

  function loadStore() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return emptyStore();
      var s = JSON.parse(raw);
      if (!s || typeof s !== 'object' || !s.sessions) return emptyStore();
      s.recentQuestionIds = s.recentQuestionIds || [];
      s.recentTemplateIds = s.recentTemplateIds || [];
      s.prefs = s.prefs || { inputMode: 'voice' };
      return s;
    } catch (e) {
      return emptyStore();
    }
  }

  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state.store));
    } catch (e) {
      toast('저장 공간이 부족해 저장하지 못했어요.');
    }
  }

  // ═══════════════════════════════════════════════════════════════════
  //  날짜 유틸
  // ═══════════════════════════════════════════════════════════════════
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function dayKey(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function monthKey(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1);
  }
  function koreanDate(key) {
    var p = key.split('-');
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    var days = ['일', '월', '화', '수', '목', '금', '토'];
    return (+p[1]) + '월 ' + (+p[2]) + '일 ' + days[d.getDay()] + '요일';
  }
  function koreanMonth(key) {
    var p = key.split('-');
    return p[0] + '년 ' + (+p[1]) + '월';
  }
  function shiftMonth(key, delta) {
    var p = key.split('-');
    var d = new Date(+p[0], +p[1] - 1 + delta, 1);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1);
  }
  function uniq(arr) {
    var out = [];
    for (var i = 0; i < arr.length; i++) if (out.indexOf(arr[i]) === -1) out.push(arr[i]);
    return out;
  }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // ═══════════════════════════════════════════════════════════════════
  //  토스트
  // ═══════════════════════════════════════════════════════════════════
  var toastTimer = null;
  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 3200);
  }

  // ═══════════════════════════════════════════════════════════════════
  //  화면 렌더
  // ═══════════════════════════════════════════════════════════════════
  function render() {
    var html = '';
    switch (state.view) {
      case 'home': html = viewHome(); break;
      case 'chat': html = viewChat(); break;
      case 'summary': html = viewSummary(); break;
      case 'month': html = viewMonth(); break;
      case 'topic': html = viewTopic(); break;
      case 'revisit': html = viewRevisit(); break;
      case 'settings': html = viewSettings(); break;
      default: html = viewHome();
    }
    el.innerHTML = html;
    afterRender();
  }

  function afterRender() {
    if (state.view === 'chat') {
      scrollChat();
      var input = document.querySelector('.text-input');
      if (input && state.inputMode === 'text') input.focus();
    }
  }

  function scrollChat() {
    var body = document.querySelector('.chat-body');
    if (body) body.scrollTop = body.scrollHeight;
  }

  // ── 홈 ────────────────────────────────────────────────────────────
  function viewHome() {
    var today = dayKey();
    var s = state.store.sessions[today];
    var hasTurns = !!(s && s.turns && s.turns.length);
    var done = !!(s && s.done);
    var month = monthStats(monthKey());

    var heroTitle, heroSub, primary;
    if (!hasTurns) {
      heroTitle = '오늘 대화 시작하기';
      heroSub = 'AI가 먼저 물어봐요 · 5~7턴 · 3분이면 끝';
      primary = '<button class="btn primary big" data-action="start">시작하기</button>';
    } else if (done) {
      heroTitle = '오늘 대화 마쳤어요';
      heroSub = (s.answered || 0) + '턴 · 주제 카드 ' + (s.cards ? s.cards.length : 0) + '개';
      primary = '<button class="btn primary big" data-action="goto-summary">오늘 정리 보기</button>'
        + '<button class="btn ghost" data-action="extend">조금 더 대화하기</button>';
    } else {
      heroTitle = '오늘 대화 이어 하기';
      heroSub = (s.answered || 0) + '/' + (s.total || 6) + '턴까지 했어요';
      primary = '<button class="btn primary big" data-action="start">이어 하기</button>'
        + '<button class="btn ghost" data-action="restart">새로 시작</button>';
    }

    var progress = '';
    if (hasTurns && !done && s.total) {
      var pct = Math.round(((s.answered || 0) / s.total) * 100);
      progress = '<div class="bar"><span style="width:' + Math.min(100, pct) + '%"></span></div>';
    }

    return '' +
      '<section class="screen home">' +
        '<header class="top">' +
          '<div>' +
            '<p class="eyebrow">' + koreanDate(today) + '</p>' +
            '<h1 class="app-title">' + APP_NAME + '</h1>' +
          '</div>' +
          '<button class="icon-btn" data-action="goto-settings" aria-label="설정">⚙</button>' +
        '</header>' +
        '<p class="tagline">AI랑 얘기하다 보면, 생각이 쌓여요</p>' +

        '<div class="hero">' +
          '<p class="hero-label">' + esc(heroTitle) + '</p>' +
          '<p class="hero-sub">' + esc(heroSub) + '</p>' +
          progress +
          '<div class="hero-actions">' + primary + '</div>' +
        '</div>' +

        '<div class="stat-row">' +
          '<div class="stat"><b>' + month.days + '</b><span>이번 달 대화</span></div>' +
          '<div class="stat"><b>' + month.cards + '</b><span>이번 달 카드</span></div>' +
          '<div class="stat"><b>' + month.topics + '</b><span>주제</span></div>' +
        '</div>' +

        '<div class="menu">' +
          '<button class="menu-item" data-action="goto-month">' +
            '<span class="menu-ico">▦</span>' +
            '<span><b>이번 달 주제</b><i>쌓인 대화를 주제별로</i></span>' +
            '<span class="chev">›</span>' +
          '</button>' +
          '<button class="menu-item" data-action="goto-revisit">' +
            '<span class="menu-ico">↺</span>' +
            '<span><b>지난 주제로 다시 대화</b><i>저번 카드에서 이어 말하기</i></span>' +
            '<span class="chev">›</span>' +
          '</button>' +
        '</div>' +

        '<p class="footnote">대화는 이 브라우저에만 저장돼요.<br>설정에서 JSON으로 백업할 수 있어요.</p>' +
      '</section>';
  }

  function monthStats(month) {
    var days = 0, cards = 0, topics = {};
    for (var key in state.store.sessions) {
      if (key.indexOf(month) !== 0) continue;
      var s = state.store.sessions[key];
      if (s.turns && s.turns.length) days++;
      (s.cards || []).forEach(function (c) {
        cards++;
        topics[c.topic || c.topicLabel] = 1;
      });
    }
    return { days: days, cards: cards, topics: Object.keys(topics).length };
  }

  // ── 대화 ──────────────────────────────────────────────────────────
  function viewChat() {
    var s = state.session;
    var isRevisit = s.mode === 'revisit' && typeof s.revisitStart === 'number';
    var turns = isRevisit ? (s.turns || []).slice(s.revisitStart) : (s.turns || []);
    var msgs = '';

    if (isRevisit && s.contextCard) {
      msgs += '<div class="context-card">' +
        '<span class="context-label">다시 꺼낸 카드 · ' + esc(s.contextCard.topicLabel || '이야기') + '</span>' +
        '<p class="context-quote">“' + esc(s.contextCard.quote || '') + '”</p>' +
      '</div>';
    }
    turns.forEach(function (t) {
      if (t.role === 'ai') {
        var meta = t.kind === 'greeting' ? '' : '<span class="msg-meta">' + APP_NAME +
          (t.category ? ' · ' + esc(t.category) : '') + '</span>';
        msgs += '<div class="msg ai">' +
          '<div class="avatar">말</div>' +
          '<div class="bubble-wrap">' + meta +
          '<div class="bubble">' + esc(t.text) + '</div></div></div>';
      } else {
        msgs += '<div class="msg user"><div class="bubble">' + esc(t.text) + '</div></div>';
      }
    });

    if (state.aiTyping) {
      msgs += '<div class="msg ai"><div class="avatar">말</div><div class="bubble typing"><i></i><i></i><i></i></div></div>';
    }

    if (state.listening || state.interim) {
      var ghost = state.interim ? esc(state.interim) : '<span class="dim">듣고 있어요…</span>';
      msgs += '<div class="msg user interim"><div class="bubble">' + ghost + '<span class="caret"></span></div></div>';
    }

    var total = s.total || 6;
    var answered = Math.min(s.answered || 0, total);
    if (isRevisit) {
      total = 3;
      answered = Math.min(3, Math.max(0, (s.answered || 0) - (s.revisitBase || 0)));
    }

    var composer = state.inputMode === 'voice' ? composerVoice() : composerText();

    return '' +
      '<section class="screen chat">' +
        '<header class="chat-head">' +
          '<button class="icon-btn" data-action="goto-home" aria-label="홈">‹</button>' +
          '<div class="chat-title">' +
            '<p class="eyebrow">' + koreanDate(s.date) + '</p>' +
            '<h2>' + (s.mode === 'revisit' ? '다시 대화' : '오늘의 대화') + '</h2>' +
          '</div>' +
          '<div class="progress-pill"><b>' + answered + '</b>/' + total + '</div>' +
          '<button class="stop-btn" data-action="stop">중단</button>' +
        '</header>' +
        '<div class="chat-body">' + msgs + '</div>' +
        composer +
      '</section>';
  }

  function composerVoice() {
    return '' +
      '<div class="composer">' +
        '<div class="voice-row">' +
          '<button class="mic-btn' + (state.listening ? ' on' : '') + '" data-action="mic" aria-label="말하기">' +
            '<span class="mic-core">' + (state.listening ? '■' : '●') + '</span>' +
          '</button>' +
        '</div>' +
        '<p class="hint">' + (state.listening
          ? '말이 끝나고 2.5초 뒤에 자동으로 넘어가요'
          : '마이크를 눌러 답해 주세요') + '</p>' +
        '<button class="mode-toggle" data-action="mode-text">키보드로 입력하기</button>' +
      '</div>';
  }

  function composerText() {
    return '' +
      '<div class="composer text">' +
        '<div class="text-row">' +
          '<input class="text-input" type="text" placeholder="답을 적어 주세요" autocomplete="off">' +
          '<button class="send-btn" data-action="send-text">보내기</button>' +
        '</div>' +
        '<button class="mode-toggle" data-action="mode-voice">마이크로 말하기</button>' +
      '</div>';
  }

  // ── 정리(요약) ────────────────────────────────────────────────────
  function viewSummary() {
    var s = state.session;
    var cards = s.cards || [];
    var list = cards.map(cardHTML).join('');

    return '' +
      '<section class="screen summary">' +
        '<header class="top simple">' +
          '<div>' +
            '<p class="eyebrow">' + koreanDate(s.date) + '</p>' +
            '<h2>오늘 대화 정리</h2>' +
          '</div>' +
        '</header>' +
        '<p class="lead">' + esc(s.headline || '') + '</p>' +
        '<div class="card-list">' + list + '</div>' +
        '<div class="actions">' +
          '<button class="btn primary" data-action="goto-month">이번 달 주제 보기</button>' +
          '<button class="btn ghost" data-action="goto-home">홈으로</button>' +
        '</div>' +
      '</section>';
  }

  function cardHTML(c, idx) {
    var chips = (c.keywords || []).map(function (k) { return '<span class="chip">' + esc(k) + '</span>'; }).join('');
    return '' +
      '<article class="card" ' + (idx != null ? 'data-action="open-card" data-card-id="' + esc(c.id) + '"' : '') + '>' +
        '<div class="card-top"><span class="card-topic">' + esc(c.topicLabel || '이야기') + '</span>' +
          '<span class="card-date">' + (c.date ? koreanDate(c.date) : '') + '</span></div>' +
        (chips ? '<div class="chips">' + chips + '</div>' : '') +
        '<p class="quote">“' + esc(c.quote || '') + '”</p>' +
      '</article>';
  }

  // ── 이번 달 ───────────────────────────────────────────────────────
  function viewMonth() {
    var cursor = state.monthCursor || monthKey();
    var agg = aggregateMonth(cursor);
    var max = 1;
    agg.rows.forEach(function (r) { if (r.count > max) max = r.count; });

    var bars = agg.rows.map(function (r) {
      var w = Math.max(6, Math.round((r.count / max) * 100));
      return '<button class="bar-row" data-action="open-topic" data-topic="' + esc(r.key) + '">' +
        '<span class="bar-label">' + esc(r.label) + '</span>' +
        '<span class="bar-track"><span class="bar-fill" style="width:' + w + '%"></span></span>' +
        '<span class="bar-count">' + r.count + '</span>' +
      '</button>';
    }).join('');

    var body = agg.rows.length
      ? '<div class="bars">' + bars + '</div>'
      : '<div class="empty"><p>' + koreanMonth(cursor) + '에는 아직 쌓인 카드가 없어요.</p><p class="dim">대화를 하루 하고 나면 주제가 여기에 쌓여요.</p></div>';

    var isCurrent = cursor === monthKey();

    return '' +
      '<section class="screen month">' +
        '<header class="top">' +
          '<button class="icon-btn" data-action="goto-home" aria-label="뒤로">‹</button>' +
          '<div><p class="eyebrow">주제별로 쌓인 대화</p><h2>이번 달</h2></div>' +
        '</header>' +
        '<div class="month-nav">' +
          '<button class="icon-btn" data-action="month-prev" aria-label="이전 달">‹</button>' +
          '<b>' + koreanMonth(cursor) + '</b>' +
          '<button class="icon-btn" data-action="month-next" aria-label="다음 달" ' + (isCurrent ? 'disabled' : '') + '>›</button>' +
        '</div>' +
        '<p class="month-sum">카드 ' + agg.total + '개 · 주제 ' + agg.rows.length + '개</p>' +
        body +
        '<p class="footnote">주제를 누르면 그 주제의 대표 문장이 모여 보여요.</p>' +
      '</section>';
  }

  function aggregateMonth(month) {
    var map = {};
    var total = 0;
    for (var key in state.store.sessions) {
      if (key.indexOf(month) !== 0) continue;
      var s = state.store.sessions[key];
      (s.cards || []).forEach(function (c) {
        var k = c.topic || ('bundle:' + (c.topicLabel || '기타'));
        if (!map[k]) map[k] = { key: k, label: c.topicLabel || '이야기', count: 0, cards: [] };
        map[k].count++;
        map[k].cards.push(c);
        total++;
      });
    }
    var rows = Object.keys(map).map(function (k) { return map[k]; });
    rows.sort(function (a, b) { return b.count - a.count; });
    rows.forEach(function (r) {
      r.cards.sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    });
    return { rows: rows, total: total };
  }

  // ── 주제 상세 ─────────────────────────────────────────────────────
  function viewTopic() {
    var f = state.topicFilter || {};
    var agg = aggregateMonth(f.month || monthKey());
    var row = null;
    agg.rows.forEach(function (r) { if (r.key === f.topic) row = r; });
    if (!row) return viewMonth();

    var list = row.cards.map(function (c) { return cardHTML(c); }).join('');
    return '' +
      '<section class="screen topic">' +
        '<header class="top">' +
          '<button class="icon-btn" data-action="goto-month" aria-label="뒤로">‹</button>' +
          '<div><p class="eyebrow">' + koreanMonth(f.month || monthKey()) + '</p><h2>' + esc(row.label) + '</h2></div>' +
        '</header>' +
        '<p class="month-sum">카드 ' + row.cards.length + '개</p>' +
        '<div class="card-list">' + list + '</div>' +
        '<div class="actions">' +
          '<button class="btn primary" data-action="revisit-topic">이 주제로 다시 대화</button>' +
        '</div>' +
      '</section>';
  }

  // ── 다시 대화 (카드 고르기) ───────────────────────────────────────
  function viewRevisit() {
    var cards = allCards().slice(0, 40);
    var list = cards.map(function (c, i) { return cardHTML(c, i); }).join('');
    var body = cards.length
      ? '<p class="month-sum">카드를 고르면 그 얘기부터 대화가 시작돼요.</p><div class="card-list">' + list + '</div>'
      : '<div class="empty"><p>아직 지난 카드가 없어요.</p><p class="dim">오늘 대화를 한 번 마치면 카드가 생겨요.</p></div>';

    return '' +
      '<section class="screen revisit">' +
        '<header class="top">' +
          '<button class="icon-btn" data-action="goto-home" aria-label="뒤로">‹</button>' +
          '<div><p class="eyebrow">쌓인 카드에서</p><h2>다시 대화</h2></div>' +
        '</header>' +
        body +
      '</section>';
  }

  function allCards() {
    var out = [];
    for (var key in state.store.sessions) {
      var s = state.store.sessions[key];
      (s.cards || []).forEach(function (c) { out.push(c); });
    }
    out.sort(function (a, b) { return a.date < b.date ? 1 : (a.date > b.date ? -1 : 0); });
    var seen = {}, uniqd = [];
    out.forEach(function (c) {
      if (seen[c.id]) return;
      seen[c.id] = 1;
      uniqd.push(c);
    });
    return uniqd;
  }

  // ── 설정 ──────────────────────────────────────────────────────────
  function viewSettings() {
    var s = state.store;
    var days = 0, cards = 0;
    for (var key in s.sessions) {
      if ((s.sessions[key].turns || []).length) days++;
      cards += (s.sessions[key].cards || []).length;
    }
    var sr = !!(window.SpeechRecognition || window.webkitSpeechRecognition);

    return '' +
      '<section class="screen settings">' +
        '<header class="top">' +
          '<button class="icon-btn" data-action="goto-home" aria-label="뒤로">‹</button>' +
          '<div><p class="eyebrow">' + APP_NAME + '</p><h2>설정</h2></div>' +
        '</header>' +

        '<div class="panel">' +
          '<p class="panel-title">내 데이터</p>' +
          '<div class="kv"><span>대화한 날</span><b>' + days + '일</b></div>' +
          '<div class="kv"><span>쌓인 카드</span><b>' + cards + '개</b></div>' +
          '<button class="btn ghost wide" data-action="export">JSON으로 내보내기</button>' +
          '<button class="btn ghost wide" data-action="import">JSON 불러오기</button>' +
          '<button class="btn danger wide" data-action="clear">데이터 전체 삭제</button>' +
        '</div>' +

        '<div class="panel">' +
          '<p class="panel-title">대화 엔진</p>' +
          '<div class="kv"><span>질문 뱅크</span><b>' + window.MT_QUESTIONS.QUESTIONS.length + '개</b></div>' +
          '<div class="kv"><span>주제 사전</span><b>' + TOPIC_DATA.TOPICS.length + '개</b></div>' +
          '<div class="kv"><span>후속 질문 템플릿</span><b>' + window.MT_FOLLOWUPS.TEMPLATES.length + '개</b></div>' +
          '<p class="panel-note">지금은 규칙 기반 대화예요. ai.js 의 세 함수만 바꾸면 실제 LLM으로 이어 붙일 수 있게 되어 있어요.</p>' +
        '</div>' +

        '<div class="panel">' +
          '<p class="panel-title">기기</p>' +
          '<div class="kv"><span>음성 인식</span><b>' + (sr ? '지원됨' : '미지원(키보드 입력)') + '</b></div>' +
          '<p class="panel-note">데이터는 이 브라우저(localStorage)에만 저장돼요. 앱을 지우거나 시크릿 모드로 열면 사라져요.</p>' +
          '<p class="panel-note">빌드 ' + BUILD + '</p>' +
        '</div>' +
      '</section>';
  }

  // ═══════════════════════════════════════════════════════════════════
  //  대화 흐름
  // ═══════════════════════════════════════════════════════════════════
  function todaySession() {
    var key = dayKey();
    if (!state.store.sessions[key]) {
      state.store.sessions[key] = {
        date: key,
        turns: [],
        cards: [],
        total: 5 + Math.floor(Math.random() * 3),   // 5~7턴
        answered: 0,
        followupsLeft: 0,
        done: false,
        mode: 'normal'
      };
      save();
    }
    return state.store.sessions[key];
  }

  function pushTurn(role, text, meta) {
    var turn = { role: role, text: text, at: new Date().toISOString() };
    if (meta) for (var k in meta) if (meta.hasOwnProperty(k)) turn[k] = meta[k];
    state.session.turns.push(turn);
    save();
    return turn;
  }

  function lastAiTurn() {
    var turns = state.session.turns;
    for (var i = turns.length - 1; i >= 0; i--) if (turns[i].role === 'ai') return turns[i];
    return null;
  }

  function aiState() {
    var s = state.session;
    var asked = s.turns.filter(function (t) { return t.role === 'ai' && t.qid; }).map(function (t) { return t.qid; });
    var yKey = dayKey(new Date(Date.now() - 86400000));
    var y = state.store.sessions[yKey];
    var yIds = y ? (y.turns || []).filter(function (t) { return t.qid; }).map(function (t) { return t.qid; }) : [];
    var lastAi = lastAiTurn();
    var contextCard = (s.mode === 'revisit' && s.contextCard && !s.openingDone) ? s.contextCard : null;
    return {
      askedIds: asked,
      recentIds: state.store.recentQuestionIds || [],
      yesterdayIds: yIds,
      lastCategory: lastAi ? lastAi.category : null,
      lastTopic: lastAi ? lastAi.topic : null,
      contextCard: contextCard,
      wantOpening: !!contextCard
    };
  }

  function rememberQuestion(id) {
    state.store.recentQuestionIds = uniq([id].concat(state.store.recentQuestionIds || [])).slice(0, 24);
    save();
  }

  function startOrContinue() {
    var s = todaySession();
    state.session = s;
    state.view = 'chat';
    state.aiTyping = false;
    render();
    resumeFlow();
  }

  function resumeFlow() {
    var s = state.session;
    if (!s.turns.length) {
      // 인사 + 첫 질문
      pushTurn('ai', '안녕하세요. 오늘 하루 어땠어요? 몇 가지만 물어볼게요.', { kind: 'greeting' });
      render();
      setTimeout(askMain, 900);
      return;
    }
    if (s.done) {
      state.view = 'summary';
      render();
      return;
    }
    var last = s.turns[s.turns.length - 1];
    if (last.role === 'user') {
      // 앱을 닫았다 열었을 때: 답한 다음 단계부터 이어 간다
      var lastAi = lastAiTurn();
      var pending = s.followupsLeft || 0;
      if (lastAi && lastAi.kind === 'main' && !s.counted) { /* answered 이미 반영됨 */ }
      if (pending > 0 && (s.answered || 0) < (s.total || 6)) {
        setTimeout(function () { askFollowup(last.text); }, 400);
      } else if ((s.answered || 0) >= (s.total || 6)) {
        finishSession();
      } else {
        setTimeout(askMain, 400);
      }
    }
    // last.role === 'ai' → 답을 기다리는 중. 그대로 둔다.
  }

  function askMain() {
    if (state.busy) return;
    state.busy = true;
    state.aiTyping = true;
    render();
    setTimeout(function () {
      state.aiTyping = false;
      state.busy = false;
      var q = AI.nextQuestion(aiState());
      if (q.kind === 'opening') state.session.openingDone = true;
      pushTurn('ai', q.text, { kind: q.kind === 'opening' ? 'opening' : 'main', qid: q.id, category: q.category, topic: q.topic });
      rememberQuestion(q.id);
      render();
    }, 750 + Math.random() * 550);
  }

  function askFollowup(utterance) {
    var q = AI.followUp(utterance, {
      recentTemplateIds: state.store.recentTemplateIds,
      usedKeywords: state.session.usedKeywords || []
    });
    state.store.recentTemplateIds = (state.store.recentTemplateIds || []).slice(-12);
    pushTurn('ai', q, { kind: 'followup', category: lastAiTurn() ? lastAiTurn().category : null });
    save();
    state.aiTyping = true;
    render();
    setTimeout(function () {
      state.aiTyping = false;
      render();
    }, 400);
  }

  function decideFollowups(text) {
    var kws = AI.extractKeywords(text, 4);
    if (text.length >= 22 && kws.length >= 2) return 2;
    return 1;
  }

  function commitUtterance(text) {
    text = String(text || '').trim();
    if (!text) { render(); return; }
    if (state.busy || state.aiTyping) return;

    var lastAi = lastAiTurn();
    var hint = lastAi ? lastAi.topic : null;
    var keywords = AI.extractKeywords(text, 5);
    var topic = AI.classify(text, hint);
    pushTurn('user', text, { topic: topic, topicHint: hint, keywords: keywords });

    var s = state.session;
    if (lastAi && (lastAi.kind === 'main' || lastAi.kind === 'opening')) {
      s.answered = (s.answered || 0) + 1;
      s.usedKeywords = [];
      s.followupsLeft = (s.answered >= (s.total || 6)) ? 0 : decideFollowups(text);
    } else if (lastAi && lastAi.kind === 'followup') {
      s.followupsLeft = Math.max(0, (s.followupsLeft || 0) - 1);
    } else {
      s.followupsLeft = 0;
    }
    save();
    render();

    if (s.followupsLeft > 0 && s.answered < (s.total || 6)) {
      setTimeout(function () { askFollowup(text); }, 500);
    } else if (s.answered >= (s.total || 6)) {
      setTimeout(finishSession, 700);
    } else {
      setTimeout(askMain, 600);
    }
  }

  function finishSession() {
    var s = state.session;
    var result = AI.summarize(s);
    s.cards = result.cards;
    s.headline = result.headline;
    s.done = true;
    s.followupsLeft = 0;
    save();
    stopListening(true);
    state.view = 'summary';
    render();
  }

  function stopConversation() {
    var s = state.session;
    var userTurns = (s.turns || []).filter(function (t) { return t.role === 'user'; });
    stopListening(true);
    if (!userTurns.length) {
      state.view = 'home';
      render();
      return;
    }
    finishSession();
  }

  // ═══════════════════════════════════════════════════════════════════
  //  음성 인식
  // ═══════════════════════════════════════════════════════════════════
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var rec = null;
  var finalText = '';
  var interimText = '';
  var lastVoiceAt = 0;
  var silenceTimer = null;
  var autoRestart = 0;

  function startListening() {
    if (!SR) {
      toast('이 브라우저에서는 음성 인식이 안 돼요. 키보드로 입력해 주세요.');
      setInputMode('text');
      return;
    }
    if (state.listening || state.aiTyping) return;
    finalText = ''; interimText = ''; lastVoiceAt = 0; autoRestart = 0;
    try {
      rec = new SR();
    } catch (e) {
      toast('음성 인식을 시작하지 못했어요.');
      return;
    }
    rec.lang = 'ko-KR';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = function () {
      clearTimeout(startGuard);
      state.listening = true;
      render();
      startSilenceWatch();
    };
    rec.onresult = function (e) {
      var interim = '';
      for (var i = e.resultIndex; i < e.results.length; i++) {
        var r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript;
        else interim += r[0].transcript;
      }
      interimText = interim;
      lastVoiceAt = Date.now();
      updateInterim(finalText + interim);
    };
    rec.onerror = function (e) {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        stopListening(true);
        setInputMode('text');
        toast('마이크 권한이 없어서 키보드 입력으로 바꿨어요.');
      } else if (e.error === 'audio-capture') {
        stopListening(true);
        setInputMode('text');
        toast('마이크를 찾지 못했어요. 키보드로 입력해 주세요.');
      } else if (e.error === 'no-speech') {
        // 무음 타이머가 처리한다
      } else if (e.error === 'aborted') {
        // 우리가 멈춘 경우
      } else {
        toast('음성 인식 오류: ' + e.error);
      }
    };
    rec.onend = function () {
      if (!state.listening) return;
      var text = (finalText + ' ' + interimText).trim();
      if (text) {
        commitVoice();
      } else if (autoRestart < 4) {
        autoRestart++;
        try { rec.start(); } catch (err) { stopListening(true); }
      } else {
        stopListening(true);
      }
    };

    // 3초 안에 마이크가 열리지 않으면 실패로 보고 키보드로 넘긴다
    var startGuard = setTimeout(function () {
      if (state.listening) return;
      if (rec) { try { rec.abort(); } catch (err) { /* 무시 */ } rec = null; }
      toast('마이크를 열지 못했어요. 키보드로 입력해 주세요.');
      setInputMode('text');
    }, 3000);

    try {
      rec.start();
    } catch (e) {
      clearTimeout(startGuard);
      toast('음성 인식을 시작하지 못했어요.');
    }
  }

  function startSilenceWatch() {
    clearInterval(silenceTimer);
    silenceTimer = setInterval(function () {
      if (!state.listening) return;
      var text = (finalText + ' ' + interimText).trim();
      if (!text) return;
      if (lastVoiceAt && Date.now() - lastVoiceAt >= 2500) {
        commitVoice();
      }
    }, 200);
  }

  function commitVoice() {
    var text = (finalText + ' ' + interimText).trim();
    stopListening(true);
    if (text) commitUtterance(text);
    else render();
  }

  function stopListening(silent) {
    state.listening = false;
    state.interim = '';
    clearInterval(silenceTimer);
    silenceTimer = null;
    if (rec) {
      try { rec.onend = null; rec.stop(); } catch (e) { /* 무시 */ }
      try { rec.abort(); } catch (e) { /* 무시 */ }
      rec = null;
    }
    if (!silent) render();
    else render();
  }

  function updateInterim(text) {
    state.interim = text;
    var bubble = document.querySelector('.msg.interim .bubble');
    if (!bubble) { render(); scrollChat(); return; }
    bubble.innerHTML = (text ? esc(text) : '<span class="dim">듣고 있어요…</span>') + '<span class="caret"></span>';
    scrollChat();
  }

  function setInputMode(mode) {
    state.inputMode = mode;
    state.store.prefs.inputMode = mode;
    save();
    render();
  }

  // ═══════════════════════════════════════════════════════════════════
  //  데이터 내보내기 / 불러오기
  // ═══════════════════════════════════════════════════════════════════
  function exportJSON() {
    var blob = new Blob([JSON.stringify(state.store, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = APP_NAME + '-백업-' + dayKey() + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    toast('JSON 파일로 내보냈어요.');
  }

  function importJSON(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var data = JSON.parse(reader.result);
        if (!data || !data.sessions) throw new Error('형식이 달라요');
        if (!confirm('불러온 파일의 대화로 덮어쓸까요?\n지금 이 브라우저의 데이터는 사라져요.')) return;
        state.store = data;
        state.store.recentQuestionIds = state.store.recentQuestionIds || [];
        state.store.recentTemplateIds = state.store.recentTemplateIds || [];
        state.store.prefs = state.store.prefs || { inputMode: 'voice' };
        save();
        state.view = 'home';
        render();
        toast('불러왔어요.');
      } catch (e) {
        toast('불러오지 못했어요. 말로그에서 내보낸 JSON인지 확인해 주세요.');
      }
    };
    reader.readAsText(file);
  }

  function clearAll() {
    if (!confirm('저장된 대화와 카드를 모두 지울까요?\n되돌릴 수 없어요.')) return;
    state.store = emptyStore();
    save();
    state.session = null;
    state.view = 'home';
    render();
    toast('모두 지웠어요.');
  }

  // ═══════════════════════════════════════════════════════════════════
  //  이벤트
  // ═══════════════════════════════════════════════════════════════════
  document.addEventListener('click', function (e) {
    var target = e.target.closest ? e.target.closest('[data-action]') : null;
    if (!target) return;
    var action = target.getAttribute('data-action');

    switch (action) {
      case 'start':
        startOrContinue();
        break;
      case 'restart':
        if (confirm('오늘 대화를 지우고 처음부터 시작할까요?\n지금까지 한 말은 사라져요.')) {
          delete state.store.sessions[dayKey()];
          save();
          state.session = null;
          startOrContinue();
        }
        break;
      case 'extend':
        var s0 = todaySession();
        state.session = s0;
        s0.done = false;
        s0.total = (s0.answered || 0) + 3;
        save();
        state.view = 'chat';
        render();
        resumeFlow();
        break;
      case 'goto-home':
        stopListening(true);
        state.view = 'home';
        state.session = state.store.sessions[dayKey()] || null;
        render();
        break;
      case 'goto-summary':
        state.session = state.store.sessions[dayKey()] || null;
        state.view = 'summary';
        render();
        break;
      case 'goto-month':
        state.monthCursor = state.monthCursor || monthKey();
        state.view = 'month';
        render();
        break;
      case 'goto-revisit':
        state.view = 'revisit';
        render();
        break;
      case 'goto-settings':
        state.view = 'settings';
        render();
        break;
      case 'stop':
        stopConversation();
        break;
      case 'mic':
        if (state.listening) stopListening(false);
        else startListening();
        break;
      case 'mode-text':
        setInputMode('text');
        break;
      case 'mode-voice':
        setInputMode('voice');
        break;
      case 'send-text':
        var input = document.querySelector('.text-input');
        if (input && input.value.trim()) {
          var v = input.value;
          input.value = '';
          commitUtterance(v);
        }
        break;
      case 'month-prev':
        state.monthCursor = shiftMonth(state.monthCursor || monthKey(), -1);
        render();
        break;
      case 'month-next':
        state.monthCursor = shiftMonth(state.monthCursor || monthKey(), 1);
        render();
        break;
      case 'open-topic':
        state.topicFilter = { month: state.monthCursor || monthKey(), topic: target.getAttribute('data-topic') };
        state.view = 'topic';
        render();
        break;
      case 'open-card':
        var cardId = target.getAttribute('data-card-id');
        var card = allCards().filter(function (c) { return c.id === cardId; })[0];
        if (card) startRevisit(card);
        break;
      case 'revisit-topic':
        var f = state.topicFilter || {};
        var agg = aggregateMonth(f.month || monthKey());
        var row = agg.rows.filter(function (r) { return r.key === f.topic; })[0];
        if (row && row.cards.length) startRevisit(row.cards[0]);
        break;
      case 'export':
        exportJSON();
        break;
      case 'import':
        document.getElementById('import-file').click();
        break;
      case 'clear':
        clearAll();
        break;
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target && e.target.classList && e.target.classList.contains('text-input')) {
      e.preventDefault();
      var v = e.target.value;
      if (v.trim()) { e.target.value = ''; commitUtterance(v); }
    }
  });

  document.addEventListener('change', function (e) {
    if (e.target && e.target.id === 'import-file' && e.target.files && e.target.files[0]) {
      importJSON(e.target.files[0]);
      e.target.value = '';
    }
  });

  function startRevisit(card) {
    var s = todaySession();
    state.session = s;
    s.mode = 'revisit';
    s.contextCard = card;
    s.openingDone = false;
    s.done = false;
    s.revisitStart = s.turns.length;
    s.revisitBase = s.answered || 0;
    s.total = (s.answered || 0) + 3;
    save();
    state.view = 'chat';
    state.aiTyping = false;
    render();
    // 지난 카드 얘기부터 시작
    setTimeout(askMain, 500);
  }

  // ═══════════════════════════════════════════════════════════════════
  //  시작
  // ═══════════════════════════════════════════════════════════════════
  state.store = loadStore();
  state.inputMode = (state.store.prefs && state.store.prefs.inputMode) || 'voice';
  state.monthCursor = monthKey();
  state.session = state.store.sessions[dayKey()] || null;

  // 폰에서 두 번 탭 확대 방지
  document.addEventListener('gesturestart', function (e) { e.preventDefault(); });

  render();

  // 디버그/테스트용 (헤드리스 테스트에서 상태를 읽는다)
  window.__mindtalk = {
    state: state,
    version: BUILD,
    ai: AI
  };
})();
