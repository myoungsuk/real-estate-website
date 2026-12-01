// 공개 '집 내놓기' 화면(/sell/)이 부르는 접수 API(설계서 23.5절)를 이 파일 한 곳에서만 부른다.
// 입력값은 요청 본문에만 싣고, 주소·브라우저 저장소·로그에는 넣지 않는다.

export type IntakeCheck =
  | { kind: "open"; siteKey: string; complexSlug: string | null }
  | { kind: "closed" } // 404: 없는 코드·끈 포스터·켜기 전(화면에서 가르지 않음)
  | { kind: "error" }; // 네트워크·5xx 등 확인하지 못함

export type IntakeSendResult =
  | { kind: "sent" }
  | { kind: "invalid"; code: string; fields: string[] } // 400
  | { kind: "failed"; status: number; code: string }; // 400 밖의 모든 실패(전화·문자 안내)

const base = "/api/intake/";

async function readJson(response: Response): Promise<Record<string, unknown> | null> {
  try {
    const value: unknown = await response.json();
    return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function errorCode(json: Record<string, unknown> | null) {
  const error = json?.error;
  if (error && typeof error === "object" && typeof (error as { code?: unknown }).code === "string") return (error as { code: string }).code;
  return typeof json?.code === "string" ? json.code : "";
}

function errorFields(json: Record<string, unknown> | null) {
  const error = json?.error as { fields?: unknown } | undefined;
  const fields = error?.fields ?? json?.fields;
  return Array.isArray(fields) ? fields.filter((field): field is string => typeof field === "string") : [];
}

export async function checkIntakeCode(code: string): Promise<IntakeCheck> {
  let response: Response;
  try {
    response = await fetch(`${base}${encodeURIComponent(code)}`, { headers: { Accept: "application/json" }, cache: "no-store", credentials: "omit" });
  } catch {
    return { kind: "error" };
  }
  if (response.status === 404) return { kind: "closed" };
  const json = response.ok ? await readJson(response) : null;
  if (!json || json.ok !== true || typeof json.siteKey !== "string" || json.siteKey === "") return { kind: "error" };
  return { kind: "open", siteKey: json.siteKey, complexSlug: typeof json.complexSlug === "string" && json.complexSlug ? json.complexSlug : null };
}

export async function sendIntake(code: string, body: Record<string, unknown>): Promise<IntakeSendResult> {
  let response: Response;
  try {
    response = await fetch(`${base}${encodeURIComponent(code)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      credentials: "omit",
    });
  } catch {
    return { kind: "failed", status: 0, code: "NETWORK" };
  }
  const json = await readJson(response);
  if (response.status === 201 && json?.ok === true) return { kind: "sent" };
  if (response.status === 400) return { kind: "invalid", code: errorCode(json), fields: errorFields(json) };
  return { kind: "failed", status: response.status, code: errorCode(json) };
}
