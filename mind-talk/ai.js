/* 말로그 — AI 대화 엔진 (규칙 기반)
 * ============================================================================
 *  이 파일은 "갈아끼우는 부품"이다. 앱은 아래 세 함수만 호출한다.
 *
 *    nextQuestion(state)        → 다음에 AI가 할 질문 { id, text, category, topic, kind }
 *    followUp(utterance, state) → 사용자 말을 물고 늘어지는 후속 질문 (문자열)
 *    summarize(session)         → 대화를 주제 카드 3~5개로 정리
 *
 *  지금은 LLM 없이 사전 + 템플릿으로 돌아간다. 나중에 LLM을 붙일 때는
 *  이 세 함수의 내부만 fetch(...) 로 바꾸면 app.js 는 손대지 않아도 된다.
 *  (state 에는 지금까지 쓴 질문 id, 최근 템플릿 id, 지난 카드 등 대화 맥락이
 *   그대로 들어오므로 그대로 프롬프트에 넣을 수 있게 설계했다.)
 * ============================================================================
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./data/topics.js'), require('./data/questions.js'), require('./data/followups.js'));
  } else {
    root.MT_AI = factory(root.MT_TOPICS, root.MT_QUESTIONS, root.MT_FOLLOWUPS);
  }
})(typeof self !== 'undefined' ? self : this, function (TOPIC_DATA, QUESTION_DATA, FOLLOWUP_DATA) {
  var TOPICS = TOPIC_DATA.TOPICS;
  var CATEGORY_TOPIC = TOPIC_DATA.CATEGORY_TOPIC;
  var QUESTIONS = QUESTION_DATA.QUESTIONS;
  var TEMPLATES = FOLLOWUP_DATA.TEMPLATES;
  var FALLBACKS = FOLLOWUP_DATA.FALLBACKS;

  // ── 한국어 토큰 다듬기 ────────────────────────────────────────────────
  var SUFFIX = [
    '이었습니다', '았습니다', '었습니다', '했습니다', '하겠습니다', '입니다', '습니다',
    '이에요', '예요', '였어요', '했어요', '았어요', '었어요', '겠어요', '더라고요', '거든요',
    '잖아요', '인가요', '인데요', '더라', '했어', '했고', '해서', '하니까', '하는데', '한다',
    '했다', '하다', '으로', '에서', '에게', '한테', '부터', '까지', '처럼', '보다', '마다',
    '이나', '라고', '라는', '이며', '이랑', '들', '은', '는', '이', '가', '을', '를', '의',
    '에', '도', '과', '와', '로', '께', '만', '야', '아', '여', '요', '죠', '네'
  ];
  var STOP = {
    '그리고': 1, '그래서': 1, '그런데': 1, '근데': 1, '하지만': 1, '그냥': 1, '진짜': 1,
    '너무': 1, '완전': 1, '되게': 1, '정말': 1, '조금': 1, '많이': 1, '좀': 1, '이제': 1,
    '아직': 1, '다시': 1, '계속': 1, '역시': 1, '약간': 1, '거의': 1, '매우': 1, '제일': 1,
    '가장': 1, '오늘': 1, '어제': 1, '내일': 1, '모레': 1, '이번': 1, '지난': 1, '다음': 1,
    '때문': 1, '생각': 1, '사람': 1, '시간': 1, '정도': 1, '경우': 1, '부분': 1, '느낌': 1,
    '얘기': 1, '이야기': 1, '것': 1, '거': 1, '수': 1, '때': 1, '등': 1, '및': 1, '그': 1,
    '저': 1, '나': 1, '너': 1, '우리': 1, '내가': 1, '제가': 1, '나는': 1, '저는': 1,
    '있어': 1, '있었': 1, '없어': 1, '없었': 1, '같아': 1, '같은': 1, '하는': 1, '합니다': 1,
    '해요': 1, '입니다': 1, '이에요': 1, '예요': 1, '인데': 1, '는데': 1, '니까': 1,
    '어서': 1, '지만': 1, '면서': 1, '한번': 1, '이거': 1, '그거': 1, '저거': 1, '뭐': 1,
    '왜': 1, '좀더': 1, '대충': 1, '그때': 1, '요즘': 1, '아무': 1, '다': 1, '안': 1, '못': 1,
    '잘': 1, '더': 1, '덜': 1, '혼자': 1, '같이': 1, '다시는': 1,
    '됐대': 1, '됐다': 1, '했대': 1, '이래': 1, '그래': 1, '이랬': 1, '그랬': 1, '뭐라': 1
  };
  var BAD_ENDINGS = ['했', '해', '하', '된', '되', '있', '없', '같', '싶', '었', '았', '겠', '지', '네', '군', '죠', '요', '어', '여', '서', '져', '돼', '됐', '우', '게', '데', '면', '려', '러', '며', '고', '까', '나', '든', '르', '거', '찮', '랬', '냐', '자'];
  var BAD_END_ALLOW = { '단어': 1, '친구': 1, '나이': 1, '회사': 1, '주소': 1, '겨우': 1 };

  var DICT_KEYS = null;
  function dictKeys() {
    if (DICT_KEYS) return DICT_KEYS;
    DICT_KEYS = {};
    for (var i = 0; i < TOPICS.length; i++) {
      for (var j = 0; j < TOPICS[i].keys.length; j++) DICT_KEYS[TOPICS[i].keys[j].replace(/^\*/, '')] = true;
    }
    return DICT_KEYS;
  }

  function normalize(text) {
    return String(text || '').toLowerCase().replace(/[^0-9a-z가-힣\s]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function stripToken(tok) {
    var dict = dictKeys();
    if (dict[tok]) return tok;
    var changed = true, guard = 0;
    while (changed && guard++ < 4) {
      changed = false;
      for (var i = 0; i < SUFFIX.length; i++) {
        var s = SUFFIX[i];
        if (tok.length - s.length >= 1 && tok.slice(-s.length) === s) {
          var next = tok.slice(0, tok.length - s.length);
          if (next.length >= 1 && (next.length >= 2 || tok.length <= 3)) {
            tok = next; changed = true; break;
          }
        }
      }
    }
    return tok;
  }

  function looksLikeNoun(tok) {
    if (tok.length < 2) return false;
    if (dictKeys()[tok]) return true;
    if (BAD_END_ALLOW[tok]) return true;
    for (var i = 0; i < BAD_ENDINGS.length; i++) {
      if (tok.slice(-BAD_ENDINGS[i].length) === BAD_ENDINGS[i]) return false;
    }
    return true;
  }

  /** 사용자 발화에서 키워드 추출. 사전에 있는 단어를 먼저, 그다음 일반 명사. */
  function extractKeywords(text, limit) {
    limit = limit || 4;
    var raw = normalize(text).split(' ');
    var dict = dictKeys();
    var dictHits = [], generic = [], seen = {};
    for (var i = 0; i < raw.length; i++) {
      var tok = raw[i];
      if (!tok || tok.length < 2) continue;
      if (STOP[tok]) continue;
      var s = stripToken(tok);
      if (!s || STOP[s] || seen[s]) continue;
      if (dict[s]) { dictHits.push(s); seen[s] = 1; continue; }
      if (looksLikeNoun(s) && s.length >= 2) { generic.push(s); seen[s] = 1; }
    }
    // 사전 단어가 2개 미만이면 일반 명사로 채운다.
    var out = dictHits.slice(0, limit);
    for (var k = 0; k < generic.length && out.length < limit; k++) {
      if (dictHits.indexOf(generic[k]) === -1) out.push(generic[k]);
    }
    return out;
  }

  // ── 주제 분류 ────────────────────────────────────────────────────────
  /** 발화 → 주제 id. hintTopic 은 질문이 가리키는 기본 주제(약한 신호). */
  function classify(text, hintTopic) {
    var t = normalize(text);
    if (!t) return hintTopic || null;
    var bestId = null, bestScore = 0, scores = {};
    for (var i = 0; i < TOPICS.length; i++) {
      var topic = TOPICS[i], score = 0;
      // 긴 단어부터 보고, 이미 센 구간은 지워서 짧은 단어가 겹쳐 세지 않게 한다.
      var keys = topic.keys.slice().sort(function (a, b) { return b.length - a.length; });
      var working = t;
      for (var j = 0; j < keys.length; j++) {
        var strong = keys[j].charAt(0) === '*';
        var key = strong ? keys[j].slice(1) : keys[j];
        var at = working.indexOf(key);
        if (at === -1) continue;
        score += 1 + Math.min(6, key.length) * 0.6 + (strong ? 1.4 : 0);
        working = working.slice(0, at) + new Array(key.length + 1).join(' ') + working.slice(at + key.length);
      }
      scores[topic.id] = score;
      if (score > bestScore) { bestScore = score; bestId = topic.id; }
    }
    if (hintTopic) {
      var hs = scores[hintTopic] || 0;
      if (!bestId) return hintTopic;
      // 힌트가 최고점에 근접하면(=단서가 애매하면) 질문 맥락을 따른다.
      if (hintTopic !== bestId && hs > 0 && hs >= bestScore * 0.8) return hintTopic;
      if (bestScore < 2.2 && hs >= 0) return hintTopic;
    }
    if (!bestId || bestScore < 1) return null;
    return bestId;
  }

  // ── 조사 자동 선택 ───────────────────────────────────────────────────
  function hasBatchim(word) {
    var code = word.charCodeAt(word.length - 1);
    if (code < 0xac00 || code > 0xd7a3) return false;
    return (code - 0xac00) % 28 !== 0;
  }
  function josa(word, pair) {
    var b = hasBatchim(word);
    switch (pair) {
      case '은': return b ? '은' : '는';
      case '이': return b ? '이' : '가';
      case '을': return b ? '을' : '를';
      case '와': return b ? '과' : '와';
      case '으로': return b ? '으로' : '로';
      case '도': return '도';
      default: return '';
    }
  }

  function fillTemplate(tpl, kw) {
    return tpl.replace(/\{kw(?::([가-힣]+))?\}/g, function (m, p) {
      if (!kw) return '';
      return kw + (p ? josa(kw, p) : '');
    });
  }

  // ── 유틸 ─────────────────────────────────────────────────────────────
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

  function pickWeighted(items) {
    // items: [{value, weight}]
    var total = 0, i;
    for (i = 0; i < items.length; i++) total += items[i].weight;
    if (total <= 0) return items.length ? items[0].value : null;
    var r = Math.random() * total;
    for (i = 0; i < items.length; i++) {
      r -= items[i].weight;
      if (r <= 0) return items[i].value;
    }
    return items[items.length - 1].value;
  }

  function shortQuote(text, max) {
    max = max || 44;
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    if (t.length <= max) return t;
    return t.slice(0, max - 1) + '…';
  }

  // ═══════════════════════════════════════════════════════════════════
  //  1) nextQuestion — AI가 먼저 물어보는 질문
  // ═══════════════════════════════════════════════════════════════════
  /**
   * state = {
   *   askedIds: [],        이번 세션에서 쓴 질문 id
   *   recentIds: [],       최근 며칠 쓴 질문 id (우선순위 낮춤)
   *   yesterdayIds: [],    어제 나온 질문 id (더 낮춤)
   *   lastCategory: '',    직전 질문 카테고리 (연속 회피)
   *   contextCard: null,   '다시 대화'로 고른 지난 카드
   *   wantOpening: bool    true면 카드로 대화를 여는 질문을 달라
   * }
   */
  function nextQuestion(state) {
    state = state || {};
    var askedIds = state.askedIds || [];
    var recentIds = state.recentIds || [];
    var yesterdayIds = state.yesterdayIds || [];

    // (a) 지난 카드로 대화 열기
    if (state.contextCard && state.wantOpening !== false) {
      var card = state.contextCard;
      var kw = (card.keywords && card.keywords.length) ? card.keywords[0] : null;
      var quote = card.quote ? shortQuote(card.quote, 40) : '';
      var text;
      if (quote) {
        text = '저번에 "' + quote + '"라고 했잖아요. 그 ' + (kw ? kw + ' ' : '') + '얘기, 그 뒤로 어떻게 됐어요?';
      } else if (kw) {
        text = '저번에 ' + kw + ' 얘기했는데, 그거 어떻게 됐어요?';
      } else {
        text = '저번에 하던 얘기, 그 뒤로 어떻게 됐어요?';
      }
      return { id: 'opening-' + (card.id || 'card'), text: text, category: '다시 대화', topic: card.topic || null, kind: 'opening' };
    }

    // (b) 일반 질문 고르기
    var pool = QUESTIONS.slice();
    var lastCat = state.lastCategory;
    var lastTopic = state.lastTopic;
    var weighted = [];
    for (var i = 0; i < pool.length; i++) {
      var q = pool[i];
      if (askedIds.indexOf(q.id) !== -1) continue;
      var w = 1;
      if (recentIds.indexOf(q.id) !== -1) w *= 0.45;
      if (yesterdayIds.indexOf(q.id) !== -1) w *= 0.3;
      if (lastCat && q.category === lastCat) w *= 0.35;
      if (lastTopic && q.topic === lastTopic) w *= 0.6;
      weighted.push({ value: q, weight: w });
    }
    if (!weighted.length) {
      // 모든 질문을 다 썼으면 세션 안에서만 반복 허용
      for (var k = 0; k < pool.length; k++) {
        if (pool[k].category === lastCat) continue;
        weighted.push({ value: pool[k], weight: 1 });
      }
    }
    var chosen = pickWeighted(weighted) || pick(pool);
    return { id: chosen.id, text: chosen.text, category: chosen.category, topic: chosen.topic, kind: 'main' };
  }

  // ═══════════════════════════════════════════════════════════════════
  //  2) followUp — 방금 한 말을 물고 늘어지기
  // ═══════════════════════════════════════════════════════════════════
  /**
   * state = {
   *   recentTemplateIds: [],   최근 쓴 템플릿 (피한다)
   *   usedKeywords: []         이번 라운드에서 이미 물고 늘어진 키워드
   * }
   */
  function followUp(utterance, state) {
    state = state || {};
    var recent = state.recentTemplateIds || [];
    var used = state.usedKeywords || [];

    var keywords = extractKeywords(utterance, 6).filter(function (kw) { return used.indexOf(kw) === -1; });
    var kw = keywords.length ? keywords[0] : null;

    if (!kw) {
      var fbPool = FALLBACKS.filter(function (t) { return recent.indexOf('fb:' + t) === -1; });
      return fbPool.length ? pick(fbPool) : pick(FALLBACKS);
    }

    var person = PERSON_WORDS.indexOf(kw) !== -1;
    var usable = TEMPLATES.filter(function (t) {
      if (t.t.indexOf('{kw}') === -1) return false;
      if (person && PERSON_KINDS.indexOf(t.kind) === -1) return false;
      return true;
    });
    var fresh = usable.filter(function (t) { return recent.indexOf(t.id) === -1; });
    if (!fresh.length) fresh = usable;
    var tpl = pick(fresh);

    // 다음 차례를 위해 기록해 둔다 (state 배열을 그대로 쓴다)
    if (state.recentTemplateIds && state.recentTemplateIds.push) {
      state.recentTemplateIds.push(tpl.id);
      if (state.recentTemplateIds.length > 12) state.recentTemplateIds.splice(0, state.recentTemplateIds.length - 12);
    }
    if (state.usedKeywords && state.usedKeywords.push) state.usedKeywords.push(kw);

    return fillTemplate(tpl.t, kw);
  }

  // 사람을 가리키는 말에는 '얼마나 걸렸어요' 같은 템플릿을 쓰지 않는다.
  var PERSON_WORDS = ['학생', '남편', '신랑', '엄마', '아빠', '부모님', '가족', '친구', '동료', '선생님',
    '원장', '학부모', '언니', '오빠', '동생', '아들', '딸', '아이', '지인', '선배', '후배', '사장님', '손님', '고객'];
  var PERSON_KINDS = ['elaborate', 'emotion', 'person', 'meaning'];

  // ═══════════════════════════════════════════════════════════════════
  //  3) summarize — 대화 → 주제 카드 3~5개
  // ═══════════════════════════════════════════════════════════════════
  /**
   * session = { date, turns: [{ role, text, at, topic?, keywords? }] }
   * 반환 = { cards: [{ id, topic, topicLabel, keywords, quote, date, count }], headline }
   */
  function summarize(session) {
    var turns = (session && session.turns) || [];
    var users = turns.filter(function (t) { return t.role === 'user' && t.text; });
    var date = (session && session.date) || '';

    // 발화마다 주제·키워드를 확정해 둔다 (이미 계산된 값이 있으면 그대로 쓴다)
    var items = [];
    for (var i = 0; i < users.length; i++) {
      var u = users[i];
      items.push({
        idx: i,
        text: u.text,
        keywords: (u.keywords && u.keywords.length) ? u.keywords : extractKeywords(u.text, 4),
        topic: u.topic || classify(u.text, u.topicHint || null),
        used: false
      });
    }

    var groups = {};
    for (var g = 0; g < items.length; g++) {
      var it = items[g];
      if (!it.topic) continue;
      if (!groups[it.topic]) groups[it.topic] = { topic: it.topic, items: [] };
      groups[it.topic].items.push(it);
    }

    var cards = [];

    // (1) 주제 카드 — 발화가 많은 주제부터, 최대 5개
    var topicIds = Object.keys(groups);
    topicIds.sort(function (a, b) { return groups[b].items.length - groups[a].items.length; });
    for (var ti = 0; ti < topicIds.length && cards.length < 5; ti++) {
      var grp = groups[topicIds[ti]];
      var keywords = topKeywords(grp.items, 3);
      cards.push({
        id: date + '-' + grp.topic,
        topic: grp.topic,
        topicLabel: TOPIC_DATA.label(grp.topic),
        keywords: keywords,
        quote: bestQuote(grp.items, keywords[0]),
        date: date,
        count: grp.items.length,
        _items: grp.items.slice()
      });
      for (var gi = 0; gi < grp.items.length; gi++) grp.items[gi].used = true;
    }

    // (2) 주제에 안 붙은 발화 → 키워드 묶음 카드 ('기타'가 아니라 키워드로 이름 붙인다)
    var orphan = items.filter(function (it) { return !it.used; });
    if (cards.length < 5 && orphan.length) {
      var bundleCards = buildBundleCards(orphan, date, cards.length);
      for (var bi = 0; bi < bundleCards.length && cards.length < 5; bi++) cards.push(bundleCards[bi]);
    }

    // (3) 그래도 3개가 안 되면 남은 한마디씩 카드로 채운다
    if (cards.length < 3) {
      var rest = items.filter(function (it) { return !it.used; });
      for (var ri = 0; ri < rest.length && cards.length < 3; ri++) {
        var r = rest[ri];
        if (r.text.trim().length < 2) continue;
        cards.push({
          id: date + '-line-' + r.idx,
          topic: r.topic || null,
          topicLabel: r.keywords.length ? r.keywords.slice(0, 2).join('·') + ' 이야기' : '한마디',
          keywords: r.keywords.slice(0, 3),
          quote: shortQuote(r.text, 80),
          date: date,
          count: 1,
          _items: [r]
        });
        r.used = true;
      }
    }

    // (4) 그래도 부족하면 가장 큰 카드 하나를 한마디씩 쪼개서 3개를 맞춘다
    if (cards.length < 3) {
      var donor = null;
      for (var di = 0; di < cards.length; di++) {
        if (cards[di]._items && cards[di]._items.length >= 2) { donor = cards[di]; break; }
      }
      while (cards.length < 3 && donor && donor._items.length >= 2) {
        var moved = donor._items.shift();
        donor.count = donor._items.length;
        donor.quote = bestQuote(donor._items, (donor.keywords || [])[0]);
        cards.push({
          id: date + '-part-' + cards.length,
          topic: moved.topic || null,
          topicLabel: moved.keywords.length ? moved.keywords.slice(0, 2).join('·') + ' 이야기' : '한마디',
          keywords: moved.keywords.slice(0, 3),
          quote: shortQuote(moved.text, 80),
          date: date,
          count: 1,
          _items: [moved]
        });
      }
    }

    cards.forEach(function (c) { delete c._items; });

    var headline = users.length
      ? '오늘 대화 ' + users.length + '마디에서 주제 ' + cards.length + '개를 찾았어요.'
      : '아직 정리할 대화가 없어요.';

    return { cards: cards, headline: headline };
  }

  function topKeywords(items, n) {
    var freq = {}, order = [];
    for (var i = 0; i < items.length; i++) {
      var kws = items[i].keywords || [];
      for (var j = 0; j < kws.length; j++) {
        var k = kws[j];
        if (!freq[k]) { freq[k] = 0; order.push(k); }
        freq[k] += 1;
      }
    }
    order.sort(function (a, b) { return freq[b] - freq[a] || a.length - b.length; });
    return order.slice(0, n);
  }

  function bestQuote(items, preferKw) {
    var best = null, bestScore = -1;
    for (var i = 0; i < items.length; i++) {
      var text = items[i].text.replace(/\s+/g, ' ').trim();
      var score = Math.min(text.length, 60);
      if (preferKw && text.indexOf(preferKw) !== -1) score += 30;
      if (text.length < 8) score -= 25;
      if (score > bestScore) { bestScore = score; best = text; }
    }
    return best ? shortQuote(best, 80) : '';
  }

  // 같은 발화에서 함께 나온 키워드끼리 묶어 카드로 만든다.
  function buildBundleCards(orphan, date, startIndex) {
    var buckets = {};
    for (var i = 0; i < orphan.length; i++) {
      var it = orphan[i];
      var kws = it.keywords || [];
      var key = kws.length ? kws.slice(0, 2).sort().join('·') : '빈말';
      if (!buckets[key]) buckets[key] = { keywords: {}, items: [] };
      for (var j = 0; j < kws.length; j++) buckets[key].keywords[kws[j]] = 1;
      buckets[key].items.push(it);
    }
    var keys = Object.keys(buckets).sort(function (a, b) { return buckets[b].items.length - buckets[a].items.length; });
    var out = [];
    for (var k = 0; k < keys.length; k++) {
      var b = buckets[keys[k]];
      var kwList = Object.keys(b.keywords).slice(0, 3);
      out.push({
        id: date + '-bundle-' + (startIndex + k),
        topic: null,
        topicLabel: kwList.length ? kwList.join('·') + ' 이야기' : '이름 붙이기 전 이야기',
        keywords: kwList,
        quote: bestQuote(b.items, kwList[0]),
        date: date,
        count: b.items.length,
        _items: b.items.slice()
      });
      for (var bi = 0; bi < b.items.length; bi++) b.items[bi].used = true;
    }
    return out;
  }

  return {
    nextQuestion: nextQuestion,
    followUp: followUp,
    summarize: summarize,
    // 테스트/디버그용
    classify: classify,
    extractKeywords: extractKeywords,
    shortQuote: shortQuote,
    josa: josa
  };
});
