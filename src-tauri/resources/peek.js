// Chat preview: hold the pointer still over a chat in the list and a floating
// card shows its latest messages, like Haptic Touch on iOS.
//
// Reading must leave no trace: nothing here opens the chat, marks it as seen,
// writes to WhatsApp's database or asks the network for anything. Messages are
// stored encrypted in IndexedDB (`model-storage`), so they are read through
// WhatsApp's own message table, which decrypts them, with one `between` query;
// `messageFromDbRow` then unpacks a copy of each row (text is in a protobuf).
// Do NOT switch to the higher-level helpers (WAWebDBMessageFindLocal,
// queryChatVisibleMessageHelper, loadEarlierMsgs): they write quoted messages
// and acks back, or fetch missing history from the phone.
(() => {
  "use strict";
  if (location.origin !== "https://web.whatsapp.com") return;
  if (window.__wharustSetPeek) return;

  const KEY = "wharust.peek";
  const MAX_SHOWN = 10;   // messages in the card
  const MAX_READ = 40;    // rows read: system notices are skipped
  const ROW = '[role="listitem"],[role="row"],[data-testid^="list-item-"]';
  let cfg = __WHARUST_PEEK__;
  try {
    // A change made since this webview was created outlives WhatsApp's reloads.
    const kept = JSON.parse(sessionStorage.getItem(KEY));
    if (kept) cfg = kept;
  } catch {}

  const TEXT = {
    photo: ["Foto", "Photo", "Foto", "صورة", "Foto", "Fotoğraf"],
    video: ["Vídeo", "Video", "Vídeo", "فيديو", "Video", "Video"],
    voice: ["Mensagem de voz", "Voice message", "Mensaje de voz", "رسالة صوتية", "Pesan suara", "Sesli mesaj"],
    audio: ["Áudio", "Audio", "Audio", "صوت", "Audio", "Ses"],
    file: ["Documento", "Document", "Documento", "مستند", "Dokumen", "Belge"],
    sticker: ["Figurinha", "Sticker", "Sticker", "ملصق", "Stiker", "Çıkartma"],
    place: ["Localização", "Location", "Ubicación", "الموقع", "Lokasi", "Konum"],
    contact: ["Contato", "Contact", "Contacto", "جهة اتصال", "Kontak", "Kişi"],
    poll: ["Enquete", "Poll", "Encuesta", "استطلاع", "Polling", "Anket"],
    event: ["Evento", "Event", "Evento", "حدث", "Acara", "Etkinlik"],
    call: ["Ligação", "Call", "Llamada", "مكالمة", "Panggilan", "Arama"],
    once: ["Mensagem de visualização única", "View once message", "Mensaje para ver una sola vez", "رسالة للعرض مرة واحدة", "Pesan sekali lihat", "Tek seferlik mesaj"],
    deleted: ["Mensagem apagada", "Deleted message", "Mensaje eliminado", "رسالة محذوفة", "Pesan dihapus", "Silinen mesaj"],
    waiting: ["Aguardando mensagem", "Waiting for message", "Esperando el mensaje", "في انتظار الرسالة", "Menunggu pesan", "Mesaj bekleniyor"],
    other: ["Mensagem", "Message", "Mensaje", "رسالة", "Pesan", "Mesaj"],
    empty: ["Sem mensagens recentes neste computador", "No recent messages on this computer", "No hay mensajes recientes en este equipo", "لا توجد رسائل حديثة على هذا الكمبيوتر", "Tidak ada pesan terbaru di komputer ini", "Bu bilgisayarda yeni mesaj yok"],
    unread: ["Não lidas: {0}", "Unread: {0}", "Sin leer: {0}", "غير مقروءة: {0}", "Belum dibaca: {0}", "Okunmamış: {0}"],
  };
  const LANGS = ["pt-BR", "en", "es", "ar", "id", "tr"];
  const lang = () => (LANGS.includes(window.__WR_LANG) ? window.__WR_LANG : "en");
  const tx = (key) => TEXT[key][LANGS.indexOf(lang())];

  const mod = (name) => { try { return window.require(name); } catch { return null; } };
  const log = (msg) => { try { window.__TAURI__.core.invoke("dlog", { msg: "peek: " + msg }).catch(() => {}); } catch {} };
  const logged = new Set();
  // Only fixed texts: the log never holds names or messages.
  const logOnce = (msg) => { if (!logged.has(msg)) { logged.add(msg); log(msg); } };

  // ---- Which chat is this row? ----
  const isChat = (v) => !!v && typeof v === "object" && !!v.id && typeof v.id === "object" && typeof v.id.server === "string" && "unreadCount" in v;

  function chatFrom(el, pane) {
    const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
    let fiber = key && el[key];
    for (let i = 0; fiber && i < 80; i++, fiber = fiber.return) {
      if (fiber.stateNode === pane) return null;
      const chat = fiber.memoizedProps && fiber.memoizedProps.chat;
      if (isChat(chat)) return chat;
    }
    return null;
  }
  function chatOf(row, pane) {
    // The chat is a prop of components between the row and its contents.
    let el = row.querySelector('[data-testid="cell-frame-container"],span[title]') || row;
    while (el.firstElementChild) el = el.firstElementChild;
    return chatFrom(el, pane);
  }

  // ---- Messages ----
  async function read(chat) {
    const table = mod("WAWebSchemaMessage").getMessageTable();
    const range = mod("WAWebDBMessageUtils");
    const unpack = mod("WAWebDBMessageSerialization").messageFromDbRow;
    const rows = await table.between(["internalId"], range.beginningOfChat(chat.id), range.endOfChat(chat.id),
      { lowerInclusive: true, upperInclusive: false, reverse: true, limit: MAX_READ });
    const messages = [];
    let failed = 0;
    for (const r of rows) {
      let m = null;
      try { m = describe(unpack(r)); } catch { failed++; }
      if (m && messages.push(m) === MAX_SHOWN) break;
    }
    if (failed) logOnce("some messages could not be unpacked");
    return messages.reverse();
  }

  const clock = (secs) => {
    const s = Math.round(+secs || 0);
    return s ? " · " + Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0") : "";
  };
  function content(m) {
    const caption = m.caption ? " " + m.caption : "";
    if (m.isViewOnce) return ["👁", tx("once")];
    switch (m.type) {
      case "chat": case "interactive_response": case "buttons_response": case "list_response": case "template_button_reply":
      case "automated_greeting_message": case "hsm": case "comment":
        return m.body ? ["", m.body] : null;
      // `body` holds a thumbnail in media messages, never text.
      case "image": return ["📷", m.caption || tx("photo")];
      case "video": case "ptv": return ["🎥", (m.caption || tx("video")) + clock(m.duration)];
      case "ptt": return ["🎤", tx("voice") + clock(m.duration)];
      case "audio": return ["🎵", tx("audio") + clock(m.duration)];
      case "document": return ["📄", (m.filename || tx("file")) + (m.caption && m.caption !== m.filename ? caption : "")];
      case "sticker": case "sticker-pack": return ["💟", tx("sticker")];
      case "location": return ["📍", tx("place")];
      case "vcard": case "multi_vcard": return ["👤", m.vcardFormattedName || tx("contact")];
      case "poll_creation": return ["📊", m.pollName || tx("poll")];
      case "event_creation": return ["📅", m.eventName || tx("event")];
      case "call_log": return ["📞", tx("call")];
      case "revoked": return ["🚫", tx("deleted")];
      case "ciphertext": return ["⏳", tx("waiting")];
      case "interactive": case "native_flow": case "list": case "product": case "order": case "payment":
      case "groups_v4_invite": case "rich_response":
        return ["", m.caption || m.title || m.description || tx("other")];
      default: return null; // notices, reactions, edits, protocol
    }
  }
  const user = (id) => String((id && id._serialized) || id || "").split("@")[0].split(":")[0];
  function nameOf(id, pushname) {
    let c = null;
    try { c = mod("WAWebCollections").Contact.get(id); } catch {}
    return (c && (c.name || c.verifiedName || c.pushname)) || pushname || "";
  }
  function describe(m) {
    const now = Date.now() / 1000;
    if (m.expiredTimestamp && m.expiredTimestamp < now) return null;
    const got = content(m);
    if (!got) return null;
    let text = String(got[1]);
    for (const id of m.mentionedJidList || []) {
      const name = user(id) && nameOf(id, "");
      if (name) text = text.split("@" + user(id)).join("@" + name);
    }
    const mine = !!(m.id && m.id.fromMe);
    return { icon: got[0], text: text.slice(0, 600), mine, t: m.t, from: mine ? "" : m.author ? nameOf(m.author, m.notifyName) : "" };
  }

  // ---- Card ----
  const CSS = `
:host{all:initial;position:fixed;left:0;top:0;z-index:2147483000;pointer-events:none}
.card{--glass:rgba(250,250,252,.68);--fg:#0a0a0a;--dim:rgba(0,0,0,.55);--in:rgba(255,255,255,.82);--edge:rgba(255,255,255,.65);--line:rgba(0,0,0,.08);
 position:fixed;box-sizing:border-box;width:min(340px,calc(100vw - 24px));max-height:min(560px,calc(100vh - 24px));display:flex;flex-direction:column;overflow:hidden;
 border-radius:26px;color:var(--fg);background:var(--glass);-webkit-backdrop-filter:blur(30px) saturate(180%);backdrop-filter:blur(30px) saturate(180%);
 box-shadow:0 24px 60px rgba(0,0,0,.28),0 4px 14px rgba(0,0,0,.14),inset 0 0 0 1px var(--edge);
 font:400 .875rem/1.35 -apple-system,"SF Pro Text","Segoe UI Variable Text","Segoe UI",Helvetica,Arial,sans-serif;
 opacity:0;transform:scale(.86);transition:opacity .16s ease,transform .32s cubic-bezier(.2,1.25,.35,1)}
.card.dark{--glass:rgba(30,30,34,.62);--fg:#fafafa;--dim:rgba(255,255,255,.62);--in:rgba(255,255,255,.12);--edge:rgba(255,255,255,.14);--line:rgba(255,255,255,.1)}
.card.on{opacity:1;transform:none}
header{display:flex;align-items:center;gap:10px;padding:12px 16px;border-bottom:1px solid var(--line);flex:none}
header img{width:38px;height:38px;border-radius:50%;object-fit:cover;flex:none}
.who{min-width:0;flex:1}
.name{font-weight:600;font-size:1rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.unread{font-size:.75rem;color:var(--dim)}
.list{display:flex;flex-direction:column;gap:5px;padding:12px;min-height:0;overflow:hidden}
.m{flex:none;align-self:flex-start;box-sizing:border-box;max-width:84%;padding:7px 12px;border-radius:18px;border-end-start-radius:6px;background:var(--in);overflow-wrap:anywhere}
.m.mine{align-self:flex-end;border-end-start-radius:18px;border-end-end-radius:6px;background:var(--WDS-systems-bubble-surface-outgoing,#144d37);color:var(--WDS-content-default,inherit)}
.from{font-size:.75rem;font-weight:600;color:var(--WDS-content-external-link,#1b8755)}
.text{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:4;overflow:hidden;white-space:pre-wrap}
.time{font-size:.6875rem;opacity:.62;text-align:end;margin-top:1px}
.empty{padding:10px 4px;text-align:center;color:var(--dim)}
@media(prefers-reduced-motion:reduce){.card{transition:opacity .1s;transform:none}}`;
  let host, card;

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) { e.textContent = text; e.dir = "auto"; }
    return e;
  }
  function when(t) {
    if (!t) return "";
    const d = new Date(t * 1000), today = new Date();
    const hour = d.toLocaleTimeString(lang(), { hour: "2-digit", minute: "2-digit" });
    return d.toDateString() === today.toDateString() ? hour : d.toLocaleDateString(lang(), { day: "numeric", month: "short" }) + ", " + hour;
  }
  function show(row, chat, messages, x, y) {
    hide();
    host = el("div");
    host.id = "wharust-peek";
    host.setAttribute("aria-hidden", "true");
    const root = host.attachShadow({ mode: "closed" });
    const style = el("style"); style.textContent = CSS;
    card = el("div", "card" + (document.body.classList.contains("dark") ? " dark" : ""));
    card.dir = lang() === "ar" ? "rtl" : "ltr";

    const header = el("header"), who = el("div", "who"), photo = row.querySelector("img[src]");
    const title = row.querySelector("span[title]");
    if (photo && photo.naturalWidth >= 32 && photo.naturalWidth === photo.naturalHeight) {
      const img = el("img"); img.src = photo.src; header.append(img);
    }
    who.append(el("div", "name", chat.formattedTitle || (title && title.title) || chat.name || nameOf(chat.id, "")));
    if (chat.unreadCount > 0) who.append(el("div", "unread", tx("unread").replace("{0}", chat.unreadCount)));
    header.append(who);

    const list = el("div", "list");
    let last = "";
    const bubbles = [];
    for (const m of messages) {
      const b = el("div", "m" + (m.mine ? " mine" : ""));
      if (m.from && m.from !== last) b.append(el("div", "from", m.from));
      last = m.from;
      b.append(el("div", "text", (m.icon ? m.icon + " " : "") + m.text), el("div", "time", when(m.t)));
      list.append(b);
      bubbles.push(b);
    }
    if (!messages.length) list.append(el("div", "empty", tx("empty")));
    card.append(header, list);
    root.append(style, card);
    document.body.append(host);
    // Leave out the oldest ones that do not fit, rather than cutting one.
    while (bubbles.length > 1 && list.scrollHeight > list.clientHeight) {
      bubbles.shift().remove();
      const from = messages[messages.length - bubbles.length].from;
      if (from && !bubbles[0].querySelector(".from")) bubbles[0].prepend(el("div", "from", from));
    }

    // Beside the pointer, on the side with room, and always inside the window.
    const w = card.offsetWidth, h = card.offsetHeight, gap = 18, edge = 12;
    const right = x + gap + w + edge <= innerWidth || x < innerWidth / 2;
    const left = Math.max(edge, Math.min(right ? x + gap : x - gap - w, innerWidth - w - edge));
    const top = Math.max(edge, Math.min(y - Math.min(70, h / 3), innerHeight - h - edge));
    card.style.left = left + "px";
    card.style.top = top + "px";
    card.style.transformOrigin = (x - left) + "px " + (y - top) + "px";
    void card.offsetWidth; // start the transition from the small state
    card.classList.add("on");
  }
  function hide() {
    if (host) host.remove();
    host = card = null;
  }

  // ---- Pointer ----
  let row = null, timer = 0, turn = 0, x = 0, y = 0, done = false;

  function cancel() {
    clearTimeout(timer);
    timer = 0;
    turn++; // drops a read that is still under way
    hide();
  }
  // Until the pointer goes to another row: after a click, a key or a scroll.
  function dismiss() { cancel(); done = true; }
  function leave() { cancel(); row = null; done = false; }

  async function open() {
    timer = 0;
    done = true; // one try per visit to a row
    const mine = ++turn, at = row, pane = document.getElementById("pane-side");
    // The privacy blur hides messages on purpose; the card must not undo it.
    if (!at || !at.isConnected || !pane || document.hidden || document.documentElement.dataset.wrPrivacy === "on") return;
    const chat = chatOf(at, pane);
    if (!chat) return logOnce("row without a recognizable chat");
    const get = mod("WAWebChatGetters");
    if (chat.id.server === "newsletter" || (get && get.getIsLocked && get.getIsLocked(chat))) return;
    try {
      const messages = await read(chat);
      if (mine !== turn) return;
      show(at, chat, messages, x, y);
      logOnce("card shown");
    } catch (e) {
      logOnce("message table not readable: " + ((e && e.name) || "Error"));
    }
  }
  function move(e) {
    if (!cfg.on || e.pointerType === "touch") return;
    x = e.clientX; y = e.clientY;
    const target = e.target && e.target.closest ? e.target : null;
    const next = target && target.closest("#pane-side") ? target.closest(ROW) : null;
    if (next !== row) { leave(); row = next; }
    if (!row || done || timer || host || e.buttons) return;
    timer = setTimeout(open, cfg.ms);
  }
  addEventListener("pointermove", move, { capture: true, passive: true });
  addEventListener("pointerover", move, { capture: true, passive: true });
  document.addEventListener("pointerleave", leave);
  for (const type of ["pointerdown", "keydown", "wheel", "contextmenu"]) addEventListener(type, () => { if (row) dismiss(); }, { capture: true, passive: true });
  addEventListener("blur", leave);
  document.addEventListener("visibilitychange", leave);

  window.__wharustSetPeek = (on, ms) => {
    cfg = { on: !!on, ms: +ms || 600 };
    try { sessionStorage.setItem(KEY, JSON.stringify(cfg)); } catch {}
    if (!cfg.on) leave();
  };
})();
