# CLAUDE.md

이 저장소의 작업 규칙 기준 문서다. 이 저장소는 Claude Code만 사용하므로 2026-11-16에 예전 `CODEX.md`·`AGENTS.md`의 내용을 이 파일로 통합하고 두 파일을 삭제했다. 그 이전에 작성된 문서·체크리스트에 나오는 `CODEX.md`는 이 파일을 가리킨다.

## 프로젝트 개요

이 저장소는 대전 동구 전역을 전문 지역으로 운영하며, 천동 리더스시티5블록 단지 내 상가에 있는 `리더스시티행복한공인중개사사무소`의 공개 홈페이지다.

- Astro가 정적 HTML을 생성한다.
- GitHub를 코드·공개 콘텐츠 저장소로 사용한다.
- Cloudflare Workers Static Assets와 관리 API를 같은 Worker로 배포한다.
- `/api/admin/*`와 업무 도구 캘린더 구독 주소 `/api/calendar/*`(단계 3, Access 밖에서 토큰으로만 열림)만 Worker 코드가 먼저 처리하고 나머지 공개 요청은 정적 자산으로 제공한다.
- 관리 API는 Cloudflare Access, 허용 이메일 2개, Email OTP와 JWT 재검증으로 보호한다.
- 공개 홈페이지에는 DB, 자체 비밀번호, 서버 저장형 상담 게시판을 두지 않는다. 관리자 전용 중개업무 도구(단계 2 손님 자료, 단계 P 공개 실거래 자료)는 D1·R2에 연결돼 있다. 단계 2 업무 도구(손님·매출장부·할 일·휴지통)는 처리방침 개정을 공개한 뒤 2026-11-22 Worker Secret `WORK_TOOLS_ENABLED`를 등록해 켜졌고, 사진은 처리방침에 사진 문장을 공개한 뒤 같은 날 `WORK_FILES_ENABLED`를 등록해 켜졌다. 단계 P는 자기 켜기 값을 따른다. FAQ 상담 작성 화면과 매물 문의 문장 도우미는 입력값을 서버로 보내거나 영구 저장하지 않고, 이용자가 직접 복사해 문자·카카오톡 앱에서 전송한다.
- 운영자는 Access 보호 관리자 화면 또는 승인된 JSON·사진 파일에서 공개 콘텐츠를 수정하고 GitHub에 반영한다.
- 전화·문자·공식 외부 채널로 상담을 연결한다.

사용자 또는 운영자의 최신 명시적 지시가 이 문서보다 우선한다. 미확정 정보는 추정해서 공개하지 않는다.

## 먼저 읽을 파일

작업 전 다음 순서로 실제 코드를 확인한다.

1. `CLAUDE.md`
2. `docs/01_천동_리더스시티_행복한부동산_서비스기획서.md`
3. `docs/02_천동_리더스시티_행복한부동산_시스템설계서.md`
4. `docs/03_천동_리더스시티_행복한부동산_개발진행체크리스트.md`
5. `README.md`
6. 변경 대상과 연결된 `src/`, `scripts/`, `tests/`, `docs/operations/` 파일

관리자 시스템 관련 작업은 `docs/리더스시티 행복한부동산 관리자시스템 설계서.md`와 `docs/리더스시티 행복한부동산 관리자시스템 개발 진행 체크리스트.md`를 추가로 확인한다.

중개업무 도구 작업은 `docs/work-tools/`의 문서 4개(기획서·설계서·개발 진행 체크리스트·테스트 체크리스트)와 `docs/adr/ADR-011-private-work-data-d1-r2-openai.md`를 추가로 확인한다.

작업 시작 전 관련 파일, 호출 흐름, 영향 범위를 확인하고 실제 코드 기준으로 판단한다.

## 문서 동기화 규칙

- 공개 범위, 데이터 스키마, 운영 정책, 관리자 편집 범위가 바뀌면 코드만 수정하지 않고 같은 작업에서 아래 핵심 문서와 관련 운영 가이드를 함께 갱신한다.
  - `docs/01_천동_리더스시티_행복한부동산_서비스기획서.md`
  - `docs/02_천동_리더스시티_행복한부동산_시스템설계서.md`
  - `docs/03_천동_리더스시티_행복한부동산_개발진행체크리스트.md`
  - `docs/리더스시티 행복한부동산 관리자시스템 설계서.md`
  - `docs/리더스시티 행복한부동산 관리자시스템 개발 진행 체크리스트.md`
  - `docs/operations/CONTENT_GUIDE.md` 등 변경된 스키마를 사용하는 운영 문서
- 수정 후 이전 범위나 폐기된 필드가 남아 있는지 전체 문서 검색을 실행한다.
- 현재 초기 데이터에 리더스시티 4·5블록만 있더라도 이를 시스템의 고정 허용값 또는 전체 영업 범위로 표현하지 않는다.
- 관련 문서가 코드와 일치하지 않으면 작업을 완료로 보고하지 않는다.

## 확정 공개 정보

| 항목 | 값 |
|---|---|
| 법적 상호 | 리더스시티행복한공인중개사사무소 |
| 브랜드명 | 리더스시티 행복한부동산 |
| 대표 | 백진옥 |
| 연락처 | 010-2790-8675 |
| 이메일 | packjinok123@gmail.com |
| 주소 | 대전광역시 동구 안샘로14번길 7, 리더스시티5블록 근린생활시설 105호 |
| 중개사무소 등록번호 | 30110-2023-00028 |
| 사업자등록번호 | 805-05-02602 |
| 영업시간 | 평일 09:00~20:00, 토요일 09:00~18:00, 일요일 휴무(예약 상담 가능) |
| 주차 | 리더스시티5블록 단지 내 상가 주차장 이용 가능 |
| 카카오톡 상담 | https://pf.kakao.com/_nxmabn/chat |
| 인스타그램 | https://www.instagram.com/readers.45_real.estate/ (머리 메뉴·홈 '블로그·유튜브 새 글' 칸 아래 바로가기, 홈 `sameAs`. 2026-11-19 사용자 제공. 관리자가 직접 등록한 공개 게시물은 같은 칸에 정사각 카드 최신 6개, 0건이면 바로가기만 — 2026-11-19 사용자 결정 "관리자에서 직접 등록") |
| 네이버 등록 매물 | `src/data/naver-listings.json`의 개별 공개 매물 카드와 `src/data/office.json`의 중개사 매물 지도 링크 |
| 실제 도메인 | https://leaderscityhappy.com |
| 전문 지역 | 대전광역시 동구 전역(천동·신흥동과 리더스시티 포함) |
| 주요 상담 단지 | 리더스시티 4·5블록, 신흥 SK뷰(상세 단지정보 공개) |
| 운영 현황 | 허위매물 0건·중개사고 0건. 2026-11-18 사용자 결정으로 홈·사무소 소개·`llms.txt`에 표시하지 않음(`office.json`의 `publicClaims` 값만 보존) |
| 상담 방식 | 대표 직접 상담(2026-11-17 운영자 확인) |

대표 소개 문안, 대표 사진, 공식 로고, 이메일과 `etc/`에 제공된 4·5블록 단지 사진은 2026-08-25 운영자 제공 자료를 기준으로 공개한다. 신흥 SK뷰 대표 사진은 2026-09-01 운영자가 직접 촬영하고 공개를 승인한 사진을 사용하며, 현재 홈·사무소·상세 상담 문구도 같은 날 승인했다. 공식 로고 원본은 `public/images/brand/leaders-city-happy-logo.png`, 화면용 최적화본은 같은 폴더의 WebP를 사용한다. 단지 수치는 공식 공개자료와 확인일을 함께 기록한다. 상세 경력·약력, 매물과 후기는 운영자 승인 전 확정하지 않는다.

## 주요 디렉터리 구조

```text
/
├─ src/
│  ├─ components/      공통 UI
│  ├─ data/            운영자가 수정하는 공개 JSON
│  ├─ layouts/         공통 HTML·SEO 레이아웃
│  ├─ lib/             데이터 타입·표시 유틸리티
│  ├─ pages/           Astro 정적 페이지와 robots/llms 엔드포인트
│  └─ styles/          전역 반응형 스타일
├─ public/             공개 정적 파일과 Cloudflare 헤더
├─ scripts/            빌드 전 콘텐츠 검증·외부 RSS 동기화
├─ tests/              Node 단위 테스트
├─ e2e/                Playwright 공개 화면 핵심 흐름
├─ worker/             동일 Worker의 Access 검증·관리 API
├─ docs/operations/    콘텐츠·배포·검색 등록 절차
├─ docs/adr/           승인된 아키텍처 결정
├─ docs/work-tools/    관리자 중개업무 도구 기획·설계·개발 진행·테스트 문서
├─ .github/workflows/  GitHub CI·예약/수동 외부 콘텐츠 동기화
├─ astro.config.mjs
└─ wrangler.jsonc
```

`dist/`, `.astro/`, `.wrangler/`, `node_modules/`, `.env`는 생성물 또는 로컬 정보이므로 커밋하지 않는다.

## 빌드·실행 방법

요구 환경은 Node.js 22.13 이상과 npm이다(업무 도구 마이그레이션 시험이 Node 내장 `node:sqlite`를 플래그 없이 쓰기 때문, CI는 24).

```bash
npm install
npm run dev
npm test
npm run check
npm run build
npm run assert:production-build
npm run test:e2e
npm run audit:lighthouse
npm run sync:bank:dry-run
npm run sync:woori:dry-run
npm run sync:external:dry-run
```

- `npm run check`: 공개 콘텐츠 검증 후 Astro·TypeScript 검사
- `npm run build`: 검사 후 `dist/` 정적 산출물 생성
- `npm run assert:production-build`: Production 환경변수로 만든 산출물의 robots·canonical·sitemap·JSON-LD·IndexNow 공개키·배포 marker 검사
- `npm run test:e2e`: 먼저 생성된 `dist/`에서 홈 상담 링크, 가격·면적 필터, 관심 매물 유지, 최대 3개 비교, 비저장 문의 문장, 404, 360px 메뉴·가로 넘침을 Chromium으로 검사
- `npm run audit:lighthouse`: 먼저 생성된 `dist/`의 홈·매물·단지 목록·신흥 SK뷰 상세·신흥 SK뷰 필터 결과를 모바일 Lighthouse 90점, LCP·TBT·CLS 내부 기준으로 검사
- `npm run deploy`: 검사·빌드 후 Wrangler로 Cloudflare 배포
- `npm run sync:bank:dry-run`: 허용된 부동산뱅크 공개 사무소 목록을 조회하고 예상 매물 변경을 파일 수정 없이 검증
- `npm run sync:woori:dry-run`: 우리집부동산 공개 매물 목록을 한 번 받아 예상 매물 변경을 파일 수정 없이 검증
- `npm run sync:external:dry-run`: `YOUTUBE_CHANNEL_ID`로 공식 Naver RSS·YouTube Atom을 조회하고 예상 변경을 파일 수정 없이 검증
- `node scripts/work-tools-progress.mjs --write`: 중개업무 도구 진행 체크리스트·테스트 체크리스트의 체크 표시나 결과 칸을 바꾼 뒤 진행표·점수표를 다시 쓴다. 표가 실제와 다르면 `npm test`가 실패하며, `--check`는 고치지 않고 확인만 한다.
- 실제 검색 공개 빌드: `PUBLIC_SITE_URL`과 `PUBLIC_ALLOW_INDEXING=true`를 함께 설정

`PUBLIC_ALLOW_INDEXING=true`인데 `PUBLIC_SITE_URL`이 없으면 빌드를 실패시킨다. 로컬 기본값은 `noindex`다. 현재 Cloudflare Workers Builds의 Production 이외 브랜치 빌드는 비활성화되어 있고, 롤백용 Cloudflare Pages 프로젝트도 2026-11-16부터 미리보기(Preview) 브랜치 배포를 끄고 `master` 배포만 유지한다. 별도 Preview URL이 아니라 로컬 화면과 PR CI를 공개 전 승인 근거로 사용한다.

## 핵심 모듈과 화면 흐름

- `src/data/home-content.json` → `src/lib/content.ts` → 홈 대표·사무소·리더스시티·신흥 SK뷰 상담 범위 설명과 사진
- `src/data/office.json` → `src/lib/site.ts` → 헤더(인스타그램 바로가기 포함)·푸터·사무소·오시는 길·네이버 등록 매물 링크·구조화 데이터
- `src/data/listings.json` → `src/lib/listings.ts` → 매물 목록 필터와 공개 상세 정적 생성
- `src/data/naver-listings.json` → `src/lib/naver-listings.ts` → 사진 없는 네이버 공개 매물 카드·홈 6건 단위 페이징·거래/유형/단지/가격/면적 필터·최근 등록/가격 낮은·높은/면적 작은·큰 정렬·관심 매물·최대 3개 비교·비저장 문의 문장·외부 상세 링크. 부동산뱅크 `등록기간` 시작일은 `registeredAt`으로 저장하고 최근 등록순을 기본값으로 사용한다. 홈 첫 화면 '최근 등록 매물' 제목 아래 줄('네이버 공개 매물 n건 · 최근 7일 등록 n건 · M월 D일 확인')은 `src/lib/naver-listing-recent.mjs`가 루트 `checkedAt` 기준 7일(당일 포함)로 세고(빌드한 날은 읽지 않음), 0건이면 가운데 조각을 뺀다. 다시 등록한 광고도 들어가므로 '새 매물'이라고 쓰지 않는다(2026-11-25 사용자 결정).
- 부동산뱅크 공개 사무소 목록 → `scripts/sync-bank-listings.mjs` → EUC-KR 공개 HTML의 현재 페이지 전체 파싱·네이버 ID 기준 갱신·직전 부동산뱅크 기준선에서 사라진 항목 삭제·다른 공급처 항목 보존(우리집부동산 매물은 재확인 상태 `woori` 표시까지 그대로, 같은 번호가 부동산뱅크에 올라오면 `bank`) → `naver-listings.json`. 정상 수집 뒤 `.github/listing-review-state.json`의 Bank `lastSeenAt`만 함께 갱신하며 경고 기준은 `.github/listing-review-policy.json`의 승인된 값만 사용한다. 기준이 `null`이면 경고 기능을 정상 비활성화하고 날짜 경과만으로 매물을 자동 종료·숨김 처리하지 않는다. 2026-08-26 1:1 문의의 본인 매물·하루 1회 허용 범위만 사용하며 로그인·상세·네이버 페이지는 조회하지 않는다.
- 우리집부동산 공개 중개사 홈페이지(`home.woori-house.co.kr/42957`)가 화면에 쓰는 공개 매물 목록 JSON(`/api/mm_list.aspx`, 로그인 없음) → `scripts/sync-woori-listings.mjs`(2026-11-24, 사용자 지시 "어 해") → `scripts/sync/woori-listings.mjs`가 엑셀과 같은 16칸 줄로 바꿈(상세주소 자리에는 동 번호와 광고 층·총층만, 호수 없음. 분양권 가격은 분양가 + 프리미엄 + 옵션) → 엑셀 가져오기와 같은 `createWooriListingImport`로 건너뛰기·형식 검사·지우기 → `naver-listings.json`과 재확인 상태 `woori`. 아파트·분양권만이 아니라 상가·토지·빌라 등 모든 종류를 받는다(2026-11-24 사용자 지시 "상가 토지도 해"·"그 밖도 다 해"). 매물종류 이름은 `woori-listing-import.mjs`의 이름 표로 사이트 종류로 바꾸고 표에 없는 이름이면 그날 반영 전체를 막는다(받아 본 이름은 아파트·아파트 분양권·상가점포뿐, 나머지는 추정). 아파트·분양권 밖의 제목은 이미 있는 제목 → 공개 매물명(지번·호수 꼴이면 안 씀) → `{동네} {종류}`(자동 받기는 법정동·건물 꼴로 `천동 복합상가`) 순서이고, 면적은 토지 `토지 …㎡`·단독 등 `대지 …㎡ · 연면적 …㎡`, 층이 없으면 `null`이다. 좌표·사진 주소·설명·중개사 이름은 쓰지 않는다. 총층을 알므로 층은 부동산뱅크와 같은 `7/22층`·`고/22층`이다. 2026-11-24 우리집부동산 회신(개별 API 없음, 로그인 없는 중개사 홈페이지 안내, 엑셀은 자주 받아도 되나 짧은 시간에 여러 번 부르면 IP 차단)에 따라 실행마다 요청 1번·다시 시도 없음이다. 빈 목록·다음 쪽 있음·처음 보는 진행 코드(`PRCS_CD`가 4가 아님)·형식이 틀린 줄이 하나라도 있으면 파일을 바꾸지 않고 실패한다(모르는 이유로 매물을 지우지 않음). 같은 날 엑셀(실제 33건)과 대조해 층 말고는 30건이 칸까지 같았다. 받는 곳은 사무소 PC다(아래 배포 절의 우리집부동산 줄).
- `src/data/complexes-overview.json` → 홈·목록의 `featuredComplexSlugs` 순서와 리더스시티 비교표의 `comparisonComplexSlugs` 범위를 분리하고, 리더스시티 4·5블록 숫자 카드·비교표·공통 현장 확인사항·관련 콘텐츠와 출처 제공
- `src/data/complexes.json` → 대전 동구 주요 단지의 alias·SEO·단위 자료 안내·사진·기본 사실·면적별 세대 구성·공급 구성·생활환경·시설 확인 상태·FAQ·관련 콘텐츠·복수 출처와 목록·상세 정적 생성. 신흥 SK뷰는 공식 합계·운영자 직접 촬영 사진·공개 문구 승인을 반영해 `published`로 공개하며 상세·사이트맵·매물 단지 필터에 포함
- `src/lib/complexes.ts`, `src/lib/complex-matching.mjs` → 공개 단지 순서 파생, NFKC·공백·구분기호 정규화와 긴 접두어 우선 매물 제목 매칭. 매칭되지 않은 매물은 숨기지 않음
- 공식 Naver RSS·YouTube Atom → `scripts/sync-external-content.mjs` → `src/data/external-links.json` 신규 `published` 항목과 자체 WebP 썸네일. YouTube alternate URL의 `/shorts/`는 `youtubeFormat: short`, 그 밖의 개별 영상은 `video`로 분류하며 기존 항목은 append-only로 보존. 한 출처의 일시 장애는 3회 이내 재시도 후 경고와 함께 건너뛰고 정상 출처만 반영하며, 두 출처 모두 장애이거나 출처·채널·XML·ID 신뢰 검증이 실패하면 전체 실행을 중단 새 블로그 글에는 글 앞부분 요약 `excerpt`(1 ~ 300자)와 네이버 분류 `category`(1 ~ 30자)를 함께 넣는다(2026-11-25 사용자 결정 '전부 추천대로'). 판정은 순수 함수 `src/lib/blog-excerpt.mjs`의 `buildBlogExcerpt()` 한 곳: 인사·자기소개 문장을 건너뛰고, 분류 '추천매물'·제목 '거래완료'·요약에 금액이나 동 번호·민감 문자열 검사(사무소 공개 값 예외 없이)·30자 미만이면 요약 없이 넣으며 실행을 멈추지 않는다. 제목이 매물 소개인 글(급매·매물, 타입 표기 + 매매·전세·월세)도 요약을 빼고, 글 앞 제목 되풀이와 '목차' 뒤는 덜어 낸다. 금액 규칙은 '원' 없이 쓴 세 자리 이상 숫자 + 만(`5,000만`)·숫자/숫자(`1000/50`) 꼴도 잡고(`100만 인구`·`2026/11`도 걸림), 두 자리 이하 숫자 + 만(`월세 50만`)·한글 숫자는 보지 않는다(2026-11-25 사용자 답 '전부 추천대로': 새 글 요약은 사람 확인 없이 자동으로 싣고 관리자 화면에서 고치거나 비움).
- `src/data/external-links.json` → 자동화 전 공식 블로그 128건·일반 영상 40건과 2026-08-26 확인한 공식 Shorts 32건을 기준으로 누적되는 원문 링크·자체 썸네일·최신순 카드. 관리자가 직접 등록하는 인스타그램 게시물(`type: instagram`, `/p/`·`/reel/` 주소, 썸네일 필수)도 같은 파일에 두며 홈 인스타그램 묶음에만 정사각 카드 최신 6개로 표시하고, 동기화는 이 항목을 건너뛰고 보존한다 블로그 항목만 선택 칸 `excerpt`·`category`를 둔다(유튜브·인스타그램에 넣으면 검사가 막음). 관리자 화면에서 그 글을 '수정'하면 '글 앞부분 요약'·'분류' 칸으로 두 값을 고치거나 비운다(2026-11-25. `src/lib/admin-blog-extras.mjs`의 `blogExtrasFromInput`: 줄바꿈·잇단 공백은 한 칸으로, 비운 칸은 키째 빼서 저장하고 빈 문자열을 저장하지 않음). 요약에 금액·동 번호 꼴이 있거나 원문 링크를 다른 글로 바꾸면 칸 아래에 알리기만 하고 저장은 막지 않는다(원문 링크를 바꿔도 두 칸을 저절로 지우지 않음). 공개 카드는 `src/lib/blog-card.mjs` 한 곳의 규칙으로 그린다: 요약은 글 앞부분 요약 → 옛 설명(`summary`) 순서이고 동기화가 넣은 틀 문장('리더스시티행복한부동산 공식 블로그에서 “'로 시작)뿐이면 요약 줄을 그리지 않으며, 분류 딱지는 분류가 있을 때만 그린다(틀 문장 머리는 동기화 결과와 시험으로 묶음). 이 카드 부품(`ExternalContentList.astro`)은 `/blog/`와 단지 화면의 관련 콘텐츠가 같이 쓴다. 유튜브 카드는 `src/lib/youtube-card.mjs` 한 곳의 규칙으로 그린다(2026-11-25 사용자 승인 16:45:31 "유튜브 추천대로"·17:23:42 "유튜브 전부 추천대로"): 제목 끝에 붙은 해시태그 묶음은 화면에서만 떼고(가운데 해시태그·묶음 앞 물결 "~"는 남김, 떼고 나서 비면 원래 제목, 저장값·썸네일 대체 텍스트는 그대로), 설명이 동기화 틀 문장('공식 YouTube 채널에서 “'로 시작)뿐이면 설명 줄을 그리지 않고(틀 문장 머리는 동기화 결과와 시험으로 묶음), 출처 이름표 대신 '일반 영상'/'Shorts' 딱지를 단다. `/youtube/`·단지 화면 관련 콘텐츠·홈 유튜브 칸이 같이 쓴다. 마우스 미리 재생 코드는 스크립트만 있는 부품 `src/components/YoutubeHoverPreview.astro` 한 곳(`ExternalContentList.astro`·`HomeYoutubeLead.astro`가 넣음, import 없이 HTML 안에 들어가야 함)이다.
- `src/data/deal-news.json`(거래 완료 소식, 맨 배열·처음 0건. 자료·검사·건수 읽기는 2026-11-25 PR #182, 입력 화면 `/admin/deal-news/`·홈 칸은 같은 날 일 7) → 꼴 검사 `validateDealNews()`(`src/lib/admin-deal-news.mjs`, 빌드 전·관리자 저장 전이 같이 씀) → 공개 글 `src/lib/deal-news.mjs`(`dealNewsLine()`·`publicDealNews()` published 새 것부터 5건). 칸은 `id`·`status`·`placeKind`(`complex|area`)·`umdName`(동구 법정동 45개)·`complexName`(아파트·30자)·`propertyKind`·`dealType`·`areaBand`(㎡ 정수) 8개뿐이고 금액·동·층·호수·날짜·손님·동의 칸은 없으며 다른 키는 거절한다. 초안도 공개 저장소에 올라가므로 올릴 수 없는 거래를 초안으로 두지 않는다. 넣는 순간 판정 `judgeDealNews()`(잔금 끝남, 계약일 + 60일이 지남 — 61일째부터 올림은 2026-11-25 16:45:03 사용자 확정, 매매는 실거래 자료에 나타난 것을 사무소가 확인함, 단지 이름은 아파트이고 같은 단지·면적대·거래 종류 최근 6개월 3건 이상일 때만, 아니면 동네 이름)은 입력 화면에서만 하고 계약일·잔금·건수·풀리는 날은 저장·주소·브라우저 저장소에 넣지 않는다(JSON 직접 고치기·복원은 꼴만 봄). 건수는 업무 API `GET /work/realprice/deal-count?apt=&band=&deal=`(`worker/realprice-deal-count.mjs`, 읽기만·감사 없음·동구 밖 400 `RT_REGION_NOT_ALLOWED`, 해제만 빼고 직거래·갱신도 셈). 실거래 자료 단지 이름(`apt_nm`)을 그대로 넣으면 지번·동 번호 꼴이라 막히는 이름이 동구에 12개이므로 화면은 그 이름에서 괄호 안 글(지번 등)을 덜어 채우고 고칠 수 있게 하며, 덜어도 남는 번호 꼴은 같은 검사가 막고 까닭을 보인다(2026-11-25 사용자 결정 17:32:49 "전부 추천대로"). 손님 동의는 받지 않고 처리방침도 고치지 않는다(2026-11-25 사용자 결정 14:16:45·15:20:21·15:35:59). 상세는 시스템설계서 11.7절·ADR-012 결정 11.
- `/admin/deal-news/` → 관리자 '거래 완료 소식'(2026-11-25 일 7, 사용자 결정 17:32:49 "전부 추천대로"·17:34:06 질문 답 "전세·월세도 찾기"). 위 알약 메뉴 '홈페이지 글' 묶음의 '거래 완료 소식'(짧은 이름 '소식'). 화면 문장은 순수 함수 `src/lib/admin-deal-news-view.mjs`, 판정·꼴 검사는 `src/lib/admin-deal-news.mjs` 그대로다. 세 단계(① 거래: 건물 종류 5개·거래 종류 3개·계약일·잔금·매매만 실거래 확인 ② 어디로 올릴지 ③ 홈에 보일 모습·판정 상자)이고, 아파트 + 실거래가가 켜져 있으면 업무 API `GET /work/realprice/deal-complexes?q=`로 단지를 한 번 찾고 → 그 단지 실거래 자료의 전용면적대 단추(또는 '목록에 없음' → 직접 넣기) → `deal-count` 한 번 → 3건 이상이면 단지 이름 칸, 아니면 동네 이름이다. 저장은 공통 변경 미리보기 → 서버 사전 검증 → `deal-news` 한 자원 저장이고 8칸뿐이다. 계약일·잔금·건수·풀리는 날은 화면 메모리에만 둔다. 올릴 수 없는 거래는 초안으로도 저장하지 않는다. '홈에서 지우기'도 같은 저장 전 확인을 거친다. 서버를 부르므로 prerender 목록에 넣지 않는다. 변경 이력 화면 자원 목록에도 있다.
- 업무 API `deal-complexes`(`worker/realprice-deal-count.mjs`의 `searchDealNewsComplexes()`, 경로 `worker/work-public-tools.mjs`, 켜기 값 `WORK_REALPRICE_ENABLED`): 읽기만 하고 감사는 없다. 건수와 같은 최근 6개월 대전 동구 `rt_trades`의 매매·전월세 두 기본 키 범위를 읽는다(새 색인·마이그레이션 없음, 구간은 `dealNewsSearchRanges()` 한 곳). 해제 거래를 빼고, 단지마다 거래 종류(매매·전세·월세)별 전용면적대(10 ~ 400㎡)를 준다. 최근 거래일 순 30곳까지(넘으면 `RT_DEAL_COMPLEXES_PARTIAL`)이다. 읽기 한도가 hard면 429 `RT_READ_BUDGET`, soft면 200 `available: false`다.
- `src/data/deal-news.json` → `src/pages/index.astro` → 홈 '최근 거래 완료 소식'. 사무소 칸 바로 아래이고, `publicDealNews()`가 1건 이상일 때만 `section.home-deals`를 그린다(0건이면 HTML 없음, 그림 없음, 2026-11-25 사용자 결정 17:32:49 "전부 추천대로"의 0건 숨김). 휴대폰은 줄 목록, 700px 이상은 카드 칸이다(`src/styles/home.css` `.home-deals*`). 이 JSON이 바뀐 커밋은 IndexNow가 홈(`/`)을 알린다.
- `src/layouts/BaseLayout.astro` → 페이지별 title, description, canonical, robots, JSON-LD와 공개 하위 페이지 `BreadcrumbList`. 홈은 `WebSite`와 `RealEstateAgent`·`LocalBusiness`를 고정 `@id`로 연결한 단일 `@graph`를 제공
- `src/pages/robots.txt.ts`, `llms.txt.ts`, sitemap integration → 검색 로봇 안내
- `scripts/indexnow.mjs`, `.github/workflows/notify-indexnow.yml` → 성공한 `master` CI의 변경 URL 계획 → 운영 `/deployment-marker.json`의 `source.commit`이 그 커밋이거나 후속 커밋인지·공개키 확인 → 네이버 IndexNow 알림
- `.github/workflows/verify-production-deploy.yml` → `scripts/verify-production-commit.mjs` → `master` push 커밋이 운영 `/deployment-marker.json`의 `source.commit`과 같거나 그 조상이 될 때까지 확인 → 시간 초과 시 Action 실패(GitHub 실패 알림)
- `/admin/` → 관리자 대시보드(2026-11-23 A안, 사용자 선택 16:32:35·16:54:58). 980px 이상은 숫자 띠 4칸 + 칸 넷(할 일·다가오는 계약 일정·이번 달 돈·실거래·매물), 979px 이하는 칸 넷만이고('다가오는 계약 일정' 칸 머리에 '달력' 고리, 2026-11-26), 관리 API 연결 상태는 접힌 한 줄이다. '실거래·매물' 칸 아래쪽 '부동산뱅크 자동 받기' 줄과 그 아래 '우리집부동산 자동 받기' 줄은 빌드 때 `.github/listing-review-state.json`의 출처별(`bank`·`woori`) `lastSeenAt` 최댓값을 싣고 화면을 연 때 잰다(서버를 부르지 않음). 부동산뱅크는 그 날 0시(한국 시각)부터 36시간이 넘었으면 '! … 멈춤'(`bankSyncState`)이고, 우리집부동산은 '오늘 받았나'로 보아(2026-11-25 사용자 결정 "대시보드에 오늘 못 받았다고 알림정도만", 메일·이슈 알림 없음) 받은 날이 오늘이거나 어제이면서 한국 시각 10:00(`WOORI_SYNC_DUE_TIME`) 전이면 정상, 그 밖은 '! 우리집부동산 오늘 못 받음 · 마지막 11.23(월)'과 그 아래 엑셀 가져오기 화면(`/admin/listings/editor/`)으로 가는 고리 "사무소 PC를 켜거나 '우리집부동산 엑셀 가져오기'로 올려 주세요"를 보인다(`wooriSyncState`). 우리집부동산 매물이 0건이면 받은 날을 알 수 없다는 글만 보인다. 서버 요청은 `src/lib/work-dashboard-client.ts` 한 곳 → 읽기만 하는 업무 API `dashboard` → `worker/work-dashboard.mjs`(단계 2 칸은 `WORK_TOOLS_ENABLED`, 실거래 칸은 `WORK_REALPRICE_ENABLED`를 따로 보고 봉투는 늘 200·칸마다 `ok`, 둘 다 꺼지면 D1을 읽지 않음, 단계 2 칸을 읽으면 감사 `dashboard.view`이고 감사를 못 남기면 그 칸들을 `AUDIT_UNAVAILABLE`로) → 화면 문장은 `src/lib/work/dashboard-view.mjs`. 돈 칸은 매출장부 합계와 같은 문장을 쓴다. 이름·제목은 주소·브라우저 저장소에 넣지 않고, 미리 그리는 중에는 부르지 않는다. 상세는 `docs/work-tools/` 설계서 6.14절.
- 관리자 공용 틀(`src/layouts/AdminLayout.astro`, 전체 메뉴 창의 목록 `src/components/admin/AdminMenu.astro`, 알약 그림 24개 `src/components/admin/AdminPillIcon.astro`. 2026-11-23 새 겉모양, 사용자 승인 11:34:13 "이대로 구현") → 왼쪽 고정 목록 없이 화면 위 한 줄이다. 980px 이상은 로고 · 알약 줄 · '전체 메뉴' 단추가 한 줄이고, 979px 이하는 제목 줄 + 알약 줄 + 아래 탭 4개다. 알약 줄은 업무 도구(아래 단계 12개)·네이버 매물(2개) 화면에서는 그 아래 단계, 그 밖의 화면에서는 980px 이상에서만 구역 10개를 보인다. 아래 단계 줄 화면은 980px 이상에서 줄 맨 앞(미는 줄 밖)에 '대시보드' 알약을 고정한다(2026-11-23 사용자 선택 16:36:32). '전체 메뉴' 창(`dialog.admin-sheet`)은 PC·휴대폰이 같이 쓰고, 위 줄은 고정하지 않는다. 색은 `src/styles/admin.css`의 `.admin-body`에 둔 관리자만의 값이다(`--ds-*` 8개는 공개 화면과 이름만 같고 값이 다름, `--ad-*` 11개는 관리자 전용). 관리자 화면만 바꾸는 작업은 공개 `global.css`를 건드리지 않고, 빌드한 공개 화면 산출물이 그 전과 같은지 대조한다. 상세는 `DESIGN.md` '관리자 틀'·'관리 화면 모양'과 `docs/work-tools/` 설계서 7.1절.
- `/admin/deployment/` → 마지막 관리자 저장 commit·resource digest와 Production marker v2를 비교한 배포 중·공개 완료·최신 배포 포함·지연·확인 불가 상태
- `/admin/history/` → 허용 공개 JSON별 현재 `master` 변경 이력, 과거 JSON과 현재 JSON의 안전한 diff, 현재 스키마 재검증, 정확한 2차 문구와 최신 blob SHA를 요구하는 새 커밋 복원
- `/admin/help/` → 관리 화면 27곳 제목 아래 처음에는 접힌 '이 화면 사용법' 상자와 같은 글을 모은 사용 안내(메뉴 '확인' 묶음 끝, 휴대폰 아래 탭 제외). 문구는 `src/lib/admin-help.mjs` 한 곳에 두고, 작은따옴표로 적은 단추·칸 이름과 숫자를 `tests/admin-help.test.mjs`가 화면 원본·코드와 대조한다. 관리 화면의 단추 이름·시각·개수를 바꾸면 이 문구도 함께 고친다. 아홉 곳에만 단계 그림 11칸이 있다(2026-11-24 사용자 결정 "B 단계 그림 줄"로 계약서 사본·장부 줄 고치기·휴대폰 캘린더 구독, 같은 날 14:13:32 "AI 관련 기능이나 어려워 보이는거만"으로 계약서 AI 일정 뽑기(두 칸)·글 초안·홍보물 만들기(두 칸)·매물 안내지·부동산뱅크 엑셀 가져오기·변경 이력 복원을 더함, 상자에는 없음). 그림 글은 `src/lib/admin-help-figures.mjs`, 그림은 `public/admin/help/img/`, 크기·번호 자리·화면 원본 지문은 `src/lib/admin-help-images.json`이고, `npm run build` 뒤 `npm run help:shots`로만 찍는다(e2e 가짜 업무 API `e2e/support/*`, 이 PC에서). 그림에 찍힌 칸의 원본(그림마다 `sources`: 화면 .astro, 그 칸을 그리는 스크립트, 그 칸 글의 순수 함수. 서버 요청·공용 서식·법령 자료·CSS·`src/layouts/`는 넣지 않음)이 바뀌면 `tests/admin-help-images.test.mjs`가 떨어지므로, 그 칸을 고치는 PR이 같은 PR에서 다시 찍고 바뀐 그림을 눈으로 확인한다. 그 칸을 그리는 코드를 새 파일로 나누면 `sources`에 더한다. 계약서 AI 두 칸(`staleness: "warn"`)만은 낡아도 시험이 떨어지지 않고 `npm test` 출력과 GitHub `::warning` 주석으로 그림 이름·바뀐 파일을 알린다(사용자 결정 "AI 칸만 경고"). 그 경고가 보이면 이 PC에서 다시 찍어 넣는다.
- `/admin/listings/`, `/admin/listings/editor/` → 네이버 공개 매물 현황·검색·유형·재확인 출처 필터와 확인일 정렬, 부동산뱅크 EUC-KR HTML-table `.xls` 브라우저 가져오기, 우리집부동산 매물 목록 UTF-8 HTML-table `.xls` 브라우저 가져오기(2026-11-24, `src/lib/admin/woori-listing-import.mjs`, 부동산뱅크 칸과 따로 둔 '우리집부동산 엑셀 가져오기' 칸. 머리칸 16개가 같아야 하고 호수·지번·중개사 메모는 버리며 아파트·분양권은 `{매물명} {동}동` 제목과 괄호 안 광고 층 `7층`·`고층`을 씀(이미 `7/22층`처럼 같은 층으로 시작하는 값이 있으면 그 값을 둠). 상가·토지 등 동 번호 없는 줄도 위 자동 받기와 같은 규칙으로 싣고(엑셀 층은 상세주소에서 따로 떨어진 `1층`의 숫자만), 처음 보는 매물종류면 저장을 막음. 새 매물 요약은 고정 문장, 부동산뱅크 매물은 건너뛰고 까닭을 보임. 직접 등록 매물과 번호가 같으면 `woori`로 넘어가되 설명·방향과 아파트·분양권 밖의 제목은 직접 쓴 값을 둠. 재확인 상태 출처 `woori`가 기준선이라 다시 올리면 지난번 `woori` 매물 가운데 이번 파일에 없는 것만 내림. 매일 자동 받기(아래 줄)가 멈췄을 때 쓰는 비상용), 그 밖의 네이버 매물 직접 등록·수정·등록 종료. 원본 XLS는 서버로 보내지 않고 정제된 공개 목록과 재확인 상태를 한 Git 커밋으로 저장한다. 직접 등록 매물의 단건 `확인 완료`는 공통 변경 미리보기·최신 SHA 검증 뒤 `lastReviewedAt`만 새 커밋으로 갱신하며 변경 이력에서 복원할 수 있다. 재확인 정책이 미설정이면 관리자 화면도 `기준 미설정`으로 표시한다.
- `/properties/` → 공개 매물을 거래·유형·단지·가격·면적으로 좁히고, 공개 ID만 브라우저 `localStorage`에 최대 30개 관심 매물로 저장하며 최대 3개를 비교 선택한다. `/properties/compare/?ids=...`는 공개 ID만 복원하고 `noindex,follow`, canonical `/properties/`를 사용한다. 문의 조건과 자유 메모는 현재 페이지 메모리에서만 문장으로 만든다.
- `/blog/`, `/youtube/` → 지역 콘텐츠를 원문 종류별로 분리하고, 유튜브는 일반 영상을 기본으로 `일반 영상·Shorts 보기`를 전환하며 독립 페이지에서 6개 단위로 탐색
- `/faq/` → 승인된 공개 FAQ 38개를 8개 카테고리 바로가기·구역별 아코디언으로 표시하고 서버에 저장하지 않는 문자 상담 작성 화면
- `/admin/content/` → 홈 대표·사무소·리더스시티 설명과 대표 사진
- `/admin/external-links/` → 네이버 블로그·유튜브·인스타그램을 분리한 관리 카테고리(인스타그램은 정보 불러오기 없이 사진 직접 등록, 공유 주소의 물음표 뒤 꼬리 제거), 유튜브 일반 영상·Shorts 형식 선택, 카테고리별 건수·검색·링크 미리보기·썸네일, 블로그 글의 '글 앞부분 요약'·'분류' 고치기·비우기(2026-11-25)
- `/admin/complexes/` → 리더스시티 전체 비교 콘텐츠와 대전 동구 지역·단지 소개·사진·면적·공급·생활환경·시설 상태·FAQ·관련 콘텐츠·복수 출처·확인일
- `/admin/work/`·`fee/`·`messages/`·`schedule/` → 관리자 전용 중개업무 도구 단계 0. `src/data/work/legal-rules.json`(공개 법령 요율·기한·판정 기준과 출처) → `src/lib/work/*.mjs` 순수 함수 → 중개보수 계산·안내 문자·계약 일정·`.ics`. 입력값은 저장·서버 전송·URL·브라우저 저장소에 넣지 않고, 법령 데이터는 `validateLegalRules()`로 빌드 전 검증한다. 다만 안내 문자 화면의 '특약 메모' 아래 '저장한 문구' 칸(중개날개 대조표 12위, 사용자 답 2026-11-30 11:28:46·13:49:39)은 예외로, 업무 API `message-snippets`(`worker/work-snippets.mjs`, D1 `settings`의 `message_snippets`·`message_snippets_version` 두 행, 구조 번호 그대로)에 특약·안내문을 100개 × 2,000자까지 저장한다. 서버 요청은 `src/lib/work-message-snippets-client.ts` 한 곳, 화면은 `src/lib/work-message-snippets-section.ts`, 검사·문장은 순수 함수 `src/lib/work/message-snippets.mjs`이고, '저장한 문구 열기'를 누르기 전에는 서버를 부르지 않아 탭 미리 그리기 목록에 그대로 둔다. 주민등록번호·전화번호·이메일 꼴은 저장하지 않고(사무소 공개 번호·이메일은 됨), 지우기는 휴지통을 거치지 않으며, 감사 `reason`에는 종류(`kind=…`)만 넣는다. 그래서 안내 문자 화면 머리 딱지는 '입력값은 저장 안 함'이다(다른 세 화면은 '저장하지 않음' 그대로). 처리방침은 고치지 않았다(같은 답 "이번엔 그대로"). 상세는 `docs/work-tools/` 설계서 6.19절. 상세는 `docs/work-tools/`.
- `/admin/work/realprice/`·`realprice/settings/`·`realprice/promo/` → 관리자 전용 실거래가 화면(단계 P, 업무 도구 아래 단계 "실거래가", 설정·홍보물 화면은 "실거래가"를 지금 구역으로 표시). 서버 요청은 `src/lib/work-realprice-client.ts` 한 곳 → 업무 API `realprice/status`·`trades`·`complexes`·`watch`·`refresh` → 화면 문장·금액은 `src/lib/work/realprice-view.mjs` 순수 함수. 휴대폰·PC가 같은 순서(상태 한 줄 → 보기 3칸(새 거래·주요 거래·관심 단지) → 찾기칸 → 거르기 단추 6개 → 'n건 보는 중' 줄)이고(D안, P1-f), 구 거르기(2026-11-25 0008, 처음 값 '전체' — 사용자 결정 "처음 값은 전체로 해줘")는 980px 이상이 보기 3칸 아래 구 단추 6개 한 줄, 979px 이하가 거르기 단추 줄 맨 앞 '전체 구' 고르기 하나이며 업무 API `trades`에 `lawd`로 간다. 표·카드·단지 상세 머리·관심 단지 목록 줄마다 '서구 · 둔산동'처럼 구 이름을 보이고("구 이름도 줄마다 보이게 해줘"), 홍보물에는 구 이름 줄을 새로 넣지 않고 고정 '대전 동구' 자리만 그 거래의 구로 바꾼다("홍보물에는 안 넣어도 돼"), 목록은 1220px 이하 세 줄 카드·1221px 이상 표다. 탭 미리 그리기는 prefetch만. 업무 API `trades`는 `q`(단지·동 이름, 1 ~ 30자, 결합값만)와 `view=major`(최근 30일 매매에서 해제·직거래를 뺀 신고가 전부 + 금액 상위 10건)와 `sort=date|received|price`(계약일순·올라온 순 `first_seen_at`·높은 가격순, 2026-11-30, 커서는 (정렬값, 거래 ID), 정렬용 색인 없음)를 받고, 셋이 없으면(또는 `sort=date`면) 응답은 이전과 같다. 화면의 정렬은 'n건 보는 중' 제목 옆 글자 단추이고 화면 메모리에만 두며, 주요 거래는 면적을 좁힌 `view=major` 두 번을 더 불러(최대 3번) 신고가·금액·84㎡대(전용 80 ~ 85㎡)·59㎡대(전용 55 ~ 60㎡) TOP 10 묶음 4개로 보이고 묶음 머리 줄마다 담기 단추가 있다(상한 6건 그대로). 거래마다 담기 체크칸(표 맨 앞, 휴대폰 카드 오른쪽 아래)으로 최대 6건(해제 거래 제외)을 화면 메모리에만 담아 `promo/?ids=`로 넘기고, 홍보물 화면은 `trades?ids=`로 다시 읽어 해제·찾지 못한 거래를 빼고 알린 뒤 '카드 모양' 4가지(기본·깔끔 카드·잡지·다크, 처음 기본, 화면 메모리에만) → '담는 방식'(모아 보기·표 한 장·한 건씩)·'넣을 것'(그래프·최근 거래. 최근 거래는 업무 API `realprice/complex`로 같은 단지·같은 면적 매매 3건까지, 2026-11-30. 미리보기 칸에서는 처음에 접음) → 그림 저장 → 올릴 곳 단추 4개(누르면 그곳 글 복사, '✓ 복사됨') 순서이고(2026-11-24 새 모양) 순수 함수 `src/lib/work/realprice-promo.mjs`로 글 4가지(스레드·인스타그램·블로그·카카오톡)를, `src/lib/work-realprice-card.ts`로 1080×1350 카드 PNG(data 주소, 4건까지 한 장·5건은 3 + 2·6건은 3 + 3, 딱지 '▲ 신고가'·신고가 오름 폭 '▲ 300만')를 만들고 A4는 인쇄 CSS로 한 장에 맞춘다. 1221px 이상에서는 목록 오른쪽 380px '미리보기' 칸(D-3, 2026-11-23. 1440px 이상은 이 화면 틀만 1680px까지 넓히고 칸을 480 ~ 538px로, 2026-11-25 사용자 선택 "① B, 큰 모니터")이 담는 대로 같은 카드 그림·글 복사·A4를 바로 보이고(담은 거래 다시 읽기·해제 빼기·명시사항 막기는 홍보물 화면과 같은 `src/lib/work/realprice-promo-load.mjs`, 칸이 숨어 있으면 부르지 않음), 1220px 이하는 아래 막대 '홍보물 만들기' 그대로다. 카드에는 아래 칸 위 작은 글로 출처·받은 시각·계약일 기준 안내와 흐름을 그린 장에만 '흐름 기준' 한 줄(`promoBasisLine`), 그 아래 사무소 명시사항 5항목(상호 크게)이 장마다 자동으로 붙는다(2026-11-25 사용자 요청 "출처랑 명함부분은 … 표에만 나오게끔", 상자 없음). 글 4가지는 2026-11-27부터 같은 짧은 글 하나다(사용자 요청 "홍보물 글내용이 너무 복잡해서 보기가 힘드네 … 부동산 이름 하고 전화번호만 나오게하고"·15:54:03 답): 제목("동구 매매 실거래 (9.8 ~ 10.25)") → 거래 한 줄씩("단지 59㎡ 3억 8,400 · 29층", 면적 소수점 버림, 신고가면 줄 끝에 " · 신고가") → 법적 상호·연락처 한 줄(`promoOfficeLine`)이고, 인스타그램은 끝에 해시태그, 블로그는 첫 줄 앞에 '제목: '을 더한다. 출처·받은 시각·계약일 기준 안내·흐름 기준·판정 기준·명시사항 5항목은 글에 넣지 않고 그림에만 둔다(스레드는 500자를 넘으면 거래를 그림에 맡기고 줄임). 동 번호는 넣지 않으며, 명시사항이 비거나 받은 시각을 모르면 만들지 않는다(P1-e). 매매 거래마다 업무 API `realprice/insights?ids=`(1 ~ 30개, `worker/realprice-insights.mjs`)로 같은 단지·같은 전용면적의 12개월 흐름선·직전 거래·최고가 대비(앞선 최고 = 22.8 신고가 기준)·최근 3개월 거래 수를 받아, 표는 칸 3개, 휴대폰 카드는 접힌 '흐름·직전 거래' 줄, 홍보물 카드는 흐름선·회색 칸으로 보인다(화면 문장은 `src/lib/work/realprice-insight-view.mjs`). 자료가 없으면 카드 줄을 두지 않고 까닭은 목록 위 한 줄로 알린다. 단지 번호가 있는 거래 줄(단지 이름 단추)을 누르면 단지 상세 칸(2026-11-25)이 열린다: 1221px 이상은 오른쪽 미리보기 칸 자리에 겹쳐(`dialog.show()`, 미리보기는 `inert`, 닫으면 그대로) 열고 1220px 이하는 화면 전체(`showModal()`, 아래 막대·아래 탭을 덮음)이며, 폭은 미리보기 칸이 보이는지로 가른다. 업무 API `realprice/complex?apt=&area=`(`worker/realprice-complex.mjs`, 매매만, 신고가·흐름과 같은 묶음·비교 대상, 읽기 한도·감사 없음은 insights와 같음)로 면적 목록·그 면적 최근 거래·직전·숫자 칸 5개('평' 대신 '○○㎡대 최고')·36개월 흐름·최근 거래 20건을 받고, 칸 부품은 `src/lib/work-realprice-detail.ts`, 글은 순수 함수 `src/lib/work/realprice-complex-view.mjs`다. 응답은 단지 + 면적 열쇠로 화면 메모리에만 두고, 준공 연도·세대수는 자료에 있을 때만 쓴다. '홍보물에 담기'는 목록 체크칸과 같은 담기 상태(최대 6건)를 쓴다. 상세는 `docs/work-tools/` 설계서 22.10·22.17·22.20절.
- `/admin/work/customers/`·`customers/detail/?id=`·`/admin/work/notes/` → 관리자 전용 손님·손님 카드·메모 창고(단계 2). 서버 요청은 `src/lib/work-customers-client.ts` 한 곳 → 업무 API `session`·`customers`·`customers/:id`(거래마다 일정 `events`·계약서 사본 `files` 포함, 구조 번호 10부터 그 손님에 붙인 열린 할 일 `tasks` 20개까지)·`notes`·`deals`(POST, 손님 카드 '새 거래') → 화면 문장은 `src/lib/work/customers-view.mjs` 순수 함수. 메뉴에는 '손님'만 두고 메모 창고는 손님 화면 위 링크로 연다. 업무 세션이 꺼져 있으면 손님 자료를 부르지 않고, 손님 카드 주소에는 무작위 UUID만 넣으며 이름·전화는 주소·브라우저 저장소·제목에 넣지 않는다. 서버를 부르므로 prerender 목록에 넣지 않는다. 찾기 말(`q`)은 업무 API 요청 주소에만 들어가고 화면 주소에는 남기지 않는다. 손님 카드 '거래·일정' 칸의 '새 거래'(2026-11-25)는 거래 제목·거래 종류·물건 종류·(오피스텔이면) 일정 기준·이 손님의 쪽만 받아 이 손님 한 명을 참여자로 `POST deals`를 부르고(금액·날짜·규제 지역은 서버 기본값, 검사는 `customers-view.mjs`의 `checkDealInput`), 저장 뒤 손님 카드를 다시 읽어 새 거래 칸에 장부·계약서 사본 칸을 붙인다. 거래 제목은 주소·브라우저 저장소·문서 제목에 넣지 않는다. 금액·계약일·일정 직접 넣기와 거래 고치기 화면은 아직 없다. 한 칸 찾기(2026-11-30, 중개날개 대조표 10위): 손님 화면 찾기 칸 하나로 손님 목록(`customers?q=`)과 메모·일정(업무 API `search?types=notes,events,appointments` → `worker/work-search.mjs`. 메모는 손님 연결과 함께, 일정은 거래 일정(취소한 거래 뺌)·거래 없는 일정, 종류마다 20건, 일정은 섞어 다가오는 순(오늘 포함 뒤 가까운 날 → 지난 것 최근 것, 2026-11-30 사용자 결정 "다가오는 순으로 해")으로 서버가 자름, 감사 `search.run`은 개수만)을 함께 찾고, 메모는 손님 카드(손님이 없으면 메모 창고)·일정은 달력의 그날(`/admin/work/calendar/?on=YYYY-MM-DD`)로 간다. 'ㅇㅎㅈ'처럼 한글 자음만이면 손님 이름 초성으로만 찾는다(순수 함수 `src/lib/work/hangul-initials.mjs`. D1 구조 변경 없이 Worker가 최근 고친 손님 2,000명까지 읽어 맞추고, 넘으면 `scanLimited`로 알림). 화면 문장·이동 주소는 `src/lib/work/search-view.mjs`. 상세는 `docs/work-tools/` 설계서 6.16절. 손님 카드 기본 정보 다음(PC는 오른쪽 칸 맨 위)의 '다시 연락할 날' 칸(2026-11-30, 중개날개 대조표 6위, 화면 `src/lib/work-recontact-section.ts`, 글은 `src/lib/work/recontact-view.mjs`)은 날짜(빠른 단추 4개·달력, 꼭 넣음)와 제목으로 `createTask({ title, dueOn, customerId })`를 한 번 부르고 손님 카드를 다시 읽는다. 답을 잃으면 다시 읽어 같은 제목·날짜의 새 할 일을 찾는다. 메모 창고 블록(글·소제목·체크·표·강조 상자·구분선·사진)·폴더(30개)·즐겨찾기·태그(5개)·메모 사진(한 메모 30장)의 서버는 D1 구조 11(`migrations/work/0011_memo_blocks.sql`, 0010 다음, 2026-11-30, 중개날개 대조표 11위)이다: 블록은 `notes.blocks_json`에 두고 `body`는 서버가 블록에서 만든 읽기 글이라 손님 카드는 그대로 `body`만 읽고 한 칸 찾기는 제목과 `body`를 보며, 블록은 업무 API `notes/:id`(GET, 감사 `note.view`)에서만 준다. 즐겨찾기·폴더 옮기기 `notes/:id/flags`는 `version`·`updated_at`을 바꾸지 않고, `note-folders`(지우면 안의 메모를 미분류로, 휴지통 없음, 폴더 이름은 감사·로그에 넣지 않음)·`note-tags`가 있다. 메모 사진은 `X-Work-Owner: note:{uuid}`(`files.note_id`, 손님·거래 칸 NULL)이고 켜기 값 `WORK_NOTE_PHOTOS_ENABLED`가 없으면 본문을 읽기 전에 503 `NOTE_PHOTOS_DISABLED`다(처리방침에 메모 사진 문장을 공개한 뒤 등록). 메모·손님·거래를 지우는 batch는 지우는 메모의 사진 행을 같은 휴지통 묶음으로 옮긴다(`files.note_id`에 외래 키가 없어 빠뜨리면 주인 없는 사진이 남음). 저장은 저장 단추로만이고 화면은 다음 PR이다. 상세는 `docs/work-tools/` 설계서 6.18절.
- `/admin/work/ledger/`(매출장부 화면, `src/lib/work-ledger-client.ts` 한 곳 → 화면 문장·CSV는 `src/lib/work/ledger-view.mjs` 순수 함수)과 업무 API `deals`(GET 목록)·`ledger`·`ledger/:id`·`ledger/summary`·`ledger/export`(CSV 내려받기 전 감사만 남김, 그 응답 뒤에만 CSV를 만들고 `=`·`+`·`-`·`@`로 시작하는 칸은 수식 막기) → `worker/work-ledger.mjs` → D1 `ledger_entries`(구조 5, `migrations/work/0005_ledger.sql`) 매출장부(단계 2). 업무 도구 아래 메뉴는 묶음 3개(손님·돈 / 상담 도구 / 홍보 만들기, 묶음마다 `role="group"` + `aria-labelledby`, 화면 위 알약 줄은 sr-only 제목)이고, 손님 카드 거래 칸 안에 장부 칸이 있다. 한 거래에 보수 줄 여러 개, 거래·손님을 지우면 장부 줄은 남기고 거래 연결만 끊는다(`snap_*`에 날짜, 빈 `label`에 거래 제목). 1221px 이상(마우스·손가락 모두)은 11칸 표에서 칸을 눌러 바로 고치고(표 조각 `src/lib/work-ledger-grid.ts`, 순수 함수 `src/lib/work/ledger-grid.mjs`, 칸마다 `PATCH ledger/:id`, 공급가액을 고치면 부가세가 10%였던 줄만 함께 바꿈, 되돌리기 20단계는 화면 메모리에만, 2026-11-23 D-2a), 합계 칸·달별 표 대신 표 안에 합계 줄·달 줄(받을 금액은 합계 응답의 `receivableWon`·입금액·미입금, 서로 빼서 맞추지 않음)을 둔다. 1221px 이상 + 마우스에서는 연도·기준일·거르기·되돌리기·CSV·'장부 줄 만들기'를 표 위 한 줄로 옮긴다(스크립트가 옮기고 좁히거나 목록이 숨으면 되돌림, 2026-11-23 D-2a2). 1221px 이상 표 안에서는 합계 줄 아래 빈 새 줄로 거래 없는 장부 줄을 바로 적고(날짜 오늘·종류 지출로 열림, Enter 저장·Esc 버림), 줄 끝 휴지통 그림으로 한 번 더 물은 뒤 휴지통으로 옮긴다. 표에서 한글을 조합하는 중의 Enter·Tab·Esc는 입력기에 맡긴다(2026-11-23 D-2b). 1220px 이하는 카드와 입력 화면이다. 합계 기준일은 잔금일·계약일·입금일이고 기준일이 없는 줄은 'n건'으로 따로 센다. 부가세 다름(보수만)·법정 상한 초과는 저장하고 `warnings[]`로만 알린다. 상세는 `docs/work-tools/` 설계서 6.12절.
- `/admin/work/calendar/`(달력 화면, 2026-11-26 사용자 답 2026-11-25 23:32:21·11-26 08:59:51·09:18:41, 보관 안내 문구 09:30:29) → 서버 요청은 `src/lib/work-calendar-client.ts` 한 곳 → 업무 API `calendar?from=&to=`(거래 일정·할 일·거래 없는 일정을 한 번에, 날짜 둘만 실음)·`appointments`·`appointments/:id` → 화면 문장·칸 계산·입력 검사·고치기 본문은 `src/lib/work/calendar-view.mjs`, 반복 펼치기·꼬리표·알림 규칙은 서버와 같은 `appointment-repeat.mjs`·`appointment-rules.mjs`, 칸·줄 그리기는 `src/lib/work-calendar-dom.ts`. 한 달 칸은 일요일 시작이고 1221px 이상은 칸 안 글자 띠 3개 + 'n개 더'(띠마다 한 조각: 종류가 정해진 거래 일정은 그 이름, 그 밖은 적어 둔 제목, `chipText`, 2026-11-26 사용자 결정 11:22:26), 1220px 이하는 모양 표시(◆ 돈 날짜·▲ 기한·● 안내·상담·■ 일상·☐ 할 일), 980px 이상은 오른쪽 그날 칸·979px 이하는 아래 그날 목록이다. 거래 일정·할 일 줄은 손님 카드·할 일 화면으로 가는 고리이고, 거래 없는 일정만 '일정 넣기' 창(손님 연결 없음, 꼬리표 6개, 하루 종일 또는 시작 ~ 끝(끝은 비워도 되고 넣으면 시작보다 늦어야 함), 반복 매일·평일·매주·매달·매년과 끝나는 날, 알림 체크칸 최대 2개)에서 넣고 고친다. 처음 알림은 하루 종일이면 '전날 18:00', 시각이 있으면 '1시간 전'이고 손으로 고르기 전까지 따라 바뀐다. 반복 일정을 고치거나 지우면 '이 날만 / 이 날부터 모두'를 묻고, 반복·끝나는 날을 바꾸면 '이 날만'은 못 고른다(서버 400). 1년 넘게 지난 날짜(딱 1년 전 포함)는 서버와 같은 `appointmentDateExpired`로 저장 전에 막아 그 칸 아래에 서버 문장을 보이고(`appointmentSaveExpired`), 휴대폰 시계가 어긋나 서버 400 `APPOINTMENT_DATE_EXPIRED`가 와도 같은 칸에 보인다. 두 판정이 같은지는 `tests/work-calendar-expired.test.mjs`가 진짜 업무 API와 견주어 본다. 지우면 휴지통(종류 '일정')으로 가고 알림 줄 '되살리기'로 돌린다. 저장 단추 줄 바로 위와 사용법 상자에 보관 안내("지난 지 1년이 된 일정은 자동으로 지워집니다. 반복 일정은 끝나는 날로부터 1년 뒤에 지워지고, 끝나는 날이 없으면 직접 지울 때까지 남습니다.", 상수 `APPOINTMENT_KEEP_NOTICE`)가 있다. 일정 제목은 주소·브라우저 저장소·문서 제목에 넣지 않고, 서버를 부르므로 prerender 목록에 넣지 않는다. 도구 모음(`/admin/work/`)의 '달력' 칸은 서버를 부르지 않는 고리다. 진짜 업무 API를 메모리 DB에 이어 보는 화면 시험은 `e2e/admin-calendar-real.spec.mjs`(`e2e/support/real-work-api.mjs`). 상세는 `docs/work-tools/` 설계서 6.15절. 손님 화면 한 칸 찾기의 일정 고리로 들어오면 주소의 `on` 날짜(올바른 날짜만)를 열 때 읽어 그날을 고르고, 주소를 쓰지는 않는다(2026-11-30).
- `/admin/work/tasks/`(할 일 화면, `src/lib/work-tasks-client.ts` 한 곳 → 화면 문장은 `src/lib/work/tasks-view.mjs`, 줄 그리기는 `src/lib/work-tasks-dom.ts`)과 업무 API `tasks`·`tasks/:id` → `worker/work-tasks.mjs` → D1 `tasks`(구조 6, `migrations/work/0006_tasks.sql`. 구조 10 `0010_task_customer.sql`에서 손님 칸 `customer_id`를 더함) 할 일(단계 2). 업무 도구 아래 메뉴 '도구 모음'(2026-11-23 전 '업무 도구 처음') · '달력' 다음(묶음 제목 없음, 2026-11-26 사용자 답 08:59:51)에 '할 일'이 있고, 도구 모음의 '오늘 할 일' 칸은 오늘까지 열린 할 일을 5개까지 읽기만 한다(미리 그리기 중에는 부르지 않음). 반복은 매주·매월만이고 끝내면 다음 하나를 만든다(다음 날짜는 서버·화면이 같이 쓰는 순수 함수 `src/lib/work/task-repeat.mjs`의 `nextTaskDueOn`, 31일이 없는 달은 그 달 마지막 날). 거래·손님을 지우면 그 거래의 할 일도 지우고, 손님을 지우면 그 손님에 붙인 할 일도 함께 휴지통으로 옮긴다(`deleted.tasks`, 2026-11-30 사용자 답 "함께 휴지통으로"). 손님이 붙은 할 일 줄은 손님 카드 고리를 보인다(할 일 화면에서 손님을 붙이거나 떼는 칸은 없음). 할 일 제목은 감사 `reason`·주소·브라우저 저장소에 넣지 않는다. 상세는 `docs/work-tools/` 설계서 6.13절.
- 업무 API `appointments`(만들기)·`appointments/:id`(읽기·고치기·지우기)·`calendar?from=&to=`(달력 한 달 읽기, 1 ~ 42일) → `worker/work-appointments.mjs` → D1 `appointments`(구조 9, `migrations/work/0009_appointments.sql`) 거래 없는 일정(단계 2, 2026-11-26 첫 서버 PR. 사용자 결정 2026-11-25 23:03:55 "새 표 따로"·반복 "중개날개와 같게"·꼬리표 "다섯 + 기타, 코드가 검사"·손님 연결 "처음에는 붙이지 않음", 23:32:21 "이 날만 / 이 날부터 모두"·알림 "지금 3가지 + '1시간 전'"·끝 시각 "시작보다 늦어야 함, 비워도 됨"). 꼬리표·반복·알림 목록은 `src/lib/work/appointment-rules.mjs`, 반복 펼치기는 서버·화면이 같이 쓰는 `src/lib/work/appointment-repeat.mjs`다. 반복은 저장하지 않고 읽을 때 펼치며, 반복 줄을 고치거나 지울 때는 `scope`(`one`·`following`)·`occurrenceOn`이 있어야 한다('이 날만'은 뺀 날 + 새 줄, '이 날부터 모두'는 끝나는 날 줄이기 + 새 줄, 뺀 날 366개 넘으면 409 `SKIP_LIMIT_REACHED`). 만들기·고치기에서 저장하면 다음 03:00 1년 삭제에 지워질 줄(반복 없음은 시작일, 끝 있는 반복은 끝나는 날이 기준일 `appointmentCutoffDate`와 같거나 앞, 끝 없는 반복은 해당 없음)은 400 `APPOINTMENT_DATE_EXPIRED`로 막는다(2026-11-26 사용자 답 "막고 까닭을 알림"·"딱 1년 전도 막음". '이 날만'·'이 날부터 모두'로 새로 생기는 줄도 보고, 날짜·반복을 바꾸지 않는 고치기와 지우기는 막지 않음. 판정은 서버·화면이 같이 쓰는 `appointment-rules.mjs`의 `appointmentDateExpired`). 지우기는 모두 휴지통 묶음(`kind` event)이고 줄인 반복은 `trash_rows` 동작 `appt_series`로 옛 값을 적는다. 달력 한 달 읽기는 거래 일정(취소 거래 빼고)·할 일·거래 없는 일정을 한 목록으로 주고 표마다 500줄·항목 1,500개를 넘으면 `truncated`다. 일정 제목(손님 이름이 들어갈 수 있음)은 감사 `reason`·로그·주소·브라우저 저장소에 넣지 않는다. 휴대폰 캘린더 구독에는 둘째 서버 PR(2026-11-26)부터 싣고(아래 휴대폰 캘린더 줄), 화면은 아래 달력 줄이다. 처리방침 6·7·8항은 2026-11-26 PR #195로 먼저 공개했다. 상세는 `docs/work-tools/` 설계서 6.15절.
- 업무 API `trash`(목록)·`trash/:id/restore`(되살리기)·`trash/:id`(영구 삭제, 확인 글자 "영구 삭제") → `worker/work-trash.mjs` → D1 `trash_batches`·`trash_rows`(구조 7, `migrations/work/0007_trash.sql`). 손님·거래·메모·일정·장부 줄·할 일·거래 없는 일정을 지우면 지운 행과 끊은 연결(메모의 손님·거래 연결, 장부 줄의 거래 연결)을 한 묶음으로 옮겨 적은 뒤 원래 표에서 지우고, 7일 지나면 03:00 Cron이 영구 삭제한다. 영구 삭제(사람이 누른 것과 7일 만료 둘 다) 때는 그 묶음의 파일(계약서 사본)을 읽은 끝난 AI 작업 묶음도 같은 batch에서 지운다(열린 묶음은 남김, AI 결과 30일 정리 PR(2026-11-24)). 되살리기는 구조 번호가 지울 때와 같을 때만 되고(0008 ~ 0010은 묶음 번호를 옮겨 그 전 묶음도 되살림), 거래·손님이 없어 못 넣은 줄은 휴지통에 남긴다(2026-11-21 사용자 결정 "지운 자료를 따로 옮겨 둠").
- `/admin/work/trash/`(휴지통 화면, 서버 요청은 `src/lib/work-trash-client.ts` 한 곳 → 화면 문장은 `src/lib/work/trash-view.mjs`, 지운 뒤 알림의 '되살리기'·'휴지통 보기'는 `src/lib/work-trash-dom.ts`). 메뉴에는 넣지 않고 손님 목록 위 '휴지통' 고리와 도구 모음 바로가기(개수를 싣지 않아 서버를 부르지 않음)로 들어간다(2026-11-22 사용자 선택 "손님 화면 고리 + 처음 화면 바로가기"). 서버를 부르므로 prerender 목록에 넣지 않는다. 종류 거르기는 받은 목록에서만 하고, 영구 삭제는 칸 안에 "영구 삭제"를 넣어야 단추가 켜진다(확인 창 없음). 손님 카드·메모 창고·매출장부·할 일 지우기 확인 글은 "휴지통으로 옮깁니다. 7일 안에 되살릴 수 있고, 그 뒤 자동으로 영구 삭제됩니다."이고, 백업 안내는 숫자 없이 처리방침을 가리킨다("영구 삭제한 뒤에도 백업에는 개인정보 처리방침에 적힌 기간 동안 남았다가 지워집니다."). 묶음 이름(손님 이름·메모 첫머리)은 글자로만 그리고 주소·브라우저 저장소에 넣지 않는다. 상세는 `docs/work-tools/` 설계서 7.1·8.7절.
- 업무 API `files`(올리기)·`files/:id/content`(원본, 감사 `file.download`)·`files/:id/thumb`(미리보기 WebP·JPEG, R2 키 `<원본 키>.thumb`, 올리기 감사 `file.thumb`·읽기 감사 없음)·`files/:id`(설명 고치기·지우기) → `worker/work-files.mjs` → R2 `WORK_FILES` + D1 `files`(구조 번호 그대로 7). 켜기 값 `WORK_FILES_ENABLED`(Secret)이 없으면 503 `FILES_DISABLED`이고, 처리방침에 사진 문장을 공개한 뒤 2026-11-22에 켰다. 현장·기타 사진은 손님에게만(`customer:{uuid}`), 계약서 사본(`contract_copy`, 2026-11-23 K-a)은 거래에만(`deal:{uuid}`) 붙이고 둘 다 JPEG·WebP 10MB까지 받는다. 계약서 사본은 `X-Work-Masked: rrn=1`(주민등록번호를 가렸다는 확인. 서버는 실제로 가렸는지 확인하지 못함)이 없으면 400 `MASK_CONFIRMATION_REQUIRED`, 한 거래 10장이 차면 409 `FILE_LIMIT_REACHED`이고 미리보기는 만들지 않는다(400 `FILE_THUMB_NOT_ALLOWED`). 계약서 사본은 손님 카드 거래 칸의 '계약서 사본' 칸에서 올린다(2026-11-23 K-b, 아래 줄). 화면이 보내는 `rrn=1`의 뜻은 "가렸거나 번호가 없음"이다. 10MB 이하를 통째로 받아 매직 넘버와 부가 정보(JPEG은 APP0 JFIF·APP2 ICC·APP14 Adobe 밖의 APP 조각·COM·EOI 뒤 자료, WebP는 허용 밖 RIFF 조각·EXIF·XMP 깃발)를 검사한 뒤에만 R2에 넣는다. R2 키에는 이름·동·호수·원래 파일 이름을 넣지 않는다. 지우면 D1 행은 휴지통으로 옮기고 R2 객체는 영구 삭제 때 먼저 지운다(0001의 `files` 외래 키가 `ON DELETE SET NULL`이라 손님·거래 삭제 batch가 파일 행을 먼저 지워야 한다). 상세는 `docs/work-tools/` 설계서 9장.
- 손님 카드 '사진' 칸(바로 찍기 화면, 2026-11-22 사용자 선택 "이 시안대로") → 서버 요청은 `src/lib/work-files-client.ts` 한 곳, 다시 저장은 `src/lib/work-photo-dom.ts`(`createImageBitmap` `imageOrientation: "from-image"` → canvas, 원본은 늘 JPEG 0.9 → 10MB 넘으면 0.8, 미리보기는 긴 변 480px WebP 0.8 → 0.6 또는 JPEG·256KB 넘으면 미리보기 없이), 칸 화면은 `src/lib/work-photo-section.ts`, 크기·문장은 `src/lib/work/photo-view.mjs`. '바로 찍기'(`capture="environment"`)·'사진첩에서 고르기'(한 번 10장)·휴대폰 아래 막대 '사진 찍기', 올리기 단추 이름은 '신분증·주민번호 없음 확인, 올리기'. 진행 막대 없이 글로만 알리고, 못 올린 사진은 화면 메모리에만 두어 '다시 올리기'(같은 SHA-256)와 떠날 때 경고로 지킨다(로그인 만료도 다시 올리기를 남김). 설명·손님 이름은 주소·브라우저 저장소에 넣지 않고, 그림은 `blob:` 주소 없이 그린다. '사진 크게 보기'의 '얼굴 가려서 내보내기'(2026-11-23 사용자 선택 "나안: 화면 전체")는 화면 전체 창에서 이미 받아 둔 원본 그림에 네모를 그려 모자이크한 사본을 '가려서 내려받기'·'가려서 공유'로만 내보낸다(서버로 올리지 않고 원본을 다시 받지 않으며, 원본 내려받기 단추가 없고, 키보드로는 그릴 수 없다). 블록은 max(16px, 네모 짧은 변 ÷ 5) 올림이고, 네모 그리기 부품은 `src/lib/work-mask-canvas.ts`의 `openMaskEditor`(가리는 방식은 `paint`로 바꿔 끼움. 올리는 동안 칠한 곳을 못 바꾸게 하는 `setLocked`, 준비 중 그만둔 사진이 canvas를 건드리지 않게 하는 `cancelled`가 있음), 순수 함수는 `src/lib/work/mosaic.mjs`다. 켜기 값이 없으면 칸은 "파일 저장소가 아직 켜지지 않았습니다"만 보인다. 상세는 `docs/work-tools/` 설계서 경로 표 손님 카드 줄·13.1절·13.4절.
- 손님 카드 거래 칸 '계약서 사본' 칸(2026-11-23 K-b, 사용자 승인 "이대로 구현해 올림"·"두 곳 모두 이대로 올림") → 화면은 `src/lib/work-contract-copy-section.ts`, 글·크기 계산은 `src/lib/work/contract-copy-view.mjs`, 서버 요청은 `src/lib/work-files-client.ts`의 `uploadContractCopy` 한 곳. 거래마다 접어 둔 '계약서 사본 n장' 단추를 펼치면 글자 줄 목록·'계약서 찍기'·'사진첩에서 고르기'가 보이고(찍기는 한 장, 사진첩은 남은 자리 = 10 − 올린 장수 − 못 올린 사본 수만큼 여러 장을 골라 같은 창에 한 장씩 차례로 띄움(창 제목 옆 'i / n', 2026-11-30 사용자 결정 "추천대로 해"), 한 거래 10장), 고른 사진은 화면 전체 창에서 주민등록번호를 검게 칠한 뒤(`openMaskEditor`에 `paintBlack`) '다 가렸음, 확대해서 확인'(사진 자리 폭의 4배 또는 실제 크기, 끌어서 봄) → '주민번호 가림 확인, 올리기' 순서로 올린다. 올리기를 누르면 편집기를 잠가 끌던 네모를 버리고 끝날 때까지 칠한 곳을 못 바꾼다(화면의 가린 곳 = 올라가는 사본). 가린 곳이 0개면 한 번 더 물은 뒤 '주민번호 없음 확인, 올리기'로 올리며 이 길은 확대 확인을 거치지 않는다. 서버로 가는 것은 칠한 뒤 다시 저장한 JPEG 하나뿐이고(가리기 전 사진·파일 이름·미리보기 없음), 그림은 `blob:` 주소·브라우저 저장소·화면 주소를 쓰지 않는다. 못 올린 사본은 화면 메모리에만 두어 '다시 올리기'(같은 SHA-256)·닫기 전 확인·떠날 때 경고로 지킨다(여러 장 차례에서 못 올린 장은 거래 칸 '못 올린 사본'으로 옮겨 '다시 올리기'·'버리기', 중간에 닫으면 남은 사진을 버릴지 한 번 묻고 버리면 메모리에서만 지움). 올린 사본 '보기'는 누를 때마다 원본을 받는다(감사 `file.download`). 자르기·기울기 보정은 없고 키보드로는 칠할 수 없다. 휴지통 화면은 파일 묶음을 '사진'·'계약서 사본'으로 가려 쓰고 거르기 이름은 '사진·계약서 사본'이다. 처리방침 6항 사진 줄에 '(주민등록번호를 가린 계약서 사본 포함)' 구절이 있다. 실기기 확인 전이다. 상세는 `docs/work-tools/` 설계서 13.2절.
- `/admin/work/paper/` → 관리자 전용 홍보 종이(보드 45번 C, 운영자 결정 2026-11-20 18:09). 서버 요청·저장 없이 화면에서만 만든다. 거래 완료 알림은 `src/lib/work/promo-paper.mjs` 순수 함수가 단지 이름·거래 종류·전용면적을 받아(동·층·계약 날짜 없음, 면적은 정수로 내려 '전용 84㎡대', 가격은 '가격 넣기'를 켰을 때만 만 원 단위로 받음. 허락 확인 칸 없음, 2026-11-24 사용자 답 "넣을지 고르게"·"아냐 그냥 만들어") 글 묶음을 만들고, 모양 5가지(기본 = `src/lib/work-done-card.ts`, 흰 종이·초록 카드·영수증·도장 = `src/lib/work-done-shapes.ts`, 처음 기본)로 1080×1350 PNG(data 주소)를 그린다. 어느 모양에도 날짜를 넣지 않고 단지 이름에 동 번호·호수·층·휴대폰 번호·날짜가 있으면 만들지 않는다. 대표 소개 그림(`src/lib/work/intro-paper.mjs` → `src/lib/work-intro-card.ts`, 모양 3가지)은 `office.json`과 공개 승인 사진만 쓴다. 명함(이메일 넣음·직함 없음, 모양 6가지 흰 종이(처음 값, A안)·초록 카드·간판색·사진·도장·보라 밤, 2026-11-24 "고를 수 있게")은 빌드 때 `office.json`으로 모양마다 미리 보기를 채우고, 인쇄 단추를 누를 때 고른 모양을 인쇄 칸에 복사해 인쇄 CSS로 인쇄소용 96×56mm 2쪽(재단 3mm, 색 바탕은 재단 여유까지)·A4 10장 판 2쪽을 낸다. 명함 '사진' 모양은 공개 승인 대표 사진을 얼굴 쪽으로 당겨(배경 그림 확대) 쓴다. 명함 색은 `admin.css`의 `--bc-*`이고, 고른 모양은 화면 메모리에만 둔다. 그림 부품(명시사항 표·계약서·도장 등)은 `src/lib/work-paper-parts.ts`·`src/lib/work/paper-parts.mjs`다. 거래 완료·대표 소개·명함과 매물 안내지의 새 모양은 칸마다 접힌 '문구 고치기'(`src/components/admin/PaperCopyFields.astro`, 화면 쪽 `src/lib/work-paper-copy.ts`)에서 모양이 새로 쓴 글(제목·한 줄 글·도장 글·꼬리표·명함 뒷면 제목·지역 줄)만 고친다(2026-11-24 사용자 답 "문구도 수정할 수 있게 하면 안되나?"). 칸 목록·글자 수 상한·검사는 순수 함수 `src/lib/work/paper-copy.mjs` 한 곳이고, 처음 값은 지금 문구, '처음 문구로'는 보이는 모양의 칸만 되돌리며, 모양마다 고친 글은 화면 메모리에만 남는다(저장·서버 전송·주소·브라우저 저장소 없음). 동 번호·호수와 사무소 번호가 아닌 전화번호(거래 완료는 날짜·층도)가 있거나, 꼭 있어야 할 칸이 비었거나, 글이 그림·명함 칸에 다 들지 않으면 만들지 않고(명함은 인쇄 단추를 끄고) 까닭을 한 줄로 알린다. 비운 선택 칸은 그 줄을 빼고 그린다. 사무소 명시사항·공동주택 13항목·단지 이름·면적·가격·보호 문장은 고칠 수 없다. 사무소 명시사항 5항목의 칸 목록·빈 칸 검사·3줄은 `src/lib/work/ad-disclosure.mjs` 한 곳이고(`realprice-promo.mjs`는 다시 내보내기), 카드 공통 그리기(색·글꼴·로고·줄바꿈)는 `src/lib/work-card-draw.ts` 한 곳이다.
- `/admin/work/listing-paper/` → 관리자 전용 매물 안내지·비교표(보드 45번 D). 빌드 때 `naver-listings.json` 공개 매물만 목록으로 그리고(분양권은 까닭과 함께 잠금, 같은 분류·거래 형태끼리 최대 3건), 담은 매물마다 글 초안과 같은 명시사항 칸(`src/lib/work-disclosure-fields.ts`, 글 초안 화면도 이 파일을 씀)을 채우면 `src/lib/work/listing-paper.mjs`가 `buildDisclosure()` 값을 그대로 써 글 묶음을 만들고 `src/lib/work-listing-card.ts`가 1080×1350 PNG(1건 안내지·2 ~ 3건 비교표)를 그린다. 모양은 5가지(기본 = 그 그림, 처음 값 / 흰 종이·초록 메뉴판·보라 밤·사진 크게 = `buildShapeSheet()` → `src/lib/work-listing-shapes.ts`, 2026-11-24)이고, 새 모양은 명시사항 표 글씨를 20px보다 작게 하지 않아 넘치면 만들지 않으며, '사진 크게'는 담은 매물이 같은 공개 단지일 때만 그 단지 사진을 쓴다. 흰 종이·초록 메뉴판·보라 밤의 상담 줄·큰 제목·꼬리표는 위 '문구 고치기'로 고친다(기본·사진 크게는 고칠 칸 없음). 공동주택 필수 13항목과 사무소 5항목은 1:1로 보내는 그림에도 늘 넣고 빈 칸이 있으면 만들지 않으며, 넣은 값은 저장·서버 전송·URL·브라우저 저장소에 넣지 않는다. 최저가 표시는 없고 파일 이름에는 날짜만 넣는다. 맨 아래 '매물 접수지(빈 양식)'는 집을 내놓는 분께 받을 내용을 손으로 적는 A4 한 장(아파트·주거용 / 상가·사무실용, 칸 목록 `src/lib/work/listing-intake.mjs`, ● 칸 = 그 분류 명시 필수 항목, 주민등록번호·계좌번호 칸 없음)이고, 화면에 적는 칸·서버 요청·저장 없이 '접수지 뽑기(A4)'(인쇄 CSS `body[data-paper-print="intake"]`)로만 뽑는다(2026-11-30 중개날개 대조표 13위 PR 1).
- 홍보 그림 '카톡·문자로 보내기'·'그림 복사'(2026-11-25, 중개날개 대조표 16절 4위, 사용자 승인 2026-11-26 09:01:23 질문 도구 답 "이대로 올림") → 실거래가 홍보물·미리보기 칸, 글 초안 카드 그림, 홍보 종이(거래 완료 알림·대표 소개), 매물 안내지가 같은 부품 `src/lib/work-card-share.ts`(단추·공유·복사)와 순수 함수 `src/lib/work/card-share.mjs`(단추 이름·알림 글·data 주소 풀기)를 쓴다. 공유는 `navigator.canShare({ files })`로 먼저 보고 `navigator.share`, 복사는 `ClipboardItem`(`image/png`)이며 안 되는 브라우저에서는 단추를 두지 않는다. 그림은 이미 그린 PNG data 주소를 누른 순간 풀어 넘기고(서버·blob 주소·브라우저 저장소·화면 주소 없음), 파일 이름은 그 그림의 저장 링크 이름을 그대로 쓴다. 여러 장이면 공유 창 하나로 모두 보내고 복사는 장마다 단추다. 979px 이하에서는 보내기 단추가 한 줄을 혼자 쓴다(사용자 선택 "휴대폰에서 단추를 한 줄 넓게"). 공유 창을 닫은 것(AbortError)은 알리지 않는다. 저장 단추가 막히면(명시사항 빈 칸 등) 두 단추도 없다. 중개보수 영수증·올리는 순서 저장 단추·손님 사진에는 두지 않는다. 실기기 확인 전이다.
- `/admin/work/blog/` → 관리자 전용 글 초안(단계 P3, 업무 도구 아래 단계 "글 초안", 켜기 값 `WORK_BLOG_ENABLED`). 서버 요청은 `src/lib/work-blog-client.ts` → 업무 API `blog/sources`·`limits`·`drafts` → `worker/work-blog.mjs`(OpenAI Responses 백그라운드 요청, `store: false`, 시험은 가짜 fetcher로만) → D1 `blog_drafts`·`ai_usage_daily`(마이그레이션 `0004`). 화면 문장은 `src/lib/work/blog-view.mjs`, 글 검사(입력과 다른 금액·면적·층·날짜와 2026-11-24부터 연락처·호수 꼴(사무소 공개 번호·공개 자료의 호수 빼고)은 해시태그까지 복사 막기)는 `src/lib/work/blog-checks.mjs`, 명시사항은 AI가 아니라 `src/lib/work/ad-disclosure.mjs`가 `src/data/work/ad-disclosure-rules.json`(빌드 전 `validateAdDisclosureRules()` 검사)으로 붙인다. 단계 3개(자료 → 명시사항 → 글 성격·만들기), 명시사항 빈 칸이면 AI를 부르지 않는다. 2026-11-25부터 글 성격은 21가지를 묶음 넷('기본·거래 조건'·'누구에게 권할지'·'무엇을 앞에 둘지'·'글 짜임')으로 보이고 자료의 거래 형태에 맞지 않는 것은 잠근다(목록·잠금·성격마다 한 문장인 작성 지시는 화면과 Worker가 같이 쓰는 `src/lib/work/blog-checks.mjs`의 `BLOG_STYLES`·`allowedStyles()`, 묶음·잠긴 한 줄·머리말 계산은 순수 함수 `src/lib/work/blog-style-view.mjs`). 메모 칸 위 '빠르게 넣기' 단추는 머리말('역·교통: ' 꼴)만 메모 칸에 넣고 새 칸·서버 요청은 없다. 단추가 넣는 머리말 9가지(`blog-checks.mjs`의 `MEMO_HEADS`와 성격 머리말)만 있고 뒤에 적은 것이 없는 줄은 빈 것으로 보고, 화면과 Worker가 같이 쓰는 `dropEmptyMemoHeads()`가 보낼 때·받을 때 뺀다(직접 쓴 다른 머리말 줄과 바로 아래 줄에 글을 이어 쓴 머리말 줄은 그대로). '재건축·재개발'·'시황·타이밍'·'경험담'은 메모 칸이 비어 있으면 한 줄로 알리기만 하고 막지 않으며, 지어낸 후기·손님 사례·수익 약속 꼴은 받은 뒤 글 검사가 경고로만 알린다(복사는 막지 않음). 2026-11-23부터 단지 소개 글은 단지 자료 7항목(6,000자까지, `blog-sources.mjs` `readComplexDetails()`)을 함께 보내고, 결과는 소제목으로 나눈 글과 글 끝 '현장에서 확인할 점'이며(복사 글은 '■ 소제목'), 그 전에 만든 소제목 없는 초안도 그대로 열린다. 2026-11-24부터 AI 지시문(`BLOG_INSTRUCTIONS`, 2026-11-25부터 6줄)·스키마에는 글자 수·개수·금지 목록을 적지 않고 받은 뒤 코드가 잡는다: 상한을 넘은 칸은 `validateBlogResult()`가 잘라 받고(잘랐으면 `trimmed`, 화면 한 줄 알림), 모양이 다르거나 제목·문단이 비었을 때만 `AI_RESULT_INVALID`다. 2026-11-25부터 인스타그램·스레드 글을 같은 호출에서 함께 받고(결과 칸 `instagram`·`threads`, 그 전에 만든 초안의 `snsShort`는 그대로 열려 두 칸에 같이 보임), 결과 위 '어디에 올릴까요?'에서 올릴 곳 넷(블로그·인스타그램·스레드·카카오톡) 가운데 하나를 골라 그곳 글만 복사한다. 복사 글·글자 수·한도·검사 자리는 순수 함수 `src/lib/work/blog-places.mjs` 한 곳이고, 카카오톡 글은 AI에 받지 않고 제목 + 인스타그램 글 + 명시사항으로 코드가 만든다. 명시사항까지 더한 글이 스레드 500자·인스타그램 2,200자를 넘으면 그곳 복사를 막고(스레드만 이모지를 UTF-8 바이트 수로 셈, Meta 'Threads posts' 문서 기준), 글 검사도 그 올릴 곳의 복사 글에 들어가는 칸의 문제만 그곳을 막는다(다른 곳은 한 줄로 알림). 매물 글의 강조점 칸 이름은 '대표 현장 메모'(500자)다. 결과 아래 '카드 그림' 칸(1221px 이상은 결과 칸 밖 전체 폭으로 내려 한 장 320 × 400px, 오른쪽 '올리는 순서' 1번 줄에 '아래 카드 그림 보기' 고리. 2026-11-25 사용자 선택 "② B")은 공개 자료로만(AI 글을 쓰지 않음) 단지 소개 초안이면 1080×1350 PNG 3장(표지·단지 정보·확인할 점), 매물 초안이면 명시사항이 다 찰 때 사진 없는 표지 1장을 화면에서만 그린다(순수 함수 `src/lib/work/blog-cards.mjs`, 그리기 `src/lib/work-blog-card.ts`, 서버 요청·저장 없음, 사무소 명시사항 5항목이 비면 만들지 않음). 2026-11-25부터(판 1·판 2 "전부 추천대로", 화면·지시문 세 줄 승인 19:30:56 "이대로") 3단계 '몇 편'에서 '3편 같이 만들기'(처음 값, 첫 문장·짜임만 다른 3편, 하루 한도 3편 몫과 3편 예상 비용을 '글 초안 만들기' 단추 위에 보임)·'1편만'을 고른다. 서버는 `POST blog/drafts`의 `count`(1·3)로 한도 3편 몫을 한 번에 예약하고 초안 3행을 한 batch에 넣으며(3편 지시문 끝 한 줄은 `worker/work-blog.mjs` `BLOG_SET_LINES`), 묶음 표시는 새 표 없이 `disclosure_json.set`이다. 결과 위 '같이 만든 3편' 단추로 편을 바꾸고 고르지 않은 편은 '보관 중인 초안'에 남는다(화면 글은 `src/lib/work/blog-set-view.mjs`). 카드는 A안 '사진이 주인공'(위 760px 사진 자리)이고 '카드 모양' 4가지는 실거래가 홍보물 `PROMO_THEMES`를 그대로 쓴다(공용 `work-card-draw.ts`는 그대로). 단지 표지는 '표지 사진'에서 'AI 배경 그림'을 고르면 업무 API `blog/backgrounds`(그림체 4가지·품질 보통/높음, 품질과 상관없이 하루 1편 몫 + 실제 비용)로 받은 3장 중 하나를 사진 자리에만 넣고 'AI 생성 이미지' 표시를 늘 그린다(매물 표지는 모양만 고름). 받은 그림은 화면 메모리에만 둔다(`src/lib/work-blog-backgrounds.ts`, 글·검사 `src/lib/work/blog-backgrounds-view.mjs`). 상세는 `docs/work-tools/` 설계서 22.23절. 소재지는 D1·OpenAI·브라우저 어디에도 저장하지 않아 초안을 다시 열면 다시 넣어야 복사가 풀린다. 'AI 사용 한도'(하루 편수·월 비용 상한, 처음 값 하루 10편·월 10달러)를 저장해야 만들 수 있다. 2026-11-25부터 만드는 중에 화면을 닫거나 휴대폰을 꺼도 1분 예약이 결과를 받아 '보관 중인 초안'에 넣는다(`worker/work-blog-cron.mjs`, 화면 조회와 같은 `pollDraft()`, 화면·예약이 같은 때 받아도 정산은 한 번, 만든 지 30분이 지나도 끝나지 않으면 `failed`·`AI_WAIT_TIMEOUT`으로 닫고 미리 더한 비용을 실제 비용으로 남김. 조회가 오류로 실패하는 동안만 40분까지 다시 봄). 업무 도구 화면 가운데 이 화면만 기다리던 초안 번호(UUID) 배열을 `localStorage`(`leaderscityhappy.admin.blog.waiting.v1`, 글·제목·단지 이름·소재지 없음)에 기억했다가 다시 열면 '이 화면 사용법' 위에서 '기다리던 글이 다 만들어졌습니다'·'글 열기'(만들지 못했으면 까닭)로 알린다(`src/lib/work-blog-wait.ts`, 순수 함수 `src/lib/work/blog-wait-view.mjs`, 같은 기기·같은 브라우저에서만). 2026-11-25부터 업무 API `blog/backgrounds`(POST만, `worker/work-blog-backgrounds.mjs`)가 카드 배경 그림 3장을 OpenAI Images API(`/v1/images/generations`, 모델 코드 상수 `gpt-image-2.6-flare`, Worker 변수 `OPENAI_MODEL_IMAGE`로 덮어쓸 수 있음, 1024×1280 JPEG, `n: 3`)로 한 번 동기로 받아 그대로 돌려준다. 본문은 그림 설명(200자까지, 비면 기본안, 개인정보 꼴은 막음)·그림체 4가지(`watercolor`·`photo`·`pastel`·`pencil`)·품질(`medium`·`high`)뿐이고, 새 표·새 Secret·새 켜기 값·마이그레이션이 없다(글 초안 켜기 값·OpenAI 키·한도 행을 씀). 한 번에 하루 편수 1편 몫을 쓰고 최대 예상 비용을 미리 더한 뒤 받은 `usage`로 바로잡는다(단가는 코드 표 `BLOG_IMAGE_PRICES`, `OPENAI_PRICES_JSON`에 그 모델 항목이 있으면 그것을 먼저, 둘 다 없으면 503 `IMAGE_CONFIG_MISSING`). OpenAI 4xx만 되돌리고 5xx·끊김은 만든 것으로 센다. 그림 설명·그림은 D1·R2·로그·감사 `reason`에 넣지 않고(감사는 `blog.background.create`에 그림체·품질만), 받은 그림은 장수·JPEG·크기만 검사한다(그림 속 글자는 못 잡음). 화면은 아직 없다. 상세는 `docs/work-tools/` 설계서 22장.
- Worker Cron(`*/10 * * * *`) → `worker/work-scheduled.mjs` → 공공데이터포털 아파트 실거래가 API 4개에서 대전 5개 구(동구 `30110`·중구 `30140`·서구 `30170`·유성구 `30200`·대덕구 `30230`, 2026-11-25 사용자 결정 "대전만 하면 될 것 같아", 그 전에는 동구만) 자료를 10분마다 구·종류·달 12개까지(새 달 시작은 3분까지, 하루 쓰기 30만 행·호출 8,000번 예산) 받아 `worker/realprice-store.mjs`가 D1 `rt_*` 표에 구마다 차이만 반영한다(D1 구조 8 `migrations/work/0008_realprice_regions.sql`: `rt_trades.lawd_cd` 칸·`rt_fetch_months` 기본 키에 구, 원격 적용은 배포 담당이 백업·사용자 승인 뒤. 구 목록은 `src/lib/work/realprice-regions.mjs` 한 곳, 응답의 `sggCd`가 받은 구와 다르면 버림(한 달에서 절반 넘게 버려지면 그 달을 저장하지 않고 `RT_REGION_MISMATCH`로 그 종류를 6시간 미룸), 동구 거래 ID는 넓히기 전과 같음. 단계 P, 켜기 값 `WORK_REALPRICE_ENABLED`가 없으면 D1·외부 요청 없이 끝남. 다만 한국 시각 03:00 차례에는 켜기 값과 상관없이 D1 구조 번호를 읽고, 4 이상이면 오래된 글 초안 보관 정리(P3)를 먼저 하고, 7 이상이면 7일 지난 휴지통 묶음을 100개씩 최대 10번 영구 삭제하고, 구조 번호를 읽을 수 있으면 3년 지난 감사 기록을 500줄씩 최대 4번 지우고, 7 이상이면 끝난 지 30일 지난 계약서 AI 작업 기록을 묶음 100개씩 최대 10번 지운다(`worker/work-ai-expire.mjs`, 열린 묶음은 남김). 9 이상이면 1년 지난 거래 없는 일정(반복 없음은 날짜, 반복은 끝나는 날 기준, 끝 없는 반복은 남김)을 휴지통 없이 500줄씩 최대 4번 지운다(`runAppointmentExpire`, 사용자 결정 2026-11-26 09:18:41 "지난 지 1년 뒤 자동 삭제 (Recommended)"). 차례는 Cron이 정한 `scheduledTime`으로 판정한다). 자료는 `src/data/`·`dist/`에 넣지 않는다. 상세는 `docs/work-tools/` 설계서 22장.
- Worker Cron(`* * * * *`, 2026-11-23 단계 4 첫 PR) → `worker/work-scheduled.mjs`가 `controller.cron` 글자로 나눠 `worker/work-ai-cron.mjs`를 부르고 그 뒤 `worker/work-blog-cron.mjs`(2026-11-25 글 초안 조회)를 부른다(실거래가 받기·03:00 정리는 `*/10` 예약에서만 돈다). 계약서 AI 조회는 `WORK_AI_ENABLED`가 없으면 D1·외부 요청·로그 없이 첫 줄에서 끝나고, 켜져 있으면 열린 AI 작업을 10행까지 읽어 OpenAI 상태를 조회해 결과를 D1에 옮긴다. 글 초안 조회는 `WORK_BLOG_ENABLED`를 따로 보고(없으면 D1·외부 요청·로그 없이 끝남), 켜져 있으면 최근 24시간에 만든 열린 글 초안을 10행까지 읽어(없으면 D1 문장 1개로 끝) 결과를 D1에 옮긴다. `wrangler.jsonc`의 예약 글자와 코드 상수(`AI_POLL_CRON`)는 글자까지 같아야 한다(시험이 봄).
- 업무 API `ai/jobs`(만들기)·`ai/jobs/:groupId`(조회)·`ai/jobs/:groupId/cancel`(취소)·`ai/jobs?dealId=`(거래별 최근 묶음 5개) → `worker/work-ai-jobs.mjs` → D1 `ai_jobs`·`ai_usage_daily`(구조 번호 그대로 7) + R2 `WORK_FILES` + OpenAI Responses 백그라운드 요청(`store: false`, 시험은 가짜 fetcher로만). 단계 4 첫 PR(계약서 → 일정의 서버, 2026-11-23)이고 켜기 값 `WORK_AI_ENABLED`가 없으면 꺼져 있고(503 `AI_DISABLED`, D1 쓰기·R2·OpenAI 0번), 2026-11-24 09:43:56에 켰다(모델 `gpt-6.2-sol`). 거래에 붙은 계약서 사본(`contract_copy`, `rrn_masked` 1, JPEG·WebP) 1 ~ 5장·합계 12MB까지를 A 모델(비면 기본 모델)로 한 번 읽고(2026-11-24 사용자 결정 "한 번 읽기"부터, B 모델은 읽지 않음. 그 전에 만든 두 번 읽기 묶음도 조회·취소·확정·정리가 그대로 됨), 예산은 글 초안과 같은 한도 행에서 1회 몫을 예약한다. 결과는 스키마 재검사(`src/lib/work/contract-extract.mjs`)·주민등록번호 꼴 가림·합계 검사(계약금 + 중도금 + 잔금이 매매대금·보증금과 다르면 경고 맨 앞에 한 문장, 2026-11-24) 뒤 `result_json`에 넣고 묶음이 끝난 뒤에만 준다(감사 `ai.view`). 확정(`ai/jobs/:groupId/confirm`, 계약서 AI 확정 서버 PR(2026-11-23))은 본문 `{ dealVersion, apply, keep }`이고, 거래 칸만 고친 뒤 일정은 다시 계산과 같은 함수로 `calculated`로 만들며(둘째 이후 중도금만 `custom`+`ai_confirmed`), 끝난·취소 거래는 409 `DEAL_CLOSED`다. 비용 미리 보기 `GET /work/ai/estimate?pages=<장수>`(장수 1 ~ 5)는 읽기만 한다. 화면(계약서 AI 화면 PR(B안, 2026-11-23))은 손님 카드 거래 칸 '계약서 사본' 칸을 펼친 맨 끝의 'AI로 일정 뽑기' 상자(`src/lib/work-ai-section.ts`)와 결과 고르기 화면 `/admin/work/ai/review/?id=<묶음 UUID>&from=<손님 UUID>`(`src/lib/work-ai-review.ts`)이고, 서버 요청은 `src/lib/work-ai-client.ts` 한 곳, 글·조회 간격·확정 본문·일정 미리 보기는 순수 함수 `src/lib/work/contract-ai-view.mjs`다. 상자는 업무 세션 `aiEnabled`·`filesEnabled`가 모두 참이고 그 거래에 사본이 있을 때만 그린다(꺼져 있으면 그리지 않고 AI 업무 API를 부르지 않음). 조회는 처음 1분 5초·그 뒤 15초이고, 묶음이 끝나거나 화면을 떠나면(`pagehide`) 멈춘다. 결과 고르기 화면은 값 고르기(한 번 읽기는 칸마다 AI 값을 미리 고르지 않고 AI 값·직접 넣기·지금 값 그대로 중에서 고름. 표·카드 위 '모두 AI 값으로'는 그대로 넣을 수 있는 읽은 칸만 한 번에 AI 값으로 고르고 다음 단계로 저절로 넘기지 않음, 옛 두 번 읽기 묶음은 비교표) → '지금 값 → 넣을 값'과 서버와 같은 계산 함수로 만든 일정 미리 보기 → '거래에 넣기' 한 번이고, 근거 사진은 묶음 조회 응답 `group.fileIds`(읽은 사본 ID, 근거 쪽 순서)로 짝지어 980px 이상만 바로 받고 그 아래는 '사진 펼치기'를 눌러야 받는다. 계약서 글·금액·날짜는 주소·브라우저 저장소·제목에 넣지 않고 주소에는 UUID 둘만 싣는다. '거래에 넣기'가 되면 결과 고르기 화면에 '매출장부에 보수 줄 넣기' 칸(`src/lib/work-ai-ledger.ts`, 글·값은 순수 함수 `src/lib/work/ai-ledger-prefill.mjs`, 중개날개 대조표 16절 2위, 2026-11-25)이 나온다. 칸은 그 거래의 보수 줄 목록(`GET ledger?basis=balance&kind=fee&dealId=&limit=50`)을 한 번 읽어, 이미 있으면 채우지 않고 'n줄 있음'만 알리고, 없으면 손님 카드 '보수 줄 만들기'와 같은 `dealFeeCap`·`payerSides`로 낸 쪽마다 법정 상한·부가세 10%를 채운다(주택 밖·교환·계약일이나 금액 없음은 빈칸과 까닭). 공급가액을 고치면 부가세가 10%였을 때만 따라 바뀐다(매출장부 표와 같은 규칙). 저절로 넣지 않고 '장부에 넣기'를 눌러야 고른 쪽마다 기존 `POST ledger`(입금 0원, 이름은 거래 제목을 120자로 자름)로 만들며, 답 없이 끊기면(코드 없음·5xx) 다시 보내지 않는다. 첫 줄이 끊기면 목록을 다시 읽어 확인하고, 한 줄을 넣은 뒤 다음 줄이 끊기면 '넣지 못했다'고 단정하지 않고 '장부 보기'에서 확인하라고 알린다. 서버·D1 구조는 그대로이고, 금액·거래 제목은 화면 메모리에만 둔다. 그 아래에는 '손님 메모에 계약 요약 넣기' 칸(`src/lib/work-ai-memo.ts`, 글·고를 손님은 순수 함수 `src/lib/work/ai-memo-prefill.mjs`, 중개날개 대조표 판 4 9위 남은 절반, 2026-11-30)이 나온다. 칸은 서버를 부르지 않고 확정 응답의 거래·일정(거래에 넣은 값과 AI로 넣은 둘째 이후 중도금 날짜)만으로 계약 요약을 채우고(AI가 읽기만 한 계약금·중도금·잔금 금액, 물건 표시, 계약서 원문은 넣지 않음), 처음에는 손님 카드에서 온 손님만 골라 두며, 사람이 고친 뒤 '메모 넣기'를 눌러야 고른 손님마다 기존 `POST notes { body, customerId, dealId }`(메모 규칙 그대로, 그 손님의 마지막 연락일이 오늘로 바뀜)로 만든다. 답 없이 끊기면 다시 보내지 않고 단추를 감춘 뒤 손님 카드 '메모'에서 확인하라고 알린다. 실기기 확인 전이다. 켜기 전 할 일은 `docs/work-tools/` 진행 체크리스트 7.7절 '켜기 전' 줄, 상세는 설계서 14장.
- 휴대폰 캘린더 → `GET`·`HEAD /api/calendar/{token}.ics`(Access 밖, `run_worker_first`. HEAD는 본문 없이 같은 상태·헤더이고 `last_used_at`을 쓰지 않음) → `worker/work-calendar-feeds.mjs` → 토큰의 HMAC 해시로 D1 `calendar_feeds`를 찾아 끝나지 않은 거래 일정·날짜 있는 할 일과 날짜가 지난 30일 안인 것, 거래 없는 일정(한국 날짜 오늘 −30일 ~ +180일을 날짜마다 펼쳐 500개까지, 넘으면 먼 미래부터 뺌. 시각 있으면 UTC 시각 일정과 시작 기준 알림, `worker/work-appointments.mjs`의 `loadAppointmentOccurrences`)을 `.ics`로 준다(단계 3). 취소한 거래의 일정은 넣지 않고 그 거래에 걸린 할 일은 넣는다(2026-11-23 사용자 결정 "뺌"). 업무 도구가 꺼졌거나 `WORK_FEED_TOKEN_PEPPER`가 없거나 주소가 없으면 모두 같은 404다. 주소 만들기·목록·취소는 `/api/admin/v1/work/calendar-feeds`이고, 화면은 '계약 일정'(`/admin/work/schedule/`) 맨 아래 '휴대폰 캘린더 구독' 칸이다(서버 요청은 `src/lib/work-calendar-feeds-client.ts` 한 곳 → 문장·주소 바꾸기는 `src/lib/work/calendar-feed-view.mjs`). 이 화면은 prerender 목록에 있으므로 칸은 화면이 실제로 보인 뒤에만 서버를 부르고, 위 계산기 입력값은 여전히 서버로 보내지 않는다. 구독 주소는 만들 때 한 번만 보이고 화면 주소·브라우저 저장소에 넣지 않는다('Google 캘린더에 넣기'만 주소를 Google 사이트 주소에 실어 새 탭으로 엶). 주소를 막 만든 상태에서만 '다른 휴대폰에 넘기기'의 'iPhone용 QR 보기'(`webcal://` 주소)·'Android용 QR 보기'(Google 캘린더 주소)가 보이고, 눌러야 canvas에만 그리며(`img`·`data:`·`blob:` 없음, 요청 없음) 숨기거나 화면을 떠나면 지운다. QR은 외부 서비스·라이브러리 없이 순수 함수 `src/lib/work/qr.mjs` → `src/lib/work-qr-canvas.ts`로 만든다(실제 휴대폰 카메라 확인 전). `/api/calendar/`에는 Cloudflare 속도 제한 규칙(같은 IP 10초 5회 초과 → 10초 차단)이 걸려 있고, 요청 주소에 토큰이 있으므로 Workers 로그·추적·Logpush는 켜지 않는다. 상세는 `docs/work-tools/` 설계서 12.3절.
- 관리자 저장 화면 → `src/lib/admin-content-diff.mjs` 공개 필드 diff·민감 문자열 가림 → `src/lib/admin-content-review.ts` 변경 전후·영향 화면 확인과 dirty 이탈 경고 → 서버 사전 검증 → 최종 저장
- 관리자 저장 성공 → commit SHA·정규화 JSON SHA-256 digest·저장 시각을 브라우저에 안전하게 기억 → `/api/admin/v1/deployment-status`가 같은 Worker의 Production `deployment-marker.json`과 비교 → 공개 반영 상태 표시
- 관리자 복원 → `/api/admin/v1/content-history/:resource`에서 현재 branch 이력·과거 blob 확인 → 현재 전체 허용 JSON과 교차 검증 → `/api/admin/v1/content/restore`가 `force: false` 새 commit 생성 → 일반 배포 상태 추적. Cloudflare 전체 롤백과 혼합하지 않는다.
- `/api/admin/*` → `worker/index.mjs` → Access JWT·허용 이메일·Origin·CSRF 검증 → `POST /api/admin/v1/content/validate`는 쓰기 없이 같은 branch-tip snapshot과 전체 후보를 교차 검증 → 실제 저장은 요청된 JSON blob을 같은 base tree의 단일 commit으로 저장하고 non-force ref CAS로 갱신. WebP는 별도 허용 경로의 Contents API로 저장

공개 화면의 DB·TR 흐름은 없다. 관리자 중개업무 도구만 D1·R2를 쓰며(단계 P는 공개 실거래 자료만), 단계 2는 2026-11-22 켜졌다(사진도 같은 날 `WORK_FILES_ENABLED`로 켬, `docs/work-tools/`). 공공데이터포털은 Worker만 부르고 브라우저는 부르지 않는다. 관리 API의 콘텐츠 쓰기는 `ADMIN_WRITE_ENABLED=true`와 CSRF·GitHub Secret이 모두 있을 때만 활성화되며, 기본 로컬·Preview 설정은 fail closed다. 브라우저 JavaScript는 공개 화면의 모바일 메뉴·매물 페이징·필터·정렬·관심 ID·비교·비저장 문의 문장과 관리자 폼·WebP 변환에 사용한다. 고객 관심 상태는 공개 매물 ID만 같은 브라우저에 저장하며, 상담 입력은 `localStorage`·URL·서버 요청에 넣지 않는다.

## 공개·비공개 데이터 경계

저장소에는 공개가 승인된 정보만 둔다. 다음 정보는 소스, JSON, HTML, URL, 로그, 사이트맵에 넣지 않는다.

- 고객 연락처와 상담 내용
- 네이버 등 공개 광고 화면에 표시되지 않은 정확한 호수와 비공개 동·층 정보
- 소유자·임대인·임차인 정보
- 중개의뢰 내부 근거와 내부 메모
- 비밀번호, 토큰, API 키, 인증서, 운영 `.env`
- 신분증·등록증 원본과 사진 원본 메타데이터

거래 완료 소식(`src/data/deal-news.json`)은 공개 저장소에 들어가는 손님 거래 이야기이므로 위 목록에 더해 금액·동 번호·층·호수·계약일·잔금일·손님 정보를 어떤 칸·글에도 넣지 않는다. 단지 이름 칸은 자유 글이라 꼴 검사가 숫자 없는 동 이름("A동")·말로 쓴 층("고층")·띄어 쓴 숫자·말로 쓴 때("지난주 계약")를 막지 못하므로 입력 화면의 채우기·미리보기로 막고, 검사를 약하게 바꾸지 않는다.

`scripts/content-validation.mjs`의 금지 필드 검사를 약화하지 않는다. 단지 콘텐츠는 리더스시티 4·5블록 세대수 합계와 `external-links.json`의 공개 콘텐츠 연결도 빌드 전에 검증한다. 공개 단지의 표시 범위와 비교 범위는 혼합하지 않으며 `featuredComplexSlugs`의 준비 중 단지는 공개 파생 목록에서 제외하고 `comparisonComplexSlugs`에는 공개 단지만 둔다. 비공개 데이터가 필요해지면 JSON 필드를 추가하지 말고 DB·권한·암호화·보유기간을 별도로 설계하고 승인받는다.

## 콘텐츠 규칙

- 호수 검사는 `미분양 물량 [YYYY년 M월] 1,866호`처럼 명시적인 미분양 물량 문맥의 천 단위 쉼표 수량만 통계로 구분한다. 단독 호수·동 번호와 결합한 호수·호실·다른 민감정보는 계속 차단하며, RSS 동기화도 파일 저장 전에 공통 공개 스키마·금지 필드·민감 문자열 검사를 적용한다. 공개 연락처 예외는 같은 저장소의 `office.json`을 기준으로 한다.
- `published` 매물만 공개 목록·상세·사이트맵에 생성한다.
- 공개 매물에는 고유 ID·slug, 동구 내 동네, 거래유형, 가격, 전용면적, 출처, 확인일을 입력한다.
- 네이버 외부 매물 카드는 네이버에 공개된 매물번호·동 번호·광고 층수·가격·면적·방향과 등록일(`registeredAt`, 부동산뱅크는 등록기간 시작일·우리집부동산은 '등록' 칸)만 `naver-listings.json`에 기록하고, 각 카드가 같은 매물번호의 `fin.land.naver.com/articles/` 주소로 연결되어야 한다. 목록 수집 기준일은 루트 `checkedAt`으로 별도 관리한다.
- 네이버 공개 카드에 없는 정확한 호수나 고객·소유자 정보는 추가하지 않는다. 공개 동 번호와 광고 층수는 그대로 표시할 수 있다.
- 매물 대표 이미지는 `thumbnail`, 상세 이미지는 `images`에 자체 `/images/` 경로와 대체 텍스트로 저장한다.
- 매매는 매매가만, 전세는 보증금만, 월세는 보증금과 월 임대료만 입력한다.
- 금액은 원 단위 정수, 면적은 ㎡로 저장한다.
- 사진·후기·대표 약력·단지 수치는 출처와 공개 승인을 확인한다.
- 승인 콘텐츠가 없으면 가짜 샘플을 만들지 않고 빈 상태 또는 준비 중으로 표시한다.
- 외부 글·영상의 원문 전체나 권한 없는 이미지를 복제하지 않고 짧은 설명과 원문 링크를 쓴다. 사무소 네이버 블로그 글만 글 앞부분 요약을 300자까지 저장한다(매물 소개 글·금액이나 동 번호가 든 요약은 넣지 않음).
- 외부 콘텐츠는 고유 ID·`draft|published`·게시일·자체 저장 썸네일을 사용하고, 네이버 블로그·유튜브 허용 도메인과 인스타그램 게시물 주소(`www.instagram.com`·`instagram.com`의 `/p/`·`/reel/`, 물음표·`#` 꼬리 없이)만 등록한다. 인스타그램 항목은 썸네일이 필수다. YouTube 항목은 `youtubeFormat: video|short`를 반드시 기록한다.
- 공식 RSS 동기화는 네이버 블로그 ID `p5468300`과 Repository Variable `YOUTUBE_CHANNEL_ID`의 고정 채널만 허용하고 신규 항목만 `published`로 추가한다. 기존 수동 수정값과 피드에 없는 항목, 관리자가 등록한 인스타그램 항목은 덮어쓰거나 삭제하지 않는다. 블로그 요약·분류도 새 글에만 넣고 이미 있는 항목은 고치지 않는다(최근 50건은 2026-11-25에 한 번 빈 칸에만 분류 50건·요약 32건을 채움). 그래서 네이버에서 글을 고치거나 지워도 저장된 요약은 저절로 바뀌지 않고, 변경 이력에서 그 전 판으로 복원하면 두 칸이 사라진 채 남는다. 콘텐츠 검사는 두 칸의 형식(블로그만, 1 ~ 300자·1 ~ 30자, 줄바꿈·HTML·엔티티 없음)과 공통 민감 문자열만 보고, 매물 글·금액·동 번호 판정은 동기화 때만 한다.
- 홈과 지역 콘텐츠는 최신순으로 정렬하고 블로그는 페이지당 9개를 표시한다. 홈의 블로그는 최신 7개를 큰 글 1건(요약·분류 딱지) + 줄 목록 6건으로 표시하고(`HomeBlogLead.astro`, 2026-11-25 사용자 승인 "전부 추천대로"의 안 다. 그림은 모두 `loading="lazy"`) 홈의 유튜브는 일반 영상 최신 6개만 표시하고(Shorts 없음) 블로그 칸과 같은 짜임으로 큰 영상 1개 + 줄 목록 5개로 보인다(`HomeYoutubeLead.astro`, '일반 영상' 딱지, 썸네일 왼쪽 아래 재생 표시, 설명·요약 없음, 그림은 모두 `loading="lazy"`, 큰 영상·목록 모두 마우스 미리 재생. 2026-11-25 사용자 승인 17:23:42 "유튜브 전부 추천대로"). `/youtube/`는 전체 혼합 필터 없이 일반 영상을 기본으로 `일반 영상·Shorts 보기`를 제공하고 선택 형식을 페이지당 6개씩 데스크톱 3열·태블릿 2열·모바일 1열로 표시한다. 필터를 바꾸면 1페이지로 돌아간다.
- 홈의 대표·사무소·리더스시티·신흥 SK뷰 상담 범위 설명은 `home-content.json`에서 관리한다.
- 홈 문구 칸별 최대 글자 수, 확정 공개 정보 9가지(법적 상호·브랜드명·대표·연락처·이메일·주소·등록번호·사업자등록번호·카카오톡 상담 주소) 고정, 매물 단지 표기 6가지 연결은 콘텐츠 검사(`scripts/content-validation.mjs`)가 관리자 저장 전·빌드·동기화 검증에서 같이 막는다. 확정 공개 정보를 바꿀 때는 개발 PR로 그 값과 '확정 공개 정보' 표를 함께 고친다.

## 디자인·모바일·접근성

- 360px부터 가로 넘침이 없는 모바일 우선 레이아웃을 유지한다.
- 본문은 16px 이상, 주요 터치 대상은 44×44px 이상을 기본으로 한다. 관리자 화면에만 예외가 하나 있다: 1221px 이상이고 마우스를 쓰는 PC(`@media (min-width: 1221px) and (hover: hover) and (pointer: fine)`)에서는 표 글자 13px·표 안 보조 글 12px·누르는 곳 36px까지 줄인다(사용자 승인 2026-11-23 11:12:45 "어 그렇게 해"·11:34:13 "이대로 구현"). 입력칸·주 단추·본문 글, 1220px 이하, 손가락으로 쓰는 넓은 화면은 16px·44px 그대로이고 공개 화면에는 이 예외가 없다.
- 모바일 하단 전화·문자 CTA가 콘텐츠와 safe-area를 가리지 않게 한다.
- 카카오톡 URL이 승인되기 전에는 버튼을 렌더링하지 않는다.
- 키보드 탐색, 포커스 표시, 건너뛰기 링크, 의미 있는 대체 텍스트를 보존한다.
- 색상만으로 상태를 전달하지 않고 페이지 진입 직후 자동재생과 과도한 애니메이션을 사용하지 않는다. 유튜브 카드 미리보기는 hover 가능한 정밀 포인터가 카드 전체에 0.3초 머물 때만 음소거로 한 개를 지연 로드하며, 포인터가 카드에서 벗어나면 제거한다(코드는 `src/components/YoutubeHoverPreview.astro` 한 곳, `/youtube/` 카드와 홈 유튜브 칸의 큰 영상·줄 목록 모두. 단지 화면 관련 콘텐츠에는 그 전처럼 없음). 모바일과 `prefers-reduced-motion` 환경에서는 실행하지 않는다.
- 홈 움직임은 `DESIGN.md` '움직임'을 따른다. 진입 때 움직이는 것은 첫 화면 매물 종이·도장 한 번(0.3초 이하, transform만)뿐이고, 아래 칸은 스크롤로 화면에 들어올 때 한 번 나타난다(스크립트가 붙은 뒤 화면 아래 칸만 숨기고, 키보드 포커스가 들어오면 즉시 보임). 단추 누름·포인터 떠오름도 transform만 쓰며, `prefers-reduced-motion`에서는 모두 끈다.
- UI 변경 후 360·390·430·768·1280px과 실제 Android Chrome·iPhone Safari를 구분해 검증 결과를 보고한다.

## SEO·검색 노출

- 각 공개 페이지에 고유 title, description, canonical을 둔다.
- 홈의 `WebSite`와 중개사무소 구조화 데이터는 고정 `@id`로 연결하고 승인된 공식 채널만 `sameAs`로 사용한다.
- 승인된 실제 정보만 구조화 데이터에 넣는다.
- sitemap과 robots.txt를 제공한다.
- 필터·정렬 쿼리는 사이트맵에서 제외하고 기본 목록 canonical로 통합한다. 비교 페이지도 sitemap에서 제외하고 `noindex,follow`와 `/properties/` canonical을 사용한다. 초안·종료 매물과 Preview는 색인 대상에서 제외한다.
- 관리자 화면은 sitemap과 `llms.txt`에서 제외하고 `noindex`, `no-store`를 적용한다.
- `llms.txt`는 보조 안내 파일이며 검색·AI 인용을 보장한다고 표현하지 않는다.
- Google Search Console과 네이버 Search Advisor의 소유 확인 파일은 원본 이름과 내용을 유지해 `public/`에 둔다.
- 실제 검색 등록과 색인 요청은 배포·도메인·운영자 공개 검수 후 수행한다.
- 홈을 제외한 공개 HTML은 실제 화면 계층과 같은 절대 URL의 `BreadcrumbList`를 제공한다.
- 성공한 `master` push의 공개 페이지 변경은 운영 배포가 그 커밋을 포함했는지(`source.commit`이 같거나 후속 커밋) 확인한 뒤 네이버 IndexNow에 알린다. 공개키는 비밀정보가 아니며, sitemap·수집 요청을 대체하거나 색인을 보장한다고 표현하지 않는다.

## Cloudflare 배포

- `wrangler.jsonc`는 `dist/` 정적 자산과 `worker/index.mjs`를 한 Worker로 배포한다.
- `assets.run_worker_first`는 `/api/admin`, `/api/admin/*`와 캘린더 구독 `/api/calendar/*`(2026-11-22 단계 3 구독 서버)에만 적용한다. `/api/calendar/*`는 Access 애플리케이션 경로에 넣지 않는다(캘린더 앱은 로그인할 수 없음).
- Static Assets 라우터는 `ctx.access`를 전달하지 않으므로 관리 API가 `Cf-Access-Jwt-Assertion`을 `jose`로 다시 검증한다.
- Access 정책은 정확한 허용 이메일 2개와 Email OTP를 사용한다.
- `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`, `ADMIN_ALLOWED_EMAILS`는 Production 환경에 등록하고 실제 값을 저장소에 넣지 않는다.
- GitHub Actions CI는 `npm ci`, `npm test`, 기본 `noindex` 빌드, 별도 Production-mode SEO 산출물 검사, Playwright Chromium E2E와 모바일 Lighthouse를 수행하며 Cloudflare 배포는 실행하지 않는다.
- GitHub 공식 Actions는 검증한 전체 commit SHA로 고정하고 모든 checkout은 `persist-credentials: false`를 사용한다.
- `.github/workflows/sync-external-content.yml`은 매시간 17분 `schedule`과 `workflow_dispatch`를 지원한다. 네트워크 수집·의존성·테스트는 `contents: read` job에서 수행하고, 검증 artifact를 적용하는 별도 job만 `contents: write`를 사용하며 토큰은 push 단계에만 환경변수로 전달한다.
- 동기화 워크플로는 허용된 콘텐츠·썸네일 경로 또는 45일 keepalive 상태 파일만 분리 커밋하고, 같은 실행에서 테스트·콘텐츠 검사·빌드를 다시 수행한다.
- `.github/workflows/sync-bank-listings.yml`도 매일 00:10 KST와 수동 실행을 지원하며 같은 read-validation/write-publish 권한 분리를 사용한다. 공개 목록만 조회하고 `.github/bank-listing-sync-state.json`, `.github/listing-review-state.json`, `src/data/naver-listings.json`만 하나의 Git 커밋으로 변경한다. 실패하면 마지막 `alert` job(`issues: write`·`actions: read`만, 저장소를 받지 않음)이 '부동산뱅크 매물 자동 받기 실패' 이슈를 열거나(봇이 연 같은 제목 이슈가 열려 있으면 댓글) 다음 성공 때 닫으며, 이슈에는 실행 주소·멈춘 단계 이름·job 결과만 넣는다(2026-11-24 사용자 선택 "GitHub 이슈 + 대시보드 경고").
- 우리집부동산 매일 받기는 GitHub Actions가 아니라 사무소 PC에서 돈다(2026-11-24 사용자 선택 "이 PC에서 받기"). 같은 날 16:48 `.github/workflows/sync-woori-listings.yml` 첫 손 실행이 연결 끊김으로 실패했고 Cloudflare(미국 LAX)에서 한 번 부른 시험도 522(연결 시간 초과)여서, 우리집부동산이 해외 IP를 막는 것으로 추정한다(국내 PC에서는 받아짐). 그 워크플로는 남겨 두되 꺼 두었다(`disabled_manually`). Windows 작업 스케줄러 `LeadersCityWooriSync`가 매일 09:20(놓친 실행은 PC가 켜진 뒤 바로, 로그온 상태에서만) 받기 전용 사본에서 `node scripts/run-woori-sync-local.mjs --log-dir <기록 폴더>`를 돌린다. `git reset --hard`·`git clean -fd`를 쓰므로 `.git/woori-local-sync-clone` 표시 파일이 있는 사본에서만 돈다. 순서는 옛 워크플로와 같다: `origin/master`로 맞춤 → 받기(요청 1번) → `npm test`·`npm run build`·운영 빌드·`assert:production-build` → 바뀐 경로가 `.github/listing-review-state.json`, `src/data/naver-listings.json` 두 파일뿐인지 확인(`scripts/check-woori-sync-worktree.mjs`) → 그 PC의 git 계정으로 `master`에 커밋·push(밀리면 한 번만 다시 얹고 시험·빌드를 다시 한 뒤 push, 우리집부동산은 다시 부르지 않음) → 운영 `bank` scope marker 확인 → 실패하면 '우리집부동산 매물 자동 받기 실패' 이슈를 열거나 댓글을 달고(멈춘 단계 이름·커밋 여부만, 로그·PC 경로 없음) 성공하면 닫는다. PC가 꺼진 날은 받지 않고 이슈도 열리지 않으며, 관리자 대시보드 '우리집부동산 자동 받기' 줄이 10:00부터 '오늘 못 받음'으로 알린다. 손으로 다시 돌릴 때는 한 번만 하고 짧은 시간에 되풀이하지 않는다.
- Cloudflare Workers Builds는 GitHub `myoungsuk/real-estate-website`의 `master`에 연결되어 있으며, `master` 푸시 시 Production을 자동 빌드·배포한다.
- Production 빌드는 `PUBLIC_SITE_URL=https://leaderscityhappy.com`, `PUBLIC_ALLOW_INDEXING=true`를 사용한다.
- `npm run build`는 공개 `deployment-marker.json` v2에 Workers Builds·GitHub Actions source commit/branch, 허용 관리자 JSON별 정규화 SHA-256 digest와 검색 대상·Bank·외부 콘텐츠·scheduler scope hash를 생성한다. 기존 v1 scope reader는 2026-09-30까지 호환한다. 동기화 워크플로는 push 후 해당 scope가 운영 URL과 일치할 때까지 확인하며 불일치·시간 초과를 실패로 표시한다. IndexNow 워크플로는 2026-11-19부터 scope 대신 `source.commit`이 같거나 후속 커밋인지로 확인한다(뒤 커밋이 먼저 배포돼 `search` 값이 바뀌면 앞 커밋 알림이 실패하던 문제).
- `wrangler.jsonc`의 `CF_VERSION_METADATA` binding은 인증된 관리자에게 현재 Worker version ID·생성 시각만 제공하며 Secret·태그·관리자 이메일은 반환하지 않는다.
- `wrangler.jsonc`의 `WORK_DB` D1 binding(`leaderscity-work`)과 `WORK_FILES` R2 binding(`leaderscity-work-files`)은 운영 Worker를 중개업무 도구의 업무 자료 저장소와 파일 저장소에 연결한다. 켜기 값(`WORK_TOOLS_ENABLED`·`WORK_AI_ENABLED`·`WORK_REALPRICE_ENABLED`·`WORK_BLOG_ENABLED`·`WORK_FILES_ENABLED`·`WORK_NOTE_PHOTOS_ENABLED`), 공공데이터포털 인증키 `MOLIT_RT_SERVICE_KEY`, 캘린더 구독 토큰 해시 키 `WORK_FEED_TOKEN_PEPPER`(32자 이상, 등록한 뒤 바꾸면 모든 구독 주소가 무효), OpenAI 설정은 Worker Secret으로만 등록한다. `WORK_BLOG_ENABLED`는 OpenAI 설정을 먼저 넣은 뒤 켠다(켜기 값만 있고 설정이 빠지면 업무 세션이 503 `BLOG_CONFIG_MISSING`이라 실거래가 화면도 함께 막힌다). 계약서 AI 작업용 `WORK_AI_ENABLED`는 2026-11-24 09:43:56에 사용자 승인(대기 입력 09:38:25 "지금 킬거야")을 받아 마지막에 등록했다. 진행 체크리스트 7.7절 '켜기 전 5'(휴대폰 확인)는 켠 뒤 가상 계약서로 하고, 그 전에는 실제 손님 계약서를 올리지 않는다(막는 장치 없음, 사무소 약속).
- `wrangler.jsonc`의 `triggers.crons`는 2개다(2026-11-23부터). `* * * * *`는 단계 4 AI 작업 조회와 글 초안 조회(2026-11-25)이며 각각 `WORK_AI_ENABLED`·`WORK_BLOG_ENABLED`가 없으면 D1·외부 요청 없이 끝난다(Worker가 한 달에 약 43,200번 더 깨어남. 글 초안이 켜져 있으면 예약마다 D1 문장 1개를 읽음). `*/10 * * * *`는 단계 P 실거래가 받기(2026-11-25부터 대전 5개 구, 한 번 12개·3분까지)이며, 켜기 값이 없으면 D1·외부 요청 없이 끝난다. `*/10` 예약의 한국 시각 03:00 차례만은 켜기 값과 상관없이 글 초안 보관 정리(P3), 7일 지난 휴지통 영구 삭제, 3년 지난 감사 기록 삭제, 30일 지난 AI 작업 기록 삭제, 1년 지난 거래 없는 일정 삭제를 위해 D1을 읽고 쓴다(구조 번호가 4보다 낮으면 글 초안은 읽기만, 휴지통·AI 작업 기록은 7 이상일 때, 거래 없는 일정은 9 이상일 때, 감사 기록은 구조 번호를 읽을 수 있을 때).
- 계정은 2026-11-23부터 Workers Paid(월 5달러)다. D1 하루 한도로 멈추지는 않지만 월 포함량(쓰기 5,000만 행·읽기 250억 행)을 넘으면 쓴 만큼 요금이 붙고, Wrangler·대시보드에서 친 쿼리도 센다. 무료였던 2026-11-22에는 복원 훈련의 원격 넣기 109,682행으로 계정 하루 쓰기 10만 행을 넘겨 다음 09:00 KST까지 운영 D1 쓰기가 막혔다(읽기는 됨, `docs/work-tools/` 설계서 8.10절). 실거래가 받기는 하루 쓰기 30만 행·읽기 첫 상한 600만·끝 상한 1,000만 행까지만 쓴다(2026-11-25 0008, 5개 구 과거 채우기 약 4일 **추정**). 그래서 큰 백업 넣기 같은 대량 쓰기는 `--local` D1에서 하고, 원격 대량 쓰기는 먼저 `wrangler d1 info <이름>`의 `rows_written_24h`로 양을 보고 사용자에게 묻는다.
- `.github/workflows/verify-production-deploy.yml`은 `master` push마다 `contents: read` 권한과 비밀값 없이 실행한다. 운영 `/deployment-marker.json`의 `source.commit`이 push 커밋과 같거나, push 커밋을 포함한 `master`의 후속 커밋이 될 때까지 10초 간격으로 최대 30분 확인하고, 시간이 지나면 실패로 끝나 GitHub 실패 알림을 남긴다. Cloudflare 알림(Platform Notifications)에는 Workers Builds 실패 항목이 없어 이 방식으로 빌드 실패·미실행을 감지한다. Workers Builds의 빌드 감시 경로는 포함 `*`, 제외 `node_modules/**`·`.git/`이고 프리뷰 브랜치 빌드는 꺼져 있다(2026-11-16 대시보드 확인). 따라서 `master`에 커밋되는 변경은 모두 Production 빌드를 시작해야 하며, 감시 경로를 바꾸면 이 워크플로가 거짓 실패를 낼 수 있으므로 함께 검토한다. 배포·롤백·재실행은 하지 않는다. `GITHUB_TOKEN`으로 push하는 동기화 커밋에서는 GitHub 정책상 실행되지 않으며, 동기화 워크플로는 자체 scope marker를 확인한다. 후속 커밋 판정의 `git fetch`는 자격 증명 없이 하므로 저장소를 비공개로 바꾸면 이 워크플로를 다시 설계한다.
- 기존 Cloudflare Pages 프로젝트 `real-estate-website`는 운영 도메인 연결 없이 롤백용으로 유지한다. Production 분기 `master`만 `https://real-estate-website-dnv.pages.dev`에 자동 배포하고, 2026-11-16부터 미리보기 브랜치 배포는 "없음"으로 꺼 두었다(이미 만들어진 미리보기 배포는 남아 있음). 이 사본을 운영 경로나 관리자 화면 접속에 쓰지 않는다. 2026-11-16부터 사본 주소 전체(`real-estate-website-dnv.pages.dev`와 미리보기 주소 `*.real-estate-website-dnv.pages.dev`)는 Cloudflare Access 앱 2개로 막아, 운영 관리자와 같은 재사용 정책(허용 이메일 2개, One-time PIN)으로 로그인해야만 열린다. 되돌리려면 두 앱을 지우고 Pages "프리뷰 제한"을 끈다.
- `master` 푸시 후에는 deployment marker와 Cloudflare 새 배포 버전, 운영 URL 반영을 확인한다. 자동 배포가 진행 중인 동안 중복 수동 배포를 실행하지 않는다.
- 자동 배포가 실패하거나 시작되지 않은 사실을 확인한 경우에만 Production 환경변수 빌드와 `npx wrangler deploy --dry-run`을 다시 검증한 뒤 `npx wrangler deploy`로 수동 배포한다.
- GitHub·Cloudflare 계정 연결 변경, Production/Preview 환경변수 변경, 사용자 도메인 DNS 변경은 외부 운영 작업이다.
- Workers Static Assets `_redirects`는 domain-level·프로토콜 조건을 지원하지 않으므로 HTTP→HTTPS 강제에 사용하지 않는다. Cloudflare zone의 `Always Use HTTPS`를 활성화하고 HTTP 응답의 301과 query/path 보존을 확인한다.
- 관례적인 `/sitemap.xml` 요청만 `_redirects`에서 공식 `/sitemap-index.xml`로 301 이동하며, 존재하지 않는 경로 전체를 홈으로 리디렉션하지 않는다.
- 잘못된 배포는 직전 정상 Cloudflare 배포로 롤백하거나 Git revert 후 재배포한다.

## 조건부 컴파일·인코딩·리소스

- C/C++식 조건부 컴파일 매크로는 없다.
- 공개 빌드 환경 분기는 `PUBLIC_SITE_URL`, `PUBLIC_ALLOW_INDEXING`을 사용한다.
- 외부 콘텐츠 동기화는 공개 설정 `YOUTUBE_CHANNEL_ID`를 GitHub Actions Repository Variable로 사용한다. API Key나 Secret으로 취급하지 않는다.
- 관리 API 환경은 `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`, `ADMIN_ALLOWED_EMAILS`, `ADMIN_WRITE_ENABLED`, `ADMIN_ALLOWED_ORIGINS`, `ADMIN_CSRF_SECRET`, `GITHUB_CONTENTS_TOKEN`, `GITHUB_REPOSITORY`, `GITHUB_BRANCH`를 사용한다. `ADMIN_ALLOWED_ORIGINS` 미설정 시 운영 원점 `https://leaderscityhappy.com`만 관리자 쓰기를 허용한다. 업무 도구는 여기에 `WORK_TOOLS_ENABLED`·`WORK_AI_ENABLED`·`WORK_REALPRICE_ENABLED`·`WORK_BLOG_ENABLED`·`WORK_FILES_ENABLED`·`WORK_NOTE_PHOTOS_ENABLED`(메모 사진, 2026-11-30 서버)·`MOLIT_RT_SERVICE_KEY`(Secret), 캘린더 구독 `WORK_FEED_TOKEN_PEPPER`(Secret)와 글 초안·계약서 AI 작업용 `OPENAI_API_KEY`(Secret)·`OPENAI_MODEL`·`OPENAI_MODEL_BLOG`·`OPENAI_REASONING_EFFORT`·`OPENAI_MAX_OUTPUT_TOKENS`·`OPENAI_PRICES_JSON`과 계약서 AI 작업용 `OPENAI_MODEL_CONTRACT_A`(`OPENAI_MODEL_CONTRACT_B`는 2026-11-24부터 읽지 않음)·`OPENAI_IMAGE_DETAIL`(`high`·`original`만, 기본값 없음)·글 초안 카드 배경 그림용 `OPENAI_MODEL_IMAGE`(선택, 없으면 코드 상수)을 더 쓴다(모두 Worker Secret으로 등록).
- GitHub 토큰은 Fine-grained token으로 저장소 한 개의 Contents Read/Write만 허용하고 Cloudflare Secret에만 둔다.
- 소스와 콘텐츠는 UTF-8, LF, 2칸 들여쓰기를 따른다.
- 공개 사진은 권한과 개인정보를 확인하고 EXIF·GPS를 제거한 WebP/AVIF 최적화본을 우선한다.
- 공식 로고는 승인된 PNG 원본을 보존하고 화면에는 최적화 WebP를 사용하며, 헤더·푸터·Open Graph에서 같은 브랜드를 유지한다.
- 원본 파일명에 동·호수나 고객 이름을 넣지 않는다.

## 최소 수정과 검증

- 요청 범위만 수정하며 관련 없는 리팩터링·포맷 변경·네이밍 변경을 섞지 않는다.
- 기존 Astro·TypeScript·CSS 패턴과 검증 방식을 따른다.
- 공용 타입, 콘텐츠 스키마, 전역 설정, 배포 설정 변경 전 영향과 위험을 먼저 알린다.
- 테스트를 통과시키려고 공개 검수·금지 필드·보안 헤더를 약화하지 않는다.
- 실행하지 않은 검사나 실기기 검수를 통과했다고 보고하지 않는다.

기본 완료 검증:

```bash
npm test
npm run check
npm run build
npm run test:e2e
npm run audit:lighthouse
npx wrangler deploy --dry-run
```

화면 변경은 모바일 메뉴, 필터, 0건 상태, 전화·문자 링크, 404, 가로 넘침, 콘솔 오류를 함께 확인한다.

## 완료 보고 형식

```text
[변경 사항 요약]

* 수정 목적:
* 변경 파일:
* 핵심 변경 내용:
* 영향 범위:
* 주의 사항:

검증:
* 실행 명령과 실제 결과

데이터베이스:
* 마이그레이션 여부와 영향

남은 확인:
* 운영자 승인, 외부 계정, 실기기 등 미완료 항목
```
