// 메모 한 장 편집 화면의 사진 블록·'블록에 넣지 않은 사진' 칸(중개날개 대조표 11위 PR 5, 설계서 6.18절 '메모 사진 화면').
// 사용자 답 2026-11-30 "저장 규칙 그대로 (추천)": 사진은 고르고 '신분증·주민번호 없음 확인, 올리기'를 누르면 바로 서버에 올라가지만,
// 블록에 그 사진 ID를 적는 것은 '메모 저장'을 누를 때다. 저장하지 않고 떠나면 그 사진은 '블록에 넣지 않은 사진'으로 남는다.
// - 서버 요청은 work-files-client.ts 한 곳(올리기·미리보기·지우기). 그림은 <img src>로 같은 출처 주소만 쓰고 blob: 주소를 쓰지 않는다.
// - 사진은 화면에서 다시 저장해(work-photo-dom.ts preparePhoto: 방향 반영·EXIF·GPS 빠짐) 보낸다. 원래 파일과 파일 이름은 보내지 않는다.
// - 못 올린 사진은 화면 메모리에만 두고 '다시 올리기'(같은 SHA-256)로 다시 보낸다. 설명·메모 글은 주소·브라우저 저장소에 넣지 않는다.
// - 크게 보기는 원본(/content, 감사 file.download)을 누를 때만 받는다. 목록 그림은 미리보기(/thumb)만 쓰고 없으면 글자 자리표.
import { WorkApiError, type NotePhoto } from "./work-customers-client";
import { element, setStatus } from "./work-customers-dom";
import { deleteFile, fileContentUrl, fileThumbUrl, uploadNotePhoto, uploadThumb } from "./work-files-client";
import { PhotoPrepareError, preparePhoto, previewCanvas, type PreparedPhoto } from "./work-photo-dom";
import { customerErrorText } from "./work/customers-view.mjs";
import { NOTE_BLOCK_LIMITS } from "./work/note-blocks.mjs";
import {
  NOTE_PHOTOS_MAX,
  NOTE_PHOTO_BLOCK_MAX,
  PHOTO_DELETED_TEXT,
  dropPhotoId,
  photoBlockCountText,
  photoPickBlockedText,
  photoPickOverText,
  photoPickRoom,
  placePhoto,
  placedPhotoIds,
  unplacedPhotos,
  unplacedTitleText,
} from "./work/note-photos.mjs";
import { PHOTO_ERROR_TEXTS, PHOTO_GO_LABEL, isUploadRetryable, photoAtText, prepareErrorText, uploadFailText, uploadedText } from "./work/photo-view.mjs";

type Block = Record<string, any> & { type: string; fileIds?: string[] };
type ItemState = "ready" | "busy" | "fail";
interface Pending { prepared: PreparedPhoto; state: ItemState; code: string | null }
type Say = { text: string; state: "idle" | "saving" | "success" | "error" };

export interface NotePhotosOptions {
  // 파일 고르기 칸·크게 보기 창을 붙일 곳(화면 안 한 곳)
  host: HTMLElement;
  // '블록에 넣지 않은 사진' 칸(오른쪽 '이 메모' 안)
  side: HTMLElement;
  blocks: () => Block[];
  selected: () => number;
  // 블록을 바꾼 뒤 다시 그리기(편집기 set). focus는 그 블록의 칸으로.
  setBlocks: (next: Block[], focus?: { index: number; field?: string }) => void;
  // 글만 바뀌었을 때(설명 칸)
  onChange: () => void;
}

const MESSAGE_FIELD = "photo-msg";
const codeOf = (error: unknown) => (error instanceof WorkApiError ? error.code : null);
const photoErrorText = (code: string | null) => (code && PHOTO_ERROR_TEXTS[code as keyof typeof PHOTO_ERROR_TEXTS]) || customerErrorText(code ?? "");
const extraUploadText = (code: string | null) => {
  if (code === "NOTE_PHOTOS_DISABLED") return "메모 사진이 꺼져 있어 올리지 않았습니다.";
  if (code === "FILE_LIMIT_REACHED") return `한 메모에는 사진을 ${NOTE_PHOTOS_MAX}장까지 올릴 수 있습니다.`;
  if (code === "NOT_FOUND") return "메모를 찾지 못했습니다. 다른 화면에서 지웠을 수 있습니다.";
  return null;
};

function smallButton(text: string, field: string, className = "work-secondary-button ne-btn") {
  const node = element("button", className, text);
  node.type = "button";
  node.dataset.neField = field;
  return node;
}

export function createNotePhotos(options: NotePhotosOptions) {
  let noteId: string | null = null;
  let enabled = false;
  let photos: NotePhoto[] = [];
  let busy = false;
  let pickFor: Block | null = null;
  let confirmId: string | null = null;
  const pending = new Map<Block, Pending[]>();
  const said = new Map<Block, Say>();
  let sideSay: Say = { text: "", state: "idle" };

  // ── 파일 고르기 칸(바로 찍기는 뒤 카메라, 사진첩은 여러 장) ──
  const camera = element("input", "sr-only");
  camera.type = "file";
  camera.accept = "image/*";
  camera.setAttribute("capture", "environment");
  camera.tabIndex = -1;
  camera.setAttribute("aria-hidden", "true");
  camera.dataset.nePhotoInput = "camera";
  const album = element("input", "sr-only");
  album.type = "file";
  album.accept = "image/jpeg,image/png,image/webp,image/heic,image/heif";
  album.multiple = true;
  album.tabIndex = -1;
  album.setAttribute("aria-hidden", "true");
  album.dataset.nePhotoInput = "album";

  // ── 크게 보기 창(원본을 누를 때만 받음) ──
  const view = element("dialog", "ne-view");
  view.setAttribute("aria-labelledby", "ne-view-title");
  const viewTitle = element("h2", "ne-view__title", "사진 크게 보기");
  viewTitle.id = "ne-view-title";
  const viewWait = element("p", "ne-view__wait", "사진을 불러오고 있습니다…");
  const viewImage = element("img", "ne-view__img");
  viewImage.hidden = true;
  const viewMeta = element("p", "nt-hint ne-view__meta");
  const viewClose = smallButton("닫기", "view-close");
  view.append(viewTitle, viewWait, viewImage, viewMeta, viewClose);
  let viewBack: HTMLElement | null = null;
  viewImage.addEventListener("load", () => {
    viewImage.hidden = false;
    viewWait.hidden = true;
  });
  viewImage.addEventListener("error", () => {
    if (!view.open) return;
    viewWait.hidden = false;
    viewWait.textContent = "사진을 불러오지 못했습니다. '닫기'를 누른 뒤 다시 열어 주세요.";
  });
  view.addEventListener("close", () => {
    viewImage.removeAttribute("src");
    viewImage.hidden = true;
    if (viewBack?.isConnected) viewBack.focus();
  });
  viewClose.addEventListener("click", () => view.close());
  options.host.append(camera, album, view);

  function openView(id: string, from: HTMLElement) {
    const photo = photos.find((item) => item.id === id);
    viewBack = from;
    viewWait.hidden = false;
    viewWait.textContent = "사진을 불러오고 있습니다…";
    viewImage.hidden = true;
    viewImage.alt = photo ? `사진 원본 · ${photoAtText(photo.createdAt)}` : "사진 원본";
    viewMeta.textContent = photo ? `${photoAtText(photo.createdAt)} 올림` : "";
    viewImage.src = fileContentUrl(id);
    view.showModal();
    viewClose.focus();
  }

  const indexOf = (block: Block) => options.blocks().indexOf(block);
  function redraw(block: Block | null, field?: string) {
    const index = block ? indexOf(block) : -1;
    options.setBlocks(options.blocks(), index >= 0 && field ? { index, field } : undefined);
    renderSide();
  }

  function thumbImage(id: string) {
    const image = element("img");
    image.alt = "";
    image.loading = "lazy";
    image.decoding = "async";
    image.width = 240;
    image.height = 240;
    // 미리보기가 없거나(404) 읽지 못하면 글자 자리표(원본을 대신 받지 않음)
    image.addEventListener("error", () => image.replaceWith(element("span", "ne-pthumb__none", "미리보기 없음")), { once: true });
    image.src = fileThumbUrl(id);
    return image;
  }

  // 사진 한 장 칸: 그림(누르면 크게 보기) + '블록에서 빼기'(블록이 있을 때) + '지우기'(묻고 지움).
  function photoItem(id: string, at: number, total: number, block: Block | null) {
    const item = element("li", "ne-pitem");
    item.dataset.nePhoto = id;
    const open = element("button", "ne-pthumb");
    open.type = "button";
    open.dataset.neField = `photo-open-${id}`;
    open.setAttribute("aria-label", `사진 크게 보기 · ${total}장 중 ${at + 1}번째`);
    open.append(thumbImage(id));
    open.addEventListener("click", () => openView(id, open));
    item.append(open);
    const row = element("div", "ne-pitem__ctl");
    if (confirmId === id) {
      const ask = element("p", "ne-pitem__ask", "이 사진을 지울까요? 휴지통으로 옮기고 7일 뒤 자동으로 영구 삭제됩니다.");
      const go = smallButton("지우기", `photo-delete-go-${id}`, "work-secondary-button ne-btn ne-btn--danger");
      go.disabled = busy;
      go.addEventListener("click", () => void removePhoto(id, block));
      const cancel = smallButton("그만두기", `photo-delete-cancel-${id}`);
      cancel.addEventListener("click", () => {
        confirmId = null;
        block ? redraw(block, `photo-delete-${id}`) : renderSide(`photo-delete-${id}`);
      });
      row.append(ask, go, cancel);
    } else {
      if (block) {
        const out = smallButton("블록에서 빼기", `photo-out-${id}`);
        out.addEventListener("click", () => {
          block.fileIds = (block.fileIds ?? []).filter((fileId: string) => fileId !== id);
          said.set(block, { text: "사진을 블록에서 뺐습니다. 사진은 '블록에 넣지 않은 사진'에 남습니다.", state: "success" });
          redraw(block, MESSAGE_FIELD);
        });
        row.append(out);
      } else {
        const place = smallButton("블록에 넣기", `photo-place-${id}`);
        place.disabled = placedPhotoIds(options.blocks()).length >= NOTE_PHOTOS_MAX;
        place.addEventListener("click", () => placeUnplaced(id));
        row.append(place);
      }
      const del = smallButton("지우기", `photo-delete-${id}`, "work-secondary-button ne-btn ne-btn--danger");
      del.disabled = busy;
      del.addEventListener("click", () => {
        confirmId = id;
        block ? redraw(block, `photo-delete-go-${id}`) : renderSide(`photo-delete-go-${id}`);
      });
      row.append(del);
    }
    item.append(row);
    return item;
  }

  async function removePhoto(id: string, block: Block | null) {
    if (busy) return;
    busy = true;
    const target = block;
    try {
      await deleteFile(id);
      photos = photos.filter((photo) => photo.id !== id);
      confirmId = null;
      dropPhotoId(options.blocks(), id);
      if (target) said.set(target, { text: PHOTO_DELETED_TEXT, state: "success" });
      else sideSay = { text: "✓ 사진을 휴지통으로 옮겼습니다.", state: "success" };
    } catch (error) {
      const code = codeOf(error);
      const text = `사진을 지우지 못했습니다. ${photoErrorText(code)}`;
      if (target) said.set(target, { text, state: "error" });
      else sideSay = { text, state: "error" };
    } finally {
      busy = false;
    }
    if (target && indexOf(target) >= 0) redraw(target, MESSAGE_FIELD);
    else {
      redraw(null);
      renderSide("side-msg");
    }
  }

  function placeUnplaced(id: string) {
    const result = placePhoto(options.blocks(), options.selected(), id);
    if (!result) {
      sideSay = { text: `블록에 넣은 사진이 모두 ${NOTE_PHOTOS_MAX}장이라 더 넣지 못합니다. 사진 블록에서 몇 장을 빼 주세요.`, state: "error" };
      renderSide("side-msg");
      return;
    }
    sideSay = { text: "", state: "idle" };
    const placed = result.blocks[result.index];
    said.set(placed, { text: "사진을 블록에 넣었습니다. '메모 저장'을 눌러야 남습니다.", state: "success" });
    options.setBlocks(result.blocks, { index: result.index, field: MESSAGE_FIELD });
    renderSide();
  }

  // ── 고르기 → 다시 저장(준비) → 확인 → 올리기 ──
  function startPick(block: Block, from: "camera" | "album") {
    if (busy || !noteId || !enabled) return;
    pickFor = block;
    (from === "camera" ? camera : album).click();
  }

  async function handlePicked(input: HTMLInputElement) {
    const chosen = [...(input.files ?? [])];
    // 같은 사진을 다시 골라도 change가 오게 바로 비운다(파일 이름은 어디에도 남기지 않음).
    input.value = "";
    const block = pickFor;
    pickFor = null;
    if (!block || chosen.length === 0 || indexOf(block) < 0) return;
    const room = photoPickRoom(block, photos.length);
    if (room <= 0) return;
    const over = chosen.length > room ? photoPickOverText(chosen.length, room) : "";
    const take = chosen.slice(0, room);
    busy = true;
    said.set(block, { text: take.length > 1 ? `사진 ${take.length}장을 준비하고 있습니다…` : "사진을 준비하고 있습니다…", state: "saving" });
    redraw(block, MESSAGE_FIELD);
    const ready: Pending[] = [];
    const failed = new Map<string, number>();
    for (const file of take) {
      try {
        ready.push({ prepared: await preparePhoto(file), state: "ready", code: null });
      } catch (error) {
        const code = error instanceof PhotoPrepareError ? error.code : "ENCODE_FAILED";
        failed.set(code, (failed.get(code) ?? 0) + 1);
      }
    }
    busy = false;
    const problems = [over, ...[...failed].map(([code, n]) => prepareErrorText(code, take.length > 1 ? n : 1))].filter(Boolean).join(" ");
    if (ready.length > 0) pending.set(block, ready);
    said.set(block, { text: problems, state: problems ? "error" : "idle" });
    if (indexOf(block) >= 0) redraw(block, ready.length > 0 ? "photo-go" : MESSAGE_FIELD);
  }
  camera.addEventListener("change", () => void handlePicked(camera));
  album.addEventListener("change", () => void handlePicked(album));

  async function upload(block: Block) {
    const items = pending.get(block);
    if (!items || busy || !noteId) return;
    const id = noteId;
    busy = true;
    for (const item of items) if (item.state === "fail" && isUploadRetryable(item.code ?? undefined)) item.state = "ready";
    let uploadedNow = 0;
    let stopCode: string | null = null;
    const done = new Set<Pending>();
    for (const item of items) {
      if (item.state !== "ready") continue;
      if (stopCode) break;
      item.state = "busy";
      said.set(block, { text: `올리는 중… ${items.length}장 중 ${uploadedNow + 1}번째`, state: "saving" });
      if (indexOf(block) >= 0) redraw(block);
      try {
        const { file } = await uploadNotePhoto(item.prepared.blob, { kind: "property_photo", noteId: id, sha256: item.prepared.sha256 });
        // 미리보기는 원본이 들어간 뒤에 보낸다. 실패해도 사진은 올라간 것이므로 '못 올림'으로 보지 않는다.
        if (item.prepared.thumb) await uploadThumb(file.id, item.prepared.thumb.blob, item.prepared.thumb.sha256).catch(() => undefined);
        photos.push({ id: file.id, kind: file.kind, mimeType: file.mimeType, byteSize: file.byteSize, caption: file.caption, createdAt: file.createdAt });
        // 블록 자리가 남으면 그 블록에, 아니면(그사이 다른 사진을 넣었으면) '블록에 넣지 않은 사진'으로 둔다.
        if ((block.fileIds ?? []).length < NOTE_PHOTO_BLOCK_MAX && placedPhotoIds(options.blocks()).length < NOTE_PHOTOS_MAX) {
          block.fileIds = [...(block.fileIds ?? []), file.id];
        }
        done.add(item);
        uploadedNow += 1;
      } catch (error) {
        item.state = "fail";
        item.code = codeOf(error);
        if (item.code === "NOTE_PHOTOS_DISABLED") enabled = false;
        if (item.code === "NOTE_PHOTOS_DISABLED" || item.code === "FILE_LIMIT_REACHED" || item.code === "NOT_FOUND") stopCode = item.code;
      }
    }
    busy = false;
    const left = items.filter((item) => !done.has(item));
    for (const item of left) if (item.state === "busy") item.state = "ready";
    if (left.length === 0) pending.delete(block);
    else pending.set(block, left);
    const failedItems = left.filter((item) => item.state === "fail");
    const doneText = uploadedNow > 0 ? `${uploadedText(uploadedNow)} '메모 저장'을 눌러야 블록에 남습니다.` : "";
    if (failedItems.length > 0) {
      const code = failedItems[0].code;
      const lead = extraUploadText(code) ?? uploadFailText(code, customerErrorText);
      said.set(block, { text: `${doneText ? `${doneText} ` : ""}! 사진 ${failedItems.length}장을 올리지 못했습니다. ${lead} 못 올린 사진은 이 화면에만 남아 있어, 화면을 닫거나 새로 고치면 없어집니다.`, state: "error" });
    } else {
      said.set(block, { text: doneText, state: "success" });
    }
    if (indexOf(block) >= 0) redraw(block, MESSAGE_FIELD);
    else renderSide();
  }

  function cancelPending(block: Block) {
    pending.delete(block);
    said.set(block, { text: "", state: "idle" });
    redraw(block, "photo-album");
  }

  // ── 사진 블록 칸 그리기(편집기가 다시 그릴 때마다 불림) ──
  function renderBlock(block: Block, index: number, box: HTMLElement) {
    const ids: string[] = (block.fileIds ?? []).filter((id: string) => photos.some((photo) => photo.id === id) || !noteId);
    box.append(element("p", "ne-photo__n", photoBlockCountText(block)));
    if (ids.length > 0) {
      const grid = element("ol", "ne-pgrid");
      grid.setAttribute("aria-label", `${index + 1}번째 블록 사진`);
      ids.forEach((id, at) => grid.append(photoItem(id, at, ids.length, block)));
      box.append(grid);
    }
    const items = pending.get(block) ?? [];
    if (items.length > 0) {
      const panel = element("div", "ne-pend");
      panel.setAttribute("role", "group");
      panel.setAttribute("aria-label", "올릴 사진 확인");
      panel.setAttribute("aria-busy", String(busy));
      const list = element("ol", "ne-pgrid ne-pgrid--pend");
      items.forEach((item, at) => {
        const li = element("li", `ne-pitem ne-pitem--${item.state}`);
        li.append(previewCanvas(item.prepared, `올릴 사진 ${at + 1}`));
        li.append(element("span", "ne-pitem__state", item.state === "busy" ? "올리는 중…" : item.state === "fail" ? "✕ 못 올림" : "올릴 사진"));
        list.append(li);
      });
      const warn = element("p", "ph-warn");
      warn.append(element("strong", "", "신분증·주민등록증·주민번호가 보이는 서류는 올리지 마세요."), " 사진 속 글자는 가려지지 않습니다.");
      const failed = items.some((item) => item.state === "fail");
      const retryable = items.some((item) => item.state === "fail" && isUploadRetryable(item.code ?? undefined));
      const go = smallButton(failed ? "다시 올리기" : PHOTO_GO_LABEL, "photo-go", "work-primary-button ne-btn");
      go.disabled = busy || !enabled;
      go.hidden = failed && !retryable;
      go.addEventListener("click", () => void upload(block));
      const cancel = smallButton(failed ? "못 올린 사진 버리기" : "그만두기", "photo-cancel");
      cancel.disabled = busy;
      cancel.addEventListener("click", () => cancelPending(block));
      const row = element("div", "ne-pend__btns");
      row.append(go, cancel);
      panel.append(list, warn, row);
      box.append(panel);
    }
    const room = photoPickRoom(block, photos.length, items.length);
    const blocked = items.length > 0 ? "" : photoPickBlockedText({ enabled, saved: Boolean(noteId), room, photoCount: photos.length, block });
    if (items.length === 0 && !blocked) {
      const pick = element("div", "ne-pend__btns");
      const shoot = smallButton("바로 찍기", "photo-camera");
      shoot.disabled = busy;
      shoot.addEventListener("click", () => startPick(block, "camera"));
      const choose = smallButton("사진첩에서 고르기", "photo-album");
      choose.disabled = busy;
      choose.addEventListener("click", () => startPick(block, "album"));
      pick.append(shoot, choose);
      box.append(pick);
    } else if (blocked) {
      box.append(element("p", "ne-hint", blocked));
    }
    const caption = element("input", "ne-ed ne-photo__cap");
    caption.type = "text";
    caption.maxLength = NOTE_BLOCK_LIMITS.caption;
    caption.value = String(block.caption ?? "");
    caption.placeholder = "사진 설명(없어도 됨)";
    caption.autocomplete = "off";
    caption.setAttribute("aria-label", "사진 설명");
    caption.dataset.neField = "caption";
    caption.addEventListener("input", () => {
      block.caption = caption.value;
      options.onChange();
    });
    box.append(caption);
    const message = said.get(block) ?? { text: "", state: "idle" };
    const status = element("p", "admin-form-status ne-photo__msg");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    status.tabIndex = -1;
    status.dataset.neField = MESSAGE_FIELD;
    setStatus(status, message.text, message.state);
    box.append(status);
  }

  // ── '블록에 넣지 않은 사진 n장'(저장하지 않고 떠났거나 블록에서 뺐거나 휴지통에서 되살린 사진) ──
  function renderSide(focusField?: string) {
    const loose = unplacedPhotos(options.blocks(), photos);
    const nodes: HTMLElement[] = [];
    if (loose.length > 0) {
      nodes.push(element("h3", "ne-side__sub", unplacedTitleText(loose.length)));
      nodes.push(element("p", "nt-hint", "'블록에 넣기'는 고른 사진 블록 끝에, 고른 사진 블록이 없으면 고른 블록 아래에 새 사진 블록으로 넣습니다."));
      const grid = element("ol", "ne-pgrid ne-pgrid--side");
      loose.forEach((photo, at) => grid.append(photoItem(photo.id, at, loose.length, null)));
      nodes.push(grid);
    }
    const status = element("p", "admin-form-status");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    status.tabIndex = -1;
    status.dataset.neField = "side-msg";
    setStatus(status, sideSay.text, sideSay.state);
    nodes.push(status);
    options.side.replaceChildren(...nodes);
    options.side.hidden = loose.length === 0 && !sideSay.text;
    if (focusField) options.side.querySelector<HTMLElement>(`[data-ne-field="${CSS.escape(focusField)}"]`)?.focus();
  }

  return {
    // 메모를 열 때(처음·저장 뒤·다시 불러오기). 화면 메모리의 못 올린 사진·알림은 버린다.
    setNote(id: string | null, list: NotePhoto[], on: boolean) {
      noteId = id;
      photos = [...list];
      enabled = on;
      confirmId = null;
      pending.clear();
      said.clear();
      sideSay = { text: "", state: "idle" };
      renderSide();
    },
    renderBlock,
    renderSide: () => renderSide(),
    photos: () => photos,
    enabled: () => enabled && Boolean(noteId),
    // 아직 올리지 않은(또는 못 올린) 사진이 있는지: 떠날 때 묻고, 저장을 막는다.
    // 편집기에서 뺀 블록에 붙은 사진은 세지 않는다('되돌리기'로 블록이 돌아오면 다시 셈).
    hasPending: () => [...pending].some(([block, items]) => items.length > 0 && indexOf(block) >= 0),
    isBusy: () => busy,
    // 저장이 400(blocks)일 때 메모를 다시 읽은 사진 목록으로 바꾼다.
    replacePhotos(list: NotePhoto[]) {
      photos = [...list];
      renderSide();
    },
  };
}
