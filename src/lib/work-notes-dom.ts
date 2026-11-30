// 메모 창고 목록 화면(대조표 11위 화면 PR 1)의 칸 그리기. 서버 요청은 하지 않는다(요청은 work-customers-client.ts 한 곳).
// 제목·글·폴더 이름·태그는 textContent로만 넣고(HTML로 넣지 않음), 주소·브라우저 저장소에 넣지 않는다.
import type { Note } from "./work-customers-client";
import { element } from "./work-customers-dom";
import { fileThumbUrl } from "./work-files-client";
import { noteClamps, noteFlagsOf, noteWhenText } from "./work/notes-view.mjs";

let bodySeq = 0;

// 폴더 줄·폴더 목록의 단추 한 개. 고른 단추는 aria-pressed(✓ 글자와 남색 바탕, 색만으로 알리지 않음).
export function folderButton(className: string, key: string, label: string, count: number | null, pressed: boolean) {
  const button = element("button", className);
  button.type = "button";
  button.dataset.ntView = key;
  button.setAttribute("aria-pressed", String(pressed));
  button.append(element("span", "nt-chip__label", label));
  if (count !== null) {
    const n = element("span", "nt-n");
    n.append(element("span", "sr-only", " 메모 "), String(count.toLocaleString("ko-KR")), element("span", "sr-only", "개"));
    button.append(n);
  }
  return button;
}

// 태그 알약 한 개("#84㎡ 3"). 고른 태그는 aria-pressed.
export function tagButton(tag: string, count: number | null, pressed: boolean) {
  const button = element("button", "nt-chip nt-chip--tag");
  button.type = "button";
  button.dataset.ntTag = tag;
  button.setAttribute("aria-pressed", String(pressed));
  button.append(element("span", "nt-chip__label", `#${tag}`));
  if (count !== null) {
    const n = element("span", "nt-n");
    n.append(element("span", "sr-only", " 메모 "), String(count.toLocaleString("ko-KR")), element("span", "sr-only", "개"));
    button.append(n);
  }
  return button;
}

export function setStar(button: HTMLButtonElement, starred: boolean) {
  button.setAttribute("aria-pressed", String(starred));
  button.setAttribute("aria-label", starred ? "즐겨찾기 끄기" : "즐겨찾기 켜기");
  button.textContent = starred ? "★" : "☆";
}

/**
 * 메모 카드: 미리보기 사진(블록에서 처음 나오는 사진이 있으면)·제목(있으면)·글(길면 두 줄 + '전체 보기')·☆/★·사진 수·태그·시각.
 * 미리보기 사진은 미리보기 사본(/thumb, 감사 없음)만 쓰고, 없거나 읽지 못하면 그림 자리를 지운다(카드마다 원본을 받으면 감사가 카드 수만큼 쌓임).
 * 단추 칸(.cu-actions)은 화면이 붙인다.
 */
export function noteCard(note: Note, today: string, sort: string) {
  const flags = noteFlagsOf(note);
  const row = element("li", "cu-memo cu-memo--inbox nt-card");
  row.dataset.ntNote = note.id;
  const head = element("div", "nt-card__head");
  const text = element("div", "nt-card__text");
  if (flags.title) text.append(element("h3", "nt-card__title", flags.title));
  const body = element("p", "cu-memo__body nt-card__body", note.body);
  body.id = `nt-body-${++bodySeq}`;
  text.append(body);
  if (noteClamps(note.body)) {
    body.classList.add("is-clamped");
    const toggle = element("button", "admin-text-link cu-linkbtn nt-card__more", "전체 보기");
    toggle.type = "button";
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-controls", body.id);
    toggle.addEventListener("click", () => {
      const open = body.classList.toggle("is-clamped") === false;
      toggle.setAttribute("aria-expanded", String(open));
      toggle.textContent = open ? "접기" : "전체 보기";
    });
    text.append(toggle);
  }
  const star = element("button", "nt-star");
  star.type = "button";
  star.dataset.ntStar = "";
  setStar(star, flags.starred);
  if (note.coverFileId) {
    head.classList.add("nt-card__head--photo");
    const cover = element("img", "nt-card__cover");
    cover.alt = "";
    cover.width = 64;
    cover.height = 64;
    cover.loading = "lazy";
    cover.decoding = "async";
    cover.addEventListener("error", () => {
      cover.remove();
      head.classList.remove("nt-card__head--photo");
    }, { once: true });
    cover.src = fileThumbUrl(note.coverFileId);
    head.append(cover);
  }
  head.append(text, star);

  const meta = element("p", "nt-card__meta");
  if (flags.photoCount > 0) meta.append(element("span", "", `사진 ${flags.photoCount}장`));
  for (const tag of flags.tags) meta.append(element("span", "nt-tag", `#${tag}`));
  meta.append(element("span", "nt-card__at", noteWhenText(note, today, sort)));
  row.append(head, meta);
  return { row, star };
}
