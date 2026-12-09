# ADR-014: 업무 도구 AI(글 초안·계약서 AI 일정 뽑기)는 Claude API를 1분 예약이 바로 부른다

| 항목 | 내용 |
|---|---|
| 상태 | 제안(사용자 결정 2026-12-09: 모델 Opus 5.5, 부르는 방식 "1분 예약이 바로 부름". 대장이 질문 도구 답으로 받아 전함, 원문 시각은 대장 대화 기록에서 다시 확인. 병합은 처리방침 개정이 함께 들어가 사용자 승인 필요) |
| 작성일 | 2026-12-09 |
| 범위 | 글 초안(단계 P3, `/work/blog/drafts`)과 계약서 AI 일정 뽑기(단계 4, `/work/ai/jobs`)의 AI 공급자·부르는 방식·설정값. 글 초안 '카드 배경 그림'(`/work/blog/backgrounds`)은 범위 밖이며 OpenAI Images API를 그대로 쓴다 |
| 바꾸는 결정 | ADR-011 결정 5(OpenAI를 SDK 없이 직접 `fetch`)·결정 6(OpenAI 모델)·결정 7(OpenAI background 모드 + 폴링)·결정 12(글 초안이 결정 5 ~ 7을 그대로 씀)와 '부정·주의'의 OpenAI 국외 이전·키 줄, 롤백 5 |
| 그대로 두는 결정 | ADR-011 결정 1 ~ 4·8 ~ 11(D1·R2·Access·켜기 값·주민등록번호 비저장·단계 P 분리). 예산 한도(`ai_usage_daily`·`settings`)·감사·켜기 값(`WORK_AI_ENABLED`·`WORK_BLOG_ENABLED`) 이름과 뜻 |
| 상세 설계 | `docs/work-tools/` 설계서 14.12절 |

## 배경

업무 도구 AI는 2026-11-19(글 초안)과 2026-11-24(계약서 AI)부터 OpenAI Responses의 background 모드로 돌았다. 화면 요청이 OpenAI에 작업을 만들고, 화면 조회와 1분 예약이 상태를 물어 결과를 D1에 옮겼다. 결과는 OpenAI 쪽에 약 10분만 남아, 1분 예약이 10분 넘게 멈추면 결과를 잃었다(`AI_RESULT_EXPIRED`).

2026-12-09 사용자가 공급자를 Claude API로 바꾸기로 했다. 모델은 Opus 5.5(`claude-opus-5-5`)이고, 부르는 방식은 Message Batches가 아니라 "1분 예약이 바로 부름"이다.

## 결정

1. **글 초안과 계약서 AI는 Anthropic Claude API(Messages)를 쓴다.** 모델은 설정값으로 두고 처음 값은 Opus 5.5(`claude-opus-5-5`)다. 사진(계약서 사본)은 base64 이미지 블록으로 보낸다.
2. **공식 SDK `@anthropic-ai/sdk`를 쓴다.** ADR-011 결정 5의 "SDK 없이 직접 `fetch`"를 바꾼다. 시험은 SDK에 가짜 `fetch`를 넣어 실제 API를 부르지 않는다. SDK 자동 재시도는 0번(`maxRetries: 0`), 요청 시간 제한은 12분이다. 생성 요청을 다시 보내면 비용이 다시 들기 때문이다.
3. **화면 요청은 예산 예약과 대기(`queued`) 행만 넣고, 1분 예약(`* * * * *`)이 행을 잡아 그 자리에서 Claude를 부른다.** 행을 잡으면 14분 임대(lease)를 걸고, 스트리밍으로 받아 끝까지 모은 결과를 같은 실행에서 검사해 D1에 쓴다. 한 번 깨어날 때 최대 3행을 함께(동시에) 부른다(12분 × 3이 15분 벽시계를 넘지 않게). 임대가 지나도록 끝나지 않은 행은 `AI_STATE_UNKNOWN`으로 닫고 예약한 비용은 되돌리지 않는다(실제로 요금이 붙었을 수 있음).
4. **Anthropic 쪽에 결과를 맡겨 두는 단계가 없다.** 결과는 부른 Worker 실행 안에서 바로 D1로 간다. 그래서 OpenAI의 '약 10분 임시 보관 → `expired`' 규칙은 새 행에는 없다. 그 전에 만든 OpenAI 행의 처리는 설계서 14.12절을 따른다.
5. **D1 구조는 바꾸지 않는다(마이그레이션 없음).** 열 이름(`ai_jobs.openai_response_id`, `blog_drafts.openai_response_id` 등)은 그대로 두고 뜻만 바꾼다: 행을 잡은 동안 `claim:<uuid>`, 끝나면 Claude 메시지 ID(`msg_…`).
6. **설정은 Worker Secret `ANTHROPIC_API_KEY`·`ANTHROPIC_MODEL`·`ANTHROPIC_MODEL_BLOG`·`ANTHROPIC_MODEL_CONTRACT`·`ANTHROPIC_EFFORT`·`ANTHROPIC_MAX_OUTPUT_TOKENS`·`ANTHROPIC_PRICES_JSON`이다.** 글 초안·계약서 AI는 `OPENAI_*`를 읽지 않고, `OPENAI_IMAGE_DETAIL`은 없앤다. 카드 배경 그림만 `OPENAI_API_KEY`·`OPENAI_MODEL_IMAGE`·`OPENAI_PRICES_JSON`을 계속 읽는다.
7. **모델이 거절하면 서버 쪽 대체 모델(`fallbacks: "default"`)로 다시 받는다.** 그래도 거절이면 결과 오류로 닫는다.
8. **사진 한 장이 base64로 10MB(원본 약 7.5MB)를 넘으면 보내기 전에 거절한다.** 계약서 사본은 올릴 때 10MB까지 받으므로 이 사이(약 7.5 ~ 10MB)의 사본은 AI로 보내지 못한다. 근거: Claude 공식 Vision 문서(https://platform.claude.com/docs/en/build-with-claude/vision, 2026-12-09 대장 확인) 한 장 10MB(base64)·요청 전체 32MB, 긴 변 2,576px·4,784토큰을 넘으면 줄여서 읽음.

## 이유

- 사용자 결정이다. 모델은 이 저장소의 다른 AI 작업(개발 세션)과 같은 공급자로 맞춘다.
- 1분 예약이 바로 부르면 결과를 공급자 쪽에서 다시 받아 올 필요가 없어, 10분 임시 보관이 끝나 결과를 잃는 경우가 사라진다. 계정은 Workers Paid라 예약 한 번의 벽시계 시간 15분 안에 12분 요청이 들어간다.
- Message Batches는 값이 절반이지만 결과가 최대 24시간 걸릴 수 있어, 화면에서 1 ~ 2분 안에 결과를 보는 지금 쓰임과 맞지 않는다.
- 공식 SDK는 스트리밍 모으기·오류 종류·재시도 끄기를 제공해, 직접 `fetch`로 같은 일을 다시 만들지 않아도 된다.

## 대안

### Message Batches

- 장점: 비용 50% 할인, Worker가 오래 붙잡고 있지 않음.
- 포기 이유: 결과 시간이 정해지지 않고(최대 24시간), 사용자가 "1분 예약이 바로 부름"을 골랐다.

### 화면 요청 안에서 바로 부르기

- 장점: 가장 단순하다.
- 포기 이유: 휴대폰 화면이 꺼지거나 연결이 끊기면 결과를 잃는다(ADR-011 결정 7의 이유가 그대로 남음).

## 결과

긍정:

- 결과 임시 보관 시간에 묶이지 않는다. 화면을 닫아도 1분 예약이 결과를 D1에 넣는다.
- 취소할 때 공급자 쪽 작업을 따로 취소하지 않아도 된다(아직 부르지 않은 행은 D1에서 닫기만 함).

부정·주의:

- **국외 이전 받는 곳이 바뀐다.** 계약서 사본이 Anthropic, PBC(미국)로 간다. 처리방침 8항을 같은 PR에서 고친다. Anthropic은 API 입력·출력을 학습에 쓰지 않고 받은 날부터 30일 안에 지운다. 다만 이용 정책 위반으로 표시되면 최대 2년 보관할 수 있다(근거 주소는 설계서 14.12절).
- **출력 상한 64,000(effort `xhigh`, 사용자 결정)이면 긴 요청이 12분 시간 제한에 걸릴 수 있다.** 그 행은 `AI_STATE_UNKNOWN`이고 예약 비용을 돌려주지 않는다. 3행은 함께 부르므로 15분 벽시계는 넘지 않게 했지만 실제 시간은 측정 전이다(**추가 확인 필요**).
- **임대 중에 Worker가 끊기면 비용이 붙었는지 알 수 없다.** 그 행은 `AI_STATE_UNKNOWN`이고 예약 비용을 되돌리지 않는다(많이 세는 쪽).
- **값 단가가 바뀐다.** Opus 5.5는 100만 토큰당 입력 4달러·출력 20달러다(Anthropic 가격표, 2026-12-09 확인). `ANTHROPIC_PRICES_JSON`에 넣는다.
- 카드 배경 그림은 OpenAI에 남으므로 OpenAI 키·예산 상한도 그 기능 몫으로 남는다. 그 요청은 운영자가 쓴 장면 설명(200자, 개인정보 꼴 막음)만 보낸다. 처리방침 8항에 그 OpenAI 문단을 둔다(사용자 결정 2026-12-09 "배경 그림 문단은 남겨", 대장 전달). 설명에 사람 이름을 적으면 함께 간다는 점도 문단에 적었다.

## 검증

- 가짜 `fetch`를 넣은 SDK로: 1분 예약이 대기 행만 잡는지, 임대가 겹치지 않는지, 한 번에 3행까지인지, 자동 재시도 0번인지, 임대가 지난 행이 `AI_STATE_UNKNOWN`인지
- 실제 Claude를 부르는 시험은 없다. 켠 뒤 가상 계약서·가상 공개 매물로 운영에서 한 번씩 본다
- `npx wrangler deploy --dry-run` 번들에 Secret 문자열이 없는지

## 롤백

1. Worker Secret `WORK_AI_ENABLED`·`WORK_BLOG_ENABLED`를 지우거나 `false`로 바꿔 즉시 막는다.
2. 코드 문제면 직전 정상 Cloudflare 배포로 되돌리고 `git revert`한다. OpenAI Secret이 지워졌으면 OpenAI 쪽으로 되돌릴 때 다시 넣어야 한다.
3. Anthropic API 키를 폐기한다.
