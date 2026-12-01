// 접수함 '포스터' 칸의 A4 포스터 틀(IntakePoster.astro)을 고른 포스터 값으로 채운다. 서버 요청·브라우저 저장은 없다.
// QR은 외부 서비스·라이브러리 없이 src/lib/work/qr.mjs로 만들고 SVG 네모로 그린다(인쇄해도 칸 끝이 번지지 않음).
import { encodeQr } from "./work/qr.mjs";

const QUIET = 4;

/** 주소 → SVG 한 줄 path와 한 변 칸 수(둘레 밝은 칸 4줄 포함) */
export function qrSvgPath(url: string) {
  const symbol = encodeQr(url);
  const side = symbol.size + QUIET * 2;
  const path = symbol.modules
    .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x + QUIET} ${y + QUIET}h1v1h-1z` : "")))
    .join("");
  return { side, path, version: symbol.version };
}

export interface PosterFill {
  url: string;
  complexName: string | null;
  tearStrips: boolean;
  mgmtStamp: boolean;
}

export function fillIntakePoster(poster: HTMLElement, fill: PosterFill) {
  const { side, path } = qrSvgPath(fill.url);
  const svg = poster.querySelector<SVGSVGElement>("[data-ip-qr]");
  const rect = svg?.querySelector("rect");
  const qrPath = poster.querySelector<SVGPathElement>("[data-ip-qr-path]");
  if (!svg || !rect || !qrPath) throw new Error("포스터 QR 칸이 없습니다.");
  svg.setAttribute("viewBox", `0 0 ${side} ${side}`);
  svg.setAttribute("aria-label", `집 내놓기 접수 QR (${fill.url.replace(/^https?:\/\//u, "")})`);
  rect.setAttribute("width", String(side));
  rect.setAttribute("height", String(side));
  qrPath.setAttribute("d", path);
  const complex = poster.querySelector("[data-ip-complex]");
  if (complex) complex.textContent = fill.complexName ?? "";
  poster.dataset.kind = fill.complexName ? "elevator" : "door";
  poster.dataset.tear = fill.tearStrips ? "on" : "off";
  poster.dataset.permit = fill.mgmtStamp ? "on" : "off";
}
