# 말로그 (Mind Talk) — 1차 프로토타입

공개 URL: https://anisolco.github.io/mind-talk/

AI가 먼저 물어보고, 사용자가 **말로** 답하면, 그 대화가 쌓여 **주제 카드 3~5개**로 정리되는 앱.
빌드 도구 없는 정적 웹앱이라 `index.html`만 열면 바로 돌아간다. (GitHub Pages 배포판)

## 쓰는 법

1. `index.html`을 연다. (로컬에서 `file://`보다 `python3 -m http.server` 같은 간단 서버 권장 — localStorage가 안전하다)
2. **시작하기** → AI가 오늘/업무/돈/관계/건강/콘텐츠/감정/내일 계획 중에서 질문을 던진다.
3. 아래 큰 마이크를 누르고 말한다. 말이 끝나고 **2.5초 조용하면 자동으로 확정**된다. (한 번 더 누르면 바로 확정)
4. AI가 방금 한 말에서 키워드를 뽑아 **후속 질문 1~2개**를 물고 늘어진다. 그다음 다음 주제로 넘어간다.
5. 5~7턴이 끝나면 **오늘 대화 정리** — 주제 카드가 생긴다.
6. **이번 달**에서 주제별 막대를 보고, 주제를 누르면 대표 문장이 모여 보인다.
7. **지난 주제로 다시 대화**에서 카드를 고르면 그 카드 얘기부터 대화가 다시 열린다.

마이크를 못 쓰는 브라우저(또는 권한 거부)에서는 자동으로 **키보드 입력**으로 넘어간다. 같은 흐름이 그대로 돌아간다.

## 파일

```
index.html          화면 뼈대 (스크립트 순서 중요)
styles.css          다크 톤 + 앰버 포인트, 390×844 세로 우선
app.js              화면 6개, 대화 흐름, 음성 인식, localStorage, JSON 백업
ai.js               ★ AI 두뇌 (규칙 기반) — 나중에 LLM으로 갈아끼우는 곳
data/questions.js   질문 뱅크 72개 / 8카테고리
data/topics.js      주제 사전 32개 (키워드 + 강한 단서 *)
data/followups.js   후속 질문 템플릿 30종 + 비상 문장 4종
test/run-tests.js   단위 테스트 (node test/run-tests.js)
test/cases.js       테스트 케이스 (분류 100 / 후속 20 / 시뮬레이션 발화)
```

## LLM으로 갈아끼우기

`ai.js`는 아래 **세 함수**만 밖으로 내보낸다. `app.js`는 이 셋만 호출한다.

| 함수 | 지금 하는 일 | LLM으로 바꿀 때 |
|---|---|---|
| `nextQuestion(state)` | 질문 뱅크에서 안 겹치게 고르기 (어제 질문은 가중치 ↓, 같은 카테고리 연속 회피). `state.contextCard`가 있으면 그 카드로 대화를 여는 질문을 만든다 | 지금까지 대화 + 카드 목록을 프롬프트로 넣고 다음 질문 1개 받기 |
| `followUp(utterance, state)` | 발화에서 키워드 추출 → 템플릿에 끼워 넣기 (최근 쓴 템플릿 회피, 사람 지칭어면 인물형 템플릿만) | 방금 발화를 물고 늘어지는 질문 1개 생성 |
| `summarize(session)` | 발화를 주제로 묶고 카드 3~5개 생성 (대표 문장은 발화 그대로 발췌) | 대화 전체를 주고 주제 카드 JSON 받기 |

`state`에는 `askedIds`, `recentIds`, `yesterdayIds`, `lastCategory`, `contextCard`, `recentTemplateIds`, `usedKeywords`가 그대로 들어오므로 프롬프트 재료로 바로 쓸 수 있다. 함수 시그니처(입출력 모양)만 유지하면 `app.js`는 손대지 않아도 된다.

## 저장 구조 (localStorage `mindtalk.v1`)

```json
{
  "version": 1,
  "sessions": {
    "2026-12-17": {
      "date": "2026-12-17",
      "turns": [{ "role": "ai|user", "text": "...", "at": "ISO", "kind": "main|followup|opening|greeting",
                  "qid": "q10", "category": "업무", "topic": "work", "keywords": ["학원", "수업"] }],
      "cards": [{ "id": "...", "topic": "work", "topicLabel": "업무·학원",
                  "keywords": ["학원", "수업"], "quote": "…", "date": "2026-12-17", "count": 2 }],
      "total": 6, "answered": 6, "followupsLeft": 0, "done": true, "mode": "normal|revisit"
    }
  },
  "recentQuestionIds": [],
  "recentTemplateIds": [],
  "prefs": { "inputMode": "voice|text" }
}
```

설정 화면에서 이 덩어리를 JSON 파일로 내보내고/불러올 수 있다. 서버·계정이 붙기 전까지의 백업용.

## 테스트

```
node test/run-tests.js
```

- ① 주제 분류 100케이스 (발화 → 기대 주제)
- ② 후속 질문 20케이스 (사용자가 한 키워드가 실제로 질문에 들어가는지)
- ③ 카드 생성 40세션 시뮬레이션 (3~5개 유지)
- ④ 사전 규모(질문 60개↑, 주제 30개↑, 템플릿 25종↑)

## 알려진 한계

- **실제 LLM이 아니다.** 후속 질문은 키워드 + 30개 템플릿 조합이라 3~4턴 지나면 "사전 같은" 느낌이 난다. 맥락을 기억하지 않고, 방금 한 말만 본다.
- 음성 인식은 브라우저(Web Speech API, `ko-KR`)에 의존한다. 한국어 인식 품질·속도는 기기와 브라우저가 정한다. iOS Safari는 `webkitSpeechRecognition` 동작이 불안정할 수 있다.
- 데이터는 이 브라우저에만 있다. 기기를 바꾸면 JSON으로 옮겨야 한다.
- 주제 분류는 사전 매칭이라 사전에 없는 신조어는 "키워드 묶음 카드"로 빠진다.
