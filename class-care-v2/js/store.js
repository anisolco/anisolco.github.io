/* 수업관리 — 데이터 모델 · 파생 계산 */
(function () {
  const CC = window.CC;
  const U = CC.util;

  function recKey(cid, sid, date) { return cid + '|' + sid + '|' + date; }
  function lessonKey(cid, date) { return cid + '|' + date; }
  function repKey(cid, sid, date) { return cid + '|' + sid + '|' + date; }
  function mRepKey(cid, sid, month) { return cid + '|' + sid + '|M' + month; }
  function gKey(cid, sid, month) { return cid + '|' + sid + '|' + month; }

  function defaultKakao() {
    return {
      enabled: false, provider: 'solapi', apiKey: '', apiSecret: '', sender: '', pfId: '',
      templateDaily: '', templateMonthly: '', live: false
    };
  }

  function newState() {
    return {
      version: 2,
      settings: {
        academyName: '', teacherName: '', autoLockMin: 20,
        kakao: defaultKakao()
      },
      classes: [], students: [], lessons: {}, records: {}, retests: [], makeups: [], grammar: {}, reports: {},
      updatedAt: new Date().toISOString()
    };
  }

  function normalize(st) {
    if (!st || typeof st !== 'object') return newState();
    st.version = 2;
    st.settings = st.settings || {};
    if (st.settings.academyName === undefined) st.settings.academyName = '';
    if (st.settings.teacherName === undefined) st.settings.teacherName = '';
    if (st.settings.autoLockMin === undefined) st.settings.autoLockMin = 20;
    st.settings.kakao = Object.assign(defaultKakao(), st.settings.kakao || {});
    ['classes', 'students', 'retests', 'makeups'].forEach(function (k) { if (!Array.isArray(st[k])) st[k] = []; });
    ['lessons', 'records', 'grammar', 'reports'].forEach(function (k) { if (!st[k] || typeof st[k] !== 'object') st[k] = {}; });
    // v2.1.2: 반별 문제집 이름 4칸(단어·리딩·문법·영작) — 예전 반에는 없으니 빈 문자열로 채운다(메모는 건드리지 않음).
    st.classes.forEach(function (c) {
      if (!c || typeof c !== 'object') return;
      ['bookWord', 'bookReading', 'bookGrammar', 'bookWriting'].forEach(function (k) {
        if (typeof c[k] !== 'string') c[k] = (c[k] === null || c[k] === undefined) ? '' : String(c[k]);
      });
      // v2.1.4: 과목별 통과 기준 점수(단어·리딩·문법) — 예전 반은 단일 passScore(없으면 80)를 세 과목에 그대로 채운다.
      const psn = Number(c.passScore);
      const base = (c.passScore !== '' && c.passScore !== null && c.passScore !== undefined && isFinite(psn) && psn >= 0 && psn <= 100) ? psn : 80;
      ['passWord', 'passReading', 'passGrammar'].forEach(function (k) {
        const v = c[k];
        const n = Number(v);
        if (v === '' || v === null || v === undefined || !isFinite(n) || n < 0 || n > 100) c[k] = base;
        else c[k] = n;
      });
      if (c.passScore === '' || c.passScore === null || c.passScore === undefined || !isFinite(psn)) c.passScore = c.passWord;
    });
    return st;
  }

  function seedAdd(st, today) {
    const d = U.dow(today || U.todayStr());
    const d2 = (d + 2) % 7;
    const cid = U.uid('cls');
    st.classes.push({
      id: cid, name: '중2 영어 화목반', days: [d, d2], time: '17:00', passScore: 80, passWord: 80, passReading: 80, passGrammar: 80,
      memo: '예시 반이에요. 이름·요일·시간을 우리 반에 맞게 바꿔 보세요.',
      isSample: true, createdAt: new Date().toISOString()
    });
    [['김민준', '010-0000-0001'], ['이서연', '010-0000-0002'], ['박지훈', '']].forEach(function (p) {
      st.students.push({ id: U.uid('stu'), classId: cid, name: p[0], phone: p[1], isSample: true, createdAt: new Date().toISOString() });
    });
    return cid;
  }

  function seedState(today) {
    const st = newState();
    seedAdd(st, today || U.todayStr());
    st.seededAt = new Date().toISOString();
    return st;
  }

  const S = CC.store = {
    state: null,
    recKey, lessonKey, repKey, mRepKey, gKey, newState, normalize, seedAdd, seedState, defaultKakao,

    getClass: function (cid) { return ((S.state && S.state.classes) || []).find(function (c) { return c.id === cid; }) || null; },
    getStudent: function (sid) { return ((S.state && S.state.students) || []).find(function (s) { return s.id === sid; }) || null; },
    classStudents: function (cid) { return ((S.state && S.state.students) || []).filter(function (s) { return s.classId === cid; }); },
    passScore: function (cls) {
      if (!cls) return 80;
      const v = cls.passScore;
      if (v === '' || v === null || v === undefined) return 80;
      const n = Number(v);
      return isFinite(n) ? n : 80;
    },
    // v2.1.4: 과목별 통과 기준 점수 — 단어(passWord) · 리딩(passReading) · 문법(passGrammar).
    //   값이 없거나 0~100을 벗어나면 기존 단일 passScore(예전 반 하위 호환)를 쓴다.
    passScoreOf: function (cls, kind) {
      if (!cls) return 80;
      const k = kind === 'reading' ? 'passReading' : kind === 'grammar' ? 'passGrammar' : kind === 'word' ? 'passWord' : '';
      if (k) {
        const v = cls[k];
        if (v !== '' && v !== null && v !== undefined) {
          const n = Number(v);
          if (isFinite(n) && n >= 0 && n <= 100) return n;
        }
      }
      return S.passScore(cls);
    },
    passDefs: [
      { key: 'passWord', kind: 'word', label: '단어', field: '단어 통과 점수' },
      { key: 'passReading', kind: 'reading', label: '리딩', field: '리딩 통과 점수' },
      { key: 'passGrammar', kind: 'grammar', label: '문법', field: '문법 통과 점수' }
    ],
    // 반 목록 카드용 1줄 요약 — 셋이 같으면 '기준 80점', 다르면 '단어 90 · 리딩 80 · 문법 70'
    classPassText: function (cls) {
      if (!cls) return '';
      const w = S.passScoreOf(cls, 'word'), r = S.passScoreOf(cls, 'reading'), g = S.passScoreOf(cls, 'grammar');
      if (w === r && r === g) return '기준 ' + w + '점';
      return '단어 ' + w + ' · 리딩 ' + r + ' · 문법 ' + g;
    },
    // v2.1.2: 반별 문제집 이름 4칸(단어·리딩·문법·영작). cls.bookWord / bookReading / bookGrammar / bookWriting
    bookDefs: [
      { key: 'bookWord', label: '단어', field: '단어 문제집', ph: '예: 워드마스터 중등고난도' },
      { key: 'bookReading', label: '리딩', field: '리딩 문제집', ph: '예: 비상 중등 수능독해' },
      { key: 'bookGrammar', label: '문법', field: '문법 문제집', ph: '예: 해커스 그래머' },
      { key: 'bookWriting', label: '영작', field: '영작 문제집', ph: '예: 천일문 영작' }
    ],
    // 반 목록 카드용 1줄 요약 — 입력한 문제집만 '단어 워드마스터 · 리딩 비상 …' 형태로. 없으면 빈 문자열.
    classBooksText: function (cls) {
      if (!cls) return '';
      return S.bookDefs.map(function (b) {
        const v = String(cls[b.key] || '').trim();
        return v ? b.label + ' ' + v : '';
      }).filter(Boolean).join(' · ');
    },

    getLesson: function (cid, date) { return ((S.state && S.state.lessons) || {})[lessonKey(cid, date)] || null; },
    ensureLesson: function (cid, date) {
      const st = S.state, k = lessonKey(cid, date);
      if (!st.lessons[k]) {
        st.lessons[k] = { id: U.uid('lsn'), topic: '', homework: '', progressReading: '', progressGrammar: '', progressWriting: '', wordName: '', readingName: '', grammarName: '', closedAt: null, updatedAt: new Date().toISOString() };
      } else if (!st.lessons[k].id) {
        st.lessons[k].id = U.uid('lsn');
      }
      return st.lessons[k];
    },
    // v1.0.8: 테스트 칸에 이름을 적은 것만 그 테스트를 '시행'으로 본다. 비워 두면 기록·리포트·재시·자동 100점에서 빠진다.
    lessonWordOn: function (l) { return !!(l && String(l.wordName || '').trim()); },
    lessonReadingOn: function (l) { return !!(l && String(l.readingName || '').trim()); },
    lessonGrammarOn: function (l) { return !!(l && String(l.grammarName || '').trim()); },
    lessonKindOn: function (l, kind) { return kind === 'word' ? S.lessonWordOn(l) : kind === 'reading' ? S.lessonReadingOn(l) : S.lessonGrammarOn(l); },
    kinds: ['word', 'reading', 'grammar'],
    kindNameKo: function (kind) { return kind === 'reading' ? '리딩' : kind === 'grammar' ? '문법' : '단어'; },
    wordLabel: function (l) { return ((l && l.wordName) || '').trim() || '단어 테스트'; },
    readingLabel: function (l) { return ((l && l.readingName) || '').trim() || '리딩 테스트'; },
    grammarLabel: function (l) { return ((l && l.grammarName) || '').trim() || '문법 테스트'; },
    labelFor: function (l, kind) { return kind === 'word' ? S.wordLabel(l) : kind === 'reading' ? S.readingLabel(l) : S.grammarLabel(l); },
    // v1.0.10: 오늘 진도 텍스트 — 예전 한 줄 요약(topic)과 리딩·문법·영작 3칸을 합쳐 한 줄로.
    // 월간 리포트 '이번 달 수업 진도'와 시트 '오늘 진도' 열이 이 값을 쓴다.
    lessonProgressText: function (l) {
      if (!l) return '';
      const parts = [];
      const tp = String(l.topic || '').trim();
      if (tp) parts.push(tp);
      [['리딩', l.progressReading], ['문법', l.progressGrammar], ['영작', l.progressWriting]].forEach(function (p) {
        const v = String(p[1] || '').trim();
        if (v) parts.push(p[0] + ' ' + v);
      });
      return parts.join(' · ');
    },

    getRecord: function (cid, sid, date) { return ((S.state && S.state.records) || {})[recKey(cid, sid, date)] || null; },
    // v2.1.1: 출결·과제 기본값 — 아직 입력하지 않은 빈칸은 출석(present)·완료(done)로 본다.
    //   저장된 지각·결석·미완·미제출은 그대로 유지한다.
    statusOf: function (r) {
      const v = r && r.status;
      return (v === 'present' || v === 'late' || v === 'absent') ? v : 'present';
    },
    hwOf: function (r) {
      const v = r && r.hw;
      return (v === 'done' || v === 'partial' || v === 'missing') ? v : 'done';
    },
    ensureRecord: function (cid, sid, date) {
      const st = S.state, k = recKey(cid, sid, date);
      if (!st.records[k]) {
        st.records[k] = { id: U.uid('rec'), date: date, classId: cid, studentId: sid, status: '', hw: '', word: null, reading: null, grammar: null, comment: '', updatedAt: new Date().toISOString() };
      } else if (!st.records[k].id) {
        st.records[k].id = U.uid('rec');
      }
      return st.records[k];
    },
    hasRecord: function (r) {
      return !!(r && (r.status || r.hw || U.isScore(r.word) || U.isScore(r.reading) || U.isScore(r.grammar) || (r.comment || '').trim()));
    },
    hasLesson: function (l) { return !!(l && ((l.topic || '').trim() || (l.homework || '').trim() || ['progressReading', 'progressGrammar', 'progressWriting', 'wordName', 'readingName', 'grammarName'].some(function (k) { return String(l[k] || '').trim(); }))); },

    verdict: function (score, pass) {
      if (!U.isScore(score)) return '';
      return Number(score) >= pass ? 'pass' : 'fail';
    },

    // 기록이 바뀔 때마다 재시·보강을 자동으로 맞춘다
    reconcileRecord: function (cid, sid, date) {
      const st = S.state;
      const cls = S.getClass(cid);
      if (!cls) return;
      const r = st.records[recKey(cid, sid, date)];
      const l = st.lessons[lessonKey(cid, date)] || null;
      const attended = !!(r && S.statusOf(r) !== 'absent');

      S.kinds.forEach(function (kind) {
        const enabled = S.lessonKindOn(l, kind);
        const pass = S.passScoreOf(cls, kind);
        const v = (attended && enabled) ? S.verdict(r[kind], pass) : '';
        const need = v === 'fail';
        const existing = st.retests.find(function (x) {
          return x.classId === cid && x.studentId === sid && x.examDate === date && x.testKind === kind && x.status === 'open';
        });
        const anyExisting = st.retests.some(function (x) {
          return x.classId === cid && x.studentId === sid && x.examDate === date && x.testKind === kind;
        });
        if (need) {
          const label = S.labelFor(l, kind);
          if (existing) {
            existing.firstScore = Number(r[kind]);
            existing.examName = label;
          } else if (!anyExisting) {
            st.retests.push({
              id: U.uid('rt'), classId: cid, studentId: sid, examDate: date, testKind: kind, examName: label,
              reason: 'below', firstScore: Number(r[kind]), attempts: [], status: 'open',
              passedRound: null, passedAt: null, passedDate: null, createdAt: new Date().toISOString()
            });
          }
        } else if (existing && existing.attempts.length === 0) {
          st.retests = st.retests.filter(function (x) { return x !== existing; });
        }
      });

      // 보강: 결석이면 자동 등록, 결석이 풀리고 손대지 않은 대기 건이면 자동 제거
      const absent = !!(r && r.status === 'absent');
      const mk = st.makeups.find(function (m) { return m.classId === cid && m.studentId === sid && m.absentDate === date; });
      if (absent) {
        if (!mk) {
          st.makeups.push({
            id: U.uid('mk'), classId: cid, studentId: sid, absentDate: date,
            scheduledAt: '', method: '', memo: '', status: 'pending', doneAt: null, doneDate: null,
            createdAt: new Date().toISOString()
          });
        }
      } else if (mk && mk.status === 'pending' && !mk.scheduledAt && !mk.memo && !mk.method) {
        st.makeups = st.makeups.filter(function (x) { return x !== mk; });
      }
    },

    reconcileClassDate: function (cid, date) {
      S.classStudents(cid).forEach(function (stu) { S.reconcileRecord(cid, stu.id, date); });
    },

    reconcileClassAll: function (cid) {
      const st = S.state;
      const dates = {};
      Object.keys(st.lessons).forEach(function (k) { const p = k.split('|'); if (p[0] === cid) dates[p[1]] = 1; });
      Object.keys(st.records).forEach(function (k) { const r = st.records[k]; if (r.classId === cid) dates[r.date] = 1; });
      Object.keys(dates).forEach(function (d) { S.reconcileClassDate(cid, d); });
    },

    // 출석/지각 학생의 빈 점수칸 → 100점 (시행 중인 테스트만)
    autoFillScore: function (cid, date, onlyStudentId) {
      const st = S.state;
      const cls = S.getClass(cid);
      if (!cls) return 0;
      const l = st.lessons[lessonKey(cid, date)] || null;
      let filled = 0;
      S.classStudents(cid).forEach(function (stu) {
        if (onlyStudentId && stu.id !== onlyStudentId) return;
        const r = st.records[recKey(cid, stu.id, date)];
        if (!r) return;
        if (S.statusOf(r) === 'absent') return;
        let changed = false;
        S.kinds.forEach(function (kind) {
          if (S.lessonKindOn(l, kind) && !U.isScore(r[kind])) { r[kind] = 100; filled++; changed = true; }
        });
        if (changed) r.updatedAt = new Date().toISOString();
        S.reconcileRecord(cid, stu.id, date);
      });
      return filled;
    },

    // 출석/지각 학생 한 명의 빈 점수칸만 100점으로
    autoFillOne: function (cid, sid, date, kind) {
      const st = S.state;
      const cls = S.getClass(cid);
      if (!cls) return false;
      const l = st.lessons[lessonKey(cid, date)] || null;
      const r = st.records[recKey(cid, sid, date)];
      if (!r || S.statusOf(r) === 'absent') return false;
      const enabled = S.lessonKindOn(l, kind);
      if (!enabled || U.isScore(r[kind])) return false;
      r[kind] = 100;
      r.updatedAt = new Date().toISOString();
      S.reconcileRecord(cid, sid, date);
      return true;
    },

    openRetests: function () {
      const st = S.state;
      return st.retests.filter(function (r) { return r.status === 'open'; }).sort(function (a, b) {
        if (a.examDate !== b.examDate) return a.examDate < b.examDate ? -1 : 1;
        const ca = S.getClass(a.classId), cb = S.getClass(b.classId);
        const na = ca ? ca.name : '', nb = cb ? cb.name : '';
        if (na !== nb) return na.localeCompare(nb);
        const sa = S.getStudent(a.studentId), sb = S.getStudent(b.studentId);
        return (sa ? sa.name : '').localeCompare(sb ? sb.name : '');
      });
    },
    passedRetests: function () {
      const st = S.state;
      return st.retests.filter(function (r) { return r.status === 'passed'; }).sort(function (a, b) {
        return String(b.passedDate || '').localeCompare(String(a.passedDate || ''));
      });
    },
    pendingMakeups: function () {
      return S.state.makeups.filter(function (m) { return m.status === 'pending'; }).sort(function (a, b) {
        return String(a.absentDate).localeCompare(String(b.absentDate));
      });
    },
    doneMakeups: function () {
      return S.state.makeups.filter(function (m) { return m.status === 'done'; }).sort(function (a, b) {
        return String(b.doneDate || b.absentDate).localeCompare(String(a.doneDate || a.absentDate));
      });
    },

    // 위험 학생: 최근 60일 결석 + 숙제 미제출 + 재시 미통과 합이 3회 이상
    riskStudents: function (today) {
      const st = S.state;
      const start = U.addDays(today || U.todayStr(), -60);
      const end = today || U.todayStr();
      const out = [];
      st.students.forEach(function (stu) {
        if (!S.getClass(stu.classId)) return;
        let absent = 0, missHw = 0, rtFail = 0;
        Object.keys(st.records).forEach(function (k) {
          const r = st.records[k];
          if (r.studentId !== stu.id || r.classId !== stu.classId) return;
          if (r.date < start || r.date > end) return;
          if (r.status === 'absent') absent++;
          if (r.hw === 'missing') missHw++;
        });
        st.retests.forEach(function (rt) {
          if (rt.studentId !== stu.id || rt.classId !== stu.classId) return;
          if (rt.status !== 'open') return;
          if (rt.examDate < start || rt.examDate > end) return;
          if (!rt.attempts || !rt.attempts.length) rtFail += 1;
          else rtFail += rt.attempts.filter(function (a) { return !a.passed; }).length;
        });
        const total = absent + missHw + rtFail;
        if (total >= 3) out.push({ student: stu, cls: S.getClass(stu.classId), absent: absent, missHw: missHw, rtFail: rtFail, total: total });
      });
      return out.sort(function (a, b) { return b.total - a.total; });
    },

    // 일일 리포트 대상: 그 날 진도/기록이 있는 학생
    reportTargets: function (date, cid) {
      const st = S.state;
      const out = [];
      const classes = cid ? [S.getClass(cid)].filter(Boolean) : st.classes.slice().sort(function (a, b) { return String(a.time || '').localeCompare(String(b.time || '')); });
      classes.forEach(function (cls) {
        const l = S.getLesson(cls.id, date);
        const lessonHas = S.hasLesson(l) || !!(l && l.closedAt);
        S.classStudents(cls.id).forEach(function (stu) {
          const r = S.getRecord(cls.id, stu.id, date);
          if (lessonHas || S.hasRecord(r)) out.push({ cls: cls, student: stu, rec: r, lesson: l });
        });
      });
      return out;
    },

    isSent: function (key) { const r = (S.state.reports || {})[key]; return !!(r && r.sent); },

    // 문법 시험 (월 최대 4회)
    grammarOf: function (cid, sid, month) {
      const arr = (S.state.grammar || {})[gKey(cid, sid, month)];
      return Array.isArray(arr) ? arr.slice(0, 4) : [null, null, null, null];
    },
    setGrammar: function (cid, sid, month, round, value) {
      const st = S.state, k = gKey(cid, sid, month);
      if (!st.grammar[k]) st.grammar[k] = [null, null, null, null];
      const arr = st.grammar[k];
      arr[round] = (value === null || value === undefined || value === '') ? null : value;
      if (arr.every(function (v) { return !U.isScore(v); })) delete st.grammar[k];
    },

    // v2.0.1: 재시 한 줄 요약 — 성적표 '재시' 칸에 들어가는 문구
    //   통과: '88 통과' · '65→88 통과' / 진행 중: '70 (진행중)' · '(진행중)' / 재시 없음: ''
    retestSummary: function (rt) {
      if (!rt) return '';
      const att = Array.isArray(rt.attempts) ? rt.attempts : [];
      const seq = att.filter(function (a) { return U.isScore(a.score); }).map(function (a) { return String(Number(a.score)); });
      if (rt.status === 'passed') return seq.length ? seq.join('→') + ' 통과' : '통과';
      return seq.length ? seq.join('→') + ' (진행중)' : '(진행중)';
    },

    // 월간 통계
    monthStats: function (cls, stu, month) {
      const st = S.state;
      const passWord = S.passScoreOf(cls, 'word'), passReading = S.passScoreOf(cls, 'reading'), passGrammar = S.passScoreOf(cls, 'grammar');
      const recs = [];
      function retestFor(date, kind) {
        const rt = (st.retests || []).find(function (x) {
          return x.classId === cls.id && x.studentId === stu.id && x.examDate === date && x.testKind === kind;
        });
        return S.retestSummary(rt);
      }
      Object.keys(st.records).forEach(function (k) {
        const r = st.records[k];
        if (r.classId === cls.id && r.studentId === stu.id && (r.date || '').indexOf(month) === 0) recs.push(r);
      });
      recs.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
      const att = { present: 0, late: 0, absent: 0 };
      const hw = { done: 0, partial: 0, missing: 0 };
      const word = [], reading = [], grammarDaily = [];
      recs.forEach(function (r) {
        const stK = S.statusOf(r), hwK = S.hwOf(r);
        att[stK]++; hw[hwK]++;
        const l = st.lessons[lessonKey(cls.id, r.date)] || null;
        if (stK !== 'absent') {
          // v2.0.1: 성적표 표에 시험범위(n)와 재시 결과(rt)를 함께 담는다.
          // n 은 그날 수업 입력의 테스트 이름(단어 wordName · 리딩 readingName · 문법 grammarName).
          if (U.isScore(r.word)) word.push({ date: r.date, score: Number(r.word), n: String((l && l.wordName) || '').trim(), rt: retestFor(r.date, 'word') });
          if (U.isScore(r.reading)) reading.push({ date: r.date, score: Number(r.reading), n: String((l && l.readingName) || '').trim(), rt: retestFor(r.date, 'reading') });
          // v1.0.10: 수업별 문법 테스트(수업 입력 → 테스트 → 문법) 점수.
          // v1.0.8 규칙대로 그 수업의 '문법' 테스트 이름을 적은 경우에만 기록으로 센다(빈 칸은 미시행).
          if (S.lessonGrammarOn(l) && U.isScore(r.grammar)) {
            grammarDaily.push({ date: r.date, score: Number(r.grammar), name: S.grammarLabel(l), n: S.grammarLabel(l), rt: retestFor(r.date, 'grammar') });
          }
        }
      });
      function avg(arr) { return arr.length ? Math.round(arr.reduce(function (a, b) { return a + b.score; }, 0) / arr.length) : null; }
      function mm(arr) {
        if (!arr.length) return { max: null, min: null };
        const nums = arr.map(function (x) { return x.score; });
        return { max: Math.max.apply(null, nums), min: Math.min.apply(null, nums) };
      }
      const attTotal = att.present + att.late + att.absent;
      const hwTotal = hw.done + hw.partial + hw.missing;
      const grammar = S.grammarOf(cls.id, stu.id, month);
      const gNums = grammar.filter(U.isScore).map(Number);
      const passedRt = st.retests.filter(function (r) {
        return r.classId === cls.id && r.studentId === stu.id && r.status === 'passed' && (r.passedDate || '').indexOf(month) === 0;
      }).sort(function (a, b) { return String(a.passedDate).localeCompare(String(b.passedDate)); });
      const openRt = st.retests.filter(function (r) {
        return r.classId === cls.id && r.studentId === stu.id && r.status === 'open' && (r.examDate || '').indexOf(month) === 0;
      });
      const mkDone = st.makeups.filter(function (m) {
        return m.classId === cls.id && m.studentId === stu.id && m.status === 'done' && ((m.doneDate || m.absentDate || '').indexOf(month) === 0);
      }).sort(function (a, b) { return String(a.absentDate).localeCompare(String(b.absentDate)); });
      const mkPending = st.makeups.filter(function (m) {
        return m.classId === cls.id && m.studentId === stu.id && m.status === 'pending' && (m.absentDate || '').indexOf(month) === 0;
      });
      const lessons = [];
      Object.keys(st.lessons).forEach(function (k) {
        const p = k.split('|');
        if (p[0] !== cls.id || (p[1] || '').indexOf(month) !== 0) return;
        const l = st.lessons[k];
        const txt = S.lessonProgressText(l);
        if (txt) lessons.push({ date: p[1], topic: txt, homework: (l.homework || '').trim() });
      });
      lessons.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
      return {
        month: month, pass: passWord, passWord: passWord, passReading: passReading, passGrammar: passGrammar, recCount: recs.length,
        att: att, attTotal: attTotal, attRate: attTotal ? Math.round(att.present / attTotal * 100) : null,
        hw: hw, hwTotal: hwTotal, hwRate: hwTotal ? Math.round((hw.done + hw.partial * 0.5) / hwTotal * 100) : null,
        word: { count: word.length, avg: avg(word), max: mm(word).max, min: mm(word).min, list: word },
        reading: { count: reading.length, avg: avg(reading), max: mm(reading).max, min: mm(reading).min, list: reading },
        grammarDaily: { count: grammarDaily.length, avg: avg(grammarDaily), max: mm(grammarDaily).max, min: mm(grammarDaily).min, list: grammarDaily },
        grammar: grammar, gAvg: gNums.length ? Math.round(gNums.reduce(function (a, b) { return a + b; }, 0) / gNums.length) : null,
        passedRt: passedRt, openRt: openRt, mkDone: mkDone, mkPending: mkPending, lessons: lessons
      };
    },

    // 월간 리포트 대상(그 달에 기록이 있는 학생)
    monthlyTargets: function (month, cid) {
      const st = S.state;
      const out = [];
      const classes = cid ? [S.getClass(cid)].filter(Boolean) : st.classes.slice().sort(function (a, b) { return String(a.time || '').localeCompare(String(b.time || '')); });
      classes.forEach(function (cls) {
        S.classStudents(cls.id).forEach(function (stu) {
          const stats = S.monthStats(cls, stu, month);
          const hasGrammar = stats.grammar.some(U.isScore) || stats.grammarDaily.count > 0;
          if (stats.recCount > 0 || hasGrammar || stats.passedRt.length || stats.openRt.length || stats.mkDone.length || stats.mkPending.length) {
            out.push({ cls: cls, student: stu, stats: stats });
          }
        });
      });
      return out;
    },

    // 구글 시트 '명단'·'기록' 탭에 미러링할 사람이 읽는 요약
    buildSummary: function (st) {
      st = st || S.state;
      const cMap = {}, sMap = {};
      st.classes.forEach(function (c) { cMap[c.id] = c; });
      st.students.forEach(function (s) { sMap[s.id] = s; });
      const roster = [['반', '요일', '시간', '통과 기준', '학생 이름', '학부모 연락처']];
      st.classes.forEach(function (c) {
        const ss = st.students.filter(function (s) { return s.classId === c.id; });
        if (!ss.length) roster.push([c.name, U.daysLabel(c.days), c.time || '', S.classPassText(c), '', '']);
        ss.forEach(function (s) { roster.push([c.name, U.daysLabel(c.days), c.time || '', S.classPassText(c), s.name, s.phone || '']); });
      });

      const log = [['날짜', '요일', '반', '학생', '출결', '과제', '단어', '리딩', '문법', '재시', '보강', '코멘트', '오늘 진도', '다음 숙제', '리포트']];
      const STATUS_KO = { present: '출석', late: '지각', absent: '결석' };
      const HW_KO = { done: '완료', partial: '미완', missing: '미제출' };
      const recs = Object.keys(st.records).map(function (k) { return st.records[k]; })
        .filter(function (r) { return cMap[r.classId] && sMap[r.studentId]; })
        .sort(function (a, b) {
          if (a.date !== b.date) return a.date < b.date ? -1 : 1;
          const ca = cMap[a.classId].name, cb = cMap[b.classId].name;
          if (ca !== cb) return ca.localeCompare(cb);
          return sMap[a.studentId].name.localeCompare(sMap[b.studentId].name);
        });
      recs.forEach(function (r) {
        const c = cMap[r.classId], s = sMap[r.studentId];
        const l = st.lessons[lessonKey(r.classId, r.date)] || null;
        const rts = st.retests.filter(function (x) { return x.classId === r.classId && x.studentId === r.studentId && x.examDate === r.date; });
        const rtTxt = rts.map(function (x) {
          const kind = S.kindNameKo(x.testKind);
          if (x.status === 'passed') return kind + ' ' + x.passedRound + '차 통과';
          return kind + ' 재시중(' + (x.attempts ? x.attempts.length : 0) + '회 응시)';
        }).join(' / ');
        const mks = st.makeups.filter(function (m) { return m.classId === r.classId && m.studentId === r.studentId && m.absentDate === r.date; });
        const mkTxt = mks.map(function (m) { return m.status === 'done' ? '보강 완료' : (m.scheduledAt ? '보강 예정 ' + m.scheduledAt.replace('T', ' ') : '보강 대기'); }).join(' / ');
        const rep = st.reports[repKey(r.classId, r.studentId, r.date)];
        log.push([
          r.date, U.WEEK_KO[U.dow(r.date)], c.name, s.name,
          STATUS_KO[S.statusOf(r)] || '', HW_KO[S.hwOf(r)] || '',
          U.isScore(r.word) ? Number(r.word) : '', U.isScore(r.reading) ? Number(r.reading) : '', U.isScore(r.grammar) ? Number(r.grammar) : '',
          rtTxt, mkTxt, r.comment || '',
          S.lessonProgressText(l), (l && l.homework) || '', (rep && rep.sent) ? '발송' : ''
        ]);
      });
      return { roster: roster, log: log };
    }
  };
})();
