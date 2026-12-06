// Main page: before/after sliders, sound previews, the looping videos, the YouTube video and the hero's live grid.
// Without this script the sliders stay at 50/50, the sound links open the files, the videos just loop and the grid is
// its plain lines.

// Before/after sliders (<div class="ba-view">, built by render.py): press anywhere on the image to grab the divider
// and drag it; it stays where it is let go. Arrow keys step it, Home/End jump to the ends.
document.querySelectorAll(".ba-view").forEach(function (v) {
  var pos = 50, drag = false;
  function set(p) {
    pos = Math.max(0, Math.min(100, p));
    v.style.setProperty("--ba", pos);
    v.setAttribute("aria-valuenow", String(Math.round(pos)));
  }
  function at(e) {
    var r = v.getBoundingClientRect();
    return (e.clientX - r.left) / r.width * 100;
  }
  function end() { drag = false; v.classList.remove("dragging"); }
  v.addEventListener("pointerdown", function (e) {
    if (e.button !== 0) return;
    drag = true;
    v.setPointerCapture(e.pointerId);
    v.classList.add("dragging");
    set(at(e));
  });
  v.addEventListener("pointermove", function (e) { if (drag) set(at(e)); });
  v.addEventListener("pointerup", end);
  v.addEventListener("pointercancel", end);
  v.addEventListener("lostpointercapture", end);
  v.addEventListener("keydown", function (e) {
    var step = { ArrowLeft: -2, ArrowRight: 2, Home: -100, End: 100 }[e.key];
    if (step === undefined) return;
    set(pos + step);
    e.preventDefault();
  });
  v.classList.add("ba-js");
});

// Sound previews (<a class="sound" href="….mp3">): play in place, from the start on every press.
document.querySelectorAll("a.sound").forEach(function (a) {
  var audio = null;
  function play(e) {
    e.preventDefault();
    if (!audio) audio = new Audio(a.getAttribute("href"));
    audio.currentTime = 0;
    audio.play().catch(function () {});
    a.classList.remove("playing");
    void a.offsetWidth;
    a.classList.add("playing");
  }
  a.setAttribute("role", "button");
  a.addEventListener("click", play);
  a.addEventListener("keydown", function (e) { if (e.key === " ") play(e); });
});

// Looping videos: paused while off screen; for people who ask for less motion they don't play on their own and get
// controls instead.
(function () {
  var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.querySelectorAll("video[autoplay]").forEach(function (v) {
    if (still) {
      v.removeAttribute("autoplay");
      v.pause();
      v.controls = true;
      return;
    }
    if (!("IntersectionObserver" in window)) return;
    new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) {
          var p = v.play();
          if (p) p.catch(function () {});
        } else {
          v.pause();
        }
      });
    }).observe(v);
  });
})();

// The YouTube video: its picture until it is clicked, then the player in its place. Nothing loads from YouTube before
// the click; without this script the link opens the video on YouTube.
document.querySelectorAll("a.yt[data-yt]").forEach(function (a) {
  a.addEventListener("click", function (e) {
    if (window.gtag) window.gtag("event", "video_play", { video: a.dataset.yt });   // Google Analytics, where it's on the page
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;   // a new tab stays a new tab
    e.preventDefault();
    var box = document.createElement("div"), frame = document.createElement("iframe");
    box.className = "yt";
    frame.src = "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(a.dataset.yt) + "?autoplay=1&rel=0";
    frame.title = (a.getAttribute("aria-label") || "Video").replace(/^Play the video: /, "");
    frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
    frame.allowFullscreen = true;
    frame.referrerPolicy = "strict-origin-when-cross-origin";      // YouTube refuses to play without a referrer
    box.appendChild(frame);
    a.replaceWith(box);
    frame.focus();
  });
});
