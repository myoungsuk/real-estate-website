import { promoBlockReason, promoSelection } from "./realprice-promo.mjs";
import { complexQuery } from "./realprice-complex-view.mjs";

// 홍보물 화면(promo)과 실거래가 목록 오른쪽 미리보기 칸(D-3, 1221px 이상)이 같이 쓰는 세 규칙만 둔다(2026-11-23 대장 조건).
// ① 담은 거래는 화면 메모리 값을 믿지 않고 ids로 다시 읽는다(업무 API trades?ids=).
// ② 다시 읽은 거래 가운데 해제된 거래는 뺀다(promoSelection, 뺀 건수는 notices로 알림).
// ③ 사무소 명시사항이 비었거나 넣을 거래·받은 시각이 없으면 만들지 않는다(promoBlockReason).
// read는 화면이 넘기는 업무 API 읽기 함수(readWork)다. 실패는 그대로 던져 화면이 자기 문장으로 알린다.
export async function loadPromoTrades(read, ids, office) {
  const data = await read("/realprice/trades", `ids=${ids.join(",")}`);
  const selection = promoSelection(data);
  const input = { items: selection.items, receivedAt: selection.receivedAt, office };
  return { selection, input, blocked: promoBlockReason(input) };
}

// 최근 거래('넣을 것'의 '최근 거래', 2026-11-30): 담은 매매마다 단지 상세(업무 API realprice/complex?apt=&area=)를 단지·전용면적이 같은 것끼리 한 번만 부른다.
// cache는 화면이 넘기는 메모리 Map(요청 글 → 고른 면적 자료)이고, 이미 받은 것은 다시 부르지 않는다(브라우저 저장·주소 없음).
// 돌려주는 값: recent(거래 ID → 고른 면적 자료, promoCards의 recent), failed(최근 거래를 불러오지 못한 매매 수). 실패는 캐시에 넣지 않아 다음에 다시 묻는다.
export async function loadPromoRecent(read, items, cache = new Map()) {
  /** @type {Record<string, unknown>} */
  const recent = {};
  let failed = 0;
  for (const item of items) {
    if (item?.kind !== "sale") continue;
    const query = complexQuery(item.aptSeq, item.areaM2);
    if (!query || !query.includes("&area=")) continue;
    if (!cache.has(query)) {
      try {
        const data = await read("/realprice/complex", query);
        cache.set(query, data?.available === true ? data.area ?? null : null);
      } catch {
        failed += 1;
        continue;
      }
    }
    recent[item.tradeKey] = cache.get(query);
  }
  return { recent, failed };
}
