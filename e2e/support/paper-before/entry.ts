// 끌어 옮기기(대조표 13위 PR 3) 전의 거래 완료 네 모양(흰 종이·초록 카드·영수증·도장)·대표 소개 세 모양 그리기 고정 사본의 묶음 입구.
// 같은 폴더의 work-done-shapes.ts·work-intro-card.ts·work-paper-parts.ts·work-card-draw.ts·work/paper-parts.mjs는 master 4fc54b4의 src/lib 파일을 글자 하나 바꾸지 않고 옮겼다.
// 글·크기 상수(work/promo-paper.mjs·paper-copy.mjs·intro-paper.mjs)와 '기본' 갈래(work-done-card.ts)만 지금 파일을 다시 내보낸다.
// e2e/admin-paper-edit-shapes.spec.mjs가 esbuild로 묶어 화면에 넣고, 편집하지 않은 그림이 나누기 전 PNG와 바이트까지 같은지 견준다. 이 폴더의 사본은 고치지 않는다.
export { renderDoneShape } from "./work-done-shapes";
export { renderIntroCard } from "./work-intro-card";
