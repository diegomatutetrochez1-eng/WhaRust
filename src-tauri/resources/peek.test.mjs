// Run: node --test src-tauri/resources/peek.test.mjs
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";

const SOURCE = readFileSync(new URL("./peek.js", import.meta.url), "utf8");
const settle = () => new Promise((r) => setImmediate(r));

class El {
  constructor(tag) { this.tag = tag; this.children = []; this.className = ""; this.style = {}; this.dataset = {}; this.isConnected = true; this.offsetWidth = 340; this.offsetHeight = 300; this.classList = { add: (c) => { this.className += " " + c; }, contains: (c) => this.className.split(" ").includes(c) }; }
  append(...c) { for (const e of c) { e.parent = this; this.children.push(e); } }
  remove() { this.parent.children = this.parent.children.filter((e) => e !== this); }
  setAttribute() {}
  attachShadow() { return (this.shadow = new El("shadow")); }
  get text() { return (this.textContent || "") + this.children.map((c) => c.text).join("|"); }
  all(cls) { return [...(this.classList.contains(cls) ? [this] : []), ...this.children.flatMap((c) => c.all(cls))]; }
}

function setup({ on = true, ms = 600, rows = [], chat = {}, locked = false, blur = false, table, storage = new Map(), origin = "https://web.whatsapp.com" } = {}) {
  const listeners = {}, docListeners = {}, modules = new Set(), queries = [], logs = [];
  let timers = [], id = 0;
  const wid = { server: "c.us", toString: () => "1@c.us" };
  const theChat = Object.freeze({ id: wid, unreadCount: 2, formattedTitle: "Ana", ...chat });
  const pane = new El("pane");
  const makeRow = (c) => {
    const row = new El("row"), leaf = new El("leaf");
    leaf.firstElementChild = null;
    leaf.__reactFiber$x = { memoizedProps: {}, return: { memoizedProps: { chat: c }, return: { stateNode: pane } } };
    row.querySelector = (sel) => (sel.includes("cell-frame") ? leaf : null);
    row.closest = (sel) => (sel === "#pane-side" ? pane : row);
    return row;
  };
  const body = new El("body"), root = new El("html");
  if (blur) root.dataset.wrPrivacy = "on";
  const context = {
    location: { origin }, innerWidth: 1200, innerHeight: 800, console,
    document: { body, documentElement: root, hidden: false, getElementById: (i) => (i === "pane-side" ? pane : null), createElement: (t) => new El(t), addEventListener: (t, f) => { docListeners[t] = f; } },
    addEventListener: (t, f) => { (listeners[t] ||= []).push(f); },
    setTimeout: (fn, delay) => { timers.push({ id: ++id, fn, delay }); return id; },
    clearTimeout: (n) => { timers = timers.filter((t) => t.id !== n); },
    sessionStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
    __WR_LANG: "es",
    __TAURI__: { core: { invoke: async (c, a) => { logs.push(a.msg); } } },
    require: (name) => {
      modules.add(name);
      const only = (o) => new Proxy(o, { get(t, k) { if (!(k in t)) throw new Error(`${name}.${String(k)} must not be used`); return t[k]; } });
      return only({
        WAWebSchemaMessage: { getMessageTable: () => only({ between: table || (async (...a) => { queries.push(a); return rows; }) }) },
        WAWebDBMessageUtils: { beginningOfChat: (w) => w + "_/", endOfChat: (w) => w + "_g" },
        WAWebDBMessageSerialization: { messageFromDbRow: ({ msgRowOpaqueData, ...row }) => {
          if (!msgRowOpaqueData) throw new Error("not a row");
          return { ...row, ...msgRowOpaqueData, id: { fromMe: row.id.startsWith("true_"), remote: wid } };
        } },
        WAWebChatGetters: { getIsLocked: () => locked },
        WAWebCollections: { Contact: { get: (w) => ({ "5@c.us": { name: "Luis" } })[w] } },
      }[name]);
    },
  };
  context.window = context;
  vm.runInNewContext(SOURCE.replace("__WHARUST_PEEK__", JSON.stringify({ on, ms })), context);
  const fire = (type, e = {}) => (listeners[type] || []).forEach((f) => f(e));
  return {
    context, makeRow, row: makeRow(theChat), fire, docListeners, modules, queries, logs, storage,
    over: (target, extra) => fire("pointermove", { target, clientX: 200, clientY: 300, buttons: 0, pointerType: "mouse", ...extra }),
    timers: () => timers,
    async elapse() { const due = timers; timers = []; due.forEach((t) => t.fn()); await settle(); await settle(); },
    card: () => body.children[0]?.shadow.children[1],
  };
}
// A row as the table returns it: text fields are packed, not on the row.
const msg = (type, { body, caption, ...over } = {}) => ({ id: "false_1@c.us_X", type, t: 1700000000, msgRowOpaqueData: { body, caption }, ...over });

test("resting on a chat shows its messages, oldest first", async () => {
  const p = setup({ rows: [msg("chat", { body: "segundo", id: "true_1@c.us_B" }), msg("chat", { body: "primero" })] });
  p.over(p.row);
  assert.equal(p.timers()[0].delay, 600);
  assert.equal(p.card(), undefined);
  await p.elapse();
  assert.deepEqual(p.card().all("text").map((e) => e.textContent), ["primero", "segundo"]);
  assert.deepEqual(p.card().all("m").map((e) => e.className), ["m", "m mine"]);
  assert.equal(p.card().all("name")[0].textContent, "Ana");
  assert.equal(p.card().all("unread")[0].textContent, "Sin leer: 2");
});

test("it only runs one read query, on the chat's own range", async () => {
  const p = setup({ rows: [msg("chat", { body: "x" })] });
  p.over(p.row);
  await p.elapse();
  assert.equal(p.queries.length, 1);
  const [index, low, high, options] = p.queries[0];
  assert.deepEqual([[...index], low, high], [["internalId"], "1@c.us_/", "1@c.us_g"]);
  assert.equal(options.reverse, true);
  assert.deepEqual([...p.modules].sort(), ["WAWebChatGetters", "WAWebDBMessageSerialization", "WAWebDBMessageUtils", "WAWebSchemaMessage"]);
});

test("the source never names anything that opens, marks or loads a chat", () => {
  const code = SOURCE.replace(/^\s*\/\/.*$/gm, "");
  assert.doesNotMatch(code, /seen|openChat|loadEarlier|msgFind|markRead|\.click\(|dispatchEvent|fetch\(|bulk|\.set\(/i);
});

test("leaving hides the card, and leaving early never shows it", async () => {
  const p = setup({ rows: [msg("chat", { body: "x" })] });
  const outside = { closest: () => null };
  p.over(p.row); p.over(outside);
  await p.elapse();
  assert.equal(p.queries.length, 0);
  p.over(p.row); await p.elapse();
  assert.ok(p.card());
  p.over(outside);
  assert.equal(p.card(), undefined);
});

test("leaving while messages are being read drops them", async () => {
  let finish;
  const p = setup({ table: () => new Promise((r) => { finish = r; }) });
  p.over(p.row); await p.elapse();
  p.over({ closest: () => null });
  finish([msg("chat", { body: "x" })]);
  await settle();
  assert.equal(p.card(), undefined);
});

test("a click, a key or a scroll dismisses it until another row", async () => {
  for (const type of ["pointerdown", "keydown", "wheel"]) {
    const p = setup({ rows: [msg("chat", { body: "x" })] });
    p.over(p.row); await p.elapse();
    p.fire(type);
    assert.equal(p.card(), undefined, type);
    p.over(p.row);
    assert.equal(p.timers().length, 0, type);
    p.over(p.makeRow({ id: { server: "g.us" }, unreadCount: 0 }));
    assert.equal(p.timers().length, 1, type);
  }
});

test("nothing for touch, pressed buttons, locked chats, channels or with the privacy blur", async () => {
  const p = setup();
  p.over(p.row, { pointerType: "touch" }); p.over(p.row, { buttons: 1 });
  assert.equal(p.timers().length, 0);
  for (const opts of [{ locked: true }, { blur: true }, { chat: { id: { server: "newsletter" } } }]) {
    const q = setup({ rows: [msg("chat", { body: "x" })], ...opts });
    q.over(q.row); await q.elapse();
    assert.equal(q.queries.length, 0, JSON.stringify(opts));
    assert.equal(q.card(), undefined);
  }
});

test("notices are skipped, media is labelled and thumbnails never shown as text", async () => {
  const p = setup({ rows: [
    msg("gp2"), msg("e2e_notification"), msg("reaction"), msg("protocol"),
    msg("image", { body: "BASE64" }), msg("ptt", { duration: "65", body: "BASE64" }), msg("revoked"),
    msg("image", { isViewOnce: true, caption: "secreto" }),
    msg("chat", { body: "caducado", expiredTimestamp: 5 }),
  ] });
  p.over(p.row); await p.elapse();
  assert.deepEqual(p.card().all("text").map((e) => e.textContent),
    ["👁 Mensaje para ver una sola vez", "🚫 Mensaje eliminado", "🎤 Mensaje de voz · 1:05", "📷 Foto"]);
});

test("a row that cannot be unpacked is skipped, the rest is shown", async () => {
  const p = setup({ rows: [{ id: "x", type: "chat", body: "roto" }, msg("chat", { body: "bien" })] });
  p.over(p.row); await p.elapse();
  assert.deepEqual(p.card().all("text").map((e) => e.textContent), ["bien"]);
});

test("at most ten messages, with senders and mentions named in groups", async () => {
  const p = setup({ rows: Array.from({ length: 30 }, () => msg("chat", { body: "hola @5", author: "5@c.us", mentionedJidList: ["5@c.us"] })) });
  p.over(p.row); await p.elapse();
  assert.equal(p.card().all("text").length, 10);
  assert.equal(p.card().all("text")[0].textContent, "hola @Luis");
  assert.deepEqual(p.card().all("from").map((e) => e.textContent), ["Luis"]);
});

test("settings apply at once and survive a reload", async () => {
  const p = setup({ on: false });
  p.over(p.row);
  assert.equal(p.timers().length, 0);
  p.context.__wharustSetPeek(true, 900);
  p.over(p.row);
  assert.equal(p.timers()[0].delay, 900);
  p.context.__wharustSetPeek(false, 900);
  assert.equal(p.timers().length, 0);
  const q = setup({ on: true, storage: p.storage });
  q.over(q.row);
  assert.equal(q.timers().length, 0);
});

test("if WhatsApp changes, nothing breaks and the log carries no content", async () => {
  const p = setup({ table: async () => { throw new TypeError("private text"); } });
  p.over(p.row); await p.elapse();
  assert.equal(p.card(), undefined);
  assert.deepEqual(p.logs, ["peek: message table not readable: TypeError"]);
  const q = setup();
  q.over(q.makeRow(null)); await q.elapse();
  assert.deepEqual(q.logs, ["peek: row without a recognizable chat"]);
});

test("other origins are left alone", () => {
  assert.equal(setup({ origin: "https://example.com" }).context.__wharustSetPeek, undefined);
});
