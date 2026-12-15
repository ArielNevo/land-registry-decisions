/* Pages caches index.html for ~10 minutes and it cannot carry a version in its own URL.
   Ask the server (no cache) which release is live; if this page is older, reload it under a fresh URL. */
(function () {
  var REL = "10";
  fetch("version.json?t=" + Date.now(), {cache: "no-store"}).then(function (r) { return r.ok ? r.json() : null; }).then(function (v) {
    if (!v || v.rel === REL) return;
    var u = new URL(location.href); if (u.searchParams.get("rel") === v.rel) return;
    u.searchParams.set("rel", v.rel); location.replace(u.toString());
  }).catch(function () {});
})();
