// 메모를 손님 카드로 옮기는 칸의 움직임(손님 찾기 → 고르기 → 옮기기). 메모 창고 목록과 메모 한 장 편집 화면이 같이 쓴다.
// 칸 모양은 src/components/admin/NoteMovePanel.astro. 서버 요청은 work-customers-client.ts의 listCustomers와
// 부르는 쪽이 넘기는 move(updateNote) 둘뿐이다. 찾기 말은 업무 API 요청 주소에만 들어가고 화면 주소·브라우저 저장소에 넣지 않는다.
import { WorkApiError, listCustomers, type Customer } from "./work-customers-client";
import { element, setStatus, statusBadge } from "./work-customers-dom";
import { cleanQuery, customerErrorText, customerListQuery, customerSaveErrorText } from "./work/customers-view.mjs";

export const MOVE_PICK_MAX = 5;

export interface NoteMoveOptions {
  seq: number;
  isBusy: () => boolean;
  setBusy: (busy: boolean) => void;
  // 고른 손님으로 옮긴다(updateNote). 실패하면 throw.
  move: (customerId: string) => Promise<unknown>;
  // 옮긴 뒤 화면 정리. 이 칸의 상태 줄은 건드리지 않는다.
  onMoved: (customer: Customer) => void;
  // 409·404처럼 부르는 쪽이 따로 알리는 실패면 true.
  onStale: (code: string | null) => boolean;
}

const errorCode = (error: unknown) => (error instanceof WorkApiError ? error.code : null);

export function wireNoteMove(panel: HTMLElement, options: NoteMoveOptions) {
  const pick = <T extends HTMLElement>(selector: string) => {
    const found = panel.querySelector<T>(selector);
    if (!found) throw new Error(`손님에게 옮기기 칸이 없습니다: ${selector}`);
    return found;
  };
  const { seq } = options;
  const input = pick<HTMLInputElement>("[data-nt-move-q]");
  const label = pick<HTMLLabelElement>("[data-nt-move-label]");
  const pickBox = pick("[data-nt-move-pick]");
  const go = pick<HTMLButtonElement>("[data-nt-move-go]");
  const status = pick("[data-nt-move-status]");
  input.id = `nt-move-q-${seq}`;
  label.htmlFor = input.id;
  let found: Customer[] = [];
  const chosen = () => pickBox.querySelector<HTMLInputElement>("input:checked")?.value ?? "";
  async function find() {
    const text = cleanQuery(input.value);
    input.value = text;
    if (!text) {
      setStatus(status, "손님 이름이나 전화번호(숫자 3자리 이상)를 넣고 '찾기'를 눌러 주세요.", "error");
      input.focus();
      return;
    }
    setStatus(status, "찾고 있습니다…", "saving");
    try {
      const page = await listCustomers(customerListQuery({ q: text }));
      found = page.items.slice(0, MOVE_PICK_MAX);
      pickBox.replaceChildren(...found.map((customer) => {
        const option = element("label", "cu-move__opt");
        const radio = element("input");
        radio.type = "radio";
        radio.name = `nt-move-${seq}`;
        radio.value = customer.id;
        radio.autocomplete = "off";
        const text = element("span");
        text.append(element("strong", "", customer.displayName), " ", statusBadge(customer.status));
        if (customer.needs) text.append(" ", element("span", "cu-move__needs", customer.needs));
        option.append(radio, text);
        return option;
      }));
      go.disabled = true;
      if (found.length === 0) setStatus(status, "찾는 손님이 없습니다. 손님 목록에서 먼저 손님을 넣어 주세요.", "error");
      else setStatus(status, page.items.length > MOVE_PICK_MAX ? `먼저 찾은 ${MOVE_PICK_MAX}명입니다. 없으면 이름을 더 넣어 찾아 주세요.` : `${found.length}명을 찾았습니다. 옮길 손님을 고르세요.`, "idle");
    } catch (error) {
      setStatus(status, `찾지 못했습니다. ${customerErrorText(errorCode(error))}`, "error");
    }
  }
  pick("[data-nt-move-find]").addEventListener("click", () => void find());
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      void find();
    }
  });
  pickBox.addEventListener("change", () => {
    go.disabled = !chosen();
  });
  go.addEventListener("click", async () => {
    const customerId = chosen();
    const customer = found.find((entry) => entry.id === customerId);
    if (options.isBusy() || !customer) return;
    options.setBusy(true);
    go.disabled = true;
    setStatus(status, "옮기고 있습니다…", "saving");
    try {
      await options.move(customerId);
      options.onMoved(customer);
    } catch (error) {
      const code = errorCode(error);
      if (options.onStale(code)) return;
      setStatus(status, `옮기지 못했습니다. ${customerSaveErrorText(code, error)}`, "error");
      go.disabled = false;
    } finally {
      options.setBusy(false);
    }
  });
  input.focus();
}
