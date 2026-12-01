// 손님·메모 화면(단계 2)의 업무 API 호출. 응답 봉투 해석과 오류 모양은 실거래가와 같은 work-realprice-client.ts를 쓴다.
// 세션은 단계 2 업무 세션(GET /work/session)이고, 쓰기(만들기·고치기·지우기)는 그 세션의 보안 토큰을 X-Admin-CSRF로 보낸다.
// 토큰이 만료됐으면 세션을 한 번 새로 받아 다시 보낸다. 손님 이름·전화·메모는 브라우저 저장소·화면 주소·로그에 남기지 않는다.
import { readEnvelope, WorkApiError } from "./work-realprice-client";
import type { TrashRef } from "./work-trash-client";

export { WorkApiError };

const WORK_API_ROOT = "/api/admin/v1/work";

export interface CustomerSession {
  enabled: boolean;
  filesEnabled: boolean;
  // 계약서 AI 일정 뽑기가 켜졌는지(WORK_AI_ENABLED와 AI 설정). 옛 응답에는 없을 수 있다.
  aiEnabled?: boolean;
  // 메모 창고 메모 사진 올리기가 켜졌는지(WORK_NOTE_PHOTOS_ENABLED, 0011). 옛 응답에는 없을 수 있다.
  notePhotosEnabled?: boolean;
  // 집 내놓기 접수함이 켜졌는지(WORK_INTAKE_ENABLED, 0012). 옛 응답에는 없을 수 있다.
  intakeEnabled?: boolean;
  administrator: string;
  csrfToken: string | null;
  schemaVersion: number | null;
}

export type CustomerStatus = "consulting" | "contracting" | "completed" | "on_hold";

export interface Customer {
  id: string;
  displayName: string;
  phoneDigits: string | null;
  needs: string;
  status: CustomerStatus;
  lastContactOn: string | null;
  retentionUntil: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface DealEvent {
  id: string;
  dealId: string;
  kind: string;
  dueOn: string;
  title: string;
  source: string;
  doneAt: string | null;
  version: number;
}

export interface CustomerDeal {
  id: string;
  title: string;
  dealType: string;
  status: string;
  role: string;
  version: number;
  updatedAt: string;
  events: DealEvent[];
  // 거래에 붙은 파일(계약서 사본, 단계 4). 옛 응답에는 없을 수 있다.
  files?: CustomerFile[];
}

export interface Note {
  id: string;
  customerId: string | null;
  dealId: string | null;
  body: string;
  source: string;
  fileId: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  // 0011 칸(메모 창고 제목·폴더·즐겨찾기·태그). 옛 응답에는 없을 수 있다.
  title?: string;
  folderId?: string | null;
  starred?: boolean;
  tags?: string[];
  hasBlocks?: boolean;
  // 메모 창고 목록(GET /notes)에만 있는 칸
  photoCount?: number;
  coverFileId?: string | null;
}

// 메모 창고 폴더(0011). 폴더 이름은 화면 글로만 쓰고 주소·브라우저 저장소에 넣지 않는다.
export interface NoteFolder { id: string; name: string; sortOrder: number; version: number; createdAt: string; updatedAt: string; noteCount?: number }
export interface NoteFolderList { items: NoteFolder[]; unfiledCount: number; max: number }
export interface NoteTag { tag: string; count: number }
// 메모 블록(0011). 모양 검사는 서버(worker/work-input.mjs parseNoteBlocks)와 화면 순수 함수(src/lib/work/note-blocks.mjs)가 한다.
export type NoteBlock =
  | { type: "text" | "heading"; text: string }
  | { type: "check"; items: { text: string; done: boolean }[] }
  | { type: "table"; header: boolean; rows: string[][] }
  | { type: "callout"; tone: "note" | "ok" | "bad"; text: string }
  | { type: "divider" }
  | { type: "photo"; fileIds: string[]; caption: string };
export interface NotePhoto { id: string; kind: string; mimeType: string; byteSize: number; caption: string; createdAt: string }
export interface NoteSheet { note: Note & { blocks: NoteBlock[] | null }; photos: NotePhoto[] }

export interface CustomerFile { id: string; kind: string; mimeType: string; byteSize: number; caption: string; dealId: string | null; createdAt: string }
// 손님에 붙인 열린 할 일(0010, 날짜 빠른 순·날짜 없는 줄 맨 뒤, 20개까지). 옛 응답에는 없을 수 있다.
export interface CustomerTask { id: string; title: string; dueOn: string | null; repeat: string; dealId: string | null; version: number }
export interface CustomerDetail { customer: Customer; deals: CustomerDeal[]; notes: Note[]; files: CustomerFile[]; tasks?: CustomerTask[] }
export interface Page<T> { items: T[]; nextCursor: string | null }
// 손님 목록을 초성(예 'ㅇㅎㅈ')으로 찾으면 서버가 최근 고친 손님만 읽었는지(scanLimited)를 함께 준다.
export interface CustomerPage extends Page<Customer> { scanLimited?: boolean }
// 한 칸 찾기(GET /search). 손님 화면은 메모·일정(types=notes,events,appointments)만 묻는다.
export interface SearchPerson { id: string; displayName: string }
export interface SearchNote extends Note { customer: SearchPerson | null }
export interface SearchEvent { id: string; dealId: string; kind: string; dueOn: string; title: string; done: boolean; deal: { id: string; title: string; status: string }; customer: SearchPerson | null }
export interface SearchAppointment { id: string; tag: string; title: string; startsOn: string; startTime: string | null; endTime: string | null; repeatRule: string; on: string }
export interface SearchResult {
  mode: "text" | "initials";
  customers: Customer[];
  notes: SearchNote[];
  events: SearchEvent[];
  appointments: SearchAppointment[];
  more: { customers: boolean; notes: boolean; events: boolean; appointments: boolean };
  scanLimited: boolean;
}
export interface CustomerInput { displayName?: string; phoneDigits?: string | null; needs?: string; status?: CustomerStatus }
// 손님 카드 '새 거래'(POST /work/deals). 참여자는 이 손님 한 명이고, 금액·날짜·규제 칸은 보내지 않아 서버 기본값이 들어간다.
export interface DealCreateInput { title: string; dealType: string; propertyKind: string; scheduleTarget?: string; parties: { customerId: string; role: string }[] }

let sessionPromise: Promise<CustomerSession> | null = null;

export function getCustomerSession({ refresh = false } = {}) {
  if (refresh || !sessionPromise) {
    const next = fetch(`${WORK_API_ROOT}/session`, { headers: { Accept: "application/json" }, credentials: "same-origin", cache: "no-store", redirect: "manual" })
      .then((response) => readEnvelope<CustomerSession>(response));
    sessionPromise = next;
    void next.catch(() => {
      if (sessionPromise === next) sessionPromise = null;
    });
  }
  return sessionPromise;
}

async function read<T>(path: string, query?: URLSearchParams) {
  const search = query && [...query.keys()].length > 0 ? `?${query}` : "";
  const response = await fetch(`${WORK_API_ROOT}${path}${search}`, { headers: { Accept: "application/json" }, credentials: "same-origin", cache: "no-store", redirect: "manual" });
  return readEnvelope<T>(response);
}

async function write<T>(path: string, method: "POST" | "PATCH" | "DELETE", body: unknown) {
  let session = await getCustomerSession();
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (!session.csrfToken) throw new WorkApiError("보안 확인 값이 없습니다.", { code: "CSRF_INVALID" });
    const response = await fetch(`${WORK_API_ROOT}${path}`, {
      method,
      headers: { Accept: "application/json", "Content-Type": "application/json", "X-Admin-CSRF": session.csrfToken },
      credentials: "same-origin",
      cache: "no-store",
      redirect: "manual",
      body: JSON.stringify(body),
    });
    try {
      return await readEnvelope<T>(response);
    } catch (error) {
      if (!(error instanceof WorkApiError) || error.code !== "CSRF_INVALID" || attempt > 0) throw error;
      session = await getCustomerSession({ refresh: true });
    }
  }
  throw new WorkApiError("요청을 처리하지 못했습니다.");
}

const idPath = (id: string) => encodeURIComponent(id);

// 매출장부 화면(work-ledger-client.ts)도 같은 세션·보안 토큰·봉투 해석을 쓴다.
export { read as readWorkData, write as writeWorkData };

export const listCustomers = (query: URLSearchParams) => read<CustomerPage>("/customers", query);
// 찾기 말은 이 요청 주소에만 싣는다(화면 주소·브라우저 저장소에 넣지 않음).
export const searchWork = (query: URLSearchParams) => read<SearchResult>("/search", query);
export const readCustomer = (id: string) => read<CustomerDetail>(`/customers/${idPath(id)}`);
export const createCustomer = (body: CustomerInput) => write<{ customer: Customer }>("/customers", "POST", body);
export const updateCustomer = (id: string, body: CustomerInput & { version: number }) => write<{ customer: Customer }>(`/customers/${idPath(id)}`, "PATCH", body);
export const deleteCustomer = (id: string, confirmName: string) =>
  write<{ deleted: { customers: number; deals: number; notes: number; files: number; tasks?: number }; kept: { notes: number; ledger?: number }; trash?: TrashRef }>(`/customers/${idPath(id)}`, "DELETE", { confirmName });
export const createDeal = (body: DealCreateInput) =>
  write<{ deal: { id: string; title: string; version: number }; parties: { customerId: string; role: string; displayName: string }[] }>("/deals", "POST", body);
export const listNotes = (query: URLSearchParams) => read<Page<Note>>("/notes", query);
// 메모 한 장(블록·이 메모의 사진 목록, 감사 note.view). 메모 한 장 편집 화면만 부른다.
export const getNote = (id: string) => read<NoteSheet>(`/notes/${idPath(id)}`);
// blocks가 있으면 body는 서버가 블록에서 만든다(보내지 않음).
export const createNote = (body: { body?: string; blocks?: NoteBlock[]; title?: string; tags?: string[]; customerId?: string | null; dealId?: string | null; folderId?: string | null }) => write<{ note: Note }>("/notes", "POST", body);
export const updateNote = (id: string, body: { version: number; body?: string; blocks?: NoteBlock[]; title?: string; tags?: string[]; folderId?: string | null; customerId?: string | null }) => write<{ note: Note }>(`/notes/${idPath(id)}`, "PATCH", body);
export const deleteNote = (id: string) => write<{ deleted: boolean; trash?: TrashRef }>(`/notes/${idPath(id)}`, "DELETE", {});
// 즐겨찾기·폴더 옮기기: version을 올리지 않는다(다른 기기에서 고치던 글이 막히지 않게, 설계서 6.18절).
export const updateNoteFlags = (id: string, body: { starred?: boolean; folderId?: string | null }) => write<{ note: Note }>(`/notes/${idPath(id)}/flags`, "PATCH", body);
export const listNoteFolders = () => read<NoteFolderList>("/note-folders");
export const createNoteFolder = (name: string) => write<{ folder: NoteFolder }>("/note-folders", "POST", { name });
export const updateNoteFolder = (id: string, body: { version: number; name?: string; sortOrder?: number }) => write<{ folder: NoteFolder }>(`/note-folders/${idPath(id)}`, "PATCH", body);
export const deleteNoteFolder = (id: string) => write<{ deleted: boolean; movedNotes: number }>(`/note-folders/${idPath(id)}`, "DELETE", {});
export const listNoteTags = () => read<{ items: NoteTag[] }>("/note-tags");
