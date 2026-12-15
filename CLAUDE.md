# CLAUDE.md

이 저장소의 작업 규칙 기준 문서다. 이 저장소는 Claude Code만 사용하므로 2026-11-16에 예전 `CODEX.md`·`AGENTS.md`의 내용을 이 파일로 통합하고 두 파일을 삭제했다. 그 이전에 작성된 문서·체크리스트에 나오는 `CODEX.md`는 이 파일을 가리킨다.

## 프로젝트 개요

이 저장소는 대전 동구 전역을 전문 지역으로 운영하며, 천동 리더스시티5블록 단지 내 상가에 있는 `리더스시티행복한공인중개사사무소`의 공개 홈페이지다.

- Astro가 정적 HTML을 생성한다.
- GitHub를 코드·공개 콘텐츠 저장소로 사용한다.
- Cloudflare Workers Static Assets와 관리 API를 같은 Worker로 배포한다.
- `/api/admin/*`와 업무 도구 캘린더 구독 주소 `/api/calendar/*`(단계 3, Access 밖에서 토큰으로만 열림)만 Worker 코드가 먼저 처리하고 나머지 공개 요청은 정적 자산으로 제공한다.
- 관리 API는 Cloudflare Access, 허용 이메일 2개, Email OTP와 JWT 재검증으로 보호한다.
- 공개 홈페이지에는 DB, 자체 비밀번호, 서버 저장형 상담 게시판을 두지 않는다. 예외는 집 내놓기 접수 하나다: 집주인이 포스터 QR·받은 주소(`/sell/?p=<코드>`)나 홈페이지 메뉴·검색(`/sell/`)으로 연 화면에서 보낸 접수(전화만 필수)를 Worker가 Turnstile·속도 제한·하루 30건 상한을 거쳐 업무 D1 `intakes`에 넣고, 켜기 값 `WORK_INTAKE_ENABLED`가 없으면 공개 API는 404다. 처리 근거는 개인정보 보호법 제15조 제1항 제4호(중개 계약을 맺는 과정의 요청)이고, 통화 뒤 맡기지 않기로 하면 그때, 아니어도 접수한 날부터 90일 뒤 휴지통(7일)을 거쳐 지워진다. 공개 쪽은 보내기만 하며 조회·고치기·로그인이 없다(`docs/work-tools/` 설계서 23장, ADR-013). 관리자 전용 중개업무 도구(단계 2 손님 자료, 단계 P 공개 실거래 자료)는 D1·R2에 연결돼 있다. 단계 2 업무 도구(손님·매출장부·할 일·휴지통)는 처리방침 개정을 공개한 뒤 2026-11-22 Worker Secret `WORK_TOOLS_ENABLED`를 등록해 켜졌고, 사진은 처리방침에 사진 문장을 공개한 뒤 같은 날 `WORK_FILES_ENABLED`를 등록해 켜졌다. 단계 P는 자기 켜기 값을 따른다. FAQ 상담 작성 화면과 매물 문의 문장 도우미는 입력값을 서버로 보내거나 영구 저장하지 않고, 이용자가 직접 복사해 문자·카카오톡 앱에서 전송한다.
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

중개업무 도구 작업은 `docs/work-tools/`의 문서 4개(기획서·설계서·개발 진행 체크리스트·테스트 체크리스트)와 `docs/adr/ADR-011-private-work-data-d1-r2-openai.md`, `docs/adr/ADR-014-work-ai-claude-api.md`(2026-12-09 AI를 Claude API로 바꿈)를 추가로 확인한다.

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

줄임말: '상세 업무'는 `docs/work-tools/` 설계서, '상세 시스템'은 `docs/02_천동_리더스시티_행복한부동산_시스템설계서.md`의 절이다. '요청 `x`'는 서버 요청을 `x` 한 곳에서만 한다는 뜻, '비노출'은 화면 주소·브라우저 저장소·문서 제목에 넣지 않는다는 뜻, '메모리만'은 화면 메모리에만 둔다는 뜻, 'prerender 제외'는 서버를 부르므로 prerender 목록에 넣지 않는다는 뜻이다.

- `src/data/home-content.json` → `src/lib/content.ts` → 홈 대표·사무소·리더스시티·신흥 SK뷰 설명과 사진 (상세: `DESIGN.md` '관리자 편집 값 연결(필수)')
- `src/data/office.json` → `src/lib/site.ts` → 헤더(인스타그램)·푸터·사무소·오시는 길·네이버 매물 링크·구조화 데이터 (상세 시스템 6.3)
- `src/data/listings.json` → `src/lib/listings.ts` → 매물 목록 필터·공개 상세 정적 생성 (상세 시스템 6.1)
- `src/data/naver-listings.json` → `src/lib/naver-listings.ts` → 사진 없는 네이버 공개 매물 카드·필터·정렬·관심·최대 3개 비교·비저장 문의 문장·외부 상세 링크. 부동산뱅크 등록기간 시작일 `registeredAt`, 기본 최근 등록순. 홈 '최근 7일 등록' 수는 `src/lib/naver-listing-recent.mjs`가 루트 `checkedAt` 기준으로 세며 다시 올린 광고도 들어가므로 '새 매물'이라 쓰지 않는다. (상세 시스템 11.4)
- 부동산뱅크 공개 사무소 목록 → `scripts/sync-bank-listings.mjs` → EUC-KR 현재 페이지 전체 파싱, 네이버 ID 기준 갱신, 직전 부동산뱅크 기준선에서 사라진 항목만 삭제, 다른 공급처 보존(우리집 매물이 부동산뱅크에 오르면 `bank`로) → `naver-listings.json`. 성공 때 `.github/listing-review-state.json`의 Bank `lastSeenAt`만 함께 갱신. 경고 기준은 `.github/listing-review-policy.json` 승인 값만, `null`이면 경고 끔, 날짜 경과만으로 자동 종료·숨김하지 않음. 허용 범위(본인 매물·하루 1회)만, 로그인·상세·네이버 페이지 조회 안 함. (상세 시스템 11.5·15.4)
- 우리집부동산 공개 목록 JSON(`home.woori-house.co.kr/42957`의 `/api/mm_list.aspx`, 로그인 없음) → `scripts/sync-woori-listings.mjs` → `scripts/sync/woori-listings.mjs`(엑셀과 같은 16칸, 동·층만, 호수 없음) → `createWooriListingImport` → `naver-listings.json`·재확인 상태 `woori`. `woori-listing-import.mjs` 이름 표에 없는 종류면 그날 반영 전체를 막음. 제목에 지번·호수 꼴, 좌표·사진·설명·중개사 이름을 쓰지 않음. 실행마다 요청 1번·재시도 없음(IP 차단 방지). 빈 목록·다음 쪽 있음·`PRCS_CD` 4 아님·틀린 줄이 있으면 파일을 바꾸지 않고 실패. 실행은 사무소 PC. (상세 시스템 11.5a·15.4a)
- `src/data/complexes-overview.json` → 홈·목록 순서 `featuredComplexSlugs`와 비교표 범위 `comparisonComplexSlugs`를 분리, 4·5블록 숫자 카드·비교표·확인사항·관련 콘텐츠·출처 (상세 시스템 6.4)
- `src/data/complexes.json` → 동구 주요 단지 alias·SEO·사진·사실·면적·공급·생활환경·시설 상태·FAQ·관련 콘텐츠·복수 출처, 목록·상세 정적 생성. 신흥 SK뷰는 `published` (상세 시스템 6.4)
- `src/lib/complexes.ts`, `src/lib/complex-matching.mjs` → 공개 단지 순서 파생, NFKC·공백·구분기호 정규화 뒤 긴 접두어 우선 매물 제목 매칭. 매칭 안 된 매물도 숨기지 않음
- 공식 Naver RSS·YouTube Atom → `scripts/sync-external-content.mjs` → `src/data/external-links.json`에 새 `published` 항목·자체 WebP 썸네일(기존 항목 append-only, `/shorts/`는 `youtubeFormat: short`, 그 밖 `video`). 한 출처 장애는 3회 이내 재시도 뒤 건너뜀, 두 출처 모두 장애이거나 출처·채널·XML·ID 검증 실패면 전체 중단. 블로그 `excerpt`(1 ~ 300자)·`category`(1 ~ 30자)는 `src/lib/blog-excerpt.mjs` `buildBlogExcerpt()` 한 곳. 매물·거래완료 글, 금액·동 번호·민감 문자열(사무소 값 예외 없음), 30자 미만이면 요약 없이 넣음. (상세 시스템 11.1·11.2·15.3)
- `src/data/external-links.json` → 최신순 원문 링크 카드. 관리자 등록 인스타그램(`type: instagram`, `/p/`·`/reel/`, 썸네일 필수)은 홈 인스타그램 칸에만 최신 6개, 동기화는 건드리지 않음. `excerpt`·`category`는 블로그만(검사가 막음). 관리자 칸 `src/lib/admin-blog-extras.mjs` `blogExtrasFromInput`(빈 칸은 키째 뺌). 카드 규칙 `src/lib/blog-card.mjs`·`src/lib/youtube-card.mjs` 한 곳씩(동기화 틀 문장 머리는 시험으로 묶음). `ExternalContentList.astro`는 `/blog/`·단지 관련 콘텐츠 공용, 미리 재생은 `src/components/YoutubeHoverPreview.astro` 한 곳(import 없이 HTML에 들어가야 함). (상세 시스템 11.1·11.2·11.6)
- `src/data/deal-news.json`(거래 완료 소식) → `validateDealNews()`(`src/lib/admin-deal-news.mjs`, 빌드·저장 공용) → `src/lib/deal-news.mjs` `publicDealNews()`(published 최신 5건). 칸은 `id`·`status`·`placeKind`·`umdName`·`complexName`·`propertyKind`·`dealType`·`areaBand` 8개뿐(금액·동·층·호수·날짜·손님 없음, 다른 키 거절). 초안도 공개 저장소에 올라가므로 못 올릴 거래는 초안으로도 두지 않음. 판정 `judgeDealNews()`(잔금 끝, 계약일 + 60일, 매매는 실거래 확인, 단지 이름은 같은 단지·면적대·종류 6개월 3건 이상)는 입력 화면에서만, 계약일·잔금·건수는 저장하지 않고 비노출. 건수는 `GET /work/realprice/deal-count`(`worker/realprice-deal-count.mjs`, 읽기만·감사 없음·동구 밖 400 `RT_REGION_NOT_ALLOWED`). 손님 동의·처리방침 개정 없음. (상세 시스템 11.7·ADR-012 결정 11)
- `/admin/deal-news/` → 입력 화면(문장 `src/lib/admin-deal-news-view.mjs`), 아파트·실거래가 켜짐이면 `deal-complexes` → 면적대 → `deal-count`. 저장은 공통 변경 미리보기 → 서버 사전 검증 → `deal-news` 한 자원. 판정 값은 메모리만, prerender 제외, 변경 이력 자원 포함. (상세 시스템 11.7)
- 업무 API `deal-complexes`(`searchDealNewsComplexes()`, `worker/work-public-tools.mjs`, `WORK_REALPRICE_ENABLED`): 읽기만·감사 없음, 최근 6개월 동구 `rt_trades` 기본 키 범위만(새 색인·마이그레이션 없음, 구간 `dealNewsSearchRanges()` 한 곳), 해제 제외, 30곳까지(넘으면 `RT_DEAL_COMPLEXES_PARTIAL`). 읽기 한도 hard면 429 `RT_READ_BUDGET`, soft면 200 `available: false`. (상세 시스템 11.7)
- `deal-news.json` → `src/pages/index.astro` 홈 '최근 거래 완료 소식': `publicDealNews()` 1건 이상일 때만 `section.home-deals`(0건이면 HTML 없음). 이 JSON이 바뀐 커밋은 IndexNow가 `/`를 알림. (상세: `DESIGN.md` '최근 거래 완료 소식(deals)')
- `src/layouts/BaseLayout.astro` → 페이지별 title, description, canonical, robots, JSON-LD와 공개 하위 페이지 `BreadcrumbList`. 홈은 `WebSite`와 `RealEstateAgent`·`LocalBusiness`를 고정 `@id`로 연결한 단일 `@graph` (상세 시스템 12.1·12.2)
- `src/pages/robots.txt.ts`, `llms.txt.ts`, sitemap integration → 검색 로봇 안내 (상세 시스템 12.3)
- `scripts/indexnow.mjs`, `.github/workflows/notify-indexnow.yml` → 성공한 `master` CI의 변경 URL 계획 → 운영 `/deployment-marker.json`의 `source.commit`이 그 커밋이거나 후속 커밋인지·공개키 확인 → 네이버 IndexNow 알림 (상세 시스템 12.4)
- `.github/workflows/verify-production-deploy.yml` → `scripts/verify-production-commit.mjs` → `master` push 커밋이 운영 `/deployment-marker.json`의 `source.commit`과 같거나 그 조상이 될 때까지 확인 → 시간 초과 시 Action 실패(GitHub 실패 알림) (상세 시스템 15.2)
- `/admin/` → 대시보드. 자동 받기 줄은 빌드 때 `.github/listing-review-state.json`의 `bank`·`woori` `lastSeenAt` 최댓값을 싣고 화면에서만 판정(`bankSyncState`: 그날 0시 KST부터 36시간 넘으면 멈춤, `wooriSyncState`: `WOORI_SYNC_DUE_TIME` 10:00 기준, 메일·이슈 없음). 요청 `src/lib/work-dashboard-client.ts` → 업무 API `dashboard`(읽기만) → `worker/work-dashboard.mjs`(단계 2 칸은 `WORK_TOOLS_ENABLED`, 실거래 칸은 `WORK_REALPRICE_ENABLED`, 봉투는 늘 200·칸마다 `ok`, 둘 다 꺼지면 D1 안 읽음, 단계 2 칸을 읽으면 감사 `dashboard.view`, 못 남기면 그 칸 `AUDIT_UNAVAILABLE`) → 문장 `src/lib/work/dashboard-view.mjs`(돈 칸은 매출장부 합계와 같은 문장). 접수 칸은 접수가 켜졌을 때만. 이름·제목 비노출, 미리 그리는 중에는 부르지 않음. (상세 업무 6.14)
- 관리자 틀 `src/layouts/AdminLayout.astro`·`src/components/admin/AdminMenu.astro`·`src/components/admin/AdminPillIcon.astro`(알약 줄·'전체 메뉴' `dialog.admin-sheet`). 색은 `src/styles/admin.css` `.admin-body`(`--ds-*`는 공개와 이름만 같고 값이 다름, `--ad-*` 관리자 전용). 관리자 화면만 바꾸는 작업은 공개 `global.css`를 건드리지 않고 공개 화면 빌드 산출물이 전과 같은지 대조한다. (상세: `DESIGN.md` '관리자 틀'·'관리 화면 모양', 업무 7.1)
- `/admin/deployment/` → 마지막 관리자 저장 commit·resource digest를 Production marker v2와 비교해 배포 중·공개 완료·최신 배포 포함·지연·확인 불가 표시
- `/admin/history/` → 허용 공개 JSON별 현재 `master` 변경 이력, 과거·현재 JSON의 안전한 diff, 현재 스키마 재검증, 정확한 2차 문구와 최신 blob SHA를 요구하는 새 커밋 복원
- `/admin/help/` → 화면마다 접힌 '이 화면 사용법' 상자와 모음. 문구는 `src/lib/admin-help.mjs` 한 곳이고 작은따옴표 단추·칸 이름과 숫자를 `tests/admin-help.test.mjs`가 화면 원본·코드와 대조하므로, 단추 이름·시각·개수를 바꾸면 문구도 고친다. 단계 그림: 글 `src/lib/admin-help-figures.mjs`, 그림 `public/admin/help/img/`, 크기·원본 지문 `src/lib/admin-help-images.json`, `npm run build` 뒤 `npm run help:shots`로만 이 PC에서 찍음(`e2e/support/*`). 그림 `sources`(화면 .astro·그 칸 스크립트·글 순수 함수. 서버 요청·공용 서식·법령 자료·CSS·`src/layouts/` 제외)가 바뀌면 `tests/admin-help-images.test.mjs`가 떨어지므로 같은 PR에서 다시 찍고 눈으로 확인, 코드를 새 파일로 나누면 `sources`에 더함. 계약서 AI 두 칸(`staleness: "warn"`)만 `npm test` 출력·GitHub `::warning`으로 알림. (상세: `DESIGN.md` '이 화면 사용법 상자·사용 안내')
- `/admin/listings/`, `/admin/listings/editor/` → 네이버 공개 매물 현황·필터, 부동산뱅크(EUC-KR)·우리집(UTF-8) HTML-table `.xls` 브라우저 가져오기, 그 밖 매물 직접 등록·수정·종료. 우리집 가져오기 `src/lib/admin/woori-listing-import.mjs`(자동 받기 멈춤 때 비상용): 머리칸 16개 일치, 호수·지번·중개사 메모 버림, 처음 보는 종류면 저장 막음, 부동산뱅크 매물 건너뜀, 같은 번호 직접 등록은 `woori`로 넘기되 직접 쓴 설명·방향 유지, 이번 파일에 없는 지난 `woori`만 내림. 원본 XLS는 서버로 보내지 않고 공개 목록·재확인 상태를 한 커밋으로 저장. 직접 등록 `확인 완료`는 변경 미리보기·최신 SHA 검증 뒤 `lastReviewedAt`만 새 커밋(복원 가능), 정책 미설정이면 `기준 미설정`. (상세 시스템 11.4·11.5a)
- `/properties/` → 거래·유형·단지·가격·면적 필터, 공개 ID만 `localStorage`(관심 최대 30개), 비교 최대 3개. `/properties/compare/?ids=...`는 공개 ID만 복원, `noindex,follow`, canonical `/properties/`. 문의 조건·메모는 메모리만. (상세 시스템 7.2)
- `/blog/`, `/youtube/` → 원문 종류별 지역 콘텐츠, 유튜브는 일반 영상 기본·`일반 영상·Shorts 보기` 전환, 6개 단위 (상세 시스템 11.1·11.2)
- `/faq/` → 승인된 FAQ 38개·8개 카테고리 아코디언, 서버에 저장하지 않는 문자 상담 작성 화면 (상세 시스템 6.4)
- `/admin/content/` → 홈 대표·사무소·리더스시티 설명과 대표 사진 (상세: `DESIGN.md` '관리자 편집 값 연결(필수)')
- `/admin/external-links/` → 블로그·유튜브·인스타그램 관리(인스타그램은 사진 직접 등록, 공유 주소 물음표 뒤 제거), 유튜브 형식 선택, 링크 미리보기·썸네일, 블로그 요약·분류 고치기 (상세 시스템 11.6)
- `/admin/complexes/` → 리더스시티 비교 콘텐츠와 동구 단지 소개·사진·면적·공급·생활환경·시설·FAQ·관련 콘텐츠·출처·확인일
- `/admin/work/`·`fee/`·`messages/`·`schedule/` → 업무 도구 단계 0: `src/data/work/legal-rules.json`(공개 법령 요율·기한·출처, 빌드 전 `validateLegalRules()`) → `src/lib/work/*.mjs` 순수 함수 → 중개보수·안내 문자·계약 일정·`.ics`. 입력값은 저장·서버 전송·URL·브라우저 저장소에 넣지 않음. 예외 '저장한 문구': 업무 API `message-snippets`(`worker/work-snippets.mjs`, D1 `settings`의 `message_snippets`·`message_snippets_version`, 100개 × 2,000자), 요청 `src/lib/work-message-snippets-client.ts`, 칸 `src/lib/work-message-snippets-section.ts`, 검사 `src/lib/work/message-snippets.mjs`. 열기 전엔 안 부르므로 탭 미리 그리기 목록에 둠. 주민번호·전화·이메일 꼴 저장 안 함(사무소 공개 값은 됨), 지우기는 휴지통 안 거침, 감사 `reason`은 `kind=…`만. (상세 업무 6.19)
- `/admin/work/realprice/`·`settings/`·`promo/` → 실거래가(단계 P). 요청 `src/lib/work-realprice-client.ts` → 업무 API `realprice/status`·`trades`·`complexes`·`watch`·`refresh` → `src/lib/work/realprice-view.mjs`. 탭 미리 그리기는 prefetch만. `trades`의 `lawd`·`q`(1 ~ 30자, 결합값만)·`view=major`(최근 30일 매매에서 해제·직거래를 뺀 신고가 전부 + 금액 상위 10건)·`sort=date|received|price`(커서 (정렬값, 거래 ID), 정렬 색인 없음)·`ids`가 없으면 응답은 전과 같음. 홍보물 담기 최대 10건(해제 제외, 2026-12-15 6 → 10) 메모리만 → `promo/?ids=`, 홍보물 화면·'미리보기' 칸은 같은 `src/lib/work/realprice-promo-load.mjs`로 다시 읽어 해제·없는 거래를 빼고 알림(칸이 숨으면 안 부름). 글 `src/lib/work/realprice-promo.mjs`, 카드 `src/lib/work-realprice-card.ts`. 카드 장 나누기는 모아 보기 4건까지 한 장·그 이상은 3건을 넘지 않게 고르게, 표 한 장은 6줄까지 한 장(7 ~ 10건은 고르게 두 장), 한 건씩은 거래마다(어느 방식도 10장 안). A4 인쇄는 담는 방식과 상관없이 담은 거래 모두를 세로가 긴 표 그림 한 장(`promoPrintCard`, 1080×1585 = 인쇄 영역 186×273mm 비율, 2026-12-15 사용자 답 "괜찮아, 표 한 장으로 해"). 카드·A4에는 사무소 명시사항 5항목만(출처·받은 시각·계약일 기준·흐름 기준 줄은 2026-12-15 사용자 답 "인쇄·그림 모두 뺌"으로 뺌), 글은 `promoOfficeLine`까지만. 동 번호 안 넣음, 명시사항이 비거나 받은 시각 모르면 안 만듦. 흐름·최고가 대비(앞선 최고 = 22.8 신고가 기준)는 `realprice/insights?ids=`(1 ~ 30, `worker/realprice-insights.mjs`, `src/lib/work/realprice-insight-view.mjs`), 단지 상세는 `realprice/complex?apt=&area=`(`worker/realprice-complex.mjs`, 매매만, `src/lib/work-realprice-detail.ts`, `src/lib/work/realprice-complex-view.mjs`, 메모리만). (상세 업무 22.10·22.17·22.20·22.25)
- `/admin/work/customers/`·`customers/detail/?id=`·`/admin/work/notes/` → 손님·카드·메모 창고(단계 2). 요청 `src/lib/work-customers-client.ts` → 업무 API `session`·`customers`·`customers/:id`(`events`·`files`·`tasks`)·`notes`·`deals`(POST, `checkDealInput`) → `src/lib/work/customers-view.mjs`. 업무 세션이 꺼지면 손님 자료를 안 부름. 카드 주소에는 무작위 UUID만, 이름·전화·거래 제목 비노출, 찾기 말 `q`는 업무 API 주소에만. prerender 제외. 찾기 `search?types=notes,events,appointments`(`worker/work-search.mjs`, 종류마다 20건, 감사 `search.run`은 개수만), 초성 찾기 `src/lib/work/hangul-initials.mjs`(최근 2,000명, 넘으면 `scanLimited`), 이동 `src/lib/work/search-view.mjs`. '다시 연락할 날' `src/lib/work-recontact-section.ts`(`createTask` 한 번, 답을 잃으면 다시 읽어 찾음). 메모 서버 D1 구조 11(`migrations/work/0011_memo_blocks.sql`): 블록 `notes.blocks_json`, `body`는 서버가 만든 읽기 글(카드·찾기는 `body`만), 블록은 `notes/:id`(감사 `note.view`)만, `notes/:id/flags`는 `version`·`updated_at`을 안 바꿈, `note-folders`(지우면 미분류, 휴지통 없음, 이름은 감사·로그에 안 넣음)·`note-tags`. 메모 사진 `X-Work-Owner: note:{uuid}`(`files.note_id`), `WORK_NOTE_PHOTOS_ENABLED` 없으면 본문 읽기 전 503 `NOTE_PHOTOS_DISABLED`. 메모·손님·거래 삭제 batch는 그 메모 사진 행도 같은 휴지통 묶음으로(`files.note_id`에 외래 키 없음). 목록 `src/lib/work/notes-view.mjs`·`src/lib/work-notes-dom.ts`, 폴더 목록은 읽을 때마다 감사 1줄이라 처음·다시 불러오기·실패 뒤만. 폴더·태그·제목 비노출, 태그는 업무 API 주소에만. 편집 `/admin/work/notes/edit/?id=`(UUID만, prerender 제외): 저장 단추로만, 409면 고친 글 유지, 옛 글 메모는 저장하면 블록 메모(되돌릴 수 없음). `src/lib/work/note-blocks.mjs`는 서버 `parseNoteBlocks`와 같은 한도, 칸 `src/lib/work-note-editor.ts`, 옮기기 `src/components/admin/NoteMovePanel.astro`·`src/lib/work-note-move.ts`. 메모 사진은 `notePhotosEnabled`·`filesEnabled` 둘 다 참일 때만(블록 6장·메모 30장), `fileIds` 기록은 '메모 저장' 때, 그림은 `/files/:id/thumb`, 원본은 크게 보기에서만(`src/lib/work/note-photos.mjs`, `src/lib/work-note-photos.ts`, `uploadNotePhoto`). (상세 업무 6.16 ~ 6.18)
- `/admin/work/ledger/`(요청 `src/lib/work-ledger-client.ts` → `src/lib/work/ledger-view.mjs`) + 업무 API `deals`(GET)·`ledger`·`ledger/:id`·`ledger/summary`·`ledger/export` → `worker/work-ledger.mjs` → D1 `ledger_entries`(구조 5, `0005_ledger.sql`). CSV는 `export` 감사 응답 뒤에만 만들고 `=`·`+`·`-`·`@`로 시작하는 칸은 수식 막기. 거래·손님을 지우면 장부 줄은 남기고 연결만 끊음(`snap_*`에 날짜, 빈 `label`에 거래 제목). 표 고치기(`src/lib/work-ledger-grid.ts`, `src/lib/work/ledger-grid.mjs`)는 칸마다 `PATCH ledger/:id`, 공급가액을 고치면 부가세가 10%였던 줄만 따라 바뀜, 되돌리기 메모리만, 한글 조합 중 Enter·Tab·Esc는 입력기에 맡김. 받을 금액은 `receivableWon`·입금액·미입금을 그대로 쓰고 서로 빼서 맞추지 않음. 합계 기준일은 잔금일·계약일·입금일, 없는 줄은 따로 셈. 부가세 다름·법정 상한 초과는 저장하고 `warnings[]`로만. 아래 메뉴 묶음은 `role="group"` + `aria-labelledby`. (상세 업무 6.12)
- `/admin/work/calendar/` → 요청 `src/lib/work-calendar-client.ts` → `calendar?from=&to=`(날짜 둘만)·`appointments`·`appointments/:id` → `src/lib/work/calendar-view.mjs`·`src/lib/work-calendar-dom.ts`, 서버와 같은 `appointment-repeat.mjs`·`appointment-rules.mjs`. 거래 없는 일정만 다룸. 반복 고치기·지우기는 '이 날만 / 이 날부터 모두'. 1년 넘은 날짜(딱 1년 전 포함)는 서버와 같은 `appointmentDateExpired`로 저장 전 막고(`appointmentSaveExpired`), 둘이 같은지 `tests/work-calendar-expired.test.mjs`가 진짜 업무 API와 견줌. 안내 상수 `APPOINTMENT_KEEP_NOTICE`. 지우면 휴지통. 제목 비노출, prerender 제외. 도구 모음 '달력'은 서버 안 부름. 시험 `e2e/admin-calendar-real.spec.mjs`(`e2e/support/real-work-api.mjs`). (상세 업무 6.15)
- `/admin/work/tasks/`(`src/lib/work-tasks-client.ts` → `src/lib/work/tasks-view.mjs`, `src/lib/work-tasks-dom.ts`) + 업무 API `tasks`·`tasks/:id` → `worker/work-tasks.mjs` → D1 `tasks`(구조 6 `0006_tasks.sql`, 구조 10 `0010_task_customer.sql`이 `customer_id` 더함). 도구 모음 '오늘 할 일'은 읽기만(미리 그리는 중엔 안 부름). 다음 반복 날짜는 서버·화면 공용 `src/lib/work/task-repeat.mjs` `nextTaskDueOn`(없는 31일은 말일). 거래·손님을 지우면 걸린 할 일도 휴지통으로(`deleted.tasks`). 제목은 감사 `reason`에 넣지 않고 비노출. (상세 업무 6.13·6.17)
- 업무 API `appointments`·`appointments/:id`·`calendar?from=&to=`(1 ~ 42일) → `worker/work-appointments.mjs` → D1 `appointments`(구조 9, `0009_appointments.sql`). 규칙 `src/lib/work/appointment-rules.mjs`, 반복은 저장하지 않고 공용 `src/lib/work/appointment-repeat.mjs`로 읽을 때 펼침. 반복 고치기·지우기는 `scope`(`one`·`following`)·`occurrenceOn` 필수, 뺀 날 366개 넘으면 409 `SKIP_LIMIT_REACHED`. 다음 03:00 1년 삭제에 걸릴 줄(`appointmentCutoffDate`)은 만들기·고치기 400 `APPOINTMENT_DATE_EXPIRED`(날짜·반복 안 바꾸는 고치기·지우기는 통과). 지우기는 휴지통(`kind` event), 줄인 반복은 `trash_rows` 동작 `appt_series`로 옛 값 기록. 한 달 읽기는 표마다 500줄·항목 1,500개 넘으면 `truncated`. 제목(손님 이름 가능)은 감사 `reason`·로그에 넣지 않고 비노출. (상세 업무 6.15)
- 업무 API `trash`·`trash/:id/restore`·`trash/:id`(영구 삭제, 확인 글자 "영구 삭제") → `worker/work-trash.mjs` → D1 `trash_batches`·`trash_rows`(구조 7, `0007_trash.sql`). 손님·거래·메모·일정·장부 줄·할 일·거래 없는 일정을 지우면 행과 끊은 연결(메모의 손님·거래, 장부 줄의 거래)을 한 묶음으로 옮겨 적고 원래 표에서 지움, 7일 뒤 03:00 Cron이 영구 삭제. 영구 삭제(사람·만료 모두) 때 그 묶음 계약서 사본을 읽은 끝난 AI 작업 묶음도 같은 batch에서 지움(열린 묶음은 남김). 되살리기는 구조 번호가 지울 때와 같을 때만(0008 ~ 0010은 번호를 옮겨 예전 묶음도 됨), 거래·손님이 없어 못 넣은 줄은 휴지통에 남김. (상세 업무 8.7)
- `/admin/work/trash/`(`src/lib/work-trash-client.ts` → `src/lib/work/trash-view.mjs`, 지운 뒤 알림 `src/lib/work-trash-dom.ts`) → 메뉴에 없고 손님 목록 위 고리·도구 모음 바로가기(서버 안 부름)로 들어감. prerender 제외. 영구 삭제는 칸에 "영구 삭제"를 넣어야 단추가 켜짐(확인 창 없음). 지우기 확인 글 "휴지통으로 옮깁니다. 7일 안에 되살릴 수 있고, 그 뒤 자동으로 영구 삭제됩니다.", 백업 안내는 숫자 없이 "영구 삭제한 뒤에도 백업에는 개인정보 처리방침에 적힌 기간 동안 남았다가 지워집니다.". `intakeEnabled`면 '지운 접수' 칸. 묶음 이름은 글자로만 그리고 비노출. (상세 업무 7.1·8.7)
- 업무 API `files`·`files/:id/content`(감사 `file.download`)·`files/:id/thumb`(키 `<원본 키>.thumb`, 올리기 감사 `file.thumb`, 읽기 감사 없음)·`files/:id` → `worker/work-files.mjs` → R2 `WORK_FILES` + D1 `files`(구조 7). `WORK_FILES_ENABLED` 없으면 503 `FILES_DISABLED`. 사진은 손님(`customer:{uuid}`), 계약서 사본(`contract_copy`)은 거래(`deal:{uuid}`)에만, JPEG·WebP 10MB. 사본은 `X-Work-Masked: rrn=1`(서버는 실제 가림을 확인 못 함) 없으면 400 `MASK_CONFIRMATION_REQUIRED`, 거래당 10장 차면 409 `FILE_LIMIT_REACHED`, 미리보기 400 `FILE_THUMB_NOT_ALLOWED`. 통째로 받아 매직 넘버·부가 정보(JPEG은 APP0 JFIF·APP2 ICC·APP14 Adobe 밖 APP·COM·EOI 뒤 자료, WebP는 허용 밖 RIFF 조각·EXIF·XMP 깃발) 검사 뒤에만 R2에 넣음. R2 키에 이름·동·호수·원래 파일 이름 없음. 지우면 D1 행은 휴지통, R2 객체는 영구 삭제 때 먼저 지움(0001 `files` 외래 키가 `ON DELETE SET NULL`이라 삭제 batch가 파일 행을 먼저 지워야 함). (상세 업무 9장)
- 손님 카드 '사진' → 요청 `src/lib/work-files-client.ts`, 다시 저장 `src/lib/work-photo-dom.ts`(`createImageBitmap` `imageOrientation: "from-image"` → canvas → JPEG, 미리보기 256KB 넘으면 없음), 칸 `src/lib/work-photo-section.ts`, 문장 `src/lib/work/photo-view.mjs`. 단추 '신분증·주민번호 없음 확인, 올리기'. 못 올린 사진은 메모리만('다시 올리기' 같은 SHA-256, 떠날 때 경고). 설명·이름 비노출, `blob:` 주소 없음. '얼굴 가려서 내보내기'는 받아 둔 원본에 모자이크한 사본을 내려받기·공유로만(서버 안 올림, 원본 내려받기 없음, 키보드로 못 그림). `src/lib/work-mask-canvas.ts` `openMaskEditor`(`paint`·`setLocked`·`cancelled`), `src/lib/work/mosaic.mjs`. 켜기 값 없으면 "파일 저장소가 아직 켜지지 않았습니다"만. (상세 업무 13.1·13.4)
- 거래 칸 '계약서 사본' → `src/lib/work-contract-copy-section.ts`, `src/lib/work/contract-copy-view.mjs`, 요청 `src/lib/work-files-client.ts` `uploadContractCopy`. 주민등록번호를 검게 칠하고(`openMaskEditor` + `paintBlack`) '다 가렸음, 확대해서 확인' → '주민번호 가림 확인, 올리기'. 올리는 동안 편집기를 잠가 화면의 가린 곳 = 올라가는 사본. 가린 곳 0개면 한 번 더 묻고 '주민번호 없음 확인, 올리기'. 서버로는 칠한 뒤 다시 저장한 JPEG 하나만(가리기 전 사진·파일 이름·미리보기·`blob:`·저장소·주소 없음). 못 올린 사본은 메모리만. '보기'는 누를 때마다 원본(감사 `file.download`). 키보드로 못 칠함. 처리방침 6항에 '(주민등록번호를 가린 계약서 사본 포함)'. 실기기 확인 전. (상세 업무 13.2)
- `/admin/work/paper/` → 홍보 종이(서버 요청·저장 없음). 거래 완료 알림 `src/lib/work/promo-paper.mjs`(단지 이름·종류·전용면적만, 동·층·날짜 없음, 면적 정수 내림, 가격은 '가격 넣기' 켤 때만) → `src/lib/work-done-card.ts`·`src/lib/work-done-shapes.ts` PNG. '이번 달 모음' `buildDoneMonthNotice()`는 줄마다 `buildDoneNotice()` 검사, 가격 줄 안 읽음. 어느 모양에도 날짜 없음, 단지 이름에 동·호수·층·휴대폰·날짜가 있으면 안 만듦. 고친 문구도 동·호수·사무소 번호 아닌 전화(거래 완료는 날짜·층도)가 있거나 필수 칸이 비거나 칸에 다 안 들면 안 만듦(고친 글은 메모리만). 편집 종이(`src/lib/work-paper-editor.ts`, `src/components/admin/PaperEditSheet.astro`, `src/lib/work/paper-layout.mjs` `SHAPE_PARTS`): 명시사항 띠는 못 옮기고 만들기 직전 `checkPaperLayout()`. 편집 종이와 PNG는 같은 함수(`src/lib/work-paper-compose.ts`의 `prepareDonePaper()`·`prepareDoneShape()`·`prepareIntroPaper()`). 편집 안 한·사진 없는·처음 도장 꼴 그림은 전 PNG와 바이트까지 같아야 함(고정 사본 `e2e/support/done-card-before.mjs`·`e2e/support/paper-before/`, 고치지 않음). 사진 `src/lib/work/paper-photo.mjs`·`src/lib/work-paper-photo.ts`(종이당 3장, 20MB·5,000만 화소, 다시 그려 EXIF·GPS 버림), 가리기는 `openMaskEditor`(되돌릴 수 없음). 배치·사진·모양은 메모리만. 대표 소개 `src/lib/work/intro-paper.mjs` → `src/lib/work-intro-card.ts`(`office.json`·승인 사진만). 명함은 빌드 때 `office.json`, 인쇄 CSS로 96×56mm(재단 3mm)·A4 판, 색 `admin.css` `--bc-*`, 부품 `src/lib/work-paper-parts.ts`·`src/lib/work/paper-parts.mjs`. '문구 고치기'(`src/components/admin/PaperCopyFields.astro`, `src/lib/work-paper-copy.ts`, 검사 `src/lib/work/paper-copy.mjs` 한 곳)는 메모리만, 동·호수·사무소 번호 아닌 전화(거래 완료는 날짜·층도)·빈 필수 칸·넘치는 글이면 안 만듦, 명시사항·13항목·단지 이름·면적·가격·보호 문장은 못 고침. 명시사항 5항목은 `src/lib/work/ad-disclosure.mjs` 한 곳(`realprice-promo.mjs`는 다시 내보내기), 카드 공통 그리기 `src/lib/work-card-draw.ts` 한 곳. (상세 업무 22.18·22.27 ~ 22.31·22.33·22.34)
- `/admin/work/listing-paper/` → 매물 안내지·비교표. 빌드 때 `naver-listings.json` 공개 매물만(분양권 잠금, 같은 분류·거래 형태 최대 3건 `LISTING_PICK_MAX`), 칸 `src/lib/work-disclosure-fields.ts`(글 초안 공용) → `src/lib/work/listing-paper.mjs`(`buildDisclosure()` 그대로) → `src/lib/work-listing-card.ts`·`src/lib/work-listing-shapes.ts`(`buildShapeSheet()`). 공동주택 13항목·사무소 5항목은 1:1 그림에도 늘 넣고 빈 칸이면 안 만들며, 값은 저장·서버 전송·URL·브라우저 저장소에 안 넣음. 명시사항 글씨가 20px 아래로 가야 하면 안 만듦. 최저가 표시 없음, 파일 이름은 날짜만. 편집은 홍보 종이와 같고(`listing:*`) 명시사항 표부터 아래 잠금, `checkPaperLayout(…, LISTING_EDIT_RULES)`는 사진이 글 부품을 덮으면(로고 제외) 안 만듦. 편집 안 한 그림은 바이트까지 같아야 함(`e2e/admin-listing-edit.spec.mjs`·`e2e/support/listing-before/`). '한 단지 목록지'는 같은 `listComplexKey`·종류·형태 2 ~ 4건(`LIST_PICK_MAX`) → `src/lib/work/listing-list.mjs` `buildListSheet()` → `src/lib/work-listing-list-card.ts`(`LIST_SHAPES`, 최저가 없음, 20px 규칙 같음), 사진은 `lockBands` 사이만, 문구 `paperCopyFields("list")`·`checkListCopy`, `lockBands` 없으면 공용 편집 코드는 전과 같음, 편집 안 한 목록지는 `e2e/support/list-before/`와 바이트까지 같음. '매물 접수지(빈 양식)' `src/lib/work/listing-intake.mjs`는 주민번호·계좌 칸 없고 입력·요청·저장 없이 `body[data-paper-print="intake"]` 인쇄만. (상세 업무 22.19·22.26·22.32·22.35·22.36)
- 홍보 그림 '카톡·문자로 보내기'·'그림 복사' → 공용 `src/lib/work-card-share.ts`·`src/lib/work/card-share.mjs`. `navigator.canShare({ files })` 뒤 `navigator.share`, 복사 `ClipboardItem`(`image/png`), 안 되면 단추 없음. 그린 PNG data 주소를 누른 순간 풂(서버·blob·저장소·주소 없음), AbortError는 안 알림, 저장 단추가 막히면 두 단추도 없음. 중개보수 영수증·손님 사진에는 없음. 실기기 확인 전. (상세 업무 22.24)
- `/admin/work/blog/` → 글 초안(단계 P3, `WORK_BLOG_ENABLED`). 요청 `src/lib/work-blog-client.ts` → `blog/sources`·`limits`·`drafts` → `worker/work-blog.mjs`(2026-12-09부터 Claude API: 화면 요청은 예산 예약·대기 행만 넣고 1분 예약이 부름, ADR-014. 시험은 가짜 fetch만) → D1 `blog_drafts`·`ai_usage_daily`(`0004`), 문장 `src/lib/work/blog-view.mjs`. `src/lib/work/blog-checks.mjs`: 입력과 다른 금액·면적·층·날짜, 연락처·호수 꼴(사무소 번호·공개 호수 제외)은 해시태그까지 복사 막기, 지어낸 후기·수익 약속 꼴은 경고만. 명시사항은 AI가 아니라 `ad-disclosure.mjs` + `src/data/work/ad-disclosure-rules.json`(빌드 전 `validateAdDisclosureRules()`), 비면 AI 안 부름. 공용 `BLOG_STYLES`·`allowedStyles()`·`dropEmptyMemoHeads()`(`MEMO_HEADS`), 단지 글은 `readComplexDetails()`(6,000자). `BLOG_INSTRUCTIONS`·스키마에 글자 수·개수·금지 목록을 넣지 않고 받은 뒤 코드가 잡음(`validateBlogResult()`: 넘친 칸 자름 `trimmed`, 모양 틀림·빈 제목·문단은 `AI_RESULT_INVALID`). 올릴 곳별 글·한도 `src/lib/work/blog-places.mjs` 한 곳(스레드 500자(이모지 UTF-8 바이트)·인스타그램 2,200자 넘으면 복사 막음). 카드는 공개 자료만, 화면에서만(`src/lib/work/blog-cards.mjs`, `src/lib/work-blog-card.ts`, 사무소 5항목 비면 안 만듦). '3편 같이'는 `count`(1·3) 한도 한 번 예약·3행 한 batch(`BLOG_SET_LINES`, `disclosure_json.set`, `src/lib/work/blog-set-view.mjs`). 소재지는 D1·AI 요청·브라우저에 저장 안 함. 대표 현장 메모는 1분 예약이 가져갈 때까지만 초안 행 `result_json`에 두고 가져갈 때·취소·대기 시간 초과·03:00 정리에서 지우며 완료 전 어떤 API에도 내주지 않음. 1분 예약 `worker/work-ai-cron.mjs`(`runClaudeCron()`)가 대기 행을 잡아(임대 14분) `runBlogDraft()`로 Claude를 부르고 결과·정산을 D1에(임대가 지나면 `AI_STATE_UNKNOWN`, 예약 비용 그대로). 만든 뒤 30분 안에 못 가져가면 `AI_QUEUE_TIMEOUT`(예약 돌려줌). 30·40분 `AI_WAIT_TIMEOUT`은 바꾸기 전 OpenAI 행에만. 업무 도구 중 이 화면만 `localStorage`(`leaderscityhappy.admin.blog.waiting.v1`)에 초안 UUID만(`src/lib/work-blog-wait.ts`). `blog/backgrounds`(POST, `worker/work-blog-backgrounds.mjs`): OpenAI Images 동기 3장(`OPENAI_MODEL_IMAGE`로 모델 덮음), 새 표·Secret·켜기 값 없이 글 초안 한도 행 사용, 최대 예상 비용 미리 더하고 `usage`로 바로잡음(단가 `OPENAI_PRICES_JSON` 먼저 → `BLOG_IMAGE_PRICES`, 둘 다 없으면 503 `IMAGE_CONFIG_MISSING`), OpenAI 4xx만 되돌림. 그림·설명은 D1·R2·로그·감사 `reason`에 안 넣고(감사 `blog.background.create`는 그림체·품질만) 메모리만(`src/lib/work-blog-backgrounds.ts`), 표지에 넣으면 'AI 생성 이미지' 표시. (상세 업무 22.11·22.22·22.23)
- Worker Cron(`*/10 * * * *`) → `worker/work-scheduled.mjs` → 공공데이터포털 실거래가 API 4개로 대전 5개 구(`src/lib/work/realprice-regions.mjs` 한 곳)를 나눠 받아 `worker/realprice-store.mjs`가 D1 `rt_*`에 차이만 반영(구조 8 `0008_realprice_regions.sql`, 하루 쓰기 30만 행·호출 8,000번 예산). 응답 `sggCd`가 다르면 버리고, 한 달 절반 넘게 버려지면 그 달 저장 안 하고 `RT_REGION_MISMATCH`로 6시간 미룸. 동구 거래 ID는 넓히기 전과 같음. `WORK_REALPRICE_ENABLED` 없으면 D1·외부 요청 없이 끝남. 단 03:00 KST 차례(`scheduledTime` 기준)는 켜기 값과 상관없이 구조 번호를 읽고: 4 이상 글 초안 보관 정리, 7 이상 7일 지난 휴지통 영구 삭제(100묶음 × 10번), 번호를 읽으면 3년 지난 감사 기록 삭제(500줄 × 4번), 7 이상 30일 지난 계약서 AI 작업 삭제(`worker/work-ai-expire.mjs`, 열린 묶음 남김), 9 이상 1년 지난 거래 없는 일정 삭제(`runAppointmentExpire`, 휴지통 없이 500줄 × 4번, 끝 없는 반복은 남김). 자료는 `src/data/`·`dist/`에 넣지 않음. (상세 업무 8.9·22.7·22.21)
- Worker Cron(`* * * * *`) → `worker/work-scheduled.mjs`가 `controller.cron` 글자로 나눠 `worker/work-ai-cron.mjs`의 `runClaudeCron()` 하나(옛 `worker/work-blog-cron.mjs`는 2026-12-09 합치고 지움. 실거래가·03:00 정리는 `*/10`에서만). `WORK_AI_ENABLED`·`WORK_BLOG_ENABLED`를 표마다 따로 보고 둘 다 없으면 D1·외부 요청·로그 없이 끝. 켜진 표는 열린 행 10행까지 바깥 요청 없이 정리한 뒤 대기 행을 한 번에 3행까지(계약서는 1행까지) 잡아(임대 14분) 함께, `worker/claude-client.mjs`로 공식 SDK `@anthropic-ai/sdk`(1.18.0 고정) 스트리밍으로 부르고(재시도 0·시간 제한 12분) 결과를 D1로(2026-12-09, ADR-014·설계서 14.12절). `wrangler.jsonc` 예약 글자와 상수 `AI_POLL_CRON`은 글자까지 같아야 함(시험이 봄). (상세 업무 8.9·14.5)
- 업무 API `ai/jobs`·`ai/jobs/:groupId`·`…/cancel`·`…/confirm`·`ai/jobs?dealId=`·`GET /work/ai/estimate?pages=`(1 ~ 5, 읽기만) → `worker/work-ai-jobs.mjs` → D1 `ai_jobs`·`ai_usage_daily`(구조 7) + R2 `WORK_FILES` + Claude API(2026-12-09부터: 화면 요청은 예산 예약·대기 행만, 1분 예약이 부름, ADR-014. 시험은 가짜 fetch만). `WORK_AI_ENABLED` 없으면 503 `AI_DISABLED`(D1 쓰기·R2·Claude 0번). 사본(`contract_copy`, `rrn_masked` 1) 1 ~ 5장·12MB를 계약서 모델(`ANTHROPIC_MODEL_CONTRACT`, 비면 기본)로 한 번 읽고(사진 한 장이 base64로 10MB를 넘으면 보내기 전에 거절) 글 초안 한도 행에서 1회 몫 예약(예전 두 번 읽기 묶음도 처리). 결과는 스키마 재검사(`src/lib/work/contract-extract.mjs`)·주민번호 꼴 가림·합계 검사(계약금 + 중도금 + 잔금 ≠ 대금·보증금이면 경고 맨 앞) 뒤 `result_json`, 묶음이 끝난 뒤에만 줌(감사 `ai.view`). 확정 `{ dealVersion, apply, keep }`: 거래 칸만 고치고 일정은 다시 계산과 같은 함수로 `calculated`(둘째 이후 중도금만 `custom`+`ai_confirmed`), 끝난·취소 거래 409 `DEAL_CLOSED`. 화면 `src/lib/work-ai-section.ts`·`/admin/work/ai/review/?id=&from=`(`src/lib/work-ai-review.ts`, 주소에 UUID 둘만), 요청 `src/lib/work-ai-client.ts`, `src/lib/work/contract-ai-view.mjs`. 상자는 `aiEnabled`·`filesEnabled` 둘 다 참이고 사본이 있을 때만(아니면 AI API 안 부름), 조회는 끝나거나 `pagehide`면 멈춤. AI 값을 미리 고르지 않고 사람이 고른 뒤 같은 계산 함수 미리 보기 → '거래에 넣기' 한 번. 근거 사진은 `group.fileIds`. 계약서 글·금액·날짜 비노출. '매출장부에 보수 줄'(`src/lib/work-ai-ledger.ts`, `src/lib/work/ai-ledger-prefill.mjs`)은 보수 줄이 이미 있으면 안 채우고, '손님 메모에 계약 요약'(`src/lib/work-ai-memo.ts`, `src/lib/work/ai-memo-prefill.mjs`)은 확정 응답만으로 채움(AI가 읽기만 한 금액·원문 안 넣음). 둘 다 눌러야 만들고, 답 없이 끊기면 다시 보내지 않으며, 값은 메모리만. 실기기 확인 전, 켜기 전 할 일은 진행 체크리스트 7.7절. (상세 업무 14장)
- 집주인 휴대폰 → `/sell/?p=<코드>`(포스터 QR) → `GET`·`POST /api/intake/{code}`(Access 밖, `run_worker_first`) → `worker/work-intake-public.mjs` → D1 `intake_posters`·`intakes`(구조 12). `WORK_INTAKE_ENABLED` 없으면 공개 API 404, 관리 API 503 `INTAKE_DISABLED`. 알림 메일은 `send_email` 바인딩 `INTAKE_MAIL`(Email Routing 확인 주소만), 글에 이름·전화 없음. `/admin/work/intake/` → 요청 `src/lib/work-intake-client.ts` → `worker/work-intake.mjs`, `src/lib/work/intake-view.mjs`. 목록은 전화 끝 4자리만, '열기'로 전체 번호, '호수 보기'로 호수, 거래 제목에 호수 없음. QR 포스터 `src/components/admin/IntakePoster.astro`·`src/lib/work-intake-poster.ts`(외부 서비스 없이 `src/lib/work/qr.mjs` SVG, 인쇄 CSS). prerender 제외. (상세 업무 23장)
- 휴대폰 캘린더 → `GET`·`HEAD /api/calendar/{token}.ics`(Access 밖, `run_worker_first`, HEAD는 본문 없고 `last_used_at` 안 씀) → `worker/work-calendar-feeds.mjs` → 토큰 HMAC 해시로 D1 `calendar_feeds` → 끝나지 않은 거래 일정·날짜 있는 할 일(지난 30일 포함)·거래 없는 일정(−30 ~ +180일, 500개, `loadAppointmentOccurrences`)을 `.ics`로(단계 3). 취소 거래 일정은 빼고 그 거래 할 일은 넣음. 업무 도구 꺼짐·`WORK_FEED_TOKEN_PEPPER` 없음·주소 없음은 모두 같은 404. 관리는 `/api/admin/v1/work/calendar-feeds`, 화면은 `/admin/work/schedule/` 맨 아래(`src/lib/work-calendar-feeds-client.ts` → `src/lib/work/calendar-feed-view.mjs`). 이 화면은 prerender 목록에 있어 칸은 실제로 보인 뒤에만 부르고, 계산기 입력은 안 보냄. 구독 주소는 만들 때 한 번만 보이고 비노출('Google 캘린더에 넣기'만 Google 주소로 새 탭). QR은 막 만든 상태에서 눌러야 canvas에만(`img`·`data:`·`blob:`·요청 없음), 숨기거나 떠나면 지움, 외부 라이브러리 없이 `src/lib/work/qr.mjs` → `src/lib/work-qr-canvas.ts`. `/api/calendar/`에 속도 제한(같은 IP 10초 5회 초과 → 10초 차단), 주소에 토큰이 있어 Workers 로그·추적·Logpush는 켜지 않음. (상세 업무 12.3)
- 관리자 저장 화면 → `src/lib/admin-content-diff.mjs` 공개 필드 diff·민감 문자열 가림 → `src/lib/admin-content-review.ts` 변경 전후·영향 화면 확인과 dirty 이탈 경고 → 서버 사전 검증 → 최종 저장
- 관리자 저장 성공 → commit SHA·정규화 JSON SHA-256 digest·저장 시각을 브라우저에 안전하게 기억 → `/api/admin/v1/deployment-status`가 같은 Worker의 Production `deployment-marker.json`과 비교 → 공개 반영 상태 표시
- 관리자 복원 → `/api/admin/v1/content-history/:resource`에서 현재 branch 이력·과거 blob 확인 → 현재 전체 허용 JSON과 교차 검증 → `/api/admin/v1/content/restore`가 `force: false` 새 commit 생성 → 일반 배포 상태 추적. Cloudflare 전체 롤백과 혼합하지 않는다.
- `/api/admin/*` → `worker/index.mjs` → Access JWT·허용 이메일·Origin·CSRF 검증 → `POST /api/admin/v1/content/validate`는 쓰기 없이 같은 branch-tip snapshot과 전체 후보를 교차 검증 → 실제 저장은 요청된 JSON blob을 같은 base tree의 단일 commit으로 저장하고 non-force ref CAS로 갱신. WebP는 별도 허용 경로의 Contents API로 저장

공개 화면의 DB 흐름은 집 내놓기 접수(쓰기만) 하나다. 관리자 중개업무 도구만 D1·R2를 쓰며(단계 P는 공개 실거래 자료만), 단계 2와 사진(`WORK_FILES_ENABLED`)은 켜져 있다. 공공데이터포털은 Worker만 부르고 브라우저는 부르지 않는다. 관리 API의 콘텐츠 쓰기는 `ADMIN_WRITE_ENABLED=true`와 CSRF·GitHub Secret이 모두 있을 때만 활성화되며, 기본 로컬·Preview 설정은 fail closed다. 브라우저 JavaScript는 공개 화면의 모바일 메뉴·매물 페이징·필터·정렬·관심 ID·비교·비저장 문의 문장과 관리자 폼·WebP 변환에 사용한다. 고객 관심 상태는 공개 매물 ID만 같은 브라우저에 저장하며, 상담 입력은 `localStorage`·URL·서버 요청에 넣지 않는다.

## 공개·비공개 데이터 경계

저장소에는 공개가 승인된 정보만 둔다. 다음 정보는 소스, JSON, HTML, URL, 로그, 사이트맵에 넣지 않는다.

- 고객 연락처와 상담 내용
- 네이버 등 공개 광고 화면에 표시되지 않은 정확한 호수와 비공개 동·층 정보
- 소유자·임대인·임차인 정보
- 중개의뢰 내부 근거와 내부 메모
- 비밀번호, 토큰, API 키, 인증서, 운영 `.env`
- 신분증·등록증 원본과 사진 원본 메타데이터

공개 접수 화면이 받은 값은 저장소·JSON·HTML·URL·로그·사이트맵·알림 메일에 넣지 않고 D1에만 둔다. 주소에는 포스터 코드(공개 값)만 싣는다. IP·User-Agent·Turnstile 토큰은 저장하지 않는다.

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
- `/sell/`은 2026-12-02 공개 전환 PR부터 색인(`index,follow`)하고 sitemap·`llms.txt`·`BreadcrumbList`를 두며, 머리 메뉴 '매물' 다음 '집 내놓기'(남색 테두리 알약), 홈 매물 바로 아래 줄 '집 내놓기 접수' 단추(2026-12-02 사용자 "매물 아래에 넣어"), 홈 '조건으로 찾기' 아래 남색 띠로 들어온다. 포스터 주소 `/sell/?p=`는 canonical `/sell/`로 묶고 `robots.txt`로 막지 않는다(막으면 로봇이 canonical을 읽지 못함). 접수 화면에는 구글 태그를 싣지 않는다.
- `llms.txt`는 보조 안내 파일이며 검색·AI 인용을 보장한다고 표현하지 않는다.
- Google Search Console과 네이버 Search Advisor의 소유 확인 파일은 원본 이름과 내용을 유지해 `public/`에 둔다.
- 실제 검색 등록과 색인 요청은 배포·도메인·운영자 공개 검수 후 수행한다.
- 홈을 제외한 공개 HTML은 실제 화면 계층과 같은 절대 URL의 `BreadcrumbList`를 제공한다.
- 성공한 `master` push의 공개 페이지 변경은 운영 배포가 그 커밋을 포함했는지(`source.commit`이 같거나 후속 커밋) 확인한 뒤 네이버 IndexNow에 알린다. 공개키는 비밀정보가 아니며, sitemap·수집 요청을 대체하거나 색인을 보장한다고 표현하지 않는다.

## Cloudflare 배포

- `wrangler.jsonc`는 `dist/` 정적 자산과 `worker/index.mjs`를 한 Worker로 배포한다.
- `assets.run_worker_first`는 `/api/admin`, `/api/admin/*`, 캘린더 구독 `/api/calendar/*`(2026-11-22 단계 3 구독 서버), 공개 접수 `/api/intake/*`에만 적용한다. `/api/calendar/*`·`/api/intake/*`는 Access 애플리케이션 경로에 넣지 않는다(캘린더 앱은 로그인할 수 없고, 집주인은 로그인하지 않음).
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
- `wrangler.jsonc`의 `WORK_DB` D1 binding(`leaderscity-work`)과 `WORK_FILES` R2 binding(`leaderscity-work-files`)은 운영 Worker를 중개업무 도구의 업무 자료 저장소와 파일 저장소에 연결한다. 켜기 값(`WORK_TOOLS_ENABLED`·`WORK_AI_ENABLED`·`WORK_REALPRICE_ENABLED`·`WORK_BLOG_ENABLED`·`WORK_FILES_ENABLED`·`WORK_NOTE_PHOTOS_ENABLED`·`WORK_INTAKE_ENABLED`), 집 내놓기 접수의 Turnstile 비밀 키 `TURNSTILE_SECRET_KEY`, 새 접수 휴대폰 알림의 VAPID 비밀 키 `WORK_PUSH_VAPID_PRIVATE_KEY`(이것이 켜기 값, 바꾸면 모든 휴대폰을 다시 켜야 함, 설계서 23.18절), 공공데이터포털 인증키 `MOLIT_RT_SERVICE_KEY`, 캘린더 구독 토큰 해시 키 `WORK_FEED_TOKEN_PEPPER`(32자 이상, 등록한 뒤 바꾸면 모든 구독 주소가 무효), AI 설정(2026-12-09부터 글 초안·계약서는 `ANTHROPIC_*`, 카드 배경 그림만 `OPENAI_*`)은 Worker Secret으로만 등록한다. `WORK_BLOG_ENABLED`는 AI 설정을 먼저 넣은 뒤 켠다(켜기 값만 있고 설정이 빠지면 업무 세션이 503 `BLOG_CONFIG_MISSING`이라 실거래가 화면도 함께 막힌다). 그래서 Claude로 바꾸는 배포 전에 `ANTHROPIC_*` Secret을 모두 넣는다(2026-12-09 5개 등록함). 계약서 AI 작업용 `WORK_AI_ENABLED`는 2026-11-24 09:43:56에 사용자 승인(대기 입력 09:38:25 "지금 킬거야")을 받아 마지막에 등록했다. 진행 체크리스트 7.7절 '켜기 전 5'(휴대폰 확인)는 켠 뒤 가상 계약서로 하고, 그 전에는 실제 손님 계약서를 올리지 않는다(막는 장치 없음, 사무소 약속).
- `wrangler.jsonc`의 `triggers.crons`는 2개다(2026-11-23부터). `* * * * *`는 단계 4 AI 작업과 글 초안(2026-11-25)의 처리이며(2026-12-09부터 OpenAI 조회 대신 `runClaudeCron()`이 Claude를 부름) 각각 `WORK_AI_ENABLED`·`WORK_BLOG_ENABLED`가 없으면 D1·외부 요청 없이 끝난다(Worker가 한 달에 약 43,200번 더 깨어남. 글 초안이 켜져 있으면 예약마다 D1 문장 1개를 읽음). `*/10 * * * *`는 단계 P 실거래가 받기(2026-11-25부터 대전 5개 구, 한 번 12개·3분까지)이며, 켜기 값이 없으면 D1·외부 요청 없이 끝난다. `*/10` 예약의 한국 시각 03:00 차례만은 켜기 값과 상관없이 글 초안 보관 정리(P3), 7일 지난 휴지통 영구 삭제, 3년 지난 감사 기록 삭제, 30일 지난 AI 작업 기록 삭제, 1년 지난 거래 없는 일정 삭제, 90일 지난 집 내놓기 접수 정리를 위해 D1을 읽고 쓴다(구조 번호가 4보다 낮으면 글 초안은 읽기만, 휴지통·AI 작업 기록은 7 이상일 때, 거래 없는 일정은 9 이상일 때, 집 내놓기 접수는 12 이상일 때, 감사 기록은 구조 번호를 읽을 수 있을 때).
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
- 관리 API 환경은 `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`, `ADMIN_ALLOWED_EMAILS`, `ADMIN_WRITE_ENABLED`, `ADMIN_ALLOWED_ORIGINS`, `ADMIN_CSRF_SECRET`, `GITHUB_CONTENTS_TOKEN`, `GITHUB_REPOSITORY`, `GITHUB_BRANCH`를 사용한다. `ADMIN_ALLOWED_ORIGINS` 미설정 시 운영 원점 `https://leaderscityhappy.com`만 관리자 쓰기를 허용한다. 업무 도구는 여기에 `WORK_TOOLS_ENABLED`·`WORK_AI_ENABLED`·`WORK_REALPRICE_ENABLED`·`WORK_BLOG_ENABLED`·`WORK_FILES_ENABLED`·`WORK_NOTE_PHOTOS_ENABLED`(메모 사진, 2026-11-30 서버)·`MOLIT_RT_SERVICE_KEY`(Secret), 캘린더 구독 `WORK_FEED_TOKEN_PEPPER`(Secret)와 글 초안·계약서 AI 작업용 `ANTHROPIC_API_KEY`·`ANTHROPIC_MODEL`·`ANTHROPIC_MODEL_BLOG`·`ANTHROPIC_MODEL_CONTRACT`·`ANTHROPIC_EFFORT`·`ANTHROPIC_MAX_OUTPUT_TOKENS`·`ANTHROPIC_PRICES_JSON`(2026-12-09부터, ADR-014. 그 전의 `OPENAI_MODEL`·`OPENAI_MODEL_BLOG`·`OPENAI_REASONING_EFFORT`·`OPENAI_MAX_OUTPUT_TOKENS`·`OPENAI_MODEL_CONTRACT_A`·`OPENAI_IMAGE_DETAIL`은 읽지 않음)과 글 초안 카드 배경 그림용 `OPENAI_API_KEY`·`OPENAI_PRICES_JSON`·`OPENAI_MODEL_IMAGE`(선택, 없으면 코드 상수)과 집 내놓기 접수용 `WORK_INTAKE_ENABLED`·`TURNSTILE_SECRET_KEY`·`WORK_PUSH_VAPID_PRIVATE_KEY`를 더 쓴다(모두 Worker Secret으로 등록). 집 내놓기 접수는 `wrangler.jsonc` 바인딩 `INTAKE_RATE`(속도 제한)를 쓰고, 새 접수 알림 메일 바인딩 `INTAKE_MAIL`(`send_email`)은 Email Routing 외부 설정 뒤 켜는 PR 때 더한다.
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
