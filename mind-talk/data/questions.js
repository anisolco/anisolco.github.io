/* 말로그 — 질문 뱅크 (72개 / 8카테고리)
 * AI가 먼저 물어보는 질문들. 하루 세션은 이 중 5~7개만 쓴다.
 * topic 은 분류 힌트(사용자가 단서 없이 답해도 이 주제로 붙여 준다).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MT_QUESTIONS = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  var QUESTIONS = [
    // ── 오늘/일 (9)
    { id: 'q01', category: '오늘/일', topic: 'daily', text: '오늘 하루 중에 제일 먼저 떠오르는 장면은 뭐예요?' },
    { id: 'q02', category: '오늘/일', topic: 'daily', text: '오늘 아침에 일어나서 제일 먼저 한 일이 뭐였어요?' },
    { id: 'q03', category: '오늘/일', topic: 'daily', text: '오늘 하루를 한 단어로 표현하면 뭐예요?' },
    { id: 'q04', category: '오늘/일', topic: 'daily', text: '오늘 예상과 다르게 흘러간 부분이 있었어요?' },
    { id: 'q05', category: '오늘/일', topic: 'daily', text: '오늘 시간이 제일 빨리 간 순간은 언제였어요?' },
    { id: 'q06', category: '오늘/일', topic: 'daily', text: '오늘 먹은 것 중에 제일 맛있었던 건 뭐예요?' },
    { id: 'q07', category: '오늘/일', topic: 'daily', text: '오늘 밖에 나가서 눈에 들어온 게 있어요?' },
    { id: 'q08', category: '오늘/일', topic: 'daily', text: '오늘 스스로한테 칭찬해 주고 싶은 순간이 있었어요?' },
    { id: 'q09', category: '오늘/일', topic: 'daily', text: '오늘 하루 중에 제일 자주 생각난 게 뭐예요?' },

    // ── 업무 (9)
    { id: 'q10', category: '업무', topic: 'work', text: '오늘 학원에서 제일 기억에 남는 장면은 뭐예요?' },
    { id: 'q11', category: '업무', topic: 'work', text: '오늘 수업에서 학생들이 유독 잘 따라온 부분이 있었어요?' },
    { id: 'q12', category: '업무', topic: 'work', text: '요즘 수업 준비하면서 제일 오래 고민하는 건 뭐예요?' },
    { id: 'q13', category: '업무', topic: 'work', text: '학원 일 중에 요즘 제일 번거로운 반복 업무는 뭐예요?' },
    { id: 'q14', category: '업무', topic: 'work', text: '오늘 학원에서 고마웠던 사람이 있어요?' },
    { id: 'q15', category: '업무', topic: 'work', text: '수업 방식 중에 요즘 바꿔 보고 싶은 게 있어요?' },
    { id: 'q16', category: '업무', topic: 'work', text: '오늘 학부모나 동료랑 나눈 얘기가 있으면 들려줄래요?' },
    { id: 'q17', category: '업무', topic: 'work', text: '다음 주 수업에서 새로 해 보고 싶은 게 있어요?' },
    { id: 'q18', category: '업무', topic: 'work', text: '오늘 수업 중에 살짝 아쉬웠던 순간은요?' },

    // ── 돈·사업 (9)
    { id: 'q19', category: '돈·사업', topic: 'money', text: '요즘 돈이 들어오는 경로 중에 제일 기대되는 건 뭐예요?' },
    { id: 'q20', category: '돈·사업', topic: 'money', text: '이번 달 수입에서 아쉬웠던 부분이 있었어요?' },
    { id: 'q21', category: '돈·사업', topic: 'money', text: '앱에서 첫 결제가 나오면 기분이 어떨 것 같아요?' },
    { id: 'q22', category: '돈·사업', topic: 'money', text: '요즘 쓰는 돈 중에 제일 아깝다고 느끼는 건 뭐예요?' },
    { id: 'q23', category: '돈·사업', topic: 'price', text: '이 서비스 값어치를 정한다면 얼마가 맞을까요?' },
    { id: 'q24', category: '돈·사업', topic: 'tax', text: '사업자 서류나 세금 때문에 막혔던 적 있어요?' },
    { id: 'q25', category: '돈·사업', topic: 'money', text: '다음 달에 수입을 더 만들려면 뭘 해야 할까요?' },
    { id: 'q26', category: '돈·사업', topic: 'price', text: '무료로 열어 두는 것과 유료로 바꾸는 것, 어느 쪽이 끌려요?' },
    { id: 'q27', category: '돈·사업', topic: 'money', text: '요즘 새로 돈이 될 만한 아이디어가 떠올랐어요?' },

    // ── 가족·관계 (9)
    { id: 'q28', category: '가족·관계', topic: 'family', text: '오늘 가족 중에 누구 얼굴이 제일 먼저 떠올라요?' },
    { id: 'q29', category: '가족·관계', topic: 'family', text: '요즘 남편과 나눈 대화 중에 기억에 남는 게 있어요?' },
    { id: 'q30', category: '가족·관계', topic: 'family', text: '집에서 같이 사는 사람과 요즘 달라진 게 있어요?' },
    { id: 'q31', category: '가족·관계', topic: 'relation', text: '요즘 연락이 뜸한 사람이 있나요?' },
    { id: 'q32', category: '가족·관계', topic: 'relation', text: '고맙다고 말하고 싶은 사람이 있으면 누구예요?' },
    { id: 'q33', category: '가족·관계', topic: 'relation', text: '요즘 사람 만나는 게 편해요, 아니면 부담스러워요?' },
    { id: 'q34', category: '가족·관계', topic: 'relation', text: '오늘 누군가와 부딪힌 일이 있었어요?' },
    { id: 'q35', category: '가족·관계', topic: 'relation', text: '친구 중에 요즘 자주 생각나는 사람이 있어요?' },
    { id: 'q36', category: '가족·관계', topic: 'relation', text: '누군가에게 서운했던 일이 있었어요?' },

    // ── 건강 (9)
    { id: 'q37', category: '건강', topic: 'health', text: '오늘 몸 상태는 어때요? 어디가 편하고 어디가 불편해요?' },
    { id: 'q38', category: '건강', topic: 'health', text: '요즘 피부 때문에 신경 쓰이는 게 있어요?' },
    { id: 'q39', category: '건강', topic: 'sleep', text: '어젯밤 잠은 어땠어요?' },
    { id: 'q40', category: '건강', topic: 'health', text: '오늘 물은 얼마나 마셨어요?' },
    { id: 'q41', category: '건강', topic: 'health', text: '요즘 컨디션을 떨어뜨리는 습관이 뭐라고 생각해요?' },
    { id: 'q42', category: '건강', topic: 'health', text: '몸을 위해 오늘 하나만 바꾼다면 뭘 바꿀래요?' },
    { id: 'q43', category: '건강', topic: 'health', text: '최근에 아팠던 데가 있어요?' },
    { id: 'q44', category: '건강', topic: 'hospital', text: '요즘 병원에 가 봐야 하나 싶은 데가 있어요?' },
    { id: 'q45', category: '건강', topic: 'health', text: '오늘 몸이 가벼웠어요, 아니면 무거웠어요?' },

    // ── 콘텐츠·아이디어 (9)
    { id: 'q46', category: '콘텐츠·아이디어', topic: 'content', text: '오늘 만들고 싶은 콘텐츠가 떠올랐어요?' },
    { id: 'q47', category: '콘텐츠·아이디어', topic: 'content', text: '요즘 찍어 둔 영상 중에 아깝다고 느낀 게 있어요?' },
    { id: 'q48', category: '콘텐츠·아이디어', topic: 'content', text: '어떤 영상이 잘 터졌으면 좋겠어요?' },
    { id: 'q49', category: '콘텐츠·아이디어', topic: 'content', text: '오늘 떠오른 아이디어 중에 하나만 꼽으면 뭐예요?' },
    { id: 'q50', category: '콘텐츠·아이디어', topic: 'content', text: '쇼츠에서 제일 자신 있는 포맷이 뭐예요?' },
    { id: 'q51', category: '콘텐츠·아이디어', topic: 'content', text: '콘텐츠 만들 때 제일 막히는 지점은 어디예요?' },
    { id: 'q52', category: '콘텐츠·아이디어', topic: 'content', text: '이번 주에 하나만 올린다면 뭘 올리고 싶어요?' },
    { id: 'q53', category: '콘텐츠·아이디어', topic: 'biz', text: '앱 화면에서 마음에 안 드는 곳이 있어요?' },
    { id: 'q54', category: '콘텐츠·아이디어', topic: 'content', text: '요즘 반응이 궁금한 게시물이 있어요?' },

    // ── 감정 (9)
    { id: 'q55', category: '감정', topic: 'emotion', text: '오늘 마음이 제일 크게 움직인 때는 언제였어요?' },
    { id: 'q56', category: '감정', topic: 'emotion', text: '지금 기분을 날씨에 비유하면요?' },
    { id: 'q57', category: '감정', topic: 'emotion', text: '오늘 짜증이 났던 순간이 있었어요?' },
    { id: 'q58', category: '감정', topic: 'emotion', text: '요즘 가장 자주 느끼는 감정은 뭐예요?' },
    { id: 'q59', category: '감정', topic: 'emotion', text: '스스로를 탓하게 되는 순간이 있어요?' },
    { id: 'q60', category: '감정', topic: 'emotion', text: '오늘 뿌듯했던 건 뭐예요?' },
    { id: 'q61', category: '감정', topic: 'emotion', text: '요즘 불안이 올라오는 지점이 있어요?' },
    { id: 'q62', category: '감정', topic: 'emotion', text: '요즘 마음에 걸려 있는 게 하나 있다면요?' },
    { id: 'q63', category: '감정', topic: 'emotion', text: '오늘 하루에 스스로 몇 점을 주고 싶어요?' },

    // ── 내일 계획 (9)
    { id: 'q64', category: '내일 계획', topic: 'plan', text: '내일 당장 해야 할 일 하나만 꼽으면요?' },
    { id: 'q65', category: '내일 계획', topic: 'plan', text: '내일 아침에 제일 먼저 할 일은 뭐예요?' },
    { id: 'q66', category: '내일 계획', topic: 'plan', text: '내일 꼭 지키고 싶은 게 있어요?' },
    { id: 'q67', category: '내일 계획', topic: 'plan', text: '이번 주 안에 끝내고 싶은 일이 있어요?' },
    { id: 'q68', category: '내일 계획', topic: 'plan', text: '내일 안 해도 되는 일을 하나 고른다면요?' },
    { id: 'q69', category: '내일 계획', topic: 'plan', text: '다음 주에 기대되는 일이 있어요?' },
    { id: 'q70', category: '내일 계획', topic: 'plan', text: '내일의 나한테 부탁하고 싶은 게 있어요?' },
    { id: 'q71', category: '내일 계획', topic: 'plan', text: '이번 주 계획 중에 밀린 게 있어요?' },
    { id: 'q72', category: '내일 계획', topic: 'plan', text: '오늘 못 한 일 중에 내일로 넘길 게 있어요?' }
  ];

  var CATEGORIES = ['오늘/일', '업무', '돈·사업', '가족·관계', '건강', '콘텐츠·아이디어', '감정', '내일 계획'];

  function byId(id) {
    for (var i = 0; i < QUESTIONS.length; i++) if (QUESTIONS[i].id === id) return QUESTIONS[i];
    return null;
  }

  return { QUESTIONS: QUESTIONS, CATEGORIES: CATEGORIES, byId: byId };
});
