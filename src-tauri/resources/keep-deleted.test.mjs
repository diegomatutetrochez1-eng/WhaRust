// Run: node --test src-tauri/resources/keep-deleted.test.mjs
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";

const SOURCE = readFileSync(new URL("./keep-deleted.js", import.meta.url), "utf8");
const UPSELL = readFileSync(new URL("./upsell.js", import.meta.url), "utf8");
const settle = () => new Promise((r) => setImmediate(r));

const wid = (s) => ({ server: s.split("@")[1], toString: () => s });
const key = (remote, id, { participant, fromMe = false } = {}) => {
  const k = { fromMe, remote: wid(remote), id, participant: participant && wid(participant) };
  k.toString = () => [fromMe, remote, id, participant].filter((v) => v !== undefined).join("_");
  return k;
};
const ANA = "1555@c.us", GROUP = "99@g.us", STATUS = "status@broadcast";
const T = 1_700_000_000;

function setup({ on = true, rows = {}, models = {}, marks = [], upsell = false, storage = new Map(), broken = false } = {}) {
  const calls = [], passed = { db: [], outcome: [], ui: [], status: [] };
  const defined = {};
  const context = {
    console, location: { origin: "https://web.whatsapp.com" }, __WR_LANG: "es",
    sessionStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
    document: { body: null, addEventListener: (_, f) => { context.ready = f; } },
    MutationObserver: class { observe() {} },
    requestAnimationFrame: () => 1,
    __TAURI__: { core: { invoke: async (cmd, args) => { calls.push([cmd, { ...args }]); return cmd === "deleted_marks" ? marks : undefined; } } },
    require: (name) => {
      if (broken) throw new Error("gone");
      return {
        WAWebLidMigrationUtils: { toCommonAddressingMode: (a, b) => [a, b], getAlternateMsgKey: () => undefined },
        WAWebRevoke: { isWithinRevokeWindow: ({ revokedMsgTimestamp, revokeTimestamp }) => revokeTimestamp - revokedMsgTimestamp <= 1000 },
        WAWebSchemaMessage: { getMessageTable: () => ({ bulkGet: async (ids, decrypt) => { assert.equal(decrypt, false); return ids.map((i) => rows[i]); } }) },
        WAWebMsgCollection: { MsgCollection: { get: (k) => models[String(k)] } },
      }[name];
    },
  };
  context.window = context;
  vm.createContext(context);
  if (upsell) vm.runInContext(UPSELL, context);
  vm.runInContext(SOURCE.replace("__WHARUST_KEEP__", String(on)), context);
  // WhatsApp's loader appears later and passes the exports object last.
  context.__d = function (name, deps, factory) { const x = {}; factory({}, null, null, null, {}, x, x); defined[name] = x; };
  context.__d("WAWebDBProcessRevokeMsgs", [], (a, b, c, d, e, f, x) => {
    x.processRevokeMsgs = async (l) => { passed.db.push(...l); };
    x.processRevokeMsgsAndGetCleanupEligibleKeys = async (l) => { passed.db.push(...l); return new Map(l.map((i) => [String(i.revokeMsgKey), "k"])); };
    x.processRevokeMsgsWithOutcome = async (l) => { passed.outcome.push(...l); return { cleanupEligibleKeys: new Map(), newlyTombstonedKeys: new Set() }; };
  });
  context.__d("WAWebGetMsgUpdatesActionsUtils", [], (a, b, c, d, e, f, x) => { x.default = (batch) => { passed.ui.push(...batch.msgObjs); return batch.msgObjs.length; }; });
  context.__d("WAWebStatusCollection", [], (a, b, c, d, e, f, x) => { x.StatusCollection = { handleUpdate(m) { passed.status.push(m); return false; } }; });
  context.__d("WAWebDesktopUpsellUtils", [], (a, b, c, d, e, f, x) => { x.getUserDesktopOs = () => "windows"; });
  return {
    context, passed, defined, storage,
    db: (infos) => defined.WAWebDBProcessRevokeMsgs.processRevokeMsgsAndGetCleanupEligibleKeys(infos),
    ui: (msgObjs) => defined.WAWebGetMsgUpdatesActionsUtils.default({ chatId: "x", msgObjs }),
    status: (m) => defined.WAWebStatusCollection.StatusCollection.handleUpdate(m),
    saved: () => calls.filter((c) => c[0] === "mark_deleted").map((c) => c[1]),
    logs: () => calls.filter((c) => c[0] === "dlog").map((c) => c[1].msg),
  };
}
const info = (target, over = {}) => ({ revokeMsgKey: target, newMsgKey: key(String(target.remote), "REVOKE01", { participant: target.participant && String(target.participant) }), subtype: "sender_revoke", revokeTimestamp: T + 60, ...over });
const proto = (target, over = {}) => ({ type: "protocol", subtype: "sender_revoke", protocolMessageKey: target, id: info(target).newMsgKey, t: T + 60, ...over });
const target = key(ANA, "MSG00001");
const row = { [String(target)]: { type: "chat", t: T } };

test("a deletion by the sender never reaches the database or the chat, and is marked once", async () => {
  const p = setup({ rows: row, models: row });
  const result = await p.db([info(target)]);
  assert.equal(p.ui([proto(target)]), 0);
  assert.deepEqual(p.passed.db, []);
  assert.equal(result.size, 0);
  assert.deepEqual(p.saved(), [{ id: "MSG00001", admin: false }]);
  assert.equal(p.context.__wharustDeleted("MSG00001"), "Eliminado por el remitente");
  assert.equal(p.context.__wharustDeleted("OTHER"), "");
});

test("other messages in the same batch go through unchanged", async () => {
  const p = setup({ rows: row, models: row });
  const chat = { type: "chat", id: key(ANA, "MSG00002") }, unknown = info(key(ANA, "MSG00003"));
  await p.db([info(target), unknown]);
  p.ui([chat, proto(target)]);
  assert.deepEqual(p.passed.db, [unknown]);
  assert.deepEqual(p.passed.ui, [chat]);
});

test("view-once and instant media are deleted as WhatsApp intends", async () => {
  for (const extra of [{ isViewOnce: true }, { type: "instant_image" }]) {
    const r = { [String(target)]: { type: "image", t: T, ...extra } };
    const p = setup({ rows: r, models: r });
    await p.db([info(target)]);
    p.ui([proto(target)]);
    assert.equal(p.passed.db.length, 1);
    assert.equal(p.passed.ui.length, 1);
    assert.deepEqual(p.saved(), []);
  }
});

test("own deletions, channels, forged or late ones are left to WhatsApp", async () => {
  const inGroup = key(GROUP, "MSG00004", { participant: ANA });
  const rows = { ...row, [String(inGroup)]: { type: "chat", t: T } };
  const mine = key(ANA, "MSG00005", { fromMe: true }), channel = key("7@newsletter", "MSG00006");
  for (const i of [
    info(mine),
    info(target, { newMsgKey: key(ANA, "R", { fromMe: true }) }),
    info(channel),
    info(inGroup, { newMsgKey: key(GROUP, "R", { participant: "1666@c.us" }) }),
    info(target, { subtype: "admin_revoke" }),
    info(target, { revokeTimestamp: T + 5000 }),
  ]) {
    const p = setup({ rows });
    await p.db([i]);
    assert.equal(p.passed.db.length, 1, String(i.revokeMsgKey) + i.subtype);
    assert.deepEqual(p.saved(), []);
  }
});

test("a group admin's deletion is held back with its own label", async () => {
  const inGroup = key(GROUP, "MSG00004", { participant: ANA });
  const p = setup({ rows: { [String(inGroup)]: { type: "chat", t: T } } });
  await p.db([info(inGroup, { subtype: "admin_revoke", newMsgKey: key(GROUP, "R", { participant: "1666@c.us" }) })]);
  assert.deepEqual(p.passed.db, []);
  assert.deepEqual(p.saved(), [{ id: "MSG00004", admin: true }]);
  assert.equal(p.context.__wharustDeleted("MSG00004"), "Eliminado por un administrador");
});

test("a deleted status stays in the list and its counter does not change", () => {
  const s = key(STATUS, "STAT0001", { participant: ANA });
  const p = setup({ models: { [String(s)]: { type: "image", t: T } } });
  assert.equal(p.status(proto(s)), true);
  assert.deepEqual(p.passed.status, []);
  assert.deepEqual(p.saved(), [{ id: "STAT0001", admin: false }]);
  const fresh = { type: "image", id: s };
  assert.equal(p.status(fresh), false);
  assert.deepEqual(p.passed.status, [fresh]);
});

test("off, or when WhatsApp changed, deletions apply", async () => {
  for (const opts of [{ on: false }, { broken: true }]) {
    const p = setup({ rows: row, models: row, ...opts });
    const result = await p.db([info(target)]);
    p.ui([proto(target)]);
    p.status(proto(target));
    assert.equal(p.passed.db.length, 1);
    assert.equal(p.passed.ui.length, 1);
    assert.equal(p.passed.status.length, 1);
    assert.equal(result.size, 1);
    assert.deepEqual(p.saved(), []);
  }
});

test("the switch works at once and survives a reload", async () => {
  const p = setup({ rows: row, on: false });
  p.context.__wharustSetKeep(true);
  await p.db([info(target)]);
  assert.deepEqual(p.passed.db, []);
  const q = setup({ rows: row, on: false, storage: p.storage });
  await q.db([info(target)]);
  assert.deepEqual(q.passed.db, []);
});

test("it chains with upsell.js instead of replacing it", async () => {
  const p = setup({ rows: row, upsell: true });
  assert.equal(p.defined.WAWebDesktopUpsellUtils.getUserDesktopOs(), null);
  await p.db([info(target)]);
  assert.deepEqual(p.passed.db, []);
});

test("saved marks are loaded, and neither calls nor logs carry a chat", async () => {
  const p = setup({ rows: row, marks: [{ id: "OLD00001", admin: true }] });
  p.context.document.body = {};
  p.context.ready();
  await settle();
  assert.equal(p.context.__wharustDeleted("OLD00001"), "Eliminado por un administrador");
  await p.db([info(target)]);
  assert.doesNotMatch(JSON.stringify([p.saved(), p.logs()]), /1555|@/);
});
