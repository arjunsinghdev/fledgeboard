// Pip, the job page's helper: the bird and the chat window. What it understands
// and how it answers is in pip.js. The conversation is remembered for this tab,
// so "in India" after "startups" means startups in India.
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var FR = window.FR;
  if (!FR || !window.PipBrain || !$("hb")) return;
  var pip = window.PipBrain(FR);
  var btn = $("hb-btn"), box = $("hb"), log = $("hb-log");

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function still() { return matchMedia("(prefers-reduced-motion: reduce)").matches; }

  // ---------- the bird ----------
  // drawn here once, so the button and the chat header show the same one
  var BIRD = '<svg viewBox="0 0 48 48" aria-hidden="true"><g class="pip__legs"><path class="pip__leg pip__leg--a" d="M20 37v6.5m0 0h-3m3 0h2.5"/><path class="pip__leg pip__leg--b" d="M28 37v6.5m0 0h-3m3 0h2.5"/></g><g class="pip__body"><path class="pip__tail" d="M9 27 3.5 22.5 10 23Z"/><ellipse class="pip__fill" cx="24" cy="25" rx="14.5" ry="13.5"/><ellipse class="pip__belly" cx="27" cy="29.5" rx="8.5" ry="7.5"/><path class="pip__wing" d="M12.5 23c5-2.5 9.5-1 11 3.5-2 4.5-7 6-11.5 3.5Z"/><path class="pip__tuft" d="M23 11.5c-.5-3 1-5 3.5-6-.5 2 0 3.5 1.5 5.5"/><g class="pip__eye"><circle cx="31" cy="20.5" r="2.4"/><circle class="pip__glint" cx="31.8" cy="19.7" r=".8"/></g><path class="pip__beak" d="M37.5 22.5 44 25l-6.5 2.5Z"/></g></svg>';
  Array.prototype.forEach.call(document.querySelectorAll(".pip"), function (p) { p.innerHTML = BIRD; });

  function seen() { try { return localStorage.getItem("fr_hb") === "1"; } catch (e) { return false; } }
  if (seen()) btn.classList.add("is-quiet");
  // now and then Pip takes a short walk, so the corner doesn't sit dead still
  function stroll() {
    // never while someone is about to press it
    if (!box.hidden || still() || document.hidden || btn.matches(":hover") || document.activeElement === btn) return;
    btn.classList.remove("is-walk"); void btn.offsetWidth; btn.classList.add("is-walk");
  }
  btn.addEventListener("animationend", function (e) { if (e.animationName === "pip-walk") btn.classList.remove("is-walk"); });
  ["pointerenter", "focus", "touchstart"].forEach(function (ev) { btn.addEventListener(ev, function () { btn.classList.remove("is-walk"); }, { passive: true }); });
  setTimeout(stroll, 4000);
  setInterval(stroll, 26000);

  // ---------- the conversation, kept for this tab ----------
  var KEY = "fr_help", history = [];
  function remember() { try { sessionStorage.setItem(KEY, JSON.stringify({ ctx: pip.get(), more: more, log: history.slice(-40) })); } catch (e) {} }
  var more = false; // the last answer has more jobs to show
  function recall() {
    try {
      var s = JSON.parse(sessionStorage.getItem(KEY));
      if (!s || !Array.isArray(s.log)) return false;
      s.log.forEach(function (m) { if (m && typeof m.t === "string") draw(m.who === "me" ? "me" : "bot", m.t, Array.isArray(m.a) ? m.a : [], Array.isArray(m.j) ? m.j : []); });
      history = s.log; more = !!s.more;
      if (s.ctx && s.ctx.f && Array.isArray(s.ctx.f.words)) pip.set(s.ctx);
      return history.length > 0;
    } catch (e) { return false; }
  }

  var opener = null;
  function open() {
    opener = document.activeElement;
    box.hidden = false; btn.setAttribute("aria-expanded", "true"); btn.classList.add("is-quiet"); btn.classList.remove("is-walk");
    try { localStorage.setItem("fr_hb", "1"); } catch (e) {}
    if (!log.childNodes.length && !recall()) hello();
    chips(); about();
    log.scrollTop = log.scrollHeight;
    $("hb-q").focus();
  }
  function close() { box.hidden = true; btn.setAttribute("aria-expanded", "false"); if (opener && opener.focus) opener.focus(); else btn.focus(); }
  btn.addEventListener("click", function () { if (box.hidden) open(); else close(); });
  $("hb-x").addEventListener("click", close);
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !box.hidden) close(); });

  function draw(who, text, actions, list) {
    var m = el("div", "hb__msg hb__msg--" + who);
    m.appendChild(el("p", null, text));
    if (list && list.length) { m.classList.add("hb__msg--wide"); m.appendChild(cards(list)); }
    if (actions && actions.length) {
      var row = el("div", "hb__acts");
      actions.forEach(function (a) {
        if (!a || typeof a.t !== "string") return;
        var x;
        if (typeof a.href === "string" && /^(resume\/|https:\/\/)/.test(a.href)) { x = el("a", "hb__act", a.t); x.href = a.href; if (a.href.indexOf("https://") === 0) { x.target = "_blank"; x.rel = "noopener"; } }
        else if (typeof a.hash === "string" && a.hash.charAt(0) === "#") {
          x = el("button", "hb__act", a.t); x.type = "button";
          x.addEventListener("click", function () { FR.go(a.hash); if (window.matchMedia("(max-width: 640px)").matches) close(); });
        } else if (typeof a.to === "string" && /^[a-z-]+$/.test(a.to)) {
          x = el("button", "hb__act", a.t); x.type = "button";
          x.addEventListener("click", function () { var t = $(a.to); if (!t) return; if (window.matchMedia("(max-width: 640px)").matches) close(); t.scrollIntoView({ behavior: still() ? "auto" : "smooth" }); });
        } else return;
        if (a.main) x.classList.add("hb__act--main");
        row.appendChild(x);
      });
      if (row.childNodes.length) m.appendChild(row);
    }
    log.appendChild(m);
    log.scrollTop = log.scrollHeight;
    if (who === "bot") log.scrollTop = Math.min(log.scrollTop, m.offsetTop - log.offsetTop - 10); // a long answer is read from its first line
  }
  // jobs in the chat; a tap opens the company's own page, as in the list
  function cards(list) {
    var ul = el("ul", "hb__jobs"), today = Math.floor(Date.now() / 864e5);
    list.forEach(function (j) {
      if (!j || typeof j.t !== "string" || !/^https:\/\//.test(j.u)) return;
      var a = el("a", "hb__job"), d = today - j.d;
      a.href = j.u; a.target = "_blank"; a.rel = "noopener";
      a.appendChild(el("b", null, j.t));
      a.appendChild(el("span", null, j.c + (j.l ? " · " + j.l : "")));
      a.appendChild(el("span", "hb__pay", (j.p ? j.p + " · " : "") + (d <= 0 ? "today" : d === 1 ? "yesterday" : d + " days ago")));
      a.addEventListener("click", function () { FR.opened(j.k); });
      var li = el("li"); li.appendChild(a); ul.appendChild(li);
    });
    return ul;
  }
  function say(who, text, actions, list) { draw(who, text, actions, list); history.push({ who: who, t: text, a: actions || [], j: list || [] }); remember(); }
  var HELLO = [
    { t: "Check my resume", href: "resume/" },
    { t: "Practise an interview", href: "https://fledgeboard-interview.web.app/" }
  ];
  function hello() {
    say("bot", "Hi, I'm Pip. Ask me about today's jobs, like \"remote data analyst jobs\", \"who's hiring freshers in Bangalore?\" or \"what skills should I learn for data science?\"", HELLO);
  }

  // what the conversation is about, shown above the box with a way to drop it
  function about() {
    var bar = $("hb-ctx");
    var ctx = pip.get();
    bar.textContent = "";
    bar.hidden = !(ctx && pip.any(ctx.f));
    if (bar.hidden) return;
    bar.appendChild(el("span", null, "Talking about: " + pip.what(ctx.f)));
    var x = el("button", null, "Start over"); x.type = "button";
    x.addEventListener("click", function () { pip.set(null); more = false; remember(); about(); chips(); $("hb-q").focus(); });
    bar.appendChild(x);
  }
  // follow-ups that make sense from here
  function chips() {
    var c = $("hb-chips"); c.textContent = "";
    var here = ""; try { here = localStorage.getItem("fr_country") || ""; } catch (e) {}
    if (here === "none") here = "";
    var list, ctx = pip.get(), f = ctx && ctx.f;
    if (f && pip.any(f)) {
      list = more ? ["show more"] : [];
      if (!f.cn && !f.place && !f.wh) list.push(here ? "in " + here : "in India");
      if (!f.remote && !f.onsite && !f.wh) list.push("remote only");
      if (!f.fresher && !f.intern && !f.lv && !f.exp) list.push("open to freshers");
      if (ctx.intent !== "skills") list.push("which skills?");
      if (ctx.intent !== "pay") list.push("what do they pay?");
      if (ctx.intent !== "companies") list.push("who's hiring?");
    } else list = ["New today", here ? "Who's hiring freshers in " + here + "?" : "Who's hiring freshers?", "Top skills right now", "Remote jobs paying over $100k", "What else can you do?"];
    list.forEach(function (q) {
      var b = el("button", "hb__chip", q); b.type = "button";
      b.addEventListener("click", function () { ask(q); });
      c.appendChild(b);
    });
  }
  $("hb-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var q = $("hb-q").value.trim();
    if (!q) return;
    $("hb-q").value = "";
    ask(q);
  });
  function ask(q) {
    say("me", q);
    var typing = el("div", "hb__msg hb__msg--bot hb__typing"); typing.appendChild(el("p", null, "…"));
    log.appendChild(typing); log.scrollTop = log.scrollHeight;
    box.classList.add("is-thinking");
    setTimeout(function () {
      typing.remove(); box.classList.remove("is-thinking");
      var a = pip.answer(q);
      more = !!a.more;
      // counted from the jobs loaded so far
      if (a.counted && !FR.complete()) a.t += " (Jobs are still loading, so these numbers will grow.)";
      say("bot", a.t, a.a, a.j);
      about(); chips();
      if (a.go) { FR.go(a.go); if (window.matchMedia("(max-width: 640px)").matches) close(); }
    }, still() ? 0 : 420);
  }

  // the greeting bubble says hello once, a little after the page settles
  if (!seen()) setTimeout(function () { btn.classList.add("is-hello"); }, 2500);
})();
