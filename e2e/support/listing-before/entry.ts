// 편집 종이(대조표 13위 PR 5) 전의 매물 안내지·비교표('기본')와 고르는 모양 네 가지(흰 종이·초록 메뉴판·보라 밤·사진 크게) 그리기 고정 사본의 묶음 입구.
// 같은 폴더의 work-listing-card.ts·work-listing-shapes.ts·work-paper-parts.ts·work-card-draw.ts·work/paper-parts.mjs는 b38aa77의 src/lib 파일을 글자 하나 바꾸지 않고 옮겼다.
// 카드 크기(work/listing-paper.mjs)와 처음 문구(work/paper-copy.mjs)만 지금 파일을 다시 내보낸다.
// e2e/admin-listing-edit.spec.mjs가 esbuild로 묶어 화면에 넣고, 편집하지 않은 그림이 나누기 전 PNG와 바이트까지 같은지 견준다. 이 폴더의 사본은 고치지 않는다.
export { renderCompareCard, renderListingCard } from "./work-listing-card";
export { renderListingShape } from "./work-listing-shapes";
