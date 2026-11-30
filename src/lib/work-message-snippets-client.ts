// 안내 문자 화면 '저장한 문구' 칸(중개날개 대조표 12위)이 쓰는 업무 API 호출. 세션·보안 토큰(X-Admin-CSRF)·응답 봉투 해석은
// 손님 화면과 같은 work-customers-client.ts를 쓴다. 문구 제목·본문은 요청 본문에만 싣고 화면 주소·브라우저 저장소·로그에 넣지 않는다.
import { readWorkData, writeWorkData } from "./work-customers-client";

export { WorkApiError, getCustomerSession as getSnippetSession } from "./work-customers-client";

export type SnippetKind = "clause" | "notice";
export interface MessageSnippet { id: string; kind: SnippetKind; title: string; body: string; createdAt: string; updatedAt: string }
export interface SnippetList { items: MessageSnippet[]; version: number; limits: { max: number; titleMax: number; bodyMax: number } }
export interface SnippetInput { kind?: SnippetKind; title?: string; body?: string }

const idPath = (id: string) => encodeURIComponent(id);

export const listSnippets = () => readWorkData<SnippetList>("/message-snippets");
export const createSnippet = (version: number, body: Required<SnippetInput>) => writeWorkData<SnippetList & { item: MessageSnippet }>("/message-snippets", "POST", { version, ...body });
export const updateSnippet = (id: string, version: number, body: SnippetInput) => writeWorkData<SnippetList & { item: MessageSnippet }>(`/message-snippets/${idPath(id)}`, "PATCH", { version, ...body });
export const deleteSnippet = (id: string, version: number) => writeWorkData<SnippetList>(`/message-snippets/${idPath(id)}`, "DELETE", { version });
