// The top bar, on every page that has it (the main page's template names this file; site/build.py puts it on the doc
// pages along with the line of script from the template's <head>): the bar turns to glass once the page has moved
// under it, the gold line runs along its links, and the site's own pages are fetched ahead of the click. Without this
// script the bar is glass all the time and the line sits under the current page's link.
(function () {
  "use strict";
  var root = document.documentElement, bar = document.querySelector(".topbar"), toc = bar && bar.querySelector(".toc");
  if (!bar) return;

  // <html class="scrolled"> once the page has moved under the bar: a mark at the top of the page going out of view, no
  // scroll listener
  if ("IntersectionObserver" in window) {
    var mark = document.createElement("i");
    mark.setAttribute("aria-hidden", "true");
    mark.style.cssText = "position:absolute;top:0;left:0;width:1px;height:20px;pointer-events:none;visibility:hidden";
    document.body.prepend(mark);
    new IntersectionObserver(function (es) { root.classList.toggle("scrolled", !es[es.length - 1].isIntersecting); }).observe(mark);
  } else root.classList.add("scrolled");

  // --bar-h: the bar's height, for the main page's hero, which runs up under it
  var tall = function () { root.style.setProperty("--bar-h", bar.offsetHeight + "px"); };
  tall();
  if ("ResizeObserver" in window) new ResizeObserver(tall).observe(bar);

  // the site's own pages are fetched when a link to them is hovered, so the click lands on a page already here
  // (never a download, nor the page the game loads)
  if (HTMLScriptElement.supports && HTMLScriptElement.supports("speculationrules")) {
    var rules = document.createElement("script");
    rules.type = "speculationrules";
    rules.textContent = JSON.stringify({ prefetch: [{ where: { and: [{ href_matches: "/*" }, { not: { href_matches: "/dl/*" } },
      { not: { href_matches: "/docs/hudpp-store/*" } }] }, eagerness: "moderate" }] });
    document.head.append(rules);
  }

  // The Ko-fi button: Ko-fi's donation form in a window over the page. Nothing loads from Ko-fi before the click; without
  // this script, or with a modifier key or the middle button, the link opens the page on Ko-fi.
  var kofi = bar.querySelector('a[href^="https://ko-fi.com/"]'), box = null;
  // a click on any Ko-fi link (the bar's and the footer's) is an event for Google Analytics, where it's on the page
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest('a[href^="https://ko-fi.com/"]');
    if (a && window.gtag) window.gtag("event", "kofi_open", { link_location: a.closest(".site-footer") ? "footer" : "bar" });
  }, true);
  if (kofi && window.HTMLDialogElement) kofi.addEventListener("click", function (e) {
    if (e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (!box) {
      box = document.createElement("dialog");
      box.className = "kofi-box";
      box.setAttribute("aria-label", "Ko-fi");
      box.innerHTML = '<div class="kofi-head"><span>Ko-fi</span><button type="button" class="kofi-close" aria-label="Close">' +
        '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M5 5l10 10M15 5 5 15"/></svg></button></div>';
      var frame = document.createElement("iframe");
      frame.title = "Ko-fi";
      frame.src = kofi.href.replace(/\/?$/, "/") + "?hidefeed=true&widget=true&embed=true";
      box.append(frame);
      box.querySelector(".kofi-close").addEventListener("click", function () { box.close(); });
      box.addEventListener("click", function (ev) { if (ev.target === box) box.close(); });   // a click beside the window
      document.body.append(box);
    }
    box.showModal();
  });

  // The gold line on the bar's bottom edge. It runs to the link under the pointer (or the focused one), the end it is
  // heading towards first, and back to the current page's link when the pointer leaves; with no current page it fades
  // out. Until it is made, and while a page change runs, CSS draws the resting line itself (site/style.css).
  if (!toc) return;
  var ink = document.createElement("span");
  ink.className = "nav-ink"; ink.setAttribute("aria-hidden", "true");
  toc.prepend(ink);
  toc.classList.add("has-ink");
  var current = toc.querySelector('a[aria-current="page"]'), at = null, shown = false, lastL = 0;
  function place(a, jump) {
    var pad = window.matchMedia && matchMedia("(max-width: 760px)").matches ? 8 : 10, l = a.offsetLeft + pad, w = a.offsetWidth - pad * 2;
    if (jump) ink.style.transition = "none";
    else { ink.classList.toggle("to-right", l > lastL); ink.classList.toggle("to-left", l < lastL); }
    ink.style.setProperty("--ink-l", l + "px"); ink.style.setProperty("--ink-r", l + w + "px");
    if (jump) { void ink.offsetWidth; ink.style.transition = ""; }
    lastL = l;
  }
  function to(a) {
    at = a;
    if (!a) { ink.classList.remove("on"); shown = false; return; }
    place(a, !shown);                    // it appears under the link, it doesn't fly in from the last one
    ink.classList.add("on"); shown = true;
  }
  toc.querySelectorAll("a").forEach(function (a) {
    a.addEventListener("pointerenter", function (e) { if (e.pointerType !== "touch") to(a); });
    a.addEventListener("focus", function () { if (a.matches(":focus-visible")) to(a); });
    a.addEventListener("blur", function () { if (!toc.matches(":hover")) to(current); });
  });
  toc.addEventListener("pointerleave", function () { to(current); });
  var again = function () { if (at) place(at, true); };       // the links moved under it: no glide
  addEventListener("resize", again);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(again);
  to(current);
})();
