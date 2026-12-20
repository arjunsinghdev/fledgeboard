// Interview practice handoff. The interview site is another origin, so it
// can't read what this browser keeps for Fledgeboard. A plain click on any
// link to it opens it as a window we keep a handle on, and tells it what is
// here to offer (cv=1: a saved resume, bk=1: job buckets). If the person
// chooses to use them there, that window asks, and gets them by postMessage:
// tab to tab on this computer, never through a server, and only to windows
// opened from here. Ctrl/middle-click opens a plain tab with nothing shared.
(function () {
  "use strict";
  var IVO = "https://fledgeboard-interview.web.app", opened = [];
  var here = location.pathname.replace(/[^/]*$/, ""), root = /\/resume\/$/.test(here) ? here.replace(/resume\/$/, "") : here;

  function db() { try { return JSON.parse(localStorage.getItem("fr_local_db")) || {}; } catch (e) { return {}; } }
  function resume(d) { try { d = (d || db())["data/resume"]; return d && d.json ? JSON.parse(d.json).R : null; } catch (e) { return null; } }
  function buckets(d) {
    d = d || db();
    var out = [];
    Object.keys(d).forEach(function (p) {
      if (p.indexOf("versions/") !== 0 || !d[p] || d[p].kind !== "bucket") return;
      try {
        var b = JSON.parse(d[p].json);
        if (!b || !Array.isArray(b.jobs) || !b.jobs.length) return;
        out.push({
          id: p.slice(9), name: String(b.name || "Bucket"), made: b.made || 0,
          jobs: b.jobs.slice(0, 50).map(function (j) {
            return { key: j.key, title: j.title, company: j.company, url: j.url, board: j.board, text: j.board === "text" ? String(j.text || "").slice(0, 30000) : undefined };
          })
        });
      } catch (e) {}
    });
    return out.sort(function (a, b) { return a.made - b.made; });
  }

  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href^='" + IVO + "']");
    if (!a || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    var d = db(), extra = "from=fb" + (resume(d) ? "&cv=1" : "") + (buckets(d).length ? "&bk=1" : "");
    var u = a.href.indexOf("#/?") >= 0 ? a.href + "&" + extra : a.href.replace(/#.*$/, "").replace(/\/?$/, "/") + "#/?" + extra;
    var w = window.open(u, "_blank");
    if (!w) return; // blocked: the link opens normally
    e.preventDefault();
    opened = opened.filter(function (x) { return !x.closed; });
    opened.push(w);
  });

  function plain(R) {
    var run = function (ok, no) { try { ok(FRS.plain(R)); } catch (x) { no(); } };
    if (window.FRS && FRS.plain) return new Promise(run);
    return new Promise(function (ok, no) {
      var s = document.createElement("script");
      s.src = root + "assets/studio-render.js";
      s.onload = function () { window.FRS && FRS.plain ? run(ok, no) : no(); };
      s.onerror = no;
      document.head.appendChild(s);
    });
  }

  window.addEventListener("message", function (e) {
    if (e.origin !== IVO || opened.indexOf(e.source) < 0 || !e.data) return;
    var src = e.source, send = function (m) { try { src.postMessage(m, IVO); } catch (x) {} };
    if (e.data.type === "fbi:want-resume") {
      var R = resume();
      if (!R) return send({ type: "fbi:resume", text: "", name: "Your Fledgeboard resume" });
      plain(R).then(function (t) { send({ type: "fbi:resume", text: t, name: "Your Fledgeboard resume" }); },
        function () { send({ type: "fbi:resume", text: "", name: "Your Fledgeboard resume" }); });
    } else if (e.data.type === "fbi:want-buckets") {
      send({ type: "fbi:buckets", buckets: buckets() });
    }
  });
})();
