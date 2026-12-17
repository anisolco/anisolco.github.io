#!/usr/bin/env node
/* 말로그 — 단위 테스트
 *   ① 주제 분류 100케이스
 *   ② 후속 질문에 사용자 키워드가 실제로 들어가는지 20케이스
 *   ③ 카드 생성이 3~5개를 넘기지 않는지 (시뮬레이션 40세션)
 *   ④ 사전 규모(질문·주제·템플릿) 확인
 *
 *   실행: node test/run-tests.js
 */
const path = require('path');
const AI = require(path.join(__dirname, '..', 'ai.js'));
const TOPICS = require(path.join(__dirname, '..', 'data', 'topics.js'));
const QUESTIONS = require(path.join(__dirname, '..', 'data', 'questions.js'));
const FOLLOWUPS = require(path.join(__dirname, '..', 'data', 'followups.js'));
const { CLASSIFY, FOLLOWUP, SESSION_POOL, VAGUE_POOL } = require('./cases.js');

let failures = 0;
function line(s) { console.log(s); }
function pad(s, n) {
  let len = [...String(s)].length;
  return String(s) + ' '.repeat(Math.max(0, n - len));
}

// ─────────────────────────────────────────────────────────────
// ① 주제 분류
// ─────────────────────────────────────────────────────────────
line('');
line('① 주제 분류 — ' + CLASSIFY.length + '케이스');
line('─'.repeat(78));
let c1 = 0;
const fail1 = [];
CLASSIFY.forEach(([text, expected, hint], i) => {
  const got = AI.classify(text, hint || null);
  const ok = got === expected;
  if (ok) c1++;
  else fail1.push({ text, expected, got });
  if (i < 8 || !ok) {
    line(pad('  ' + String(i + 1).padStart(3) + '.', 8) + (ok ? '✅' : '❌') + '  ' +
      pad(TOPICS.label(expected), 14) + (ok ? '' : '→ ' + TOPICS.label(got)) + '  ' + text);
  }
});
if (CLASSIFY.length > 8 && c1 === CLASSIFY.length) line('  … 나머지 ' + (CLASSIFY.length - 8) + '건 모두 통과');
line('  결과: ' + c1 + ' / ' + CLASSIFY.length + ' 통과' + (fail1.length ? ' — 실패 ' + fail1.length + '건' : ''));
if (fail1.length) {
  line('  실패 목록:');
  fail1.forEach(f => line('   · ' + f.text + ' (기대 ' + f.expected + ' / 실제 ' + f.got + ')'));
  failures += fail1.length;
}

// ─────────────────────────────────────────────────────────────
// ② 후속 질문에 키워드가 들어가는가
// ─────────────────────────────────────────────────────────────
line('');
line('② 후속 질문 키워드 반영 — ' + FOLLOWUP.length + '케이스');
line('─'.repeat(78));
let c2 = 0;
const fail2 = [];
FOLLOWUP.forEach(([text, kw], i) => {
  const q = AI.followUp(text, { recentTemplateIds: [], usedKeywords: [] });
  const ok = q.indexOf(kw) !== -1;
  if (ok) c2++;
  else fail2.push({ text, kw, q });
  if (i < 6 || !ok) {
    line(pad('  ' + String(i + 1).padStart(3) + '.', 8) + (ok ? '✅' : '❌') + '  Q: ' + q);
    line(pad('', 8) + '   A: ' + text + '  [기대 키워드: ' + kw + ']');
  }
});
if (FOLLOWUP.length > 6 && c2 === FOLLOWUP.length) line('  … 나머지 ' + (FOLLOWUP.length - 6) + '건 모두 통과');
line('  결과: ' + c2 + ' / ' + FOLLOWUP.length + ' 통과' + (fail2.length ? ' — 실패 ' + fail2.length + '건' : ''));
failures += fail2.length;

// 템플릿 다양성(참고 지표): 같은 세션에서 서로 다른 템플릿이 얼마나 나오는지
{
  const used = ['f01'];
  const seen = new Set();
  for (let i = 0; i < 20; i++) {
    const text = SESSION_POOL[i % SESSION_POOL.length];
    const q = AI.followUp(text, { recentTemplateIds: used, usedKeywords: [] });
    seen.add(q.replace(/[‘’"'“”]/g, '').split(' ').slice(0, 4).join(' '));
  }
  line('  참고: 후속 질문 20회 중 서로 다른 문형 ' + seen.size + '종');
}

// ─────────────────────────────────────────────────────────────
// ③ 카드 생성 3~5개
// ─────────────────────────────────────────────────────────────
line('');
line('③ 카드 생성 3~5개 — 시뮬레이션 40세션');
line('─'.repeat(78));

function makeSession(date, pool, count) {
  const turns = [];
  const picked = [];
  for (let i = 0; i < count; i++) {
    const text = pool[(Math.random() * pool.length) | 0];
    turns.push({ role: 'ai', text: '질문', at: '', kind: 'main', category: '오늘/일' });
    turns.push({
      role: 'user', text, at: '',
      keywords: AI.extractKeywords(text, 5),
      topic: AI.classify(text),
      topicHint: null
    });
    picked.push(text);
  }
  return { date, turns };
}

let c3 = 0, bad3 = [], minCards = 99, maxCards = 0;
const counts = {};
for (let i = 0; i < 40; i++) {
  const n = 5 + (i % 3); // 5~7마디
  const s = makeSession('2026-12-' + String((i % 28) + 1).padStart(2, '0'), SESSION_POOL, n);
  const r = AI.summarize(s);
  const c = r.cards.length;
  counts[c] = (counts[c] || 0) + 1;
  minCards = Math.min(minCards, c); maxCards = Math.max(maxCards, c);
  const ok = c >= 3 && c <= 5;
  if (ok) c3++; else bad3.push({ n, c, sample: s.turns.filter(t => t.role === 'user').map(t => t.text) });
}
line('  통과 ' + c3 + ' / 40  (카드 수 분포: ' + Object.keys(counts).sort().map(k => k + '개×' + counts[k]).join(', ') + ')');
line('  최소 ' + minCards + '개 · 최대 ' + maxCards + '개');
if (bad3.length) {
  bad3.slice(0, 5).forEach(b => line('   · 실패: ' + b.n + '마디 → ' + b.c + '개 | ' + b.sample.join(' / ')));
  failures += bad3.length;
}

// 주제 단서가 거의 없는 세션은 키워드 묶음 카드로 채워지는지(참고)
{
  const s = makeSession('2026-12-30', VAGUE_POOL, 5);
  const r = AI.summarize(s);
  line('  참고: 단서 없는 발화 5마디 → 카드 ' + r.cards.length + '개 (' +
    r.cards.map(c => c.topicLabel).join(' / ') + ')');
}

// 5개를 넘지 않는지: 주제가 아주 많은 세션
{
  const s = makeSession('2026-12-31', SESSION_POOL, 7);
  const r = AI.summarize(s);
  line('  참고: 7마디·주제 ' + new Set(s.turns.filter(t => t.topic).map(t => t.topic)).size + '종 → 카드 ' + r.cards.length + '개');
}

// ─────────────────────────────────────────────────────────────
// ④ 사전 규모
// ─────────────────────────────────────────────────────────────
line('');
line('④ 사전 규모');
line('─'.repeat(78));
const qCount = QUESTIONS.QUESTIONS.length;
const tCount = TOPICS.TOPICS.length;
const fCount = FOLLOWUPS.TEMPLATES.length;
const catCount = new Set(QUESTIONS.QUESTIONS.map(q => q.category)).size;
line('  질문 뱅크      ' + qCount + '개 (' + catCount + '카테고리)   ' + (qCount >= 60 ? '✅' : '❌ 60개 미만'));
line('  주제 사전      ' + tCount + '개                    ' + (tCount >= 30 ? '✅' : '❌ 30개 미만'));
line('  후속 템플릿    ' + fCount + '종                    ' + (fCount >= 25 ? '✅' : '❌ 25종 미만'));
if (qCount < 60 || tCount < 30 || fCount < 25) failures++;

// 질문 id 중복 검사
const qids = QUESTIONS.QUESTIONS.map(q => q.id);
if (new Set(qids).size !== qids.length) { line('  ❌ 질문 id 중복'); failures++; }

line('');
line('─'.repeat(78));
line(failures === 0 ? '✅ 전체 통과' : '❌ 실패 ' + failures + '건');
process.exit(failures === 0 ? 0 : 1);
