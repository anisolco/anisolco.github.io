/* 말하면 사물이 뜨는 배경 — 역방향 사전 매칭기
 * 형태소 분석기 없이, 인식된 문장에서 조사·수식어를 떼어 사전 표제어/별칭과 맞춥니다.
 * 브라우저(window.TalkMatch)와 Node(require) 양쪽에서 씁니다.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TalkMatch = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* 조사·어미 — 긴 것부터 잘라야 '에서는'이 '서'로 잘리지 않습니다. */
  const JOSA = [
    '에서는', '에게서', '으로부터', '한테서', '이라고는', '이라는', '이라도',
    '으로는', '에서도', '에게는', '이란', '라는', '이라면', '이라고', '이며',
    '에서', '에게', '한테', '으로', '이랑', '이야', '이에요', '입니다', '이다',
    '인데', '이고', '이면', '부터', '까지', '처럼', '보다', '마다', '조차',
    '마저', '밖에', '이나', '든지', '든가', '께서', '들이', '들을', '들은',
    '으로서', '으로써', '이랑은', '적으로', '인지', '인가', '하고', '해야',
    '해요', '합니다', '했어요', '한다', '와', '과', '은', '는', '이', '가',
    '을', '를', '의', '에', '도', '만', '랑', '나', '야', '요', '인', '께',
    '쯤', '로', '해', '한', '적'
  ].sort((a, b) => b.length - a.length);

  /* 관형어·수식어 — 앞에 붙은 '그/저/한/두' 같은 말을 뗍니다. */
  const DET = [
    '우리', '저희', '이런', '그런', '저런', '어떤', '무슨', '모든', '각각',
    '한', '두', '세', '네', '몇', '내', '제', '이', '그', '저', '요', '온'
  ].sort((a, b) => b.length - a.length);

  /* 서술어·기능어만 있는 토큰 — 사물로 띄우지 않습니다. */
  const STOP = new Set([
    '해요', '해야', '했다', '했어요', '합니다', '하는', '하고', '해서', '하여',
    '이다', '이에요', '예요', '인지', '이며', '있어', '있어요', '없어', '없어요',
    '그리고', '그런데', '하지만', '그래서', '너무', '정말', '진짜', '아주',
    '많이', '조금', '다시', '그냥', '이제', '지금', '여기', '거기', '저기',
    '이거', '그거', '저거', '뭐', '뭘', '무엇', '같아', '같아요', '좋아', '좋아요'
  ]);

  const SINGLE_DET = new Set(['이', '그', '저', '한', '두', '세', '네', '몇', '내', '제', '요', '온']);

  const CATS = ['obj', 'animal', 'food', 'nature', 'place', 'transport', 'people',
    'body', 'feeling', 'money', 'digital', 'sport', 'school', 'fashion', 'abstract'];

  function buildIndex(nouns) {
    const map = new Map();
    for (const it of nouns) {
      const keys = [it.w].concat(it.a || []);
      for (const k of keys) {
        const key = String(k).trim();
        if (!key) continue;
        if (!map.has(key)) map.set(key, it); // 먼저 등록된 표제어가 이깁니다(중복 방지)
      }
    }
    return map;
  }

  /* 붙어 있는 조사·어미를 모두 후보로 만듭니다(두 단계까지, 긴 것 우선). */
  function suffixCandidates(t, depth, out, seen) {
    for (const s of JOSA) {
      if (t.length > s.length && t.endsWith(s)) {
        const rest = t.slice(0, t.length - s.length);
        if (!seen.has(rest)) {
          seen.add(rest);
          out.push(rest);
          if (depth > 0) suffixCandidates(rest, depth - 1, out, seen);
        }
      }
    }
    return out;
  }

  function stripPrefix(t, list) {
    for (const s of list) {
      if (t.length > s.length && t.startsWith(s)) return t.slice(s.length);
    }
    return null;
  }

  /* 한 토큰에서 사전에 있는 표제어를 찾습니다. */
  function lookupToken(tok, index) {
    if (!tok) return null;
    if (SINGLE_DET.has(tok)) return null;          // '이/그/한' 같은 관형어 하나는 무시
    if (STOP.has(tok)) return null;                // 서술어 어미만 있는 토큰은 무시

    const tries = [tok];
    const seen = new Set([tok]);
    suffixCandidates(tok, 2, tries, seen);

    const noDet = stripPrefix(tok, DET);
    if (noDet) {
      tries.push(noDet);
      suffixCandidates(noDet, 2, tries, seen);
    }

    // 긴(구체적인) 후보부터 — '고양이'가 '고양'보다 먼저
    const sorted = tries.slice().sort((a, b) => b.length - a.length || (a === tok ? -1 : 1));
    for (const t of sorted) {
      if (STOP.has(t)) continue;
      if (index.has(t)) return { entry: index.get(t), said: t };
    }
    return null;
  }

  function tokenize(text) {
    return String(text || '')
      .replace(/[^\uAC00-\uD7A3\u3131-\u318Ea-zA-Z0-9]+/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
  }

  /* 문장 → [{ w, said, e, c }] (표제어 기준 중복 제거) */
  function extract(text, index) {
    const out = [];
    const seen = new Set();
    for (const tok of tokenize(text)) {
      const hit = lookupToken(tok, index);
      if (!hit) continue;
      const key = hit.entry.w;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ w: hit.entry.w, said: hit.said, e: hit.entry.e, c: hit.entry.c });
    }
    return out;
  }

  /* 배경 테마 전환 — 깜빡임 방지(히스테리시스)
   * recentCats: 최근 인식된 분류 배열(오래된 것 → 최신), 최대 5개
   * 규칙: 최근 5개 중 최다 분류로만 전환. 새 분류가 3개 이상이면 바로,
   *       2개여도 지금 테마의 개수보다 많으면 전환. 추상은 2개부터.
   */
  function pickThemeCategory(recentCats, current) {
    const recent = (recentCats || []).slice(-5);
    if (!recent.length) return current || 'default';
    const counts = {};
    recent.forEach((c) => { counts[c] = (counts[c] || 0) + 1; });

    let best = null, bestN = 0, bestIdx = -1;
    recent.forEach((c, i) => {
      const n = counts[c];
      if (n > bestN || (n === bestN && i > bestIdx)) { best = c; bestN = n; bestIdx = i; }
    });
    if (!best) return current || 'default';
    if (!current || current === 'default') return bestN >= 2 ? best : (current || 'default');
    if (best === current) return current;

    const curN = counts[current] || 0;
    const need = best === 'abstract' ? 2 : 3;
    if (bestN >= need) return best;
    if (bestN >= 2 && bestN > curN) return best;
    return current;
  }

  return {
    JOSA, DET, CATS,
    buildIndex, lookupToken, tokenize, extract, pickThemeCategory
  };
});
