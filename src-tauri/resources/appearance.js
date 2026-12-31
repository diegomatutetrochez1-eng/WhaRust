// Visual theme, accent colour and font size for WhatsApp Web. Rust builds the
// stylesheet (src/appearance.rs) and fills it in below; this only keeps it in
// the page. An empty stylesheet leaves WhatsApp as it is.
(() => {
  "use strict";
  if (location.origin !== "https://web.whatsapp.com") return;
  if (window.__wharustSetAppearance) return;

  const ID = "wharust-appearance";
  // The text below is fixed when the webview is created. WhatsApp reloads
  // itself now and then, so a change made since is kept for this webview's
  // session; a new webview starts with an empty sessionStorage.
  const KEY = "wharust.appearance";
  let css = __WHARUST_APPEARANCE_CSS__;
  try {
    const kept = sessionStorage.getItem(KEY);
    if (kept !== null) css = kept;
  } catch {}

  function render() {
    // On WebView2 this script runs before <html> exists.
    const root = document.documentElement;
    if (!root) return false;
    let style = document.getElementById(ID);
    if (!css) {
      if (style) style.remove();
      return true;
    }
    if (!style) {
      style = document.createElement("style");
      style.id = ID;
      (document.head || root).appendChild(style);
    }
    if (style.textContent !== css) style.textContent = css;
    return true;
  }

  window.__wharustSetAppearance = (next) => {
    css = String(next);
    try { sessionStorage.setItem(KEY, css); } catch {}
    render();
  };

  // As early as possible, so the page does not flash its original colours.
  if (!render()) {
    const observer = new MutationObserver(() => { if (render()) observer.disconnect(); });
    observer.observe(document, { childList: true });
  }
  document.addEventListener("DOMContentLoaded", render, { once: true });
})();
