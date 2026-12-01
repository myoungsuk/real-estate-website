-- 업무 도구 D1 구조 12번: 집 내놓기 접수함(설계서 23장, 2026-12-01 사용자 결정 13:42:12 ~ 14:43:41).
-- 0011(메모 블록) 다음 번호다. 0009 ~ 0011은 원격 d1_migrations에 기록이 없으므로 `wrangler d1 migrations apply`를 쓰지 않고
-- `wrangler d1 execute leaderscity-work --remote --file=migrations/work/0012_intake.sql`로 적용한다.
-- 원격 적용은 PR 병합 전에 대장이 한다: 켜진 도구 확인 → `wrangler d1 export` 백업 → 휴지통 묶음 수 확인 → 사용자 승인 → 원격 적용
-- → schema_version 12 확인 → 병합. 원격에 적용한 뒤에는 이 파일을 고칠 수 없다. 구조를 바꾸려면 새 번호 파일을 더한다.
--
-- - intake_posters: 포스터(30개까지, 코드가 막음). 공개 주소 코드 10자. complex_slug가 있으면 단지(엘리베이터) 포스터.
--   포스터는 휴지통에 넣지 않는다. 지우면 그 포스터의 접수는 poster_id가 NULL이 된다(source는 'poster' 그대로 → '지운 포스터').
-- - intakes: 집주인이 공개 접수 화면에서 보낸 접수. 전화만 필수(옮기기 전). 호수는 D1에만 두고 목록·감사·로그·메일·거래 제목에 넣지 않는다.
--   휴지통은 공용 표(trash_batches·trash_rows)에 옮기지 않고 이 행에 deleted_at·purge_after를 찍는다(설계서 23.4절 안 B).
--   그래서 접수를 읽는 모든 SQL에 deleted_at 조건이 있어야 한다(worker/work-intake.mjs 한 곳).
-- - intake_spam_months: '장난 접수' 단추를 누른 수(달마다). 개인정보 없음.
-- - 공용 휴지통 표는 다시 만들지 않는다(표 모양 그대로). 옛 묶음의 구조 번호만 12로 옮긴다.
-- 되돌리기: 이 파일을 적용하기 전에 받은 `wrangler d1 export` 백업으로 되돌리거나, 같은 날 안이면 D1 Time Travel로 적용 직전 시각을 고른다(설계서 8.4절).
-- 적용한 뒤 코드만 옛 판으로 되돌리면 옛 코드가 구조 번호 12를 보고 업무 API를 모두 503(WORK_SCHEMA_AHEAD)으로 막는다.

CREATE TABLE intake_posters (
  id               TEXT PRIMARY KEY,
  label            TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 30),   -- 관리자만 봄. 공개 응답에 싣지 않음
  code             TEXT NOT NULL UNIQUE CHECK (length(code) = 10),         -- 공개 주소 코드. 다시 만들기 때 바뀜
  active           INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  complex_slug     TEXT CHECK (complex_slug IS NULL OR length(complex_slug) BETWEEN 1 AND 60),
  tear_strips      INTEGER NOT NULL DEFAULT 1 CHECK (tear_strips IN (0,1)),
  mgmt_stamp       INTEGER NOT NULL DEFAULT 0 CHECK (mgmt_stamp IN (0,1)),
  received_count   INTEGER NOT NULL DEFAULT 0 CHECK (received_count >= 0), -- 접수를 지워도 줄지 않음
  last_received_at TEXT,
  code_changed_at  TEXT,
  version          INTEGER NOT NULL DEFAULT 1,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);

CREATE TABLE intakes (
  id             TEXT PRIMARY KEY,
  poster_id      TEXT REFERENCES intake_posters(id) ON DELETE SET NULL,
  source         TEXT NOT NULL DEFAULT 'poster' CHECK (source IN ('poster','site')),
  status         TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','held','moved')),
  phone_digits   TEXT CHECK (phone_digits IS NULL OR (phone_digits GLOB '0[0-9]*' AND NOT phone_digits GLOB '*[^0-9]*' AND length(phone_digits) BETWEEN 9 AND 11)),
  owner_name     TEXT NOT NULL DEFAULT '' CHECK (length(owner_name) <= 20),
  deal_kind      TEXT NOT NULL DEFAULT '' CHECK (deal_kind IN ('','sale','jeonse','monthly_rent')),
  complex_slug   TEXT CHECK (complex_slug IS NULL OR length(complex_slug) BETWEEN 1 AND 60),
  place          TEXT NOT NULL DEFAULT '' CHECK (length(place) <= 80),
  dong           TEXT NOT NULL DEFAULT '' CHECK (length(dong) <= 10),
  ho             TEXT NOT NULL DEFAULT '' CHECK (length(ho) <= 10),
  tenure         TEXT NOT NULL DEFAULT '' CHECK (tenure IN ('','sale_unit','public_rent','unsure')),
  area_class     INTEGER CHECK (area_class IS NULL OR area_class BETWEEN 10 AND 400),
  price_man      INTEGER CHECK (price_man IS NULL OR price_man BETWEEN 1 AND 10000000),
  rent_man       INTEGER CHECK (rent_man IS NULL OR rent_man BETWEEN 1 AND 100000),
  move_when      TEXT NOT NULL DEFAULT '' CHECK (move_when IN ('','now','within_3m','within_6m','later','negotiable')),
  call_time      TEXT NOT NULL DEFAULT '' CHECK (call_time IN ('','anytime','morning','afternoon','evening','weekend')),
  message        TEXT NOT NULL DEFAULT '' CHECK (length(message) <= 500),
  notice_ack_at  TEXT,                                                       -- 개인정보 처리 안내 확인 시각(서버 시각, 사용자 결정 14:43:41 '안내 확인')
  customer_id    TEXT,                                                       -- 옮긴 손님(외래 키 없음)
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  version        INTEGER NOT NULL DEFAULT 1,
  deleted_at     TEXT,
  purge_after    TEXT,
  deleted_reason TEXT CHECK (deleted_reason IS NULL OR deleted_reason IN ('user','expired','spam')),
  CHECK (status = 'moved' OR phone_digits IS NOT NULL),
  CHECK ((deleted_at IS NULL) = (purge_after IS NULL)),
  CHECK ((deleted_at IS NULL) = (deleted_reason IS NULL)),
  CHECK (source = 'poster' OR poster_id IS NULL)
);
CREATE INDEX idx_intakes_created ON intakes(created_at);
CREATE INDEX idx_intakes_status ON intakes(status, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_intakes_purge ON intakes(purge_after) WHERE deleted_at IS NOT NULL;
CREATE INDEX idx_intakes_poster ON intakes(poster_id) WHERE poster_id IS NOT NULL;   -- 포스터 지우기의 ON DELETE SET NULL이 표 전체를 읽지 않게

CREATE TABLE intake_spam_months (
  month  TEXT PRIMARY KEY CHECK (month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'),   -- 한국 시각 'YYYY-MM'
  count  INTEGER NOT NULL DEFAULT 0 CHECK (count >= 0)
);

-- 알림 메일 상한 상태({ at, day, count }, 처음 null)와 홈페이지 접수 손잡이(처음 켬).
INSERT INTO settings (key, value_json, updated_at) VALUES ('intake_mail_last_at', 'null', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
INSERT INTO settings (key, value_json, updated_at) VALUES ('intake_site_enabled', 'true', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

-- 휴지통 묶음은 지울 때의 구조 번호와 지금 번호가 같을 때만 되살린다(worker/work-trash.mjs). 공용 휴지통 표의 칸은 바뀌지 않았으므로
-- 11번 때 지운 묶음도 그대로 되살릴 수 있게 번호를 12로 옮긴다(0008 ~ 0011과 같은 방식, 7일 안 되살리기 약속을 지킴).
UPDATE trash_batches SET schema_version = 12 WHERE schema_version = 11;

-- 코드가 기대하는 구조 번호.
UPDATE settings SET value_json = '12', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE key = 'schema_version';
