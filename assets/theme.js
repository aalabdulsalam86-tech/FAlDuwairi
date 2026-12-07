/* مدرستي — light / dark switch, shared by every page.
   Load it in <head> WITHOUT defer so the saved theme applies before the page paints.
   Light is the default. The choice is saved in localStorage and follows the visitor to every page.
   The switch is added automatically to the page's header (site masthead, game bar, lesson bar, portal bar);
   put an element with data-theme-slot where you want it on any other page. */
(function () {
  var KEY = "madrisati-theme", root = document.documentElement;
  function saved() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function apply(t) {
    t = t === "dark" ? "dark" : "light";
    root.setAttribute("data-theme", t);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", t === "dark" ? "#0B1222" : "#14254A");
    document.querySelectorAll(".theme-switch button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.t === t)); });
    return t;
  }
  apply(saved() || "light");

  window.setTheme = function (t) {
    t = apply(t);
    try { localStorage.setItem(KEY, t); } catch (e) {}
    document.dispatchEvent(new CustomEvent("themechange", { detail: t }));
  };

  var CSS = ".theme-switch{display:inline-flex;align-items:center;gap:2px;padding:3px;border-radius:999px;border:1px solid currentColor;flex-shrink:0;font-family:inherit}" +
    ".theme-switch button{display:inline-flex;align-items:center;gap:6px;min-height:36px;min-width:44px;padding:0 12px;border:0;border-radius:999px;background:transparent;color:inherit;font:inherit;font-size:14px;font-weight:700;cursor:pointer;opacity:.75;transition:background-color .16s,color .16s,opacity .16s}" +
    ".theme-switch button:hover{opacity:1}" +
    ".theme-switch button[aria-pressed=true]{opacity:1;background:#C9A227;color:#14254A}" +
    ".theme-switch svg{width:16px;height:16px;flex-shrink:0}" +
    ".theme-switch--light{color:#14254A;border-color:#CBD3DF}" +
    ".theme-switch--dark{color:#fff;border-color:rgba(255,255,255,.35)}" +
    "[data-theme=dark] .theme-switch--light{color:#E8EDF5;border-color:rgba(232,237,245,.25)}" +
    "@media (max-width:520px){.theme-switch span{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}.theme-switch button{padding:0 10px}}";
  var SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  var MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>';

  function build(onDark) {
    var g = document.createElement("div");
    g.className = "theme-switch " + (onDark ? "theme-switch--dark" : "theme-switch--light");
    g.setAttribute("role", "group");
    g.setAttribute("aria-label", "مظهر الموقع");
    g.innerHTML = '<button type="button" data-t="light">' + SUN + '<span>فاتح</span></button>' +
                  '<button type="button" data-t="dark">' + MOON + '<span>داكن</span></button>';
    g.addEventListener("click", function (e) { var b = e.target.closest("button"); if (b) window.setTheme(b.dataset.t); });
    return g;
  }
  function mount() {
    if (document.querySelector(".theme-switch")) return;
    var st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
    var slot = document.querySelector("[data-theme-slot]"), sw;
    if (slot) { sw = build(slot.hasAttribute("data-on-dark")); slot.appendChild(sw); }
    else if ((slot = document.querySelector(".masthead .wrap"))) {            // site pages
      sw = build(false); var tog = slot.querySelector(".nav__toggle"); slot.insertBefore(sw, tog);
      if (!slot.querySelector(".search,.nav__cta")) sw.style.marginInlineStart = "auto";
    }
    else if ((slot = document.querySelector(".g-top__in"))) {                 // games
      sw = build(true); slot.appendChild(sw);
    }
    else if ((slot = document.querySelector(".top"))) {                       // lessons, teacher portal
      sw = build(true); var sp = slot.querySelector(".sp"); if (sp && sp.nextSibling) slot.insertBefore(sw, sp.nextSibling); else slot.appendChild(sw);
    }
    else if ((slot = document.querySelector("body > header, .app > header"))) { // SDLC lesson
      sw = build(true); sw.style.marginTop = "12px"; slot.appendChild(sw);
    }
    apply(root.getAttribute("data-theme"));
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount); else mount();
})();
