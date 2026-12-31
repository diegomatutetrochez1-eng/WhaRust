// Run: node --test src-tauri/resources/appearance.test.mjs
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";

const SOURCE = readFileSync(new URL("./appearance.js", import.meta.url), "utf8");

function page({ css = "", origin = "https://web.whatsapp.com", storage = new Map(), html = true, blocked = false } = {}) {
  const listeners = {}, observers = [];
  const root = { children: [], appendChild(e) { e.parent = this; this.children.push(e); } };
  const document = {
    documentElement: html ? root : null,
    head: null,
    getElementById: (id) => root.children.find((e) => e.id === id) || null,
    createElement: () => ({ id: "", textContent: "", remove() { root.children.splice(root.children.indexOf(this), 1); } }),
    addEventListener: (type, fn) => { listeners[type] = fn; },
  };
  const deny = () => { throw new Error("denied"); };
  const context = {
    document,
    location: { origin },
    sessionStorage: blocked ? { getItem: deny, setItem: deny } : {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, v),
    },
    MutationObserver: class {
      constructor(fn) { this.fn = fn; observers.push(this); }
      observe() { this.on = true; }
      disconnect() { this.on = false; }
    },
  };
  context.window = context;
  vm.runInNewContext(SOURCE.replace("__WHARUST_APPEARANCE_CSS__", JSON.stringify(css)), context);
  return { context, document, root, listeners, observers, storage, styles: () => root.children.map((e) => e.textContent) };
}

test("the stylesheet is in the page from the start", () => {
  assert.deepEqual(page({ css: ":root{--a:1}" }).styles(), [":root{--a:1}"]);
});

test("nothing is added when nothing is customised", () => {
  assert.deepEqual(page().styles(), []);
});

test("it waits for <html> on WebView2 and then stops watching", () => {
  const p = page({ css: "x{}", html: false });
  assert.deepEqual(p.styles(), []);
  p.document.documentElement = p.root;
  p.observers[0].fn();
  assert.deepEqual(p.styles(), ["x{}"]);
  assert.equal(p.observers[0].on, false);
});

test("a change replaces the stylesheet, and an empty one removes it", () => {
  const p = page({ css: "a{}" });
  p.context.__wharustSetAppearance("b{}");
  assert.deepEqual(p.styles(), ["b{}"]);
  p.context.__wharustSetAppearance("");
  assert.deepEqual(p.styles(), []);
});

test("a change survives a reload, also back to the original look", () => {
  const p = page({ css: "a{}" });
  p.context.__wharustSetAppearance("b{}");
  assert.deepEqual(page({ css: "a{}", storage: p.storage }).styles(), ["b{}"]);
  p.context.__wharustSetAppearance("");
  assert.deepEqual(page({ css: "a{}", storage: p.storage }).styles(), []);
});

test("it works without storage", () => {
  const p = page({ css: "a{}", blocked: true });
  p.context.__wharustSetAppearance("b{}");
  assert.deepEqual(p.styles(), ["b{}"]);
});

test("other origins are left alone", () => {
  const p = page({ css: "a{}", origin: "https://example.com" });
  assert.deepEqual(p.styles(), []);
  assert.equal(p.context.__wharustSetAppearance, undefined);
});
