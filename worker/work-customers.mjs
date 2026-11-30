// 업무 도구 단계 2 PR-A: 손님·메모·검색 API(설계서 8.5 ~ 8.8·10.2·11.2절). 모든 SQL은 준비된 문장(고정 문자열 + bind)만 쓴다.
// 손님 사진(F-a): 손님 삭제 때 그 손님 파일 행을 휴지통으로 옮기고 지운다(R2 객체는 휴지통 동안 그대로, 영구 삭제 때 지움).
// WORK_FILES 바인딩이 없으면 파일 행이 있는 손님 삭제는 409 FILES_REQUIRE_STORAGE로 막는다(R2를 지울 수 없어 7일 만료가 멈추지 않게).
// 켜기 값(WORK_FILES_ENABLED)은 보지 않는다. 지우는 일은 바인딩만 본다(7일 만료·영구 삭제와 같음, 손님 삭제 요청을 막지 않게, 대장 2026-11-22).
// 메모 블록·폴더·즐겨찾기·태그·메모 사진(0011, 대조표 11위, 설계서 6.18절): 메모 사진(files.note_id)은 메모를 따라간다. 메모를 지우는 batch
// (메모·손님·거래 삭제)는 그 메모의 사진 행을 같은 휴지통 묶음으로 옮긴 뒤 지운다(R2는 영구 삭제·7일 만료 때 지움, 주인 없는 사진 0).
import { WorkApiError, hasR2 } from "./work-security.mjs";
import { auditIfUpdatedStatement, auditStatement, changesOf, loadThenAudit, runBatch, writeBatchWithAudit } from "./work-audit.mjs";
import { namedStatements, trashBatchFor, trashLinksSql, trashRowsSql } from "./work-trash.mjs";
import { INITIALS_SCAN_LIMIT, initialsQuery, matchesInitials } from "../src/lib/work/hangul-initials.mjs";
import {
  CUSTOMER_STATUSES,
  addOneYear,
  decodeCursor,
  encodeCursor,
  invalid,
  isUuid,
  koreaDate,
  parseConfirmation,
  parseCustomerCreate,
  parseCustomerPatch,
  parseLimit,
  NOTE_FOLDERS_MAX,
  parseNoteCreate,
  parseNoteFlags,
  parseNoteFolderCreate,
  parseNoteFolderPatch,
  parseNoteListFilters,
  parseNotePatch,
  parseSearchQuery,
} from "./work-input.mjs";

// 초성 찾기(2026-11-30) 읽기 상한(hangul-initials.mjs, 화면 안내 글과 같은 값).
export { INITIALS_SCAN_LIMIT };
const DETAIL_NOTE_LIMIT = 50;
const DETAIL_TASK_LIMIT = 20;

// 손님 X의 단독 거래(그 순간 기준): X가 참여자이고 다른 손님 참여자가 없는 거래. 값 없이 ? 두 개(X, X)만 받는 고정 SQL 조각이다.
// 손님 삭제 batch의 문장마다 이 조건을 batch 안에서 다시 계산한다(미리 읽은 뒤 다른 관리자가 참여자를 더해도 그 거래는 남는다, PR-B 메모 1).
const EXCLUSIVE_DEALS_OF = "SELECT p.deal_id FROM deal_parties p WHERE p.customer_id = ?"
  + " AND NOT EXISTS (SELECT 1 FROM deal_parties q WHERE q.deal_id = p.deal_id AND q.customer_id <> ?)";
// 메모의 손님·거래 연결: 둘 다 있으면 그 손님이 그 거래 참여자여야 한다(PR-B 메모 2). ? 여섯 개(손님, 손님, 거래, 거래, 손님·거래 쌍).
const NOTE_LINK_OK = "(? IS NULL OR EXISTS (SELECT 1 FROM customers WHERE id = ?))"
  + " AND (? IS NULL OR EXISTS (SELECT 1 FROM deals WHERE id = ?))"
  + " AND (? IS NULL OR ? IS NULL OR EXISTS (SELECT 1 FROM deal_parties WHERE deal_id = ? AND customer_id = ?))";
// 메모 칸(0011 새 칸 포함). blocks_json은 메모 한 장 보기(GET notes/:id)만 읽고, 목록·손님 카드·찾기에는 있는지(has_blocks)만 싣는다.
const NOTE_COLUMNS = "id, customer_id, deal_id, body, source, file_id, version, created_at, updated_at, title, folder_id, starred, tags, blocks_json IS NOT NULL AS has_blocks";
// 메모 창고 목록 칸: 사진 수와 목록 미리보기 사진(블록에서 처음 나오는 사진, 없으면 먼저 올린 사진. 지운 사진은 건너뜀).
const NOTE_LIST_COLUMNS = NOTE_COLUMNS + ", (SELECT count(*) FROM files f WHERE f.note_id = notes.id) AS photo_count,"
  + " coalesce((SELECT json_extract(b.value, '$.fileIds[0]') FROM json_each(coalesce(notes.blocks_json, '[]')) b WHERE json_extract(b.value, '$.type') = 'photo'"
  + " AND EXISTS (SELECT 1 FROM files f WHERE f.id = json_extract(b.value, '$.fileIds[0]') AND f.note_id = notes.id) ORDER BY b.key LIMIT 1),"
  + " (SELECT f.id FROM files f WHERE f.note_id = notes.id ORDER BY f.created_at, f.id LIMIT 1)) AS cover_file_id";
// 메모의 폴더: 비었거나 그 폴더가 있어야 한다. ? 두 개(폴더, 폴더).
const FOLDER_OK = "(? IS NULL OR EXISTS (SELECT 1 FROM note_folders WHERE id = ?))";
// 블록의 사진: 모두 이 메모의 사진(files.note_id = 메모)이어야 한다. ? 두 개(사진 id JSON 배열, 메모 id).
const PHOTOS_OK = "NOT EXISTS (SELECT 1 FROM json_each(?) j WHERE NOT EXISTS (SELECT 1 FROM files f WHERE f.id = j.value AND f.note_id = ?))";
// 메모 창고 목록 거르기(? 아홉 개: inbox, q, q, folder, folder, folder, starred, tag, tag). 정렬별 커서는 뒤에 붙인다.
const NOTE_LIST_WHERE = " FROM notes WHERE (? = 0 OR (customer_id IS NULL AND deal_id IS NULL))"
  + " AND (? IS NULL OR instr(lower(title || ' ' || body), ?) > 0)"
  + " AND (? IS NULL OR (? = 'none' AND folder_id IS NULL) OR folder_id = ?)"
  + " AND (? = 0 OR starred = 1)"
  + " AND (? IS NULL OR EXISTS (SELECT 1 FROM json_each(notes.tags) t WHERE t.value = ?))";
// 장부 줄의 거래 연결 끊기(DEC-WT-38): 거래의 계약일·잔금일을 snap_*로, label이 비었으면 거래 제목을 옮기고 deal_id를 비운다.
// SET의 식은 모두 바꾸기 전 행 값으로 계산되므로 하위 질의의 ledger_entries.deal_id는 끊기 전 거래를 가리킨다. entry_on은 그대로 NULL이다.
// 거래가 지워지기 전에 돌아야 한다(거래 삭제는 dealDelete 앞, 손님 삭제는 exclusiveDealsDelete 앞). 뒤에 붙는 WHERE만 호출하는 쪽이 정한다.
// ? 하나(updated_at). 거래 삭제(work-deals.mjs)도 이 문장을 쓴다.
export const LEDGER_DETACH_SET =
  "UPDATE ledger_entries SET snap_contract_on = (SELECT d.contract_on FROM deals d WHERE d.id = ledger_entries.deal_id),"
  + " snap_balance_on = (SELECT d.balance_on FROM deals d WHERE d.id = ledger_entries.deal_id),"
  + " label = CASE WHEN label = '' THEN coalesce((SELECT substr(d.title, 1, 120) FROM deals d WHERE d.id = ledger_entries.deal_id), '') ELSE label END,"
  + " deal_id = NULL, version = version + 1, updated_at = ?";
// 손님 삭제 batch의 WHERE(휴지통, 0007): 지우기·끊기 문장과 그 바로 앞 복사 문장(trash_rows)이 같은 글을 쓰게 한 곳에 둔다(? 순서도 같음).
const IN_EXCLUSIVE_DEALS = "deal_id IN (" + EXCLUSIVE_DEALS_OF + ")";
const W = Object.freeze({
  sharedDealNotes: "customer_id = ? AND deal_id IS NOT NULL AND EXISTS (SELECT 1 FROM deal_parties q WHERE q.deal_id = notes.deal_id AND q.customer_id <> ?)",
  exclusiveDealOtherNotes: "customer_id IS NOT NULL AND customer_id <> ? AND " + IN_EXCLUSIVE_DEALS,
  exclusiveDealOnlyNotes: "customer_id IS NULL AND " + IN_EXCLUSIVE_DEALS,
  notesByCustomer: "customer_id = ?",
  inExclusiveDeals: IN_EXCLUSIVE_DEALS,
  // 할 일: 이 손님에 붙인 할 일(0010)과 단독 거래의 할 일. 두 조건을 한 WHERE로 묶어 같은 행을 두 번 옮겨 적지 않는다(trash_rows 기본 키). ? 셋(손님 ×3).
  customerOrExclusiveDealTasks: "(customer_id = ? OR " + IN_EXCLUSIVE_DEALS + ")",
  exclusiveDeals: "id IN (" + EXCLUSIVE_DEALS_OF + ")",
  customerParties: "customer_id = ?",
  customer: "id = ?",
  filesByCustomer: "customer_id = ?",
  // 메모 사진(0011): 짝인 메모 지우기 문장과 같은 메모를 고른다. 메모 지우기 바로 앞에 두어 그 순간의 메모로 고른다.
  exclusiveDealOnlyNotePhotos: "note_id IN (SELECT id FROM notes WHERE customer_id IS NULL AND " + IN_EXCLUSIVE_DEALS + ")",
  customerNotePhotos: "note_id IN (SELECT id FROM notes WHERE customer_id = ?)",
});

const SQL = Object.freeze({
  customerList:
    "SELECT id, display_name, phone_digits, needs, status, last_contact_on, retention_until, version, created_at, updated_at FROM customers"
    + " WHERE (? IS NULL OR status = ?)"
    + " AND (? IS NULL OR instr(lower(display_name), ?) > 0 OR instr(lower(needs), ?) > 0 OR (? <> '' AND instr(coalesce(phone_digits, ''), ?) > 0))"
    + " AND (? IS NULL OR updated_at < ? OR (updated_at = ? AND id < ?))"
    + " ORDER BY updated_at DESC, id DESC LIMIT ?",
  // 초성 찾기용: 상태만 거르고 최근 고친 순으로 읽는다(이름 비교는 Worker의 matchesInitials).
  customerScan:
    "SELECT id, display_name, phone_digits, needs, status, last_contact_on, retention_until, version, created_at, updated_at FROM customers"
    + " WHERE (? IS NULL OR status = ?) ORDER BY updated_at DESC, id DESC LIMIT ?",
  customerById:
    "SELECT id, display_name, phone_digits, needs, status, last_contact_on, retention_until, version, created_at, updated_at FROM customers WHERE id = ?",
  customerInsert:
    "INSERT INTO customers (id, display_name, phone_digits, needs, status, last_contact_on, retention_until, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)",
  customerUpdate:
    "UPDATE customers SET display_name = coalesce(?, display_name), phone_digits = CASE WHEN ? = 1 THEN ? ELSE phone_digits END,"
    + " needs = coalesce(?, needs), status = coalesce(?, status), version = version + 1, updated_at = ? WHERE id = ? AND version = ?",
  // 고치기 batch 첫 문장(guard): version이 그대로가 아니면 json('guard')(잘못된 JSON)로 batch 전체를 되돌린다(8.5절).
  // 통과하면 같은 트랜잭션이라 UPDATE가 반드시 들어가므로 감사 기록에 "새 version + 같은 시각" 조건을 걸지 않는다
  // (같은 밀리초에 다른 관리자가 같은 version을 만들면 실패한 수정의 감사 행이 남던 겹침을 막음).
  customerVersionGuard: "SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM customers WHERE id = ? AND version = ?) THEN json('guard') ELSE 1 END AS ok",
  customerDelete: "DELETE FROM customers WHERE " + W.customer,
  customerDeals:
    "SELECT d.id, d.title, d.deal_type, d.status, d.version, d.updated_at, p.role FROM deal_parties p JOIN deals d ON d.id = p.deal_id WHERE p.customer_id = ? ORDER BY d.updated_at DESC, d.id DESC",
  // 손님 카드에 거래별 일정을 함께 싣는다(사용자 선택 2026-11-21 02:26:01 "손님 상세에 일정 함께 담기"). 그 손님이 참여한 거래의 일정을 한 번에 읽는다.
  // 같은 거래에 역할이 둘이어도 IN이라 일정이 두 번 나오지 않는다. 열·순서는 거래 상세(work-deals.mjs dealEvents)와 같다.
  customerDealEvents:
    "SELECT id, deal_id, kind, due_on, title, alarm_offsets, source, done_at, version, created_at, updated_at FROM deal_events"
    + " WHERE deal_id IN (SELECT deal_id FROM deal_parties WHERE customer_id = ?) ORDER BY due_on, id",
  // 손님 카드 '다시 연락할 날' 칸(0010): 이 손님에 붙인 열린 할 일. 순서는 할 일 화면 열린 목록과 같다(날짜 빠른 순, 날짜 없는 줄은 맨 뒤).
  customerTasks:
    "SELECT id, title, due_on, repeat_rule, deal_id, version FROM tasks WHERE customer_id = ? AND done_at IS NULL"
    + " ORDER BY (due_on IS NULL), coalesce(due_on, ''), created_at, id LIMIT ?",
  customerNotes:
    "SELECT " + NOTE_COLUMNS + " FROM notes WHERE customer_id = ? ORDER BY created_at DESC, id DESC LIMIT ?",
  customerFiles:
    "SELECT id, kind, mime_type, byte_size, caption, deal_id, created_at FROM files WHERE customer_id = ? ORDER BY created_at DESC, id DESC",
  // 손님 카드의 거래마다 싣는 파일(계약서 사본, 단계 4 K-a). 같이 하는 거래의 사본은 참여자 모두의 카드에 보인다(사본은 거래의 것).
  customerDealFiles:
    "SELECT id, kind, mime_type, byte_size, caption, deal_id, created_at FROM files"
    + " WHERE deal_id IN (SELECT deal_id FROM deal_parties WHERE customer_id = ?) ORDER BY created_at DESC, id DESC",
  // 손님 삭제 미리 확인(친절한 오류용): R2 바인딩이 없을 때(? 첫째가 0)만 세는 손님 파일 수 + 그 손님 단독 거래의 파일 수(? 첫째가 1이면 0).
  // 실제 막기는 아래 batch 첫 문장(guard)이 한다. 바인딩이 있으면 손님 사진과 단독 거래의 파일(계약서 사본, 단계 4 K-a)을 함께 휴지통으로 옮긴다.
  // 메모 사진(0011)은 그 손님 메모·단독 거래 메모의 사진을 센다(같이 하는 거래에 남길 메모의 사진도 세어 바인딩이 없을 때만 조금 넓게 막음).
  customerFileCount: "SELECT count(*) AS n FROM files WHERE ? = 0 AND (customer_id = ? OR deal_id IN (" + EXCLUSIVE_DEALS_OF + ")"
    + " OR note_id IN (SELECT id FROM notes WHERE customer_id = ? OR deal_id IN (" + EXCLUSIVE_DEALS_OF + ")))",
  // 손님 삭제 batch 첫 문장: 손님이 없거나 이름이 바뀌었거나 막을 파일 행이 있으면 json('guard')(잘못된 JSON)로 일부러 오류를 내
  // batch 전체를 되돌린다. batch는 한 트랜잭션이라 이 판정과 뒤 문장 사이에 다른 쓰기가 끼지 않는다.
  customerDeleteGuard:
    "SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM customers WHERE id = ? AND display_name = ?)"
    + " OR EXISTS (SELECT 1 FROM files WHERE ? = 0 AND (customer_id = ? OR deal_id IN (" + EXCLUSIVE_DEALS_OF + ")"
    + " OR note_id IN (SELECT id FROM notes WHERE customer_id = ? OR deal_id IN (" + EXCLUSIVE_DEALS_OF + "))))"
    + " THEN json('guard') ELSE 1 END AS ok",
  // 감사 기록은 지우기 전에 남기며, 남길 메모 수(notes_kept)를 batch 안에서 센다.
  customerDeleteAudit:
    "INSERT INTO audit_events (at, actor_email, action, target_type, target_id, request_id, outcome, reason)"
    + " SELECT ?, ?, 'customer.delete', 'customer', ?, ?, 'ok', CASE WHEN kept > 0 THEN 'notes_kept=' || kept END FROM (SELECT"
    + " (SELECT count(*) FROM notes WHERE customer_id = ? AND deal_id IS NOT NULL"
    + " AND EXISTS (SELECT 1 FROM deal_parties q WHERE q.deal_id = notes.deal_id AND q.customer_id <> ?))"
    + " + (SELECT count(*) FROM notes WHERE customer_id IS NOT NULL AND customer_id <> ? AND deal_id IN (" + EXCLUSIVE_DEALS_OF + "))"
    + " AS kept)",
  // 손님 메모 중 다른 손님과 함께인 거래에도 걸린 메모는 지우지 않고 손님 연결만 끊는다(그 거래의 기록이므로, 8.7절).
  sharedDealNotesDetach: "UPDATE notes SET customer_id = NULL WHERE " + W.sharedDealNotes,
  // 지우는 단독 거래에 걸린 다른 손님(Y)의 메모는 거래 연결만 끊어 Y의 메모로 남기고, 손님 연결 없는 거래 메모는 함께 지운다(8.7절).
  exclusiveDealOtherNotesDetach: "UPDATE notes SET deal_id = NULL WHERE " + W.exclusiveDealOtherNotes,
  exclusiveDealOnlyNotesDelete: "DELETE FROM notes WHERE " + W.exclusiveDealOnlyNotes,
  notesDeleteByCustomer: "DELETE FROM notes WHERE " + W.notesByCustomer,
  exclusiveDealEventsDelete: "DELETE FROM deal_events WHERE " + W.inExclusiveDeals,
  // 지우는 단독 거래의 장부 줄은 지우지 않고 거래 연결만 끊는다(DEC-WT-38). 거래 날짜를 옮겨야 하므로 exclusiveDealsDelete 앞에 둔다.
  // 다른 손님과 함께인 거래는 지우지 않으므로 그 장부 줄은 그대로다.
  exclusiveDealLedgerDetach: LEDGER_DETACH_SET + " WHERE " + W.inExclusiveDeals,
  // 지우는 단독 거래의 할 일은 함께 지운다(U-4, 거래 삭제와 같음). ON DELETE CASCADE가 없으므로 exclusiveDealsDelete 앞에 둔다.
  // 이 손님에 붙인 할 일(0010)도 함께 지운다(처리방침 7항). tasks.customer_id도 ON DELETE 동작이 없어 customerDelete 앞이어야 한다.
  // 다른 손님과 함께인 거래는 지우지 않으므로 그 거래의 할 일은 이 손님에 붙지 않았으면 그대로다.
  exclusiveDealTasksDelete: "DELETE FROM tasks WHERE " + W.customerOrExclusiveDealTasks,
  exclusiveDealsDelete: "DELETE FROM deals WHERE " + W.exclusiveDeals,
  customerPartiesDelete: "DELETE FROM deal_parties WHERE " + W.customerParties,
  // 손님 사진: 0001 files.customer_id가 ON DELETE SET NULL이라 이 문장을 빠뜨리거나 손님 행 삭제 뒤에 두면 오류 없이 주인 없는 사진이 남는다(1절 2번, T2-137d).
  // 그래서 손님 행 삭제보다 앞(단독 거래 삭제보다도 앞)에 둔다.
  filesDeleteByCustomer: "DELETE FROM files WHERE " + W.filesByCustomer,
  // 지우는 단독 거래의 파일(계약서 사본): files.deal_id도 ON DELETE SET NULL이라 exclusiveDealsDelete 앞에서 직접 지운다(거래 삭제의 dealFilesDelete와 같음).
  exclusiveDealFilesDelete: "DELETE FROM files WHERE " + W.inExclusiveDeals,
  // 휴지통 복사 문장(0007). 각 지우기·끊기 문장 바로 앞에 같은 WHERE로 둔다. 첫 ?는 묶음 id, 그 뒤는 짝 문장의 WHERE 값과 같다.
  trashSharedDealNotes: trashLinksSql("note_customer", W.sharedDealNotes),
  trashExclusiveDealOtherNotes: trashLinksSql("note_deal", W.exclusiveDealOtherNotes),
  trashExclusiveDealOnlyNotes: trashRowsSql("notes", W.exclusiveDealOnlyNotes),
  trashNotesByCustomer: trashRowsSql("notes", W.notesByCustomer),
  trashExclusiveDealEvents: trashRowsSql("deal_events", W.inExclusiveDeals),
  trashExclusiveDealLedger: trashLinksSql("ledger_deal", W.inExclusiveDeals),
  trashExclusiveDealTasks: trashRowsSql("tasks", W.customerOrExclusiveDealTasks),
  // 단독 거래를 지우면 그 거래의 참여자 줄은 0001의 ON DELETE CASCADE로 함께 지워진다(D1도 외래 키를 검사함). 이 손님의 참여자 줄 지우기를
  // 거래 지우기 앞으로 옮기면 EXCLUSIVE_DEALS_OF가 바뀌므로, 연쇄로 사라질 줄을 거래 지우기 바로 앞에서 따로 옮겨 적는다(T2-92b).
  trashExclusiveDealParties: trashRowsSql("deal_parties", W.inExclusiveDeals),
  trashExclusiveDeals: trashRowsSql("deals", W.exclusiveDeals),
  trashCustomerParties: trashRowsSql("deal_parties", W.customerParties),
  trashCustomer: trashRowsSql("customers", W.customer),
  trashFilesByCustomer: trashRowsSql("files", W.filesByCustomer),
  trashExclusiveDealFiles: trashRowsSql("files", W.inExclusiveDeals),
  // 메모 사진(0011): 메모 지우기 바로 앞에서 그 메모의 사진 행을 옮겨 적고 지운다(files.note_id는 외래 키가 없어 빠뜨리면 주인 없는 사진이 남음).
  trashExclusiveDealOnlyNotePhotos: trashRowsSql("files", W.exclusiveDealOnlyNotePhotos),
  exclusiveDealOnlyNotePhotosDelete: "DELETE FROM files WHERE " + W.exclusiveDealOnlyNotePhotos,
  trashCustomerNotePhotos: trashRowsSql("files", W.customerNotePhotos),
  customerNotePhotosDelete: "DELETE FROM files WHERE " + W.customerNotePhotos,
  dealExists: "SELECT id FROM deals WHERE id = ?",
  partyExists: "SELECT 1 AS ok FROM deal_parties WHERE deal_id = ? AND customer_id = ? LIMIT 1",
  // 메모 목록: 만든 순(예전과 같음, 처음 값)·고친 순(0011). 커서는 그 정렬의 시각과 id.
  noteListCreated:
    "SELECT " + NOTE_LIST_COLUMNS + NOTE_LIST_WHERE
    + " AND (? IS NULL OR created_at < ? OR (created_at = ? AND id < ?)) ORDER BY created_at DESC, id DESC LIMIT ?",
  noteListUpdated:
    "SELECT " + NOTE_LIST_COLUMNS + NOTE_LIST_WHERE
    + " AND (? IS NULL OR updated_at < ? OR (updated_at = ? AND id < ?)) ORDER BY updated_at DESC, id DESC LIMIT ?",
  noteById: "SELECT " + NOTE_COLUMNS + " FROM notes WHERE id = ?",
  noteWithBlocks: "SELECT " + NOTE_COLUMNS + ", blocks_json FROM notes WHERE id = ?",
  notePhotos: "SELECT id, kind, mime_type, byte_size, caption, created_at FROM files WHERE note_id = ? ORDER BY created_at, id",
  notePhotoCount: "SELECT count(*) AS n FROM files WHERE note_id = ?",
  notePhotosOwned: "SELECT count(*) AS n FROM files WHERE note_id = ? AND id IN (SELECT value FROM json_each(?))",
  folderExists: "SELECT id FROM note_folders WHERE id = ?",
  // 메모 넣기·고치기는 연결 조건(NOTE_LINK_OK)을 같은 문장에 걸어, 미리 확인한 뒤 참여자가 빠지면 아무것도 바꾸지 않는다.
  // 폴더(0011)도 같은 문장에 건다(FOLDER_OK). 새 메모에는 사진이 아직 없으므로 블록의 사진 확인은 고치기에만 있다.
  noteInsert:
    "INSERT INTO notes (id, customer_id, deal_id, body, source, file_id, version, created_at, updated_at, title, blocks_json, folder_id, starred, tags)"
    + " SELECT ?, ?, ?, ?, 'manual', NULL, 1, ?, ?, ?, ?, ?, 0, ? WHERE " + NOTE_LINK_OK + " AND " + FOLDER_OK,
  // source는 바꾸지 않는다(계약 요약 메모 'ai_summary'를 고쳐도 그대로). 블록은 넣기만 하고 비우지 않는다.
  noteUpdate:
    "UPDATE notes SET body = coalesce(?, body), title = coalesce(?, title), blocks_json = coalesce(?, blocks_json), tags = coalesce(?, tags),"
    + " folder_id = CASE WHEN ? = 1 THEN ? ELSE folder_id END, customer_id = CASE WHEN ? = 1 THEN ? ELSE customer_id END,"
    + " deal_id = CASE WHEN ? = 1 THEN ? ELSE deal_id END, version = version + 1, updated_at = ? WHERE id = ? AND version = ? AND " + NOTE_LINK_OK + " AND " + FOLDER_OK,
  // 메모 고치기 guard: version과 고친 뒤 연결 조건(NOTE_LINK_OK)·폴더·블록의 사진을 batch 안에서 다시 본다.
  noteVersionGuard: "SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM notes WHERE id = ? AND version = ?) OR NOT (" + NOTE_LINK_OK + ")"
    + " OR NOT " + FOLDER_OK + " OR NOT (" + PHOTOS_OK + ") THEN json('guard') ELSE 1 END AS ok",
  // 즐겨찾기·폴더 옮기기(0011): version·updated_at을 바꾸지 않는다(다른 기기에서 고치던 글이 409로 막히지 않게, 고친 순 정렬이 흔들리지 않게).
  noteFlagsGuard: "SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM notes WHERE id = ?) OR NOT " + FOLDER_OK + " THEN json('guard') ELSE 1 END AS ok",
  noteFlagsUpdate: "UPDATE notes SET starred = coalesce(?, starred), folder_id = CASE WHEN ? = 1 THEN ? ELSE folder_id END WHERE id = ?",
  customerTouchContactIfNote: "UPDATE customers SET last_contact_on = ?, retention_until = ? WHERE id = ? AND EXISTS (SELECT 1 FROM notes WHERE id = ?)",
  noteDelete: "DELETE FROM notes WHERE id = ?",
  // 메모 삭제 guard: 미리 확인한 뒤 다른 화면이 먼저 지웠으면 batch 전체를 되돌린다(빈 휴지통 묶음이 생기지 않게, T2-92e).
  // R2 바인딩이 없는데(? 둘째가 0) 메모 사진이 있으면 막는다(R2를 지울 수 없어 7일 만료가 멈추지 않게, 손님 삭제와 같음).
  noteDeleteGuard: "SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM notes WHERE id = ?) OR (? = 0 AND EXISTS (SELECT 1 FROM files WHERE note_id = ?)) THEN json('guard') ELSE 1 END AS ok",
  trashNote: trashRowsSql("notes", "id = ?"),
  trashNotePhotos: trashRowsSql("files", "note_id = ?"),
  notePhotosDelete: "DELETE FROM files WHERE note_id = ?",
  // 메모 창고 폴더(0011). 메모 수는 메모 창고 메모(손님·거래와 잇지 않은 메모)만 센다.
  folderList:
    "SELECT f.id, f.name, f.sort_order, f.version, f.created_at, f.updated_at,"
    + " (SELECT count(*) FROM notes n WHERE n.folder_id = f.id AND n.customer_id IS NULL AND n.deal_id IS NULL) AS note_count"
    + " FROM note_folders f ORDER BY f.sort_order, f.created_at, f.id",
  unfiledCount: "SELECT count(*) AS n FROM notes WHERE customer_id IS NULL AND deal_id IS NULL AND folder_id IS NULL",
  folderById: "SELECT id, name, sort_order, version, created_at, updated_at FROM note_folders WHERE id = ?",
  folderCount: "SELECT count(*) AS n FROM note_folders",
  folderNameTaken: "SELECT 1 AS ok FROM note_folders WHERE name = ? AND id <> ? LIMIT 1",
  // 만들기 guard: 30개가 찼거나 같은 이름이 있으면 되돌린다(? 셋: 상한, 이름, 없는 id).
  folderCreateGuard: "SELECT CASE WHEN (SELECT count(*) FROM note_folders) >= ? OR EXISTS (SELECT 1 FROM note_folders WHERE name = ? AND id <> ?) THEN json('guard') ELSE 1 END AS ok",
  folderInsert: "INSERT INTO note_folders (id, name, sort_order, version, created_at, updated_at) SELECT ?, ?, min(coalesce((SELECT max(sort_order) FROM note_folders), -1) + 1, 999), 1, ?, ?",
  folderUpdateGuard:
    "SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM note_folders WHERE id = ? AND version = ?) OR (? IS NOT NULL AND EXISTS (SELECT 1 FROM note_folders WHERE name = ? AND id <> ?))"
    + " THEN json('guard') ELSE 1 END AS ok",
  folderUpdate: "UPDATE note_folders SET name = coalesce(?, name), sort_order = coalesce(?, sort_order), version = version + 1, updated_at = ? WHERE id = ? AND version = ?",
  folderDeleteGuard: "SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM note_folders WHERE id = ?) THEN json('guard') ELSE 1 END AS ok",
  // 폴더를 지우면 안의 메모는 '미분류'로(결정 8). 메모 version·updated_at은 그대로다. 외래 키 SET NULL에 기대지 않고 먼저 옮긴다.
  folderNotesDetach: "UPDATE notes SET folder_id = NULL WHERE folder_id = ?",
  folderDelete: "DELETE FROM note_folders WHERE id = ?",
  // 메모 창고 태그와 메모 수(많이 쓴 순, 100개까지).
  tagList:
    "SELECT t.value AS tag, count(*) AS n FROM notes, json_each(notes.tags) t WHERE notes.customer_id IS NULL AND notes.deal_id IS NULL"
    + " GROUP BY t.value ORDER BY n DESC, t.value LIMIT 100",
});

export function methodNotAllowed(allow) {
  const error = new WorkApiError("METHOD_NOT_ALLOWED", "허용되지 않은 요청 방식입니다.", 405);
  error.allow = allow;
  return error;
}

export function notFound() {
  return new WorkApiError("NOT_FOUND", "요청한 업무 자료를 찾지 못했습니다.", 404);
}

export function customerView(row) {
  return {
    id: row.id,
    displayName: row.display_name,
    phoneDigits: row.phone_digits,
    needs: row.needs,
    status: row.status,
    lastContactOn: row.last_contact_on,
    retentionUntil: row.retention_until,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// 거래 일정 한 건(거래 상세 GET /deals/:id의 events와 같은 모양).
function eventView(row) {
  return {
    id: row.id,
    dealId: row.deal_id,
    kind: row.kind,
    dueOn: row.due_on,
    title: row.title,
    alarmOffsets: JSON.parse(row.alarm_offsets),
    source: row.source,
    doneAt: row.done_at,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function noteView(row) {
  return {
    id: row.id,
    customerId: row.customer_id,
    dealId: row.deal_id,
    body: row.body,
    source: row.source,
    fileId: row.file_id,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    // 0011 새 칸(옛 메모는 제목 '', 폴더 없음, 즐겨찾기 아님, 태그 없음, 블록 없음).
    title: row.title,
    folderId: row.folder_id,
    starred: row.starred === 1,
    tags: JSON.parse(row.tags),
    hasBlocks: row.has_blocks === 1,
  };
}

function noteListView(row) {
  return { ...noteView(row), photoCount: row.photo_count, coverFileId: row.cover_file_id };
}

function folderView(row) {
  return { id: row.id, name: row.name, sortOrder: row.sort_order, version: row.version, createdAt: row.created_at, updatedAt: row.updated_at };
}

export async function all(statement) {
  const result = await statement.all();
  return result?.results ?? [];
}

export function auditBase(ctx, action, extra = {}) {
  return { at: new Date(ctx.now).toISOString(), actorEmail: ctx.actor.email, action, requestId: ctx.requestId, ...extra };
}

export const countReason = (count) => `result_count=${count}`;
export const maskReason = (count) => (count > 0 ? `rrn_masked=${count}` : null);

// 초성 찾기: 상태가 맞는 손님을 최근 고친 순으로 INITIALS_SCAN_LIMIT명까지 읽고, 이름 초성이 맞는 줄만 커서 뒤에서 limit + 1개 고른다.
// 더 오래된 손님이 남아 있으면 scanLimited가 참이다(화면이 '최근 고친 n명 안에서만 찾음'을 알림). 찾기 말은 감사·로그에 넣지 않는다.
export async function customersByInitials(db, { initials, status = null, cursor = null, limit }) {
  const scanned = await all(db.prepare(SQL.customerScan).bind(status, status, INITIALS_SCAN_LIMIT + 1));
  const after = (row) => !cursor || row.updated_at < cursor.time || (row.updated_at === cursor.time && row.id < cursor.id);
  const rows = scanned.slice(0, INITIALS_SCAN_LIMIT).filter((row) => after(row) && matchesInitials(row.display_name, initials)).slice(0, limit + 1);
  return { rows, scanLimited: scanned.length > INITIALS_SCAN_LIMIT };
}

async function listCustomers(ctx) {
  const params = ctx.url.searchParams;
  const query = parseSearchQuery(params.get("q"), { required: false });
  const status = params.get("status");
  if (status !== null && !CUSTOMER_STATUSES.includes(status)) throw invalid(["status"]);
  const cursor = decodeCursor(params.get("cursor"));
  const limit = parseLimit(params.get("limit"));
  const initials = query ? initialsQuery(query.text) : null;
  if (initials) {
    return loadThenAudit(ctx.db, async () => {
      const { rows, scanLimited } = await customersByInitials(ctx.db, { initials, status, cursor, limit });
      const page = rows.slice(0, limit);
      const last = page.at(-1);
      return { items: page.map(customerView), nextCursor: rows.length > limit && last ? encodeCursor(last.updated_at, last.id) : null, scanLimited };
    }, (data) => auditBase(ctx, "customer.list", { reason: countReason(data.items.length) }));
  }
  return loadThenAudit(ctx.db, async () => {
    const rows = await all(ctx.db.prepare(SQL.customerList).bind(
      status, status,
      query?.text ?? null, query?.text ?? null, query?.text ?? null, query?.digits ?? "", query?.digits ?? "",
      cursor?.time ?? null, cursor?.time ?? null, cursor?.time ?? null, cursor?.id ?? null,
      limit + 1,
    ));
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return { items: page.map(customerView), nextCursor: rows.length > limit && last ? encodeCursor(last.updated_at, last.id) : null };
  }, (data) => auditBase(ctx, "customer.list", { reason: countReason(data.items.length) }));
}

async function loadCustomer(db, id) {
  return (await db.prepare(SQL.customerById).bind(id).first()) ?? null;
}

async function getCustomer(ctx, id) {
  const data = await loadThenAudit(ctx.db, async () => {
    const row = await loadCustomer(ctx.db, id);
    if (!row) return null;
    const deals = await all(ctx.db.prepare(SQL.customerDeals).bind(id));
    const events = await all(ctx.db.prepare(SQL.customerDealEvents).bind(id));
    const notes = await all(ctx.db.prepare(SQL.customerNotes).bind(id, DETAIL_NOTE_LIMIT));
    const tasks = await all(ctx.db.prepare(SQL.customerTasks).bind(id, DETAIL_TASK_LIMIT));
    const files = await all(ctx.db.prepare(SQL.customerFiles).bind(id));
    const dealFiles = await all(ctx.db.prepare(SQL.customerDealFiles).bind(id));
    const fileView = (file) => ({ id: file.id, kind: file.kind, mimeType: file.mime_type, byteSize: file.byte_size, caption: file.caption, dealId: file.deal_id, createdAt: file.created_at });
    const filesByDeal = new Map();
    for (const file of dealFiles) {
      if (!filesByDeal.has(file.deal_id)) filesByDeal.set(file.deal_id, []);
      filesByDeal.get(file.deal_id).push(fileView(file));
    }
    const eventsByDeal = new Map();
    for (const event of events) {
      if (!eventsByDeal.has(event.deal_id)) eventsByDeal.set(event.deal_id, []);
      eventsByDeal.get(event.deal_id).push(eventView(event));
    }
    return {
      customer: customerView(row),
      deals: deals.map((deal) => ({
        id: deal.id, title: deal.title, dealType: deal.deal_type, status: deal.status, role: deal.role, version: deal.version, updatedAt: deal.updated_at,
        events: eventsByDeal.get(deal.id) ?? [],
        files: filesByDeal.get(deal.id) ?? [],
      })),
      notes: notes.map(noteView),
      files: files.map(fileView),
      // 이 손님에 붙인 열린 할 일(0010, 최대 20개). 거래 제목은 싣지 않고 dealId만(거래 칸에서 짝지음).
      tasks: tasks.map((task) => ({ id: task.id, title: task.title, dueOn: task.due_on, repeat: task.repeat_rule, dealId: task.deal_id, version: task.version })),
    };
  }, () => auditBase(ctx, "customer.view", { targetType: "customer", targetId: id }));
  if (!data) throw notFound();
  return data;
}

async function createCustomer(ctx) {
  const input = parseCustomerCreate(ctx.body);
  const id = ctx.randomUUID();
  const at = new Date(ctx.now).toISOString();
  const today = koreaDate(ctx.now);
  // 정리 안내 기준일: 만든 날(한국 날짜)을 마지막 연락일로 두고 +1년(8.7절 설계 선택).
  await writeBatchWithAudit(ctx.db, [
    ctx.db.prepare(SQL.customerInsert).bind(id, input.displayName, input.phoneDigits, input.needs, input.status, today, addOneYear(today), at, at),
  ], auditBase(ctx, "customer.create", { targetType: "customer", targetId: id, reason: maskReason(input.rrnMasked) }));
  return { status: 201, data: { customer: customerView(await loadCustomer(ctx.db, id)) } };
}

async function updateCustomer(ctx, id) {
  const input = parseCustomerPatch(ctx.body);
  const at = new Date(ctx.now).toISOString();
  const phoneGiven = "phoneDigits" in input.changes ? 1 : 0;
  try {
    await runBatch(ctx.db, [
      ctx.db.prepare(SQL.customerVersionGuard).bind(id, input.version),
      ctx.db.prepare(SQL.customerUpdate).bind(
        input.changes.displayName ?? null,
        phoneGiven,
        phoneGiven ? input.changes.phoneDigits : null,
        input.changes.needs ?? null,
        input.changes.status ?? null,
        at,
        id,
        input.version,
      ),
      auditStatement(ctx.db, { ...auditBase(ctx, "customer.update", { targetType: "customer", targetId: id, reason: maskReason(input.rrnMasked) }), outcome: "ok" }),
    ]);
  } catch (error) {
    // guard가 되돌렸으면 손님 없음 404, 다른 화면이 먼저 고침 409. 그 밖에는 저장소 오류 그대로.
    const latest = await loadCustomer(ctx.db, id);
    if (!latest) throw notFound();
    if (latest.version !== input.version) throw versionConflict();
    throw error;
  }
  return { data: { customer: customerView(await loadCustomer(ctx.db, id)) } };
}

function versionConflict() {
  return new WorkApiError("VERSION_CONFLICT", "다른 화면에서 먼저 고쳤습니다. 다시 불러온 뒤 고쳐 주세요.", 409);
}

export async function count(db, sql, ...values) {
  return Number((await db.prepare(sql).bind(...values).first())?.n ?? 0);
}

// 손님 삭제 앞 확인. batch 전(친절한 오류)과 batch가 guard로 되돌려진 뒤(그사이 바뀐 상황 판정)에 같은 순서로 본다.
async function assertCustomerDeletable(db, id, confirmName, hasStorage) {
  const row = await loadCustomer(db, id);
  if (!row) throw notFound();
  if (confirmName !== row.display_name) {
    throw new WorkApiError("CONFIRMATION_MISMATCH", "확인 이름이 손님 이름과 다릅니다.", 400);
  }
  if (await count(db, SQL.customerFileCount, hasStorage ? 1 : 0, id, id, id, id, id, id) > 0) {
    throw new WorkApiError("FILES_REQUIRE_STORAGE", "연결된 파일이 있어 파일 저장소가 연결된 뒤에 지울 수 있습니다.", 409);
  }
}

async function deleteCustomer(ctx, id) {
  const confirmName = parseConfirmation(ctx.body, "confirmName");
  await assertCustomerDeletable(ctx.db, id, confirmName, hasR2(ctx.files));
  const at = new Date(ctx.now).toISOString();
  // 한 batch(한 트랜잭션). 단독 거래·남길 메모는 각 문장이 batch 안에서 다시 판정하고, 첫 문장(guard)이 조건이 깨졌으면 전체를 되돌린다.
  // 외래 키 동작에 기대지 않고 지울 행을 직접 지운다. 다만 단독 거래의 참여자 줄은 거래를 지울 때 ON DELETE CASCADE로 지워지므로 그 앞에서 옮겨 적는다.
  // 휴지통(0007): 지운 행·끊은 연결을 각 문장 바로 앞에서 trash_rows로 옮겨 적는다. 결과 수는 자리 번호가 아니라 문장 이름으로 읽는다(R-3).
  const trash = trashBatchFor(ctx, "customer", id);
  const b = trash.batchId;
  const prepare = (sql) => ctx.db.prepare(sql);
  const batch = namedStatements([
    ["guard", prepare(SQL.customerDeleteGuard).bind(id, confirmName, hasR2(ctx.files) ? 1 : 0, id, id, id, id, id, id)],
    ["audit", prepare(SQL.customerDeleteAudit).bind(at, ctx.actor.email.toLowerCase(), id, ctx.requestId, id, id, id, id, id)],
    ["trashBatch", trash.statement],
    ["trashSharedDealNotes", prepare(SQL.trashSharedDealNotes).bind(b, id, id)],
    ["sharedDealNotesDetach", prepare(SQL.sharedDealNotesDetach).bind(id, id)],
    ["trashExclusiveDealOtherNotes", prepare(SQL.trashExclusiveDealOtherNotes).bind(b, id, id, id)],
    ["exclusiveDealOtherNotesDetach", prepare(SQL.exclusiveDealOtherNotesDetach).bind(id, id, id)],
    ["trashExclusiveDealOnlyNotePhotos", prepare(SQL.trashExclusiveDealOnlyNotePhotos).bind(b, id, id)],
    ["exclusiveDealOnlyNotePhotosDelete", prepare(SQL.exclusiveDealOnlyNotePhotosDelete).bind(id, id)],
    ["trashExclusiveDealOnlyNotes", prepare(SQL.trashExclusiveDealOnlyNotes).bind(b, id, id)],
    ["exclusiveDealOnlyNotesDelete", prepare(SQL.exclusiveDealOnlyNotesDelete).bind(id, id)],
    ["trashCustomerNotePhotos", prepare(SQL.trashCustomerNotePhotos).bind(b, id)],
    ["customerNotePhotosDelete", prepare(SQL.customerNotePhotosDelete).bind(id)],
    ["trashNotesByCustomer", prepare(SQL.trashNotesByCustomer).bind(b, id)],
    ["notesDeleteByCustomer", prepare(SQL.notesDeleteByCustomer).bind(id)],
    ["trashFilesByCustomer", prepare(SQL.trashFilesByCustomer).bind(b, id)],
    ["filesDeleteByCustomer", prepare(SQL.filesDeleteByCustomer).bind(id)],
    ["trashExclusiveDealFiles", prepare(SQL.trashExclusiveDealFiles).bind(b, id, id)],
    ["exclusiveDealFilesDelete", prepare(SQL.exclusiveDealFilesDelete).bind(id, id)],
    ["trashExclusiveDealEvents", prepare(SQL.trashExclusiveDealEvents).bind(b, id, id)],
    ["exclusiveDealEventsDelete", prepare(SQL.exclusiveDealEventsDelete).bind(id, id)],
    ["trashExclusiveDealLedger", prepare(SQL.trashExclusiveDealLedger).bind(b, id, id)],
    ["exclusiveDealLedgerDetach", prepare(SQL.exclusiveDealLedgerDetach).bind(at, id, id)],
    ["trashExclusiveDealTasks", prepare(SQL.trashExclusiveDealTasks).bind(b, id, id, id)],
    ["exclusiveDealTasksDelete", prepare(SQL.exclusiveDealTasksDelete).bind(id, id, id)],
    ["trashExclusiveDealParties", prepare(SQL.trashExclusiveDealParties).bind(b, id, id)],
    ["trashExclusiveDeals", prepare(SQL.trashExclusiveDeals).bind(b, id, id)],
    ["exclusiveDealsDelete", prepare(SQL.exclusiveDealsDelete).bind(id, id)],
    ["trashCustomerParties", prepare(SQL.trashCustomerParties).bind(b, id)],
    ["customerPartiesDelete", prepare(SQL.customerPartiesDelete).bind(id)],
    ["trashCustomer", prepare(SQL.trashCustomer).bind(b, id)],
    ["customerDelete", prepare(SQL.customerDelete).bind(id)],
  ]);
  let results;
  try {
    results = await runBatch(ctx.db, batch.statements);
  } catch (error) {
    // guard가 되돌렸으면 그사이 바뀐 상황(손님 없음·이름 바뀜·파일 생김)을 같은 순서로 알려 주고, 아니면 저장소 오류 그대로.
    await assertCustomerDeletable(ctx.db, id, confirmName, hasR2(ctx.files));
    throw error;
  }
  // 지운·남긴 개수는 미리 센 값이 아니라 batch 결과로 센다. 남기는 메모 본문에 지운 손님 정보가 있을 수 있어 개수를 알린다(화면 경고용).
  const n = (name) => batch.changes(results, name);
  const kept = n("sharedDealNotesDetach") + n("exclusiveDealOtherNotesDetach");
  const notes = n("exclusiveDealOnlyNotesDelete") + n("notesDeleteByCustomer");
  // kept.ledger: 지운 단독 거래에서 연결만 끊고 남긴 장부 줄 수(거래 삭제와 같은 꼴, 감사 reason 꼴은 그대로).
  // deleted.tasks: 지운 할 일 수(이 손님에 붙인 할 일 + 단독 거래의 할 일, 0010). trash: 되살릴 묶음(7일 뒤 영구 삭제).
  return {
    data: {
      deleted: { customers: 1, deals: n("exclusiveDealsDelete"), notes, files: n("filesDeleteByCustomer") + n("exclusiveDealFilesDelete") + n("exclusiveDealOnlyNotePhotosDelete") + n("customerNotePhotosDelete"), tasks: n("exclusiveDealTasksDelete") },
      kept: { notes: kept, ledger: n("exclusiveDealLedgerDetach") },
      trash: trash.trash,
    },
  };
}

async function listNotes(ctx) {
  const params = ctx.url.searchParams;
  const inbox = params.get("inbox");
  if (inbox !== null && inbox !== "1" && inbox !== "0") throw invalid(["inbox"]);
  const query = parseSearchQuery(params.get("q"), { required: false });
  const filters = parseNoteListFilters(params);
  const cursor = decodeCursor(params.get("cursor"));
  const limit = parseLimit(params.get("limit"));
  const byUpdated = filters.sort === "updated";
  return loadThenAudit(ctx.db, async () => {
    const rows = await all(ctx.db.prepare(byUpdated ? SQL.noteListUpdated : SQL.noteListCreated).bind(
      inbox === "1" ? 1 : 0,
      query?.text ?? null, query?.text ?? null,
      filters.folder, filters.folder, filters.folder,
      filters.starred ? 1 : 0,
      filters.tag, filters.tag,
      cursor?.time ?? null, cursor?.time ?? null, cursor?.time ?? null, cursor?.id ?? null,
      limit + 1,
    ));
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    const cursorTime = (row) => (byUpdated ? row.updated_at : row.created_at);
    return { items: page.map(noteListView), nextCursor: rows.length > limit && last ? encodeCursor(cursorTime(last), last.id) : null };
  }, (data) => auditBase(ctx, "notes.list", { reason: countReason(data.items.length) }));
}

// 메모 연결 확인(친절한 오류용): 손님·거래가 있는지, 둘 다 주면 그 손님이 그 거래 참여자인지(PR-B 메모 2).
// 실제 막기는 넣기·고치기 문장의 같은 조건(NOTE_LINK_OK)이 한다.
async function assertLinks(db, { customerId, dealId }) {
  if (customerId && !(await loadCustomer(db, customerId))) throw invalid(["customerId"]);
  if (dealId && !(await db.prepare(SQL.dealExists).bind(dealId).first())) throw invalid(["dealId"]);
  if (customerId && dealId && !(await db.prepare(SQL.partyExists).bind(dealId, customerId).first())) throw invalid(["dealId"]);
}

const linkValues = (customerId, dealId) => [customerId, customerId, dealId, dealId, customerId, dealId, dealId, customerId];

async function loadNote(db, id) {
  return (await db.prepare(SQL.noteById).bind(id).first()) ?? null;
}

// 폴더 확인(친절한 오류용). 실제 막기는 넣기·고치기 문장의 같은 조건(FOLDER_OK)이 한다.
async function assertFolder(db, folderId) {
  if (folderId && !(await db.prepare(SQL.folderExists).bind(folderId).first())) throw invalid(["folderId"]);
}

// 블록의 사진이 모두 이 메모의 사진인지(친절한 오류용). 실제 막기는 고치기 guard의 PHOTOS_OK가 한다.
async function assertNotePhotos(db, noteId, fileIds) {
  if (fileIds.length > 0 && await count(db, SQL.notePhotosOwned, noteId, JSON.stringify(fileIds)) !== fileIds.length) throw invalid(["blocks"]);
}

function linkChanged() {
  return new WorkApiError("VERSION_CONFLICT", "다른 화면에서 손님·거래 연결이 바뀌었습니다. 다시 불러온 뒤 저장해 주세요.", 409);
}

async function createNote(ctx) {
  const input = parseNoteCreate(ctx.body);
  // 새 메모에는 아직 사진이 없다(사진은 메모를 저장한 뒤 note:{id}로 올림). 블록에 사진 id가 있으면 남의 사진이다.
  if (input.fileIds.length > 0) throw invalid(["blocks"]);
  await assertLinks(ctx.db, input);
  await assertFolder(ctx.db, input.folderId);
  const id = ctx.randomUUID();
  const at = new Date(ctx.now).toISOString();
  const statements = [ctx.db.prepare(SQL.noteInsert).bind(
    id, input.customerId, input.dealId, input.body, at, at,
    input.title, input.blocks === null ? null : JSON.stringify(input.blocks), input.folderId, JSON.stringify(input.tags),
    ...linkValues(input.customerId, input.dealId), input.folderId, input.folderId,
  )];
  if (input.customerId) {
    // 손님 메모를 쓰면 그 손님의 마지막 연락일을 오늘로, 정리 안내 기준일을 +1년으로(8.7절 설계 선택). version은 올리지 않는다.
    // 메모가 실제로 들어갔을 때만 바꾼다.
    const today = koreaDate(ctx.now);
    statements.push(ctx.db.prepare(SQL.customerTouchContactIfNote).bind(today, addOneYear(today), input.customerId, id));
  }
  statements.push(auditIfUpdatedStatement(ctx.db, "notes", auditBase(ctx, "note.create", { targetType: "note", targetId: id, reason: maskReason(input.rrnMasked) }), { id, version: 1, updatedAt: at }));
  const results = await runBatch(ctx.db, statements);
  if (changesOf(results[0]) === 0) throw linkChanged();
  return { status: 201, data: { note: noteView(await loadNote(ctx.db, id)) } };
}

async function updateNote(ctx, id) {
  const input = parseNotePatch(ctx.body);
  const current = await loadNote(ctx.db, id);
  if (!current) throw notFound();
  // 고친 뒤의 연결(준 값 또는 지금 값)로 확인한다. 지금 값은 같은 version일 때만 쓰이므로 guard의 version 조건이 함께 지킨다.
  const customerGiven = "customerId" in input.changes ? 1 : 0;
  const dealGiven = "dealId" in input.changes ? 1 : 0;
  const customerId = customerGiven ? input.changes.customerId : current.customer_id;
  const dealId = dealGiven ? input.changes.dealId : current.deal_id;
  const folderGiven = "folderId" in input.changes ? 1 : 0;
  const folderId = folderGiven ? input.changes.folderId : current.folder_id;
  const fileIds = input.changes.fileIds ?? [];
  if (current.version !== input.version) throw versionConflict();
  // 블록 메모의 body는 서버가 블록에서 만든다. 블록 없이 body만 고치면 블록과 읽기 글이 어긋나므로 받지 않는다.
  if (current.has_blocks === 1 && "body" in input.changes && !("blocks" in input.changes)) throw invalid(["body"]);
  await assertLinks(ctx.db, { customerId, dealId });
  await assertFolder(ctx.db, folderId);
  await assertNotePhotos(ctx.db, id, fileIds);
  const at = new Date(ctx.now).toISOString();
  try {
    await runBatch(ctx.db, [
      ctx.db.prepare(SQL.noteVersionGuard).bind(id, input.version, ...linkValues(customerId, dealId), folderId, folderId, JSON.stringify(fileIds), id),
      ctx.db.prepare(SQL.noteUpdate).bind(
        input.changes.body ?? null,
        input.changes.title ?? null,
        input.changes.blocks ? JSON.stringify(input.changes.blocks) : null,
        input.changes.tags ? JSON.stringify(input.changes.tags) : null,
        folderGiven,
        folderGiven ? input.changes.folderId : null,
        customerGiven,
        customerGiven ? input.changes.customerId : null,
        dealGiven,
        dealGiven ? input.changes.dealId : null,
        at,
        id,
        input.version,
        ...linkValues(customerId, dealId),
        folderId,
        folderId,
      ),
      auditStatement(ctx.db, { ...auditBase(ctx, "note.update", { targetType: "note", targetId: id, reason: maskReason(input.rrnMasked) }), outcome: "ok" }),
    ]);
  } catch (error) {
    // guard가 되돌렸으면 메모 없음 404, 다른 화면이 먼저 고침 409, 그사이 손님·거래 연결이 바뀜 409. 그 밖에는 저장소 오류 그대로.
    const latest = await loadNote(ctx.db, id);
    if (!latest) throw notFound();
    if (latest.version !== input.version) throw versionConflict();
    try {
      await assertLinks(ctx.db, { customerId, dealId });
    } catch {
      throw linkChanged();
    }
    await assertFolder(ctx.db, folderId);
    await assertNotePhotos(ctx.db, id, fileIds);
    throw error;
  }
  return { data: { note: noteView(await loadNote(ctx.db, id)) } };
}

// 메모 한 장(0011): 블록과 이 메모의 사진 목록. 감사 note.view(메모 id만).
async function getNote(ctx, id) {
  const data = await loadThenAudit(ctx.db, async () => {
    const row = await ctx.db.prepare(SQL.noteWithBlocks).bind(id).first();
    if (!row) return null;
    const photos = await all(ctx.db.prepare(SQL.notePhotos).bind(id));
    return {
      note: { ...noteView(row), blocks: row.blocks_json === null ? null : JSON.parse(row.blocks_json) },
      photos: photos.map((file) => ({ id: file.id, kind: file.kind, mimeType: file.mime_type, byteSize: file.byte_size, caption: file.caption, createdAt: file.created_at })),
    };
  }, () => auditBase(ctx, "note.view", { targetType: "note", targetId: id }));
  if (!data) throw notFound();
  return data;
}

// 즐겨찾기·폴더 옮기기(0011): version·updated_at을 바꾸지 않고 감사 note.flag만 남긴다.
async function updateNoteFlags(ctx, id) {
  const flags = parseNoteFlags(ctx.body);
  const current = await loadNote(ctx.db, id);
  if (!current) throw notFound();
  const folderGiven = "folderId" in flags ? 1 : 0;
  const folderId = folderGiven ? flags.folderId : current.folder_id;
  await assertFolder(ctx.db, folderId);
  const starred = "starred" in flags ? (flags.starred ? 1 : 0) : null;
  try {
    await runBatch(ctx.db, [
      ctx.db.prepare(SQL.noteFlagsGuard).bind(id, folderId, folderId),
      ctx.db.prepare(SQL.noteFlagsUpdate).bind(starred, folderGiven, folderGiven ? flags.folderId : null, id),
      auditStatement(ctx.db, { ...auditBase(ctx, "note.flag", { targetType: "note", targetId: id }), outcome: "ok" }),
    ]);
  } catch (error) {
    if (!(await loadNote(ctx.db, id))) throw notFound();
    await assertFolder(ctx.db, folderId);
    throw error;
  }
  return { data: { note: noteView(await loadNote(ctx.db, id)) } };
}

// 메모 삭제 앞 확인. batch 전(친절한 오류)과 batch가 guard로 되돌려진 뒤에 같은 순서로 본다.
async function assertNoteDeletable(db, id, hasStorage) {
  if (!(await loadNote(db, id))) throw notFound();
  if (!hasStorage && await count(db, SQL.notePhotoCount, id) > 0) {
    throw new WorkApiError("FILES_REQUIRE_STORAGE", "연결된 파일이 있어 파일 저장소가 연결된 뒤에 지울 수 있습니다.", 409);
  }
}

async function deleteNote(ctx, id) {
  if (ctx.body && Object.keys(ctx.body).length > 0) throw invalid(Object.keys(ctx.body).slice(0, 5));
  const hasStorage = hasR2(ctx.files);
  await assertNoteDeletable(ctx.db, id, hasStorage);
  // guard · 감사 · 묶음 · 사진 복사·지우기 · 메모 복사·지우기(한 batch). 다른 화면이 먼저 지웠으면 guard가 되돌려 404(빈 묶음 없음, T2-92e).
  // 메모 사진(0011)은 같은 묶음으로 옮긴다(R2는 영구 삭제·7일 만료 때 지움).
  const trash = trashBatchFor(ctx, "note", id);
  try {
    await runBatch(ctx.db, [
      ctx.db.prepare(SQL.noteDeleteGuard).bind(id, hasStorage ? 1 : 0, id),
      auditStatement(ctx.db, { ...auditBase(ctx, "note.delete", { targetType: "note", targetId: id }), outcome: "ok" }),
      trash.statement,
      ctx.db.prepare(SQL.trashNotePhotos).bind(trash.batchId, id),
      ctx.db.prepare(SQL.notePhotosDelete).bind(id),
      ctx.db.prepare(SQL.trashNote).bind(trash.batchId, id),
      ctx.db.prepare(SQL.noteDelete).bind(id),
    ]);
  } catch (error) {
    await assertNoteDeletable(ctx.db, id, hasStorage);
    throw error;
  }
  return { data: { deleted: true, trash: trash.trash } };
}

// ── 메모 창고 폴더·태그(0011) ─────────────────────────────────────────────
// 폴더 이름에는 손님 이름이 들어갈 수 있어 감사에는 폴더 id만 남긴다.

async function listFolders(ctx) {
  return loadThenAudit(ctx.db, async () => {
    const rows = await all(ctx.db.prepare(SQL.folderList));
    return {
      items: rows.map((row) => ({ ...folderView(row), noteCount: row.note_count })),
      unfiledCount: await count(ctx.db, SQL.unfiledCount),
      max: NOTE_FOLDERS_MAX,
    };
  }, (data) => auditBase(ctx, "note_folders.list", { reason: countReason(data.items.length) }));
}

async function loadFolder(db, id) {
  return (await db.prepare(SQL.folderById).bind(id).first()) ?? null;
}

function folderLimitReached() {
  return new WorkApiError("FOLDER_LIMIT_REACHED", `폴더는 ${NOTE_FOLDERS_MAX}개까지 만들 수 있습니다.`, 409);
}

function folderNameTaken() {
  return new WorkApiError("FOLDER_NAME_TAKEN", "같은 이름의 폴더가 있습니다.", 409);
}

// 폴더 만들기·이름 바꾸기 앞 확인(상한·같은 이름). batch 전과 guard로 되돌려진 뒤에 같은 순서로 본다.
async function assertFolderName(db, name, exceptId, { creating }) {
  if (creating && await count(db, SQL.folderCount) >= NOTE_FOLDERS_MAX) throw folderLimitReached();
  if (name !== undefined && await db.prepare(SQL.folderNameTaken).bind(name, exceptId).first()) throw folderNameTaken();
}

const NO_ID = "00000000-0000-0000-0000-000000000000";

async function createFolder(ctx) {
  const input = parseNoteFolderCreate(ctx.body);
  await assertFolderName(ctx.db, input.name, NO_ID, { creating: true });
  const id = ctx.randomUUID();
  const at = new Date(ctx.now).toISOString();
  try {
    await runBatch(ctx.db, [
      ctx.db.prepare(SQL.folderCreateGuard).bind(NOTE_FOLDERS_MAX, input.name, NO_ID),
      ctx.db.prepare(SQL.folderInsert).bind(id, input.name, at, at),
      auditStatement(ctx.db, { ...auditBase(ctx, "note_folder.create", { targetType: "note_folder", targetId: id }), outcome: "ok" }),
    ]);
  } catch (error) {
    await assertFolderName(ctx.db, input.name, NO_ID, { creating: true });
    throw error;
  }
  return { status: 201, data: { folder: folderView(await loadFolder(ctx.db, id)) } };
}

async function updateFolder(ctx, id) {
  const input = parseNoteFolderPatch(ctx.body);
  const current = await loadFolder(ctx.db, id);
  if (!current) throw notFound();
  if (current.version !== input.version) throw versionConflict();
  await assertFolderName(ctx.db, input.changes.name, id, { creating: false });
  const at = new Date(ctx.now).toISOString();
  const name = input.changes.name ?? null;
  try {
    await runBatch(ctx.db, [
      ctx.db.prepare(SQL.folderUpdateGuard).bind(id, input.version, name, name, id),
      ctx.db.prepare(SQL.folderUpdate).bind(name, input.changes.sortOrder ?? null, at, id, input.version),
      auditStatement(ctx.db, { ...auditBase(ctx, "note_folder.update", { targetType: "note_folder", targetId: id }), outcome: "ok" }),
    ]);
  } catch (error) {
    const latest = await loadFolder(ctx.db, id);
    if (!latest) throw notFound();
    if (latest.version !== input.version) throw versionConflict();
    await assertFolderName(ctx.db, input.changes.name, id, { creating: false });
    throw error;
  }
  return { data: { folder: folderView(await loadFolder(ctx.db, id)) } };
}

// 폴더 지우기: 휴지통에 넣지 않는다. 안의 메모(손님과 이은 메모 포함)는 '미분류'로 옮기고 메모는 지우지 않는다(결정 8).
async function deleteFolder(ctx, id) {
  if (ctx.body && Object.keys(ctx.body).length > 0) throw invalid(Object.keys(ctx.body).slice(0, 5));
  if (!(await loadFolder(ctx.db, id))) throw notFound();
  let results;
  try {
    results = await runBatch(ctx.db, [
      ctx.db.prepare(SQL.folderDeleteGuard).bind(id),
      auditStatement(ctx.db, { ...auditBase(ctx, "note_folder.delete", { targetType: "note_folder", targetId: id }), outcome: "ok" }),
      ctx.db.prepare(SQL.folderNotesDetach).bind(id),
      ctx.db.prepare(SQL.folderDelete).bind(id),
    ]);
  } catch (error) {
    if (!(await loadFolder(ctx.db, id))) throw notFound();
    throw error;
  }
  return { data: { deleted: true, movedNotes: changesOf(results[2]) } };
}

async function listTags(ctx) {
  return loadThenAudit(ctx.db, async () => {
    const rows = await all(ctx.db.prepare(SQL.tagList));
    return { items: rows.map((row) => ({ tag: row.tag, count: row.n })) };
  }, (data) => auditBase(ctx, "note_tags.list", { reason: countReason(data.items.length) }));
}

// 경로가 손님·메모·메모 폴더·태그이면 { status?, data }를, 아니면 null을 돌려준다(한 칸 찾기 /search는 work-search.mjs).
export async function routeWorkData(ctx) {
  const segments = ctx.route.split("/").filter(Boolean);
  const [collection, id, extra] = segments;
  // 즐겨찾기·폴더 옮기기(0011): notes/:id/flags만 세 마디 경로다.
  if (collection === "notes" && extra === "flags" && segments.length === 3) {
    if (!isUuid(id)) throw notFound();
    if (ctx.method === "PATCH") return updateNoteFlags(ctx, id);
    throw methodNotAllowed("PATCH");
  }
  if (extra !== undefined) return null;
  if (collection === "note-folders") {
    if (id === undefined) {
      if (ctx.method === "GET") return { data: await listFolders(ctx) };
      if (ctx.method === "POST") return createFolder(ctx);
      throw methodNotAllowed("GET, POST");
    }
    if (!isUuid(id)) throw notFound();
    if (ctx.method === "PATCH") return updateFolder(ctx, id);
    if (ctx.method === "DELETE") return deleteFolder(ctx, id);
    throw methodNotAllowed("PATCH, DELETE");
  }
  if (collection === "note-tags" && id === undefined) {
    if (ctx.method === "GET") return { data: await listTags(ctx) };
    throw methodNotAllowed("GET");
  }
  if (collection === "customers") {
    if (id === undefined) {
      if (ctx.method === "GET") return { data: await listCustomers(ctx) };
      if (ctx.method === "POST") return createCustomer(ctx);
      throw methodNotAllowed("GET, POST");
    }
    if (!isUuid(id)) throw notFound();
    if (ctx.method === "GET") return { data: await getCustomer(ctx, id) };
    if (ctx.method === "PATCH") return updateCustomer(ctx, id);
    if (ctx.method === "DELETE") return deleteCustomer(ctx, id);
    throw methodNotAllowed("GET, PATCH, DELETE");
  }
  if (collection === "notes") {
    if (id === undefined) {
      if (ctx.method === "GET") return { data: await listNotes(ctx) };
      if (ctx.method === "POST") return createNote(ctx);
      throw methodNotAllowed("GET, POST");
    }
    if (!isUuid(id)) throw notFound();
    if (ctx.method === "GET") return { data: await getNote(ctx, id) };
    if (ctx.method === "PATCH") return updateNote(ctx, id);
    if (ctx.method === "DELETE") return deleteNote(ctx, id);
    throw methodNotAllowed("GET, PATCH, DELETE");
  }
  return null;
}
