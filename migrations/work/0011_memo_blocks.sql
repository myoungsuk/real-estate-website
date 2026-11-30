-- 업무 도구 D1 구조 11번: 메모 블록·폴더·즐겨찾기·태그·메모 사진(중개날개 대조표 11위, 2026-11-30 사용자 승인 "11·13 추천대로",
-- 설계서 6.18절). 0010(할 일 손님 칸) 다음 번호다. 원격 적용 순서도 0010 다음이다.
-- 0001 ~ 0010은 원격에 적용됐거나 적용 차례가 앞이므로 고치지 않는다. 원격 적용은 PR 병합 전에 대장이 한다: 켜진 도구 확인 → `wrangler d1 export` 백업
-- → 휴지통 묶음 수 확인 → 사용자 승인 → 원격 적용 → schema_version 11 확인 → 병합.
-- 원격에 적용한 뒤에는 이 파일을 고칠 수 없다. 구조를 바꾸려면 새 번호 파일을 더한다.
--
-- - note_folders: 메모 창고 폴더(30개까지, 이름 1 ~ 20자, 같은 이름 막음). 휴지통에 넣지 않는다(지우면 안의 메모는 '미분류'로).
--   폴더 이름에 손님 이름이 들어갈 수 있어 감사·로그·주소에는 폴더 ID만 남긴다.
-- - notes: 새 칸은 모두 옛 행이 그대로 통과하는 기본값을 둔다(ADD COLUMN의 CHECK는 옛 행에도 검사됨).
--   blocks_json이 있으면 body는 서버가 블록에서 만든 읽기 글이다(다른 화면은 body만 읽고, 한 칸 찾기는 제목과 body를 봄). 블록 검사·글자 수는 서버 코드가 한다.
--   folder_id의 외래 키는 ON DELETE SET NULL이지만 폴더 지우기는 메모를 먼저 '미분류'로 옮긴 뒤 지운다(외래 키 동작에 기대지 않음).
-- - files.note_id: 메모 사진의 주인(외래 키 없음). 되살리기 순서(파일 → 메모)와 물리지 않게 코드가 메모와 함께 휴지통으로 옮기고 지운다.
--   메모 사진 행은 customer_id·deal_id가 NULL이다(손님 카드 사진 칸에 보이지 않음).
-- - trash_rows는 다시 만들지 않는다(notes·files는 이미 CHECK 목록에 있음). 옛 묶음의 notes 행에 새 NOT NULL 칸의 기본값을 채운다
--   (되살리기가 json_extract로 읽을 때 NULL이 되어 넣기가 실패하지 않게). files 행의 note_id는 없으면 NULL이라 채우지 않는다.
-- 되돌리기: 이 파일을 적용하기 전에 받은 `wrangler d1 export` 백업으로 되돌리거나, 같은 날 안이면 D1 Time Travel로 적용 직전 시각을 고른다(설계서 8.4절).
-- 적용한 뒤 코드만 옛 판으로 되돌리면 옛 코드가 구조 번호 11을 보고 업무 API를 모두 503(WORK_SCHEMA_AHEAD)으로 막는다.

CREATE TABLE note_folders (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 20),   -- 손님 이름이 들어갈 수 있음. 감사·로그·주소에 넣지 않는다
  sort_order  INTEGER NOT NULL DEFAULT 0,
  version     INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE UNIQUE INDEX ux_note_folders_name ON note_folders(name);

ALTER TABLE notes ADD COLUMN title       TEXT NOT NULL DEFAULT '' CHECK (length(title) <= 80);
ALTER TABLE notes ADD COLUMN blocks_json TEXT CHECK (blocks_json IS NULL OR (json_valid(blocks_json) AND json_type(blocks_json) = 'array' AND length(blocks_json) <= 100000));
ALTER TABLE notes ADD COLUMN folder_id   TEXT REFERENCES note_folders(id) ON DELETE SET NULL;   -- NULL = 미분류
ALTER TABLE notes ADD COLUMN starred     INTEGER NOT NULL DEFAULT 0 CHECK (starred IN (0,1));
ALTER TABLE notes ADD COLUMN tags        TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tags) AND json_type(tags) = 'array');  -- 개수·글자 수는 코드가 검사(5개, 1 ~ 12자)

ALTER TABLE files ADD COLUMN note_id TEXT;

CREATE INDEX idx_files_note ON files(note_id) WHERE note_id IS NOT NULL;
CREATE INDEX idx_notes_inbox_updated ON notes(updated_at DESC, id DESC) WHERE customer_id IS NULL AND deal_id IS NULL;
CREATE INDEX idx_notes_inbox_folder ON notes(folder_id, updated_at DESC) WHERE customer_id IS NULL AND deal_id IS NULL;

-- 휴지통: 칸이 늘어난 notes의 옛 묶음 행에 새 칸 기본값을 채운다(tags는 글자 '[]'로, 새로 지운 행과 같은 꼴).
UPDATE trash_rows SET row_json = json_set(row_json, '$.title', '', '$.starred', 0, '$.tags', '[]')
  WHERE table_name = 'notes' AND op = 'row' AND json_type(row_json, '$.title') IS NULL;

-- 휴지통 묶음은 지울 때의 구조 번호와 지금 번호가 같을 때만 되살린다(worker/work-trash.mjs). 위에서 옛 행을 채웠으므로
-- 10번 때 지운 묶음도 그대로 되살릴 수 있게 번호를 11로 옮긴다(0008 ~ 0010과 같은 방식, 7일 안 되살리기 약속을 지킴).
UPDATE trash_batches SET schema_version = 11 WHERE schema_version = 10;

-- 코드가 기대하는 구조 번호.
UPDATE settings SET value_json = '11', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE key = 'schema_version';
