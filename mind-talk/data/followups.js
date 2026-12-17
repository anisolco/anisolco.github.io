/* 말로그 — 후속 질문 템플릿 (28종)
 * {kw}            → 사용자가 말한 키워드 그대로
 * {kw:은} {kw:이} {kw:을} {kw:와} {kw:으로} {kw:도} → 받침에 맞춰 조사 자동 선택
 * kw 가 없는 템플릿은 키워드를 못 뽑았을 때 쓰는 비상용.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MT_FOLLOWUPS = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  var TEMPLATES = [
    // 더 듣기
    { id: 'f01', kind: 'elaborate', t: '그 {kw:은} 얘기, 조금만 더 해 줄래요?' },
    { id: 'f02', kind: 'elaborate', t: '그 {kw} 얘기가 제일 궁금해요. 어떤 일이 있었어요?' },
    { id: 'f03', kind: 'elaborate', t: '‘{kw}’ 하니까 눈에 확 들어오네요. 언제부터 그랬어요?' },
    { id: 'f04', kind: 'elaborate', t: '그 {kw} 얘기, 처음부터 조금만 더 들려줄래요?' },
    { id: 'f05', kind: 'elaborate', t: '그 {kw} 얘기, 처음엔 어땠어요?' },

    // 감정
    { id: 'f06', kind: 'emotion', t: '그때 기분은 어땠어요?' },
    { id: 'f07', kind: 'emotion', t: '그 {kw} 때문에 제일 힘들었던 건 뭐였어요?' },
    { id: 'f08', kind: 'emotion', t: '그 순간에 가장 먼저 든 생각은 뭐였어요?' },
    { id: 'f09', kind: 'emotion', t: '그 {kw} 일, 지금 다시 떠올리면 어떤 느낌이에요?' },
    { id: 'f10', kind: 'emotion', t: '그 {kw} 얘기하면서 지금 마음은 좀 어때요?' },

    // 결정
    { id: 'f11', kind: 'decision', t: '그거 어떻게 하기로 했죠?' },
    { id: 'f12', kind: 'decision', t: '그럼 다음엔 어떻게 해 볼 생각이에요?' },
    { id: 'f13', kind: 'decision', t: '그 {kw} 건은 정해진 게 있어요?' },
    { id: 'f14', kind: 'decision', t: '지금 하나를 고르라면 뭘 고를래요?' },

    // 막힘
    { id: 'f15', kind: 'obstacle', t: '그 {kw} 일에서 제일 막힌 부분은 뭐였어요?' },
    { id: 'f16', kind: 'obstacle', t: '그걸 못 하게 만드는 게 뭐라고 생각해요?' },
    { id: 'f17', kind: 'obstacle', t: '그 {kw} 건, 시간이 있다면 어디서부터 손댈래요?' },

    // 디테일
    { id: 'f18', kind: 'detail', t: '그 {kw} 일, 얼마나 걸렸어요?' },
    { id: 'f19', kind: 'detail', t: '누구랑 같이 한 일이에요?' },
    { id: 'f20', kind: 'detail', t: '그 {kw} 하면서 새로 알게 된 게 있어요?' },
    { id: 'f21', kind: 'detail', t: '그 {kw} 일, 지금은 어떻게 하고 있어요?' },

    // 비교
    { id: 'f22', kind: 'compare', t: '전에 하던 방식이랑 뭐가 달랐어요?' },
    { id: 'f23', kind: 'compare', t: '그거랑 다른 것 중에 뭐가 더 나아요?' },

    // 의미
    { id: 'f24', kind: 'meaning', t: '그 {kw:이} 지금 제일 중요한 이유가 뭐예요?' },
    { id: 'f25', kind: 'meaning', t: '그 {kw} 얘기를 왜 오늘 꺼냈을까요?' },

    // 다음
    { id: 'f26', kind: 'next', t: '그럼 그 {kw} 건, 다음엔 언제 해 볼 거예요?' },
    { id: 'f27', kind: 'next', t: '그거 한 번 해 보고 나서 뭐가 달라졌어요?' },

    // 사람·시간
    { id: 'f28', kind: 'person', t: '그 얘기, 누구한테도 했어요?' },
    { id: 'f29', kind: 'person', t: '그 사람은 뭐라고 했어요?' },
    { id: 'f30', kind: 'time', t: '그 {kw:은} 요즘도 계속하고 있어요?' }
  ];

  // 키워드를 못 뽑았을 때 (조사 없이)
  var FALLBACKS = [
    '조금만 더 들려줄래요? 그 얘기가 궁금해요.',
    '그 얘기, 어디서부터 시작된 거예요?',
    '그렇게 말해 주니까 더 듣고 싶네요. 그다음엔요?',
    '그때 제일 힘들었던 건 뭐였어요?'
  ];

  return { TEMPLATES: TEMPLATES, FALLBACKS: FALLBACKS };
});
