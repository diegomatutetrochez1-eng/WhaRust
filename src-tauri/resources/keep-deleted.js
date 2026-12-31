// Keep messages and statuses that their sender deletes, with a small label.
//
// WhatsApp already stores what it receives, encrypted, in this account's
// profile. A deletion arrives later as a protocol message; it is dropped at the
// three places that would apply it (database, open chat, status list), so the
// original simply stays. Rust stores only the ids to label (deleted.rs).
//
// Everything else is handed to WhatsApp untouched: deletions of your own
// messages, those you make from another device, channels, ones WhatsApp itself
// would refuse, and view-once media, which must never be kept. Disappearing
// messages still disappear on time. On any doubt or error the deletion applies.
(() => {
  "use strict";
  if (location.origin !== "https://web.whatsapp.com") return;
  if (window.__wharustSetKeep) return;

  const KEY = "wharust.keep";
  let on = __WHARUST_KEEP__;
  try {
    // A change made since this webview was created outlives WhatsApp's reloads.
    const kept = sessionStorage.getItem(KEY);
    if (kept) on = kept === "1";
  } catch {}

  const LANGS = ["pt-BR", "en", "es", "ar", "id", "tr"];
  const TEXT = {
    sender: ["Apagada pelo remetente", "Deleted by the sender", "Eliminado por el remitente", "حذفها المرسل", "Dihapus oleh pengirim", "Gönderen sildi"],
    admin: ["Apagada por um administrador", "Deleted by an admin", "Eliminado por un administrador", "حذفها أحد المشرفين", "Dihapus oleh admin", "Bir yönetici sildi"],
  };
  const tx = (key) => TEXT[key][Math.max(0, LANGS.includes(window.__WR_LANG) ? LANGS.indexOf(window.__WR_LANG) : 1)];

  const mod = (name) => { try { return window.require(name); } catch { return null; } };
  const invoke = (cmd, args) => { try { return window.__TAURI__.core.invoke(cmd, args); } catch (e) { return Promise.reject(e); } };
  const logged = new Set();
  // Only fixed texts: the log never holds names or messages.
  const logOnce = (msg) => { if (!logged.has(msg)) { logged.add(msg); invoke("dlog", { msg: "keep: " + msg }).catch(() => {}); } };

  // ---- Marks ----
  const marks = new Map(); // bare message id -> "sender" | "admin"
  function mark(id, admin) {
    if (marks.has(id)) return;
    marks.set(id, admin ? "admin" : "sender");
    invoke("mark_deleted", { id, admin }).catch(() => logOnce("mark not saved"));
    logOnce("a deletion was held back");
    schedule();
  }
  window.__wharustDeleted = (id) => (marks.has(id) ? tx(marks.get(id)) : "");

  // ---- Which deletions are held back ----
  const same = (a, b) => {
    if (a == null || b == null) return a == null && b == null;
    const pair = mod("WAWebLidMigrationUtils").toCommonAddressingMode(a, b);
    return String(pair[0]) === String(pair[1]);
  };
  // `target`: key of the deleted message. `by`: key of the deletion itself.
  function eligible(target, by, subtype) {
    if (!on || !target || !by || !target.id || !target.remote || !by.remote) return false;
    if (target.fromMe !== false || by.fromMe !== false) return false;
    if (target.remote.server === "newsletter") return false;
    if (subtype === "admin_revoke") return target.remote.server === "g.us" && String(target.remote) === String(by.remote);
    return (subtype === "sender_revoke" || subtype == null) && same(target.remote, by.remote) && same(target.participant, by.participant);
  }
  // `msg`: the stored message, as a database row or a model.
  function keepable(msg, target, when) {
    if (!msg || msg.isViewOnce || msg.type === "revoked" || /^instant_/.test(String(msg.type))) return false;
    return mod("WAWebRevoke").isWithinRevokeWindow({ revokedMsgKey: target, revokedMsgTimestamp: msg.t, revokeTimestamp: when }) === true;
  }
  const other = (key) => mod("WAWebLidMigrationUtils").getAlternateMsgKey(key);

  async function holdStored(info) {
    try {
      const key = info.revokeMsgKey;
      if (!eligible(key, info.newMsgKey, info.subtype)) return false;
      const alt = other(key);
      const rows = await mod("WAWebSchemaMessage").getMessageTable().bulkGet([key, alt].filter(Boolean).map(String), false);
      if (!keepable(rows.find(Boolean), key, info.revokeTimestamp)) return false;
      mark(key.id, info.subtype === "admin_revoke");
      return true;
    } catch { logOnce("stored deletion not understood"); return false; }
  }
  const isRevoke = (m) => !!m && m.type === "protocol" && (m.subtype === "sender_revoke" || m.subtype === "admin_revoke");
  function keyOf(m) {
    if (m.id && m.id.remote) return m.id;
    const Key = mod("WAWebMsgKey");
    return new (Key.default || Key)({ from: m.from, to: m.to, id: m.id, participant: m.participant, selfDir: m.self });
  }
  function holdShown(m, status) {
    try {
      if (!isRevoke(m)) return false;
      const key = m.protocolMessageKey;
      if (!eligible(key, keyOf(m), m.subtype)) return false;
      const all = mod("WAWebMsgCollection").MsgCollection, alt = other(key);
      const msg = all.get(key) || (alt && all.get(alt));
      // A status that is not loaded: only its counter is about to change.
      if (!msg) return !!status && key.remote.server === "broadcast";
      if (!keepable(msg, key, m.t)) return false;
      mark(key.id, m.subtype === "admin_revoke");
      return true;
    } catch { logOnce("shown deletion not understood"); return false; }
  }

  // ---- Hooks, set as each module is defined ----
  async function split(infos) {
    const held = await Promise.all(infos.map(holdStored));
    return infos.filter((_, i) => !held[i]);
  }
  function wrap(target, name, make) {
    const original = target && target[name];
    if (typeof original !== "function") return false;
    target[name] = make(original);
    return target[name] !== original;
  }
  const stored = (nothing) => (original) => async function (infos) {
    if (!on || !Array.isArray(infos) || !infos.length) return original.apply(this, arguments);
    const rest = await split(infos);
    return rest.length ? original.call(this, rest) : nothing();
  };
  const HOOKS = {
    WAWebDBProcessRevokeMsgs: (x) => [
      wrap(x, "processRevokeMsgs", stored(() => undefined)),
      wrap(x, "processRevokeMsgsAndGetCleanupEligibleKeys", stored(() => new Map())),
      wrap(x, "processRevokeMsgsWithOutcome", stored(() => ({ cleanupEligibleKeys: new Map(), newlyTombstonedKeys: new Set() }))),
    ].every(Boolean),
    WAWebGetMsgUpdatesActionsUtils: (x) => wrap(x, "default", (original) => function (batch) {
      if (!on || !batch || !Array.isArray(batch.msgObjs) || !batch.msgObjs.some(isRevoke)) return original.apply(this, arguments);
      return original.call(this, { ...batch, msgObjs: batch.msgObjs.filter((m) => !holdShown(m)) });
    }),
    WAWebStatusCollection: (x) => wrap(x && x.StatusCollection, "handleUpdate", (original) => function (m) {
      return on && holdShown(m, true) ? true : original.apply(this, arguments);
    }),
  };
  function hooked(factory, name) {
    return function () {
      const result = factory.apply(this, arguments);
      let ok = false;
      for (let i = arguments.length - 1; i >= 0 && !ok; i--) {
        try { ok = !!arguments[i] && typeof arguments[i] === "object" && HOOKS[name](arguments[i]); } catch {}
      }
      logOnce(name + (ok ? " hooked" : " not recognized"));
      return result;
    };
  }
  function wrapDefine(define) {
    if (typeof define !== "function" || define.__wrKeep) return define;
    const wrapped = function (name, deps, factory) {
      if (Object.hasOwn(HOOKS, name) && typeof factory === "function") arguments[2] = hooked(factory, name);
      return define.apply(this, arguments);
    };
    wrapped.__wrKeep = true;
    return wrapped;
  }
  try {
    // upsell.js may already watch `__d`: go through its accessors, not over them.
    const before = Object.getOwnPropertyDescriptor(window, "__d");
    const chained = before && before.get && before.set ? before : null;
    let current = wrapDefine(window.__d);
    Object.defineProperty(window, "__d", {
      configurable: true, enumerable: true,
      get: () => current,
      set: (v) => {
        if (chained) { chained.set.call(window, v); v = chained.get.call(window); }
        current = wrapDefine(v);
      },
    });
  } catch { logOnce("module system not patchable"); }

  // ---- Label under the message ----
  // An attribute plus CSS: React owns these nodes, so none is added to them.
  const CSS = `[data-wr-deleted]::after{content:"🚫 " attr(data-wr-deleted);display:block;width:fit-content;margin-block-start:3px;margin-inline-start:var(--wr-deleted-x,63px);padding:2px 8px;border-radius:9px;font-size:11px;line-height:15px;background:var(--WDS-surface-elevated-default,#fff);color:var(--WDS-content-deemphasized,#667781);box-shadow:0 1px 1px rgba(0,0,0,.12)}`;
  function idOf(row) {
    const raw = row.getAttribute("data-id") || "";
    return raw.split("_").find((part) => marks.has(part));
  }
  function inset(row) {
    // Left edge (start edge) of the bubble: first descendant clearly narrower than the row.
    const r = row.getBoundingClientRect();
    let e = row;
    while (e.firstElementChild && e.getBoundingClientRect().width > r.width * 0.86) e = e.firstElementChild;
    const b = e.getBoundingClientRect();
    const x = getComputedStyle(row).direction === "rtl" ? r.right - b.right : b.left - r.left;
    return b.width && x > 0 && x < r.width / 2 ? Math.round(x) : 0;
  }
  let frame = 0;
  function schedule() {
    if (!frame && marks.size && document.body) frame = requestAnimationFrame(label);
  }
  function label() {
    frame = 0;
    if (!document.getElementById("wharust-keep")) {
      const style = document.createElement("style");
      style.id = "wharust-keep";
      style.textContent = CSS;
      document.head.append(style);
    }
    for (const row of document.querySelectorAll('[data-testid^="conv-msg-"][data-id],[data-wr-deleted]')) {
      const id = idOf(row), text = id ? tx(marks.get(id)) : "";
      if ((row.getAttribute("data-wr-deleted") || "") === text) continue;
      if (!text) { row.removeAttribute("data-wr-deleted"); continue; }
      const x = inset(row);
      if (x) row.style.setProperty("--wr-deleted-x", x + "px");
      row.setAttribute("data-wr-deleted", text);
    }
  }
  function start() {
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-id"] });
    invoke("deleted_marks").then((list) => {
      for (const m of list || []) marks.set(m.id, m.admin ? "admin" : "sender");
      schedule();
    }).catch(() => logOnce("marks not loaded"));
  }
  if (document.body) start();
  else document.addEventListener("DOMContentLoaded", start, { once: true });

  window.__wharustSetKeep = (value) => {
    on = !!value;
    try { sessionStorage.setItem(KEY, on ? "1" : "0"); } catch {}
  };
})();
