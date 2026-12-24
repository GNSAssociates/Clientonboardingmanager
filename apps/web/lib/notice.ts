/**
 * A short message on the page itself, instead of the browser's own pop-up box.
 * Errors stay for 8 seconds, good news for 4; a click closes either.
 * With `stay`, it remains until it is clicked.
 */
export function showNotice(text: string, ok = false, stay = false): void {
  if (typeof document === "undefined") return;
  document.getElementById("app-notice")?.remove();
  const el = document.createElement("div");
  el.id = "app-notice";
  el.setAttribute("role", ok ? "status" : "alert");
  el.textContent = text;
  el.style.cssText =
    "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:9999;max-width:min(92vw,520px);" +
    "padding:12px 18px;border-radius:12px;font-size:14px;font-weight:600;line-height:1.4;cursor:pointer;" +
    "box-shadow:0 8px 30px rgba(0,0,0,.18);" +
    (ok ? "background:#ecfdf5;color:#065f46;border:1px solid #a7f3d0" : "background:#fef2f2;color:#991b1b;border:1px solid #fecaca");
  el.onclick = () => el.remove();
  document.body.appendChild(el);
  if (!stay) setTimeout(() => el.remove(), ok ? 4000 : 8000);
}
