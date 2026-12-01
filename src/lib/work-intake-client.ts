// 집 내놓기 접수함 화면(/admin/work/intake/, 설계서 23.7절)과 휴지통·대시보드의 접수 칸이 부르는 업무 API.
// 세션·보안 토큰(X-Admin-CSRF)·응답 봉투 해석은 손님 화면과 같은 work-customers-client.ts를 쓴다.
// 이름·전화·소재지·동·호수·남긴 말은 브라우저 저장소·화면 주소·로그에 남기지 않는다. 화면 주소에는 접수 UUID만 싣는다.
import { readWorkData, writeWorkData } from "./work-customers-client";

export { WorkApiError, getCustomerSession as getIntakeSession } from "./work-customers-client";

export type IntakeStatus = "new" | "contacted" | "held" | "moved";
export type IntakeSource = "poster" | "site";

// 목록 줄(호수 글은 싣지 않고 있는지만 hasHo로, 소재지는 앞 20자, 전화는 끝 4자리, 남긴 말 없음).
// '통화 때 물어볼 것' 개수는 화면이 askListFor로 센다(서버는 세지 않음).
export interface IntakeListItem {
  id: string;
  status: IntakeStatus;
  source: IntakeSource;
  posterId: string | null;
  posterLabel: string | null;
  ownerName: string;
  phoneLast4: string;
  dealKind: string;
  complexSlug: string | null;
  place: string;
  dong: string;
  hasHo: boolean;
  tenure: string;
  areaClass: number | null;
  priceMan: number | null;
  rentMan: number | null;
  moveWhen: string;
  callTime: string;
  customerId: string | null;
  createdAt: string;
  daysLeft: number;
  version: number;
}
export interface IntakeCounts { new: number; contacted: number; held: number; moved: number }
export interface IntakePage { items: IntakeListItem[]; nextCursor: string | null; counts: IntakeCounts; spamThisMonth: number }

// 접수 한 건(GET /intake/:id). 손님으로 옮긴 뒤에는 개인 칸이 비어 있다(23.8절).
export interface Intake {
  id: string;
  status: IntakeStatus;
  source: IntakeSource;
  posterId: string | null;
  posterLabel: string | null;
  phoneDigits: string | null;
  ownerName: string;
  dealKind: string;
  complexSlug: string | null;
  place: string;
  dong: string;
  ho: string;
  tenure: string;
  areaClass: number | null;
  priceMan: number | null;
  rentMan: number | null;
  moveWhen: string;
  callTime: string;
  message: string;
  noticeAckAt?: string | null;
  customerId: string | null;
  createdAt: string;
  updatedAt: string;
  daysLeft: number;
  version: number;
}
export interface SameCustomer { id: string; displayName: string }
export interface IntakeSheet { intake: Intake; sameCustomers: SameCustomer[] }
export interface IntakeTrashed { deletedAt: string; purgeAfter: string }

export interface IntakeMoveBody {
  version: number;
  target: "new" | "existing";
  customerId?: string;
  displayName?: string;
  makeDeal: boolean;
  deal?: { title: string; dealType: string; propertyKind: string; scheduleTarget?: string; propertyLabel: string };
}

export interface Poster {
  id: string;
  label: string;
  url: string;
  active: boolean;
  complexSlug: string | null;
  tearStrips: boolean;
  mgmtStamp: boolean;
  receivedCount: number;
  lastReceivedAt: string | null;
  codeChangedAt: string | null;
  version: number;
}
export interface SiteIntake { enabled: boolean; receivedCount: number; lastReceivedAt: string | null }
export interface PosterList { items: Poster[]; site: SiteIntake }
export interface PosterInput { label?: string; complexSlug?: string | null; tearStrips?: boolean; mgmtStamp?: boolean; active?: boolean }

export interface IntakeTrashItem { id: string; label: string; deletedAt: string; purgeAfter: string; daysLeft: number; reason: "user" | "expired" | "spam" }
export interface IntakeTrashPage { items: IntakeTrashItem[]; nextCursor: string | null }

const idPath = (id: string) => encodeURIComponent(id);
const versionQuery = (version: number) => new URLSearchParams({ version: String(version) });

export const listIntakes = (query: URLSearchParams) => readWorkData<IntakePage>("/intake", query);
export const readIntake = (id: string) => readWorkData<IntakeSheet>(`/intake/${idPath(id)}`);
export const updateIntakeStatus = (id: string, version: number, status: IntakeStatus) =>
  writeWorkData<{ intake: Intake }>(`/intake/${idPath(id)}`, "PATCH", { version, status });
export const moveIntake = (id: string, body: IntakeMoveBody) => writeWorkData<{ customerId: string; dealId?: string }>(`/intake/${idPath(id)}/move`, "POST", body);
export const deleteIntake = (id: string, version: number) => writeWorkData<IntakeTrashed>(`/intake/${idPath(id)}?${versionQuery(version)}`, "DELETE", {});
export const markIntakeSpam = (id: string, version: number) => writeWorkData<IntakeTrashed>(`/intake/${idPath(id)}/spam`, "POST", { version });

export const listIntakeTrash = (query: URLSearchParams) => readWorkData<IntakeTrashPage>("/intake/trash", query);
export const restoreIntake = (id: string) => writeWorkData<{ intake: Intake }>(`/intake/${idPath(id)}/restore`, "POST", {});
export const purgeIntake = (id: string, confirm: string) => writeWorkData<{ purged: boolean }>(`/intake/${idPath(id)}/purge`, "DELETE", { confirm });

export const listPosters = () => readWorkData<PosterList>("/intake/posters");
export const createPoster = (body: PosterInput & { label: string; tearStrips: boolean; mgmtStamp: boolean }) =>
  writeWorkData<{ poster: Poster }>("/intake/posters", "POST", body);
export const updatePoster = (id: string, body: PosterInput & { version: number }) => writeWorkData<{ poster: Poster }>(`/intake/posters/${idPath(id)}`, "PATCH", body);
export const rotatePoster = (id: string, version: number) => writeWorkData<{ poster: Poster }>(`/intake/posters/${idPath(id)}/rotate`, "POST", { version });
export const deletePoster = (id: string, version: number) => writeWorkData<{ deleted: boolean }>(`/intake/posters/${idPath(id)}?${versionQuery(version)}`, "DELETE", {});
export const updateSiteIntake = (enabled: boolean) => writeWorkData<{ site: SiteIntake }>("/intake/site", "PATCH", { enabled });
