// Run: node --test src-tauri/resources/status-save.test.mjs
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";

const SOURCE = readFileSync(new URL("./status-save.js", import.meta.url), "utf8");
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };
const RECT = { left: 0, top: 0, right: 400, bottom: 700, width: 400, height: 700 };

class El {
  constructor(tag) { this.tagName = tag.toUpperCase(); this.children = []; this.style = {}; this.on = {}; this.attrs = {}; this.offsetWidth = 120; }
  append(...c) { for (const e of c) { e.parent = this; this.children.push(e); } }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((e) => e !== this); }
  setAttribute(k, v) { this.attrs[k] = v; }
  attachShadow() { return (this.shadow = new El("shadow")); }
  addEventListener(t, f) { this.on[t] = f; }
  getBoundingClientRect() { return RECT; }
  get firstElementChild() { return this.children[0] || null; }
  click() { this.onclicked?.(this); }
}

function setup({ on = true, src = "blob:x", tag = "img", type = "image/jpeg", msg = {}, deleted = "", saver = true } = {}) {
  const body = new El("body"), downloads = [], native = [];
  let observer;
  const image = new El(tag); image.src = image.currentSrc = src;
  const box = new El("button");
  const inner = new El("div"); box.append(inner);
  const message = { id: { id: "STAT0001" }, ...msg };
  inner.__reactFiber$x = { memoizedProps: {}, return: { memoizedProps: { msg: message } } };
  box.querySelector = (s) => (s === "video" && tag === "video" ? image : null);
  box.querySelectorAll = () => (tag === "img" ? [image] : []);
  const root = new El("div");
  root.querySelector = (s) => (s.includes("status-player-media") ? box : null);
  root.querySelectorAll = () => [];
  let open = true;
  const context = {
    console, location: { origin: "https://web.whatsapp.com" }, __WR_LANG: "es", innerWidth: 1000, Blob,
    sessionStorage: { getItem: () => null, setItem() {} },
    document: {
      body, addEventListener() {}, querySelector: () => (open ? root : null),
      createElement: (t) => { const e = new El(t); if (t === "a") e.onclicked = (a) => downloads.push([a.download, a.href]); return e; },
      createElementNS: (_, t) => new El(t),
    },
    MutationObserver: class { constructor(f) { observer = f; } observe() {} },
    requestAnimationFrame: (f) => { f(); return 0; },
    setInterval: () => 7, clearInterval() {}, setTimeout: (f, ms) => { if (ms < 10000) f(); },
    URL: { createObjectURL: () => "blob:copy", revokeObjectURL() {} },
    fetch: async () => ({ blob: async () => new Blob(["data"], { type }) }),
    __wharustDeleted: (id) => (id === "STAT0001" ? deleted : ""),
    __TAURI__: { core: { invoke: async () => {} } },
    require: () => (saver ? { FileSaver: { downloadAsync: async (o) => { native.push(o.msg); } } } : null),
  };
  context.window = context;
  vm.runInNewContext(SOURCE.replace("__WHARUST_STATUS_SAVE__", String(on)), context);
  observer();
  const bar = () => body.children[0]?.shadow.children[1];
  return { context, downloads, native, message, observer, bar, close() { open = false; observer(); }, button: () => bar().children[1], tag: () => bar().children[0], body };
}

test("the button saves the picture on screen as a file", async () => {
  const p = setup();
  assert.equal(p.button().children[1].textContent, "Guardar estado");
  p.button().on.click();
  await settle();
  assert.equal(p.downloads.length, 1);
  assert.match(p.downloads[0][0], /^Estado de WhatsApp \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.jpg$/);
  assert.deepEqual(p.native, []);
  assert.equal(p.button().disabled, false);
});

test("videos keep their type; streamed ones use WhatsApp's own download", async () => {
  const p = setup({ tag: "video", type: "video/mp4" });
  p.button().on.click(); await settle();
  assert.match(p.downloads[0][0], /\.mp4$/);
  const q = setup({ tag: "video", src: "https://web.whatsapp.com/stream/video?key=1" });
  q.button().on.click(); await settle();
  assert.deepEqual(q.downloads, []);
  assert.deepEqual(q.native, [q.message]);
});

test("a source that is not the media is not saved", async () => {
  const p = setup({ type: "text/html", saver: false });
  p.button().on.click(); await settle();
  assert.deepEqual(p.downloads, []);
});

test("view-once media gets no button", () => {
  assert.equal(setup({ msg: { isViewOnce: true } }).button().style.display, "none");
});

test("a deleted status shows its label, even with the button off", () => {
  const p = setup({ on: false, deleted: "Eliminado por el remitente" });
  assert.equal(p.tag().textContent, "Eliminado por el remitente");
  assert.equal(p.tag().style.display, "");
  assert.equal(p.button().style.display, "none");
});

test("the switch applies at once and closing the viewer removes everything", () => {
  const p = setup({ on: false });
  p.context.__wharustSetStatusSave(true);
  assert.equal(p.button().style.display, "");
  assert.equal(p.body.children.length, 1);
  p.close();
  p.context.__wharustSetStatusSave(true);
  assert.equal(p.body.children.length, 0);
});
