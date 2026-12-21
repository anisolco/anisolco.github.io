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
    const pass = S.passScore(cls);
    const set = st.settings || {};
    const academy = (set.academyName || '').trim();
    const teacher = (set.teacherName || '').trim();
    const name = student.name;
    const wordLabel = S.wordLabel(les);
    const readingLabel = S.readingLabel(les);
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
    lines.push(les && (les.topic || '').trim() ? '· ' + les.topic.trim() : '· 오늘 수업은 복습·문제 풀이로 진행했어요.');
    lines.push('');
    lines.push('📝 다음 숙제 안내');
    lines.push(les && (les.homework || '').trim() ? '· ' + les.homework.trim() : '· 다음 시간까지 챙겨야 할 숙제는 없습니다.');
    lines.push('');
    lines.push('✅ ' + name + ' 학생 오늘 기록');

    let anyRec = false, retestOpen = false, hasAbsent = false, hasMissingHw = false, isLate = false;

    if (rec && rec.status) {
      anyRec = true;
      lines.push('· 출결 : ' + (STATUS_KO[rec.status] || rec.status));
      if (rec.status === 'late') isLate = true;
      if (rec.status === 'absent') hasAbsent = true;
    }
    if (rec && rec.hw) {
      anyRec = true;
      if (rec.hw === 'done') lines.push('· 과제 : 완료 (꼼꼼하게 잘해왔어요!)');
      else if (rec.hw === 'partial') lines.push('· 과제 : 일부 완료 — 조금만 더 신경 써 주시면 좋겠어요.');
      else { lines.push('· 과제 : 미제출 — 다음 시간까지 꼭 챙겨올 수 있도록 격려 부탁드려요.'); hasMissingHw = true; }
    }
    if (rec && rec.status !== 'absent') {
      [['word', wordLabel], ['reading', readingLabel]].forEach(function (p) {
        const kind = p[0], label = p[1];
        if (!U.isScore(rec[kind])) return;
        anyRec = true;
        const sc = Number(rec[kind]);
        if (sc >= pass) {
          lines.push('· ' + label + ' : ' + sc + '점 (통과 기준 ' + pass + '점) — 통과! 잘했어요 👏');
        } else {
          lines.push('· ' + label + ' : ' + sc + '점 (통과 기준 ' + pass + '점) — 기준까지 ' + (pass - sc) + '점, 아쉽게 조금 모자랐어요. 재시로 꼭 마무리할게요.');
          retestOpen = true;
        }
      });
      rts.forEach(function (rt) {
        const kindName = rt.testKind === 'reading' ? '리딩' : '단어';
        if (rt.status === 'passed') {
          lines.push('· ' + kindName + ' 재시 : ' + seqText(rt.attempts) + ', ' + rt.passedRound + '차 만에 통과했어요! 끝까지 해낸 끈기가 정말 대견합니다 👏');
        } else if (rt.attempts && rt.attempts.length) {
          lines.push('· ' + kindName + ' 재시 : ' + seqText(rt.attempts) + ' — 아직 기준에 조금 못 미쳐 다시 도전할 예정이에요. 선생님이 옆에서 함께 챙기겠습니다.');
          retestOpen = true;
        }
      });
    }
    rtToday.forEach(function (rt) {
      const kindName = rt.testKind === 'reading' ? '리딩' : '단어';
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
    if (stats.word.count) {
      lines.push('· 단어 테스트 : 평균 ' + stats.word.avg + '점 (응시 ' + stats.word.count + '회 · 최고 ' + stats.word.max + '점 · 최저 ' + stats.word.min + '점)');
    } else {
      lines.push('· 단어 테스트 : 이번 달 응시 기록이 없어요.');
    }
    if (stats.reading.count) {
      lines.push('· 리딩 테스트 : 평균 ' + stats.reading.avg + '점 (응시 ' + stats.reading.count + '회 · 최고 ' + stats.reading.max + '점 · 최저 ' + stats.reading.min + '점)');
    } else {
      lines.push('· 리딩 테스트 : 이번 달 응시 기록이 없어요.');
    }
    const gParts = [];
    stats.grammar.forEach(function (v, i) { if (U.isScore(v)) gParts.push((i + 1) + '회차 ' + v + '점'); });
    if (gParts.length) {
      lines.push('· 문법 시험 : ' + gParts.join(' · ') + (stats.gAvg !== null ? ' (' + gParts.length + '회 평균 ' + stats.gAvg + '점)' : ''));
    } else {
      lines.push('· 문법 시험 : 이번 달 실시한 문법 시험이 없어요.');
    }

    lines.push('');
    lines.push('✨ 재시와 보강');
    let extra = 0;
    stats.passedRt.forEach(function (rt) {
      extra++;
      const kindName = rt.testKind === 'reading' ? '리딩' : '단어';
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

    const close = [];
    if (stats.passedRt.length) close.push('재시도 포기하지 않고 끝까지 마무리해 준 모습이 정말 대견합니다.');
    if (stats.openRt.length) close.push('아직 마무리 중인 재시는 다음 달에도 선생님이 함께 챙기겠습니다.');
    if (stats.mkPending.length) close.push('보강 예정인 수업은 일정을 맞춰 꼭 함께 하겠습니다.');
    if (stats.attTotal && stats.attRate >= 90 && (stats.hwRate === null || stats.hwRate >= 80)) close.push('한 달 동안 수업과 숙제를 성실하게 챙겨 준 덕분에 좋은 흐름을 이어갔어요.');
    if (stats.attTotal && stats.attRate < 80) close.push('다음 달에는 결석 없이 수업에 함께할 수 있도록 일정을 함께 살펴봐 주세요.');
    close.push('따뜻한 관심과 응원 보내주셔서 늘 감사드립니다. 궁금하신 점은 언제든 편하게 연락 주세요. 😊');

    lines.push('');
    lines.push(close.join(' '));
    lines.push('');
    lines.push((academy ? academy + ' · ' : '') + (teacher ? teacher + ' 선생님' : '담임 선생님') + ' 드림');
    return lines.join('\n').replace(/\n{3,}/g, '\n\n');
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
        g: stats.grammar.map(function (v) { return U.isScore(v) ? Number(v) : null; }),
        ga: stats.gAvg,
        pr: stats.passedRt.length, or: stats.openRt.length, md: stats.mkDone.length, mp: stats.mkPending.length
      }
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
