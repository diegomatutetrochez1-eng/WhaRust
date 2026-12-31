// "Save status" button in the status viewer's top bar. It saves the photo or
// video on screen through the normal download path, so Rust picks the folder
// and shows the usual toast (downloads.rs). It also shows the "deleted by the
// sender" label of a status kept by keep-deleted.js.
(() => {
  "use strict";
  if (location.origin !== "https://web.whatsapp.com") return;
  if (window.__wharustSetStatusSave) return;

  const KEY = "wharust.status-save";
  let on = __WHARUST_STATUS_SAVE__;
  try {
    const kept = sessionStorage.getItem(KEY);
    if (kept) on = kept === "1";
  } catch {}

  const LANGS = ["pt-BR", "en", "es", "ar", "id", "tr"];
  const TEXT = {
    save: ["Salvar status", "Save status", "Guardar estado", "حفظ الحالة", "Simpan status", "Durumu kaydet"],
    saving: ["Salvando…", "Saving…", "Guardando…", "جارٍ الحفظ…", "Menyimpan…", "Kaydediliyor…"],
    failed: ["Não foi possível salvar", "Could not save", "No se pudo guardar", "تعذّر الحفظ", "Gagal menyimpan", "Kaydedilemedi"],
    file: ["Status do WhatsApp", "WhatsApp status", "Estado de WhatsApp", "حالة واتساب", "Status WhatsApp", "WhatsApp durumu"],
  };
  const tx = (key) => TEXT[key][LANGS.includes(window.__WR_LANG) ? LANGS.indexOf(window.__WR_LANG) : 1];
  const mod = (name) => { try { return window.require(name); } catch { return null; } };
  const log = (msg) => { try { window.__TAURI__.core.invoke("dlog", { msg: "status: " + msg }).catch(() => {}); } catch {} };

  const CSS = `
:host{all:initial;position:fixed;inset:0 auto auto 0;z-index:2147483000;pointer-events:none}
.bar{position:fixed;display:flex;gap:8px;align-items:center;font:500 13px/1 "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;white-space:nowrap}
button,.tag{box-sizing:border-box;height:34px;display:flex;align-items:center;gap:7px;padding:0 13px;border:0;border-radius:17px;color:#fff;background:rgba(20,20,22,.58);-webkit-backdrop-filter:blur(18px) saturate(170%);backdrop-filter:blur(18px) saturate(170%);box-shadow:inset 0 0 0 1px rgba(255,255,255,.18)}
button{font:inherit;cursor:pointer;pointer-events:auto}
button:hover{background:rgba(60,60,64,.7)}
button:focus-visible{outline:2px solid #fff;outline-offset:2px}
button:disabled{opacity:.7;cursor:default}
.tag{font-size:12px;height:28px}
svg{width:16px;height:16px;flex:none}`;
  const ICON = "M12 3v11m0 0 4.5-4.5M12 14 7.500 9.500M5 19h14";
  let host, bar, button, caption, tag, busy = false, timer = 0;

  const player = () => document.querySelector('[data-testid="status-player-uie"],[data-status-player]');
  // The photo or video being shown; null for text statuses and while loading.
  function media(root) {
    const box = root.querySelector('[data-testid="status-player-media"]');
    if (!box) return null;
    const video = box.querySelector("video");
    if (video) return video;
    const holder = box.querySelector('[data-testid="status-image"]') || (box.querySelector('[data-testid="status-image-thumbnail"]') ? null : box);
    return holder && [...holder.querySelectorAll("img")].find((i) => i.getBoundingClientRect().width > 120) || null;
  }
  // WhatsApp's own message object, from the React props around the media.
  function message(root) {
    const box = root.querySelector('[data-testid="status-player-media"]');
    const el = box && (box.firstElementChild || box);
    const key = el && Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
    for (let f = key && el[key], i = 0; f && i < 40; i++, f = f.return) {
      const m = f.memoizedProps && f.memoizedProps.msg;
      if (m && m.id) return typeof m.unsafe === "function" ? m.unsafe() : m;
    }
    return null;
  }

  // ---- Saving ----
  const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov" };
  function fileName(type, isVideo) {
    const d = new Date(), two = (n) => String(n).padStart(2, "0");
    const stamp = [d.getFullYear(), two(d.getMonth() + 1), two(d.getDate())].join("-") + " " + [two(d.getHours()), two(d.getMinutes()), two(d.getSeconds())].join(".");
    return tx("file") + " " + stamp + "." + (EXT[String(type).split(";")[0]] || (isVideo ? "mp4" : "jpg"));
  }
  async function fromSource(el) {
    const src = el.currentSrc || el.src || "";
    // Streamed videos have no complete file behind their address.
    if (!/^(blob|data):/.test(src)) return false;
    const blob = await (await fetch(src)).blob();
    const isVideo = el.tagName === "VIDEO";
    if (!blob.size || !blob.type.startsWith(isVideo ? "video/" : "image/")) return false;
    const url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url;
    a.download = fileName(blob.type, isVideo);
    a.style.display = "none";
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return true;
  }
  async function fromWhatsApp(msg) {
    const saver = mod("WAWebFileSaver");
    if (!msg || msg.isViewOnce || !saver || !saver.FileSaver) return false;
    // WhatsApp's own "Download": fetches the whole file if it was streaming.
    await saver.FileSaver.downloadAsync({ msg, shouldThrowAbortError: true });
    return true;
  }
  async function save() {
    const root = player(), el = root && media(root);
    if (busy || !el) return;
    busy = true;
    const msg = message(root);
    sync();
    let ok = false;
    try { ok = await fromSource(el); } catch {}
    try { ok = ok || (await fromWhatsApp(msg)); } catch {}
    log(ok ? "saved" : "not saved");
    if (!ok && caption) {
      caption.textContent = tx("failed");
      await new Promise((r) => setTimeout(r, 2500));
    }
    busy = false;
    sync();
  }

  // ---- Button ----
  function build() {
    host = document.createElement("div");
    host.id = "wharust-status";
    const root = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = CSS;
    bar = document.createElement("div");
    bar.className = "bar";
    tag = document.createElement("span");
    tag.className = "tag";
    button = document.createElement("button");
    button.type = "button";
    const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg"), path = document.createElementNS(NS, "path");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    for (const [k, v] of Object.entries({ d: ICON, fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" })) path.setAttribute(k, v);
    svg.append(path);
    caption = document.createElement("span");
    button.append(svg, caption);
    button.addEventListener("click", save);
    // The viewer pauses, moves on or closes on clicks it can see.
    for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick"]) host.addEventListener(type, (e) => e.stopPropagation());
    bar.append(tag, button);
    root.append(style, bar);
    document.body.append(host);
  }
  function place(root) {
    const box = root.querySelector('[data-testid="status-player-frame"]') || root.querySelector('[data-testid="status-player-media"]') || root;
    const r = box.getBoundingClientRect(), w = bar.offsetWidth;
    // The viewer's own controls: pause, sound and menu, at the end of its bar.
    const controls = [...root.querySelectorAll("button")].map((b) => b.getBoundingClientRect())
      .filter((b) => b.width && b.width < 80 && b.top >= r.top - 4 && b.top < r.top + 110 && b.left > r.left + r.width / 2 && b.right <= r.right + 4);
    let x = r.right - w - 14, y = r.top + 78;
    if (controls.length) {
      const start = Math.min(...controls.map((b) => b.left)), first = controls.find((b) => b.left === start);
      if (r.width >= 620) { x = start - w - 10; y = first.top + first.height / 2 - 17; }
      else y = Math.max(...controls.map((b) => b.bottom)) + 8;
    }
    bar.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + "px";
    bar.style.top = Math.max(8, y) + "px";
  }
  function sync() {
    const root = player();
    if (!root) {
      clearInterval(timer);
      timer = 0;
      if (host) host.remove();
      host = null;
      return;
    }
    // The viewer moves its bar and changes status without a DOM event of its own.
    if (!timer) timer = setInterval(sync, 300);
    const msg = message(root), id = msg && msg.id && msg.id.id;
    const deleted = (id && window.__wharustDeleted && window.__wharustDeleted(id)) || "";
    const canSave = on && !!media(root) && !(msg && msg.isViewOnce);
    if (!host) build();
    tag.textContent = deleted;
    tag.style.display = deleted ? "" : "none";
    button.style.display = canSave || busy ? "" : "none";
    button.disabled = busy;
    if (!busy) caption.textContent = tx("save");
    else if (caption.textContent !== tx("failed")) caption.textContent = tx("saving");
    place(root);
  }
  let frame = 0;
  function start() {
    new MutationObserver(() => {
      if (!frame && !timer) frame = requestAnimationFrame(() => { frame = 0; if (player()) sync(); });
    }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.body) start();
  else document.addEventListener("DOMContentLoaded", start, { once: true });

  window.__wharustSetStatusSave = (value) => {
    on = !!value;
    try { sessionStorage.setItem(KEY, on ? "1" : "0"); } catch {}
    if (host) sync();
  };
})();
