// 메모 사진(중개날개 대조표 11위 PR 5, 설계서 6.18절 '메모 사진 화면')의 순수 함수.
// 사진은 고르면 바로 서버에 올라가지만 블록에 그 사진 ID를 적는 것은 '메모 저장'을 누를 때다(사용자 답 2026-11-30 "저장 규칙 그대로 (추천)").
// 그래서 어느 블록에도 없는 이 메모의 사진('블록에 넣지 않은 사진')을 따로 셈한다. 서버 한도(worker/work-input.mjs)와 같은 값을 쓴다.
// 사진 ID(UUID)만 다루고, 설명·메모 글은 화면 주소·브라우저 저장소에 넣지 않는다.

export const NOTE_PHOTO_BLOCK_MAX = 6; // 사진 블록 하나에 넣는 사진(서버 parseNoteBlocks fileIds 0 ~ 6)
export const NOTE_PHOTOS_MAX = 30; // 한 메모에 올리는 사진(서버 NOTE_PHOTOS_MAX, 블록 전체 사진 ID도 30개까지)

const photoBlocks = (blocks) => (blocks ?? []).filter((block) => block?.type === "photo");

/** 블록에 들어간 사진 ID(순서대로, 같은 ID는 한 번). @param {any[]} blocks */
export function placedPhotoIds(blocks) {
  const seen = new Set();
  for (const block of photoBlocks(blocks)) for (const id of block.fileIds ?? []) seen.add(id);
  return [...seen];
}

/** 이 메모 사진 가운데 어느 블록에도 없는 것(올린 순서 그대로). @template {{ id: string }} T @param {any[]} blocks @param {T[]} photos @returns {T[]} */
export function unplacedPhotos(blocks, photos) {
  const placed = new Set(placedPhotoIds(blocks));
  return (photos ?? []).filter((photo) => !placed.has(photo.id));
}

/**
 * 사진 블록 하나에 지금 더 올릴 수 있는 장수: 블록 남은 칸(6장)과 메모 남은 장수(30장) 가운데 작은 쪽.
 * pending = 이미 골라 두고 아직 올리지 않은 장수(이 블록 몫).
 * @param {{ fileIds?: string[] }} block @param {number} photoCount 이 메모에 올라간 사진 수 @param {number} [pending]
 */
export function photoPickRoom(block, photoCount, pending = 0) {
  const inBlock = (block?.fileIds ?? []).length + pending;
  return Math.max(0, Math.min(NOTE_PHOTO_BLOCK_MAX - inBlock, NOTE_PHOTOS_MAX - photoCount - pending));
}

// 아래 셋은 블록 객체를 새로 만들지 않고 그 블록의 fileIds만 바꾼다(화면이 블록 객체에 붙여 둔 '올리는 중' 사진이 따라가게).

/** 블록 어디에서든 사진 ID 하나를 뺀다(사진을 지운 뒤). 뺐으면 true. @param {any[]} blocks @param {string} id */
export function dropPhotoId(blocks, id) {
  let dropped = false;
  for (const block of photoBlocks(blocks)) {
    if (!(block.fileIds ?? []).includes(id)) continue;
    block.fileIds = block.fileIds.filter((fileId) => fileId !== id);
    dropped = true;
  }
  return dropped;
}

/** 이 메모 사진 목록에 없는 ID를 블록에서 뺀다(다른 화면에서 지운 사진). 뺀 수를 함께 준다. @param {any[]} blocks @param {{ id: string }[]} photos */
export function dropMissingPhotoIds(blocks, photos) {
  const owned = new Set((photos ?? []).map((photo) => photo.id));
  let removed = 0;
  for (const block of photoBlocks(blocks)) {
    const kept = (block.fileIds ?? []).filter((id) => owned.has(id));
    removed += (block.fileIds ?? []).length - kept.length;
    block.fileIds = kept;
  }
  return removed;
}

/**
 * '블록에 넣기': 고른 블록이 자리가 남은 사진 블록이면 그 블록 끝에, 아니면 고른 블록 바로 아래(없으면 맨 끝)에 새 사진 블록을 만들어 넣는다.
 * 블록 전체 사진이 30장이면 넣지 않는다(null). 돌려주는 값: { blocks, index }(사진이 들어간 블록 자리).
 * @param {any[]} blocks @param {number} selected @param {string} id
 */
export function placePhoto(blocks, selected, id) {
  if (placedPhotoIds(blocks).includes(id)) return null;
  if (placedPhotoIds(blocks).length >= NOTE_PHOTOS_MAX) return null;
  const next = [...(blocks ?? [])];
  const current = selected >= 0 && selected < next.length ? next[selected] : null;
  if (current?.type === "photo" && (current.fileIds ?? []).length < NOTE_PHOTO_BLOCK_MAX) {
    current.fileIds = [...(current.fileIds ?? []), id];
    return { blocks: next, index: selected };
  }
  const at = current ? selected + 1 : next.length;
  next.splice(at, 0, { type: "photo", fileIds: [id], caption: "" });
  return { blocks: next, index: at };
}

/** 사진 블록 머리 글 "사진 2 / 6장" @param {{ fileIds?: string[] }} block */
export const photoBlockCountText = (block) => `사진 ${(block?.fileIds ?? []).length} / ${NOTE_PHOTO_BLOCK_MAX}장`;

/**
 * 사진 블록에서 '바로 찍기'·'사진첩에서 고르기'를 못 할 때 까닭(할 수 있으면 "").
 * @param {{ enabled: boolean, saved: boolean, room: number, photoCount: number, block: { fileIds?: string[] } }} state
 */
export function photoPickBlockedText({ enabled, saved, room, photoCount, block }) {
  if (!enabled) return "메모 사진은 아직 켜지지 않았습니다. 올려 둔 사진은 보기·빼기·지우기만 됩니다.";
  if (!saved) return "사진은 메모를 저장한 뒤 넣을 수 있습니다. 먼저 '메모 저장'을 눌러 주세요.";
  if (room > 0) return "";
  if (photoCount >= NOTE_PHOTOS_MAX) return `한 메모에는 사진을 ${NOTE_PHOTOS_MAX}장까지 올릴 수 있습니다. 쓰지 않는 사진을 지운 뒤 올려 주세요.`;
  if ((block?.fileIds ?? []).length >= NOTE_PHOTO_BLOCK_MAX) return `사진 블록 하나에는 ${NOTE_PHOTO_BLOCK_MAX}장까지 넣습니다. 사진 블록을 하나 더 넣어 주세요.`;
  return "";
}

/** 고른 장수가 넣을 수 있는 장수보다 많을 때 문장 @param {number} chosen @param {number} room */
export function photoPickOverText(chosen, room) {
  return `${chosen.toLocaleString("ko-KR")}장을 골랐지만 이 블록에는 ${room.toLocaleString("ko-KR")}장만 더 넣을 수 있습니다. 앞의 ${room.toLocaleString("ko-KR")}장만 준비합니다.`;
}

/** '이 메모' 칸 제목 "블록에 넣지 않은 사진 3장" @param {number} count */
export const unplacedTitleText = (count) => `블록에 넣지 않은 사진 ${count.toLocaleString("ko-KR")}장`;

/** 저장 전 검사: 블록 전체 사진이 30장을 넘거나 같은 사진이 두 번 들어갔는지(서버 400 blocks를 먼저 막음). @param {any[]} blocks */
export function photoBlocksProblem(blocks) {
  const all = photoBlocks(blocks).flatMap((block) => block.fileIds ?? []);
  if (new Set(all).size !== all.length) return "photo_duplicate";
  if (all.length > NOTE_PHOTOS_MAX) return "photo_too_many";
  if (photoBlocks(blocks).some((block) => (block.fileIds ?? []).length > NOTE_PHOTO_BLOCK_MAX)) return "photo_block_full";
  return null;
}

/** 사진을 지운 뒤 알림 */
export const PHOTO_DELETED_TEXT = "✓ 사진을 휴지통으로 옮기고 블록에서 뺐습니다. 블록을 바꾼 것은 '메모 저장'을 눌러야 남습니다.";
/** 저장이 400(blocks)이라 다시 읽어 지워진 사진을 뺐을 때 @param {number} count */
export const missingPhotosText = (count) => `다른 화면에서 지운 사진 ${count.toLocaleString("ko-KR")}장을 블록에서 뺐습니다. '메모 저장'을 다시 눌러 주세요.`;
/** 올리지 않은 사진이 있어 저장을 막을 때 */
export const PENDING_BLOCKS_SAVE_TEXT = "아직 올리지 않은 사진이 있습니다. 사진을 올리거나 '그만두기'를 누른 뒤 저장해 주세요.";
