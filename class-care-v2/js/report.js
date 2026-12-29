/* 수업관리 — 학부모 리포트 문구 생성 (일일 · 월간) */
(function () {
  const CC = window.CC;
  const U = CC.util;
  const S = CC.store;
  const R = (CC.report = {});

  const STATUS_KO = { present: '출석', late: '지각', absent: '결석' };

  function seqText(attempts) {
    return (attempts || []).map(function (a) {
      const sc = U.isScore(a.score) ? a.score + '점' : '통과';
      return a.round + '차 ' + sc;
    }).join(' → ');
  }
  R.seqText = seqText;

  R.generateDaily = function (st, cls, student, date) {
    const rec = st.records[S.recKey(cls.id, student.id, date)] || null;
    const les = st.lessons[S.lessonKey(cls.id, date)] || null;
    const set = st.settings || {};
    const academy = (set.academyName || '').trim();
    const teacher = (set.teacherName || '').trim();
    const name = student.name;
    const wordLabel = S.wordLabel(les);
    const readingLabel = S.readingLabel(les);
    const grammarLabel = S.grammarLabel(les);
    const rts = st.retests.filter(function (r) { return r.classId === cls.id && r.studentId === student.id && r.examDate === date; });
    const rtToday = st.retests.filter(function (r) {
      return r.classId === cls.id && r.studentId === student.id && r.status === 'passed' && r.passedDate === date && r.examDate !== date;
    });
    const mk = st.makeups.find(function (m) { return m.classId === cls.id && m.studentId === student.id && m.absentDate === date; }) || null;

    const lines = [];
    lines.push('안녕하세요, ' + name + ' 학부모님! 🌿');
    lines.push((academy ? academy + ' ' : '') + cls.name + ' 담임 ' + (teacher ? teacher + ' 선생님' : '선생님') + '입니다.');
    lines.push('');
    lines.push('오늘(' + U.fmtDateKo(date) + ') ' + name + ' 학생의 수업 소식 전해드려요.');
    lines.push('');
    lines.push('📖 오늘 진도');
    const topicText = les ? String(les.topic || '').trim() : '';
    const progParts = [];
    if (les) {
      [['리딩', les.progressReading], ['문법', les.progressGrammar], ['영작', les.progressWriting]].forEach(function (p) {
        const v = String(p[1] || '').trim();
        if (v) progParts.push('· ' + p[0] + ': ' + v);
      });
    }
    if (topicText) lines.push('· ' + topicText);
    else if (!progParts.length) lines.push('· 오늘 수업은 복습·문제 풀이로 진행했어요.');
    progParts.forEach(function (l) { lines.push(l); });
    lines.push('');
    lines.push('📝 다음 숙제 안내');
    // 여러 줄 숙제 양식은 줄바꿈을 그대로 살려 블록으로 넣는다 (앞에 '· '를 붙이지 않음)
    const hwText = les ? String(les.homework || '').trim() : '';
    if (!hwText) lines.push('· 다음 시간까지 챙겨야 할 숙제는 없습니다.');
    else if (hwText.indexOf('\n') >= 0) lines.push(hwText);
    else lines.push('· ' + hwText);
    lines.push('');
    lines.push('✅ ' + name + ' 학생 오늘 기록');

    let anyRec = false, retestOpen = false, hasAbsent = false, hasMissingHw = false, isLate = false;
    // v2.1.1: 기록이 있는데 칸이 비어 있으면 기본값(출석·완료)으로 적는다
    const stK = rec ? S.statusOf(rec) : '';
    const hwK = rec ? S.hwOf(rec) : '';

    if (rec) {
      anyRec = true;
      lines.push('· 출결 : ' + (STATUS_KO[stK] || stK));
      if (stK === 'late') isLate = true;
      if (stK === 'absent') hasAbsent = true;
    }
    if (rec) {
      anyRec = true;
      if (hwK === 'done') lines.push('· 과제 : 완료 (꼼꼼하게 잘해왔어요!)');
      else if (hwK === 'partial') lines.push('· 과제 : 일부 완료 — 조금만 더 신경 써 주시면 좋겠어요.');
      else { lines.push('· 과제 : 미제출 — 다음 시간까지 꼭 챙겨올 수 있도록 격려 부탁드려요.'); hasMissingHw = true; }
    }
    if (rec && stK !== 'absent') {
      // 이름을 적은(시행한) 테스트 점수만 들어간다 — 빈 칸은 점수가 생기지 않으므로 어느 것도 출력되지 않는다
      [['word', wordLabel], ['reading', readingLabel], ['grammar', grammarLabel]].forEach(function (p) {
        const kind = p[0], label = p[1];
        if (!U.isScore(rec[kind])) return;
        anyRec = true;
        const sc = Number(rec[kind]);
        // v2.1.4: 과목별 통과 기준 점수 — 단어는 passWord, 리딩은 passReading, 문법은 passGrammar
        const kpass = S.passScoreOf(cls, kind);
        if (sc >= kpass) {
          lines.push('· ' + label + ' : ' + sc + '점 (통과 기준 ' + kpass + '점) — 통과! 잘했어요 👏');
        } else {
          lines.push('· ' + label + ' : ' + sc + '점 (통과 기준 ' + kpass + '점) — 기준까지 ' + (kpass - sc) + '점, 아쉽게 조금 모자랐어요. 재시로 꼭 마무리할게요.');
          retestOpen = true;
        }
      });
      rts.forEach(function (rt) {
        const kindName = S.kindNameKo(rt.testKind);
        if (rt.status === 'passed') {
          lines.push('· ' + kindName + ' 재시 : ' + seqText(rt.attempts) + ', ' + rt.passedRound + '차 만에 통과했어요! 끝까지 해낸 끈기가 정말 대견합니다 👏');
        } else if (rt.attempts && rt.attempts.length) {
          lines.push('· ' + kindName + ' 재시 : ' + seqText(rt.attempts) + ' — 아직 기준에 조금 못 미쳐 다시 도전할 예정이에요. 선생님이 옆에서 함께 챙기겠습니다.');
          retestOpen = true;
        }
      });
    }
    rtToday.forEach(function (rt) {
      const kindName = S.kindNameKo(rt.testKind);
      lines.push('· 지난 시험 재시(' + kindName + ') : ' + seqText(rt.attempts) + ', ' + rt.passedRound + '차 통과! 끝까지 마무리한 모습이 정말 대견해요 👏');
    });
    if (mk) {
      anyRec = true;
      if (mk.status === 'done') lines.push('· 보강 : 보강 완료' + (mk.scheduledAt ? ' (' + U.fmtLocalDateTimeKo(mk.scheduledAt) + ')' : ''));
      else if (mk.scheduledAt) lines.push('· 보강 안내 : ' + U.fmtLocalDateTimeKo(mk.scheduledAt) + (mk.method ? ' ' + mk.method : '') + ' 예정');
      else lines.push('· 보강 안내 : 결석한 수업은 보강 일정을 잡아 다시 안내드릴게요.');
    }
    if (!anyRec && !rts.length) lines.push('· 오늘은 따로 기록된 사항이 없어요.');

    const comment = (rec && (rec.comment || '').trim()) || '';
    if (comment) {
      lines.push('');
      lines.push('💬 선생님 한마디');
      lines.push(comment);
    }

    const close = [];
    if (hasAbsent) {
      if (mk && mk.status === 'done') close.push('오늘은 수업에 함께하지 못했지만 보강까지 잘 마무리했어요. 다음 시간에 더 반갑게 만나요!');
      else close.push('오늘은 수업에 함께하지 못해 보강으로 이어갈 수 있도록 챙기겠습니다. 편하신 시간을 알려주시면 일정을 맞춰드릴게요.');
    }
    if (retestOpen) close.push('재시는 아이가 끝까지 해낼 수 있도록 선생님이 옆에서 함께 챙기겠습니다. 가정에서도 따뜻한 응원 부탁드려요.');
    if (hasMissingHw) close.push('다음 시간까지 숙제를 마칠 수 있도록 한 번만 격려해 주세요.');
    if (isLate) close.push('오늘은 조금 늦게 등원했어요. 다음 시간에는 제시간에 반갑게 만날 수 있도록 함께 챙겨주세요.');
    close.push('따뜻한 관심과 응원 보내주셔서 늘 감사드립니다. 궁금하신 점은 언제든 편하게 연락 주세요. 좋은 하루 보내세요! 😊');

    lines.push('');
    lines.push(close.join(' '));
    lines.push('');
    lines.push((academy ? academy + ' · ' : '') + (teacher ? teacher + ' 선생님' : '담임 선생님') + ' 드림');
    return lines.join('\n').replace(/\n{3,}/g, '\n\n');
  };

  function scoreListLine(items) {
    if (!items || !items.length) return '';
    return items.map(function (x) { return U.fmtShort(x.date) + ' ' + x.score + '점'; }).join(' → ');
  }

  R.generateMonthly = function (st, cls, student, month, stats) {
    stats = stats || S.monthStats(cls, student, month);
    const set = st.settings || {};
    const academy = (set.academyName || '').trim();
    const teacher = (set.teacherName || '').trim();
    const name = student.name;
    const mLabel = U.monthLabel(month);
    const lines = [];
    lines.push('안녕하세요, ' + name + ' 학부모님! 🌿');
    lines.push((academy ? academy + ' ' : '') + cls.name + ' · ' + mLabel + ' 한 달 동안의 수업 이야기를 정리해 전해드립니다.');
    lines.push('');
    lines.push('📊 ' + mLabel + ' 한 달 요약');
    if (stats.attTotal) {
      lines.push('· 출석 : 출석 ' + stats.att.present + '회 · 지각 ' + stats.att.late + '회 · 결석 ' + stats.att.absent + '회 (출석률 ' + stats.attRate + '%)');
    } else {
      lines.push('· 출석 : 이번 달 기록된 출결이 없어요.');
    }
    if (stats.hwTotal) {
      lines.push('· 숙제 : 완료 ' + stats.hw.done + '회 · 미완 ' + stats.hw.partial + '회 · 미제출 ' + stats.hw.missing + '회 (수행률 ' + stats.hwRate + '%)');
    } else {
      lines.push('· 숙제 : 이번 달 기록된 과제가 없어요.');
    }

    lines.push('');
    lines.push('📝 단어 테스트');
    if (stats.word.count) {
      lines.push('· 평균 ' + stats.word.avg + '점 (응시 ' + stats.word.count + '회 · 최고 ' + stats.word.max + '점 · 최저 ' + stats.word.min + '점 · 통과 기준 ' + (stats.passWord !== undefined ? stats.passWord : stats.pass) + '점)');
      lines.push('· ' + scoreListLine(stats.word.list));
    } else {
      lines.push('· 이번 달 응시 기록이 없어요.');
    }

    lines.push('');
    lines.push('📖 리딩 테스트');
    if (stats.reading.count) {
      lines.push('· 평균 ' + stats.reading.avg + '점 (응시 ' + stats.reading.count + '회 · 최고 ' + stats.reading.max + '점 · 최저 ' + stats.reading.min + '점 · 통과 기준 ' + (stats.passReading !== undefined ? stats.passReading : stats.pass) + '점)');
      lines.push('· ' + scoreListLine(stats.reading.list));
    } else {
      lines.push('· 이번 달 응시 기록이 없어요.');
    }

    lines.push('');
    const gd = stats.grammarDaily || { count: 0 };
    const gParts = [];
    (stats.grammar || []).forEach(function (v, i) { if (U.isScore(v)) gParts.push((i + 1) + '회차 ' + v + '점'); });
    // 수업별 문법 테스트(수업 입력 → 테스트 → 문법) — 단어·리딩과 같은 형식
    if (gd.count || !gParts.length) {
      lines.push('✏️ 문법 테스트');
      if (gd.count) {
        lines.push('· 평균 ' + gd.avg + '점 (응시 ' + gd.count + '회 · 최고 ' + gd.max + '점 · 최저 ' + gd.min + '점 · 통과 기준 ' + (stats.passGrammar !== undefined ? stats.passGrammar : stats.pass) + '점)');
        lines.push('· ' + scoreListLine(gd.list));
      } else {
        lines.push('· 이번 달 응시 기록이 없어요.');
      }
    }
    // 예전 월 1~4회차 문법 시험(state.grammar) 기록이 실제로 남아 있을 때만 따로 보여 준다
    if (gParts.length) {
      lines.push('');
      lines.push('✏️ 문법 시험' + (gd.count ? ' (이전 회차 기록)' : ''));
      lines.push('· ' + gParts.join(' · ') + (stats.gAvg !== null ? ' (' + gParts.length + '회 평균 ' + stats.gAvg + '점)' : ''));
    }

    lines.push('');
    lines.push('✨ 재시와 보강');
    let extra = 0;
    stats.passedRt.forEach(function (rt) {
      extra++;
      const kindName = S.kindNameKo(rt.testKind);
      lines.push('· ' + kindName + ' 재시 : ' + U.fmtShort(rt.examDate) + ' 시험 — ' + seqText(rt.attempts) + ', ' + rt.passedRound + '차 만에 통과! 👏');
    });
    stats.mkDone.forEach(function (m) {
      extra++;
      lines.push('· 보강 : ' + U.fmtShort(m.absentDate) + ' 결석 → ' + (m.scheduledAt ? U.fmtLocalDateTimeKo(m.scheduledAt) : U.fmtShort(m.doneDate || m.absentDate)) + (m.method ? ' ' + m.method + ' 완료' : ' 보강 완료'));
    });
    if (!extra) lines.push('· 이번 달에는 끝낸 재시·보강이 없어요.');
    if (stats.openRt.length) lines.push('· 진행 중인 재시 : ' + stats.openRt.length + '건 — 다음 달에도 끝까지 함께 챙기겠습니다.');
    if (stats.mkPending.length) lines.push('· 보강 예정 : ' + stats.mkPending.length + '건');

    if (stats.lessons.length) {
      lines.push('');
      lines.push('📚 이번 달 수업 진도');
      stats.lessons.forEach(function (l) { lines.push('· ' + U.fmtShort(l.date) + ' ' + l.topic); });
    }

    // v2.0.2: 마무리 인사말은 성적표 안 '선생님 한마디'와 같은 공용 함수(monthlyClosingText)로 만든다
    const closing = R.monthlyClosingText({
      at: { p: stats.att.present, l: stats.att.late, a: stats.att.absent, r: stats.attRate },
      hw: { r: stats.hwRate },
      passedRt: stats.passedRt, openRt: stats.openRt, mkPending: stats.mkPending
    }, { ac: academy, tn: teacher });

    lines.push('');
    lines.push(closing.text);
    lines.push('');
    lines.push(closing.signoff);
    return lines.join('\n').replace(/\n{3,}/g, '\n\n');
  };

  // 월간 리포트 상세(단어·리딩·문법 날짜별 점수 목록, 예전 문법 1~4회차, 출결·과제, 재시·보강 이력, 월 진도)
  // → 학부모 전용 링크(payload.d)와 리포트 화면이 같은 구조를 함께 쓴다.
  // meta: { n: 학생명, cn: 반 이름, m: 'YYYY-MM', tn: 담당 선생님, ac: 학원명 } — 성적표 머리글
  R.monthlyDetail = function (stats, meta) {
    const pass = stats.pass;
    // v2.1.4: 과목별 통과 기준 점수(예전 페이로드는 pass 하나만 있음 → pass로 대체)
    const pw = (stats.passWord !== undefined && stats.passWord !== null) ? Number(stats.passWord) : pass;
    const pr = (stats.passReading !== undefined && stats.passReading !== null) ? Number(stats.passReading) : pass;
    const pg = (stats.passGrammar !== undefined && stats.passGrammar !== null) ? Number(stats.passGrammar) : pass;
    const gd = stats.grammarDaily || { count: 0, avg: null, max: null, min: null, list: [] };
    function item(x, name, kpass) {
      // v2.0.1: n(시험범위) · rt(재시 결과) — 예전 데이터에는 없으므로 빈 문자열로 채운다
      return { d: x.date, s: x.score, ok: Number(x.score) >= kpass, n: x.n || name || '', rt: x.rt || '' };
    }
    const out = {
      pass: pass, pw: pw, pr: pr, pg: pg,
      at: { p: stats.att.present, l: stats.att.late, a: stats.att.absent, r: stats.attRate },
      hw: { d: stats.hw.done, p: stats.hw.partial, m: stats.hw.missing, r: stats.hwRate },
      word: {
        c: stats.word.count, avg: stats.word.avg, max: stats.word.max, min: stats.word.min,
        items: (stats.word.list || []).map(function (x) { return item(x, '', pw); })
      },
      reading: {
        c: stats.reading.count, avg: stats.reading.avg, max: stats.reading.max, min: stats.reading.min,
        items: (stats.reading.list || []).map(function (x) { return item(x, '', pr); })
      },
      grammarDaily: {
        c: gd.count, avg: gd.avg, max: gd.max, min: gd.min,
        items: (gd.list || []).map(function (x) { return item(x, x.name || '', pg); })
      },
      grammar: stats.grammar.map(function (v) { return U.isScore(v) ? Number(v) : null; }),
      gAvg: stats.gAvg,
      passedRt: stats.passedRt.map(function (rt) {
        return { k: S.kindNameKo(rt.testKind), d: rt.examDate, t: seqText(rt.attempts), r: rt.passedRound };
      }),
      openRt: stats.openRt.map(function (rt) {
        return { k: S.kindNameKo(rt.testKind), d: rt.examDate, t: seqText(rt.attempts) || '재시 전' };
      }),
      mkDone: stats.mkDone.map(function (m) {
        return { d: (m.doneDate || m.absentDate), a: m.absentDate, s: m.scheduledAt || '', m: m.method || '' };
      }),
      mkPending: stats.mkPending.map(function (m) { return { a: m.absentDate, s: m.scheduledAt || '', m: m.method || '' }; }),
      lessons: stats.lessons.map(function (l) { return { d: l.date, t: l.topic }; })
    };
    if (meta) out.h = { n: meta.n || '', cn: meta.cn || '', m: meta.m || '', tn: meta.tn || '', ac: meta.ac || '' };
    return out;
  };

  // v2.0.2: 성적표 아래 '선생님 한마디' 문구 — 월간 리포트 마무리 인사말과 같은 규칙의 공용 함수.
  //   상세 데이터(d: at · hw · passedRt · openRt · mkPending)만으로 문구를 다시 만들므로
  //   예전 링크(payload.d · h 없음)에서도 그대로 동작한다.
  R.monthlyClosingText = function (d, hdr) {
    d = d || {}; hdr = hdr || {};
    const at = d.at || {}, hw = d.hw || {};
    const attTotal = (Number(at.p) || 0) + (Number(at.l) || 0) + (Number(at.a) || 0);
    const attRate = (at.r === null || at.r === undefined) ? null : Number(at.r);
    const hwRate = (hw.r === null || hw.r === undefined) ? null : Number(hw.r);
    const passedRt = d.passedRt || [], openRt = d.openRt || [], mkPending = d.mkPending || [];
    const lines = [];
    if (passedRt.length) lines.push('재시도 포기하지 않고 끝까지 마무리해 준 모습이 정말 대견합니다.');
    if (openRt.length) lines.push('아직 마무리 중인 재시는 다음 달에도 선생님이 함께 챙기겠습니다.');
    if (mkPending.length) lines.push('보강 예정인 수업은 일정을 맞춰 꼭 함께 하겠습니다.');
    if (attTotal && attRate !== null && attRate >= 90 && (hwRate === null || hwRate >= 80)) lines.push('한 달 동안 수업과 숙제를 성실하게 챙겨 준 덕분에 좋은 흐름을 이어갔어요.');
    if (attTotal && attRate !== null && attRate < 80) lines.push('다음 달에는 결석 없이 수업에 함께할 수 있도록 일정을 함께 살펴봐 주세요.');
    lines.push('따뜻한 관심과 응원 보내주셔서 늘 감사드립니다. 궁금하신 점은 언제든 편하게 연락 주세요. 😊');
    const academy = String(hdr.ac || '').trim();
    const teacher = String(hdr.tn || hdr.t || '').trim();
    const signoff = (academy ? academy + ' · ' : '') + (teacher ? teacher + ' 선생님' : '담임 선생님') + ' 드림';
    return { lines: lines, text: lines.join(' '), signoff: signoff };
  };

  // v2.0.2: 성적표 시트 — 사용자가 보낸 사진 양식 그대로
  //   머리글(성적표 · 학생이름 · 담당선생님) + 3단 표(■단어 날짜/DAY/점수, ■리딩 날짜/시험범위/점수, ■문법 날짜/시험범위/점수)
  //   각 칸은 '점수' 와 '재시' 두 줄. 문법 표 아래 서명란 대신 '선생님 한마디'(마무리 인사말 + 서명).
  //   예전 링크(payload.d)에는 n · rt · h 가 없을 수 있으므로 모두 빈 값으로 버틴다.
  R.monthlySheetHtml = function (d, ctx) {
    d = d || {}; ctx = ctx || {};
    const hdr = Object.assign({}, ctx, d.h || {});
    const pass = (d.pass !== undefined && d.pass !== null) ? Number(d.pass) : 80;
    // v2.1.4: 성적표 과목별 통과 판정 — 과목별 기준(pw·pr·pg)이 있으면 그 값으로, 예전 링크는 pass 하나로
    function passOf(kind) {
      const v = kind === 'word' ? d.pw : kind === 'reading' ? d.pr : kind === 'grammar' ? d.pg : undefined;
      return (v !== undefined && v !== null) ? Number(v) : pass;
    }
    const MIN_ROWS = 7;
    const wItems = (d.word && d.word.items) || [];
    const rItems = (d.reading && d.reading.items) || [];
    const gItems = (d.grammarDaily && d.grammarDaily.items) || [];
    // 세 표의 줄 수를 맞춘다. 단어·리딩은 문법 표 아래 '선생님 한마디' 상자 높이만큼(4줄) 더 길게 빈 줄을 두어
    // 세 단이 같은 아래선에서 끝나게 한다(사진 속 성적표 양식처럼). 좁은 화면에서는 빈 줄을 숨긴다.
    const ROWS = Math.max(MIN_ROWS, wItems.length, rItems.length, gItems.length);
    function dateCell(date) {
      const s = U.fmtShort(date);
      const m = /^(\d+\/\d+)\s*\((\S)\)$/.exec(s);
      if (!m) return '<b>' + U.esc(s) + '</b>';
      return '<b>' + U.esc(m[1]) + '</b><i>' + U.esc(m[2]) + '</i>';
    }
    function col(title, kind, th2, obj) {
      const items = (obj && obj.items) || [];
      const n = kind === 'grammar' ? ROWS : ROWS + 4;
      let t = '<section class="ss-col ss-col-' + kind + '"><div class="ss-col-head"><span class="ss-bar" aria-hidden="true">■</span><b>' + title + '</b>';
      if (obj && obj.c) t += '<span class="ss-col-sum">평균 ' + obj.avg + '점 · ' + obj.c + '회</span>';
      t += '</div><table class="ss-table"><colgroup><col class="ss-c-date"><col class="ss-c-scope"><col class="ss-c-kind"><col class="ss-c-val"></colgroup>'
        + '<thead><tr><th>날짜</th><th>' + th2 + '</th><th colspan="2">점수</th></tr></thead><tbody>';
      for (let i = 0; i < n; i++) {
        const x = items[i];
        if (!x) {
          t += '<tr class="ss-row-a ss-blank ss-filler"><td rowspan="2" class="ss-date"></td><td rowspan="2" class="ss-scope"></td><th class="ss-kind">점수</th><td class="ss-val"></td></tr>'
            + '<tr class="ss-row-b ss-blank ss-filler"><th class="ss-kind">재시</th><td class="ss-val"></td></tr>';
          continue;
        }
        const ok = (x.ok === undefined || x.ok === null) ? (Number(x.s) >= passOf(kind)) : !!x.ok;
        const nTxt = x.n || '';
        const rt = x.rt || '';
        const rtCls = !rt ? '' : (rt.indexOf('통과') >= 0 ? ' pass' : ' open');
        t += '<tr class="ss-row-a"><td rowspan="2" class="ss-date">' + dateCell(x.d) + '</td><td rowspan="2" class="ss-scope">' + U.esc(nTxt) + '</td><th class="ss-kind">점수</th><td class="ss-val ' + (ok ? 'pass' : 'fail') + '">' + U.esc(x.s) + '</td></tr>'
          + '<tr class="ss-row-b"><th class="ss-kind">재시</th><td class="ss-val rt' + rtCls + '">' + U.esc(rt) + '</td></tr>';
      }
      t += '</tbody></table></section>';
      return t;
    }
    const subParts = [];
    if (hdr.m) subParts.push(U.monthLabel(hdr.m));
    if (hdr.cn) subParts.push(hdr.cn);
    let h = '<section class="ss-sheet" aria-label="성적표">';
    h += '<header class="ss-head"><div class="ss-head-title"><h2>성적표</h2>' + (subParts.length ? '<div class="ss-head-sub">' + U.esc(subParts.join(' · ')) + '</div>' : '') + '</div>'
      + '<div class="ss-head-info">'
      + '<div class="ss-info-row"><span>학생이름</span><b>' + U.esc(hdr.n || '') + '</b></div>'
      + '<div class="ss-info-row"><span>담당선생님</span><b>' + U.esc(hdr.tn || hdr.t || '') + '</b></div>'
      + '</div></header>';
    const closing = R.monthlyClosingText(d, hdr);
    h += '<div class="ss-cols">';
    h += col('단어', 'word', 'DAY', d.word);
    h += col('리딩', 'reading', '시험범위', d.reading);
    h += '<div class="ss-col-wrap">' + col('문법', 'grammar', '시험범위', d.grammarDaily)
      + '<div class="ss-note"><div class="ss-note-head"><span class="ss-bar" aria-hidden="true">■</span><b>선생님 한마디</b></div>'
      + '<p class="ss-note-text">' + U.esc(closing.text) + '</p>'
      + '<div class="ss-note-sign">' + U.esc(closing.signoff) + '</div></div></div>';
    h += '</div></section>';
    return h;
  };

  // 성적표 아래 상세(출결·과제 · 재시·보강 · 이전 회차 문법 · 이번 달 수업 진도)
  R.monthlyBodyHtml = function (d) {
    if (!d) return '';
    let h = '<div class="mbreak">';
    // 예전 월 1~4회차 문법 시험(state.grammar) 기록이 남아 있을 때만 성적표 아래에 따로 보여 준다
    const hasLegacyGrammar = !!(d.grammar && d.grammar.some(function (v) { return v !== null && v !== undefined; }));
    if (hasLegacyGrammar) {
      h += '<div class="mb-block"><div class="mb-head"><b>문법 시험 <small>(이전 회차 기록)</small></b>' + (d.gAvg !== null && d.gAvg !== undefined ? '<span class="mb-sum">평균 ' + d.gAvg + '점</span>' : '') + '</div><div class="mb-chips">';
      (d.grammar || []).forEach(function (v, i) {
        h += (v === null || v === undefined)
          ? '<span class="mb-chip none"><i>' + (i + 1) + '회</i> —</span>'
          : '<span class="mb-chip round"><i>' + (i + 1) + '회</i> ' + v + '점</span>';
      });
      h += '</div></div>';
    }
    h += '<div class="mb-row">';
    // 출결·과제
    const at = d.at || {}, hw = d.hw || {};
    h += '<div class="mb-block"><div class="mb-head"><b>출결 · 과제</b></div><div class="mb-lines">'
      + '<span>출석 ' + at.p + ' · 지각 ' + at.l + ' · 결석 ' + at.a + (at.r !== null && at.r !== undefined ? ' <b>(출석률 ' + at.r + '%)</b>' : '') + '</span>'
      + '<span>과제 완료 ' + hw.d + ' · 미완 ' + hw.p + ' · 미제출 ' + hw.m + (hw.r !== null && hw.r !== undefined ? ' <b>(수행률 ' + hw.r + '%)</b>' : '') + '</span>'
      + '</div></div>';
    // 재시·보강
    h += '<div class="mb-block"><div class="mb-head"><b>재시 · 보강</b></div><div class="mb-lines">';
    let extra = 0;
    (d.passedRt || []).forEach(function (rt) {
      extra++;
      h += '<span>· ' + rt.k + ' 재시 ' + U.fmtShort(rt.d) + ' — ' + U.esc(rt.t) + ', ' + rt.r + '차 통과 👏</span>';
    });
    (d.openRt || []).forEach(function (rt) {
      extra++;
      h += '<span>· ' + rt.k + ' 재시 ' + U.fmtShort(rt.d) + ' — ' + U.esc(rt.t) + ' (진행 중)</span>';
    });
    (d.mkDone || []).forEach(function (m) {
      extra++;
      h += '<span>· 보강 ' + U.fmtShort(m.d) + ' — ' + (m.s ? U.esc(U.fmtLocalDateTimeKo(m.s)) : U.fmtShort(m.a)) + (m.m ? ' ' + U.esc(m.m) : '') + ' 완료</span>';
    });
    (d.mkPending || []).forEach(function (m) {
      extra++;
      h += '<span>· 보강 예정 ' + U.fmtShort(m.a) + ' 결석' + (m.s ? ' → ' + U.esc(U.fmtLocalDateTimeKo(m.s)) : ' (일정 미정)') + '</span>';
    });
    if (!extra) h += '<span class="mb-none">이번 달 재시·보강 기록이 없어요.</span>';
    h += '</div></div>';
    h += '</div>';
    // 월 진도
    h += '<div class="mb-block"><div class="mb-head"><b>이번 달 수업 진도</b><span class="mb-sum">' + (d.lessons ? d.lessons.length : 0) + '회</span></div><div class="mb-lines">';
    if (d.lessons && d.lessons.length) d.lessons.forEach(function (l) { h += '<span>· ' + U.fmtShort(l.d) + ' ' + U.esc(l.t) + '</span>'; });
    else h += '<span class="mb-none">이번 달 기록된 진도가 없어요.</span>';
    h += '</div></div>';
    h += '</div>';
    return h;
  };

  // 월간 상세를 화면용 HTML로 (교사 리포트 카드 · 학부모 전용 링크 공용)
  R.monthlyDetailHtml = function (d, ctx) {
    if (!d) return '';
    return R.monthlySheetHtml(d, ctx) + R.monthlyBodyHtml(d);
  };

  // 학부모 전용 링크에 담을(그 학생·그 리포트 내용만) 데이터
  R.dailyPayload = function (st, cls, student, date, text) {
    const set = st.settings || {};
    return {
      v: 1, k: 'd', ac: (set.academyName || '').trim(), tn: (set.teacherName || '').trim(),
      cn: cls.name, n: student.name, d: date, text: text
    };
  };

  R.monthlyPayload = function (st, cls, student, month, stats, text) {
    const set = st.settings || {};
    return {
      v: 1, k: 'm', ac: (set.academyName || '').trim(), tn: (set.teacherName || '').trim(),
      cn: cls.name, n: student.name, m: month, text: text,
      s: {
        at: [stats.att.present, stats.att.late, stats.att.absent, stats.attRate],
        hw: [stats.hw.done, stats.hw.partial, stats.hw.missing, stats.hwRate],
        w: [stats.word.count, stats.word.avg, stats.word.max, stats.word.min],
        r: [stats.reading.count, stats.reading.avg, stats.reading.max, stats.reading.min],
        gd: [stats.grammarDaily.count, stats.grammarDaily.avg, stats.grammarDaily.max, stats.grammarDaily.min],
        g: stats.grammar.map(function (v) { return U.isScore(v) ? Number(v) : null; }),
        ga: stats.gAvg,
        pr: stats.passedRt.length, or: stats.openRt.length, md: stats.mkDone.length, mp: stats.mkPending.length
      },
      d: R.monthlyDetail(stats, {
        n: student.name, cn: cls.name, m: month,
        tn: (set.teacherName || '').trim(), ac: (set.academyName || '').trim()
      })
    };
  };

  // 알림톡 템플릿 변수 (#{학생명} 등)
  R.alimtalkVars = function (st, cls, student, text, link) {
    const set = st.settings || {};
    return {
      '#{학생명}': student.name,
      '#{반}': cls.name,
      '#{학원명}': (set.academyName || ''),
      '#{선생님}': (set.teacherName || ''),
      '#{내용}': text,
      '#{링크}': link || ''
    };
  };
})();
