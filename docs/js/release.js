/* Pages caches index.html for ~10 minutes and it cannot carry a version in its own URL.
   Ask the server (no cache) which release is live; if this page is older, reload it under a fresh URL. */
(function () {
  var REL = "12";
  fetch("version.json?t=" + Date.now(), {cache: "no-store"}).then(function (r) { return r.ok ? r.json() : null; }).then(function (v) {
    if (!v || v.rel === REL) return;
    var u = new URL(location.href); if (u.searchParams.get("rel") === v.rel) return;
    u.searchParams.set("rel", v.rel); location.replace(u.toString());
  }).catch(function () {});
})();

/* On a slow line the page is readable before it can answer. What was asked or pressed in the meantime is kept, and done when the data is in (see boot in main.js). */
(function () {
  var keep = function (what, e) {
    if (window.tabuReady) return;
    e.preventDefault(); window.tabuEarly = what;
    var n = document.getElementById(what.form === "pform" ? "p-answer" : "notice");
    if (n && what.form) n.innerHTML = '<div class="notice" role="status">השאלה התקבלה. הנתונים עוד נטענים, והתשובה תופיע כאן.</div>';
  };
  document.addEventListener("submit", function (e) { keep({form: e.target.id}, e); }, true);
  document.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.target.tagName === "TEXTAREA" && e.target.form) keep({form: e.target.form.id}, e);
  }, true);
  document.addEventListener("click", function (e) { var b = e.target.closest && e.target.closest("[data-view]"); if (b) keep({view: b.dataset.view}, e); }, true);
})();
