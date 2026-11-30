-- 업무 도구 D1 구조 10번: 할 일에 손님 연결 칸을 더한다(중개날개 대조표 6위 '집 보고 간 손님 다시 연락 알림', 설계서 6.13절,
-- 2026-11-30 사용자 결정 11:28:46 "할 일에 손님 칸 더함"·11:32:24 "함께 휴지통으로").
-- 0001 ~ 0009는 원격에 적용됐으므로 고치지 않는다. 원격 적용은 PR 병합 전에 대장이 한다: 켜진 도구 확인 → `wrangler d1 export` 백업 → 사용자 승인 → 원격 적용 → schema_version 10 확인 → 병합.
-- 원격에 적용한 뒤에는 이 파일을 고칠 수 없다. 구조를 바꾸려면 새 번호 파일을 더한다.
--
-- - tasks.customer_id: 할 일을 붙인 손님(NULL 가능). ON DELETE 동작은 두지 않는다(0006 deal_id와 같음). 손님 삭제 batch가 그 손님의 할 일을
--   휴지통으로 옮긴 뒤 직접 지운다(worker/work-customers.mjs). 거래만 지울 때는 손님에도 걸린 할 일도 거래 할 일과 함께 휴지통으로 간다(사용자 결정).
--   손님·거래를 함께 붙여도 그 손님이 그 거래 참여자인지는 묻지 않는다(메모와 다름, 서버 코드가 정함).
-- - trash_rows는 다시 만들지 않는다(table_name 'tasks'·op 'row'를 그대로 씀). 옛 묶음의 tasks row_json에는 customer_id가 없어 되살리면 NULL이다.
-- 되돌리기: 이 파일을 적용하기 전에 받은 `wrangler d1 export` 백업으로 되돌리거나, 같은 날 안이면 D1 Time Travel로 적용 직전 시각을 고른다(설계서 8.4절).
-- 적용한 뒤 코드만 옛 판으로 되돌리면 옛 코드가 구조 번호 10을 보고 업무 API를 모두 503(WORK_SCHEMA_AHEAD)으로 막는다.

ALTER TABLE tasks ADD COLUMN customer_id TEXT REFERENCES customers(id);
CREATE INDEX idx_tasks_customer ON tasks(customer_id) WHERE customer_id IS NOT NULL;

-- 휴지통 묶음은 지울 때의 구조 번호와 지금 번호가 같을 때만 되살린다(worker/work-trash.mjs). 이 파일은 칸을 더하기만 하므로
-- 9번 때 지운 묶음도 그대로 되살릴 수 있게 번호를 10으로 옮긴다(0008·0009와 같은 방식, 7일 안 되살리기 약속을 지킴).
UPDATE trash_batches SET schema_version = 10 WHERE schema_version = 9;

-- 코드가 기대하는 구조 번호.
UPDATE settings SET value_json = '10', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE key = 'schema_version';
