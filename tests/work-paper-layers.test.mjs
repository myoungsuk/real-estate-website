// 홍보 종이 사진 차례(꾸밈 순서 고침 PR, 사용자 결정 2026-11-30 17:49:16 "이대로, 다음 PR에서 고침"): 넣은 사진은 꾸밈 위·글 아래.
// paintPaperLayers()가 사진이 없으면 한 번, 있으면 "under"(글 빼고) → 사진 → "over"(글만) 차례로 그리는지, 칠하기를 막았다가 꼭 되돌리는지,
// text()가 "under"에서 글을 칠하지 않고 "over"에서는 막기 전 함수로 칠하는지 가짜 canvas로 본다.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const read = (file) => readFile(new URL(`../src/lib/${file}`, import.meta.url), "utf8");
const toModule = (source) => {
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  return `data:text/javascript;base64,${Buffer.from(js).toString("base64")}`;
};
// work-paper-compose.ts가 가져오는 work-card-draw.ts만 data 주소로 바꿔 끼운다(둘 다 다른 파일을 가져오지 않음).
const drawUrl = toModule(await read("work-card-draw.ts"));
const draw = await import(drawUrl);
const compose = await import(toModule((await read("work-paper-compose.ts")).replace(/from "\.\/work-card-draw"/gu, `from "${drawUrl}"`)));

const INK = ["fill", "stroke", "fillRect", "strokeRect", "clearRect", "drawImage", "fillText", "strokeText", "putImageData"];
// 칠하기는 log에 적고, 경로·상태 함수는 그냥 받는 가짜 canvas. 막기는 인스턴스에 함수를 덮으므로 프로토타입 함수는 그대로 남는다.
class FakeCtx {
  constructor() { this.log = []; this.font = ""; this.fillStyle = ""; }
  measureText(value) { return { width: value.length * 10 }; }
  save() { this.log.push("save"); }
  restore() { this.log.push("restore"); }
  beginPath() {}
}
for (const name of INK) FakeCtx.prototype[name] = function paint(...args) { this.log.push(`${name}:${typeof args[0] === "string" ? args[0] : ""}`); };

const photo = { id: "pic1", label: "사진 1", image: { tag: "image" }, w: 360, h: 270 };
const pen = (ctx, layer) => ({ ctx, draw: true, minPx: 999, dy: 0, pad: 72, maxW: 936, ...(layer ? { layer } : {}) });
// 꾸밈(띠) 하나와 글 하나를 그리는 모양.
const shape = (calls) => (p) => {
  calls.push(p.layer ?? "once");
  p.ctx.fillRect(0, 0, 10, 10);
  draw.text(p, "글", 0, 0, { px: 40 });
};

test("사진이 없으면 모양을 한 번만, layer 없이 그린다(넣기 전과 같은 칠하기)", () => {
  for (const [photos, places] of [[undefined, {}], [[], {}], [[photo], {}]]) {
    const ctx = new FakeCtx();
    const calls = [];
    const out = compose.paintPaperLayers(ctx, photos, places, (layer) => pen(ctx, layer), shape(calls));
    assert.deepEqual(calls, ["once"]);
    assert.equal(out.layer, undefined);
    assert.deepEqual(ctx.log, ["fillRect:", "fillText:글"]);
    assert.equal(out.minPx, 40);
  }
});

test("사진이 있으면 꾸밈 → 사진 → 글 차례로 칠하고, 막은 칠하기 함수를 되돌린다", () => {
  const ctx = new FakeCtx();
  const calls = [];
  const out = compose.paintPaperLayers(ctx, [photo], { pic1: { x: 100, y: 200, k: 1 } }, (layer) => pen(ctx, layer), shape(calls));
  assert.deepEqual(calls, ["under", "over"]);
  // under: 띠만 · 사진(save·restore 안) · over: 글만(띠는 막힘).
  assert.deepEqual(ctx.log, ["fillRect:", "save", "drawImage:", "restore", "fillText:글"]);
  assert.equal(out.layer, "over");
  assert.equal(out.minPx, 40);
  for (const name of INK) assert.equal(Object.hasOwn(ctx, name), false, `${name} 되돌림`);
});

test("글 차례에서 오류가 나도 칠하기 함수는 되돌린다", () => {
  const ctx = new FakeCtx();
  assert.throws(() => compose.paintPaperLayers(ctx, [photo], { pic1: { x: 0, y: 0, k: 1 } }, (layer) => pen(ctx, layer), (p) => { if (p.layer === "over") throw new Error("그리기"); }), /그리기/u);
  for (const name of INK) assert.equal(Object.hasOwn(ctx, name), false, `${name} 되돌림`);
  ctx.fillRect(0, 0, 1, 1);
  assert.equal(ctx.log.at(-1), "fillRect:");
});

test("text(): under에서는 글을 칠하지 않고 글자 하한만 세며, over에서는 막힌 canvas에도 막기 전 함수로 칠한다", () => {
  const ctx = new FakeCtx();
  const under = pen(ctx, "under");
  assert.equal(draw.text(under, "가나", 0, 0, { px: 30 }), 30 * 1.35);
  assert.equal(under.minPx, 30);
  assert.deepEqual(ctx.log, []);
  ctx.fillText = () => ctx.log.push("막힘");
  const over = pen(ctx, "over");
  draw.text(over, "가나", 0, 0, { px: 30 });
  assert.deepEqual(ctx.log, ["fillText:가나"]);
  assert.equal(draw.inkOf(over), FakeCtx.prototype);
  assert.equal(draw.inkOf(pen(ctx)), ctx);
  assert.equal(draw.inkOf(under), ctx);
});

test("글자 사이를 띄운 글(spacedText)도 text()와 같이 under에서 빼고 막기 전 함수로 칠한다", async () => {
  const source = await read("work-done-shapes.ts");
  const body = source.slice(source.indexOf("function spacedText"), source.indexOf("\n}", source.indexOf("function spacedText")));
  assert.match(body, /pen\.draw && pen\.layer !== "under"/u);
  assert.match(body, /const paint = inkOf\(pen\)/u);
  assert.match(body, /paint\.fillText\.call\(ctx,/u);
  assert.doesNotMatch(body, /[^.]ctx\.fillText\(/u);
});
