// Pip, the job page's helper. Not an AI: it reads a question as filters and
// a kind of answer, counts today's jobs, and remembers what the conversation
// is about, so "in India" after "startups" means startups in India.
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var FR = window.FR;
  if (!FR || !$("hb")) return;
  var btn = $("hb-btn"), box = $("hb"), log = $("hb-log");

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function fmt(n) { return n.toLocaleString("en-US"); }
  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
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
  var KEY = "fr_help", ctx = null, history = [];
  // the country is kept by name: its number can change when the data is rebuilt
  function remember() {
    var c = ctx, D = FR.data();
    if (c && c.f.ci != null) { if (!D) return; c = { intent: c.intent, f: merge(c.f, {}) }; c.f.cn = D.countries[c.f.ci]; delete c.f.ci; }
    try { sessionStorage.setItem(KEY, JSON.stringify({ ctx: c, log: history.slice(-40) })); } catch (e) {}
  }
  var stored = null; // a context read back before the data arrived
  function revive() {
    var D = FR.data();
    if (!stored || !D) return;
    var c = stored; stored = null;
    if (c.f.cn != null) { var i = (D.countries || []).indexOf(c.f.cn); delete c.f.cn; if (i < 0) return; c.f.ci = i; }
    if (!ctx) ctx = c;
  }
  function recall() {
    try {
      var s = JSON.parse(sessionStorage.getItem(KEY));
      if (!s || !Array.isArray(s.log)) return false;
      s.log.forEach(function (m) { if (m && typeof m.t === "string") draw(m.who === "me" ? "me" : "bot", m.t, Array.isArray(m.a) ? m.a : []); });
      history = s.log; stored = s.ctx && s.ctx.f && Array.isArray(s.ctx.f.words) ? s.ctx : null; if (stored) delete stored.f.ci; revive();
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

  function draw(who, text, actions) {
    var m = el("div", "hb__msg hb__msg--" + who);
    m.appendChild(el("p", null, text));
    if (actions && actions.length) {
      var row = el("div", "hb__acts");
      actions.forEach(function (a) {
        if (!a || typeof a.t !== "string") return;
        var x;
        if (typeof a.href === "string" && /^(resume\/|https:\/\/)/.test(a.href)) { x = el("a", "hb__act", a.t); x.href = a.href; if (a.href.indexOf("https://") === 0) { x.target = "_blank"; x.rel = "noopener"; } }
        else if (typeof a.hash === "string" && a.hash.charAt(0) === "#") {
          x = el("button", "hb__act", a.t); x.type = "button";
          x.addEventListener("click", function () { FR.go(a.hash); if (window.matchMedia("(max-width: 640px)").matches) close(); });
        } else return;
        if (a.main) x.classList.add("hb__act--main");
        row.appendChild(x);
      });
      if (row.childNodes.length) m.appendChild(row);
    }
    log.appendChild(m);
    log.scrollTop = log.scrollHeight;
  }
  function say(who, text, actions) { draw(who, text, actions); history.push({ who: who, t: text, a: actions || [] }); remember(); }
  var HELLO = [
    { t: "Check my resume", href: "resume/" },
    { t: "Practise an interview", href: "https://fledgeboard-interview.web.app/" }
  ];
  function hello() {
    say("bot", "Hi, I'm Pip. Ask me about today's jobs: who's hiring, skills in demand, pay, startups, remote, visas. I can also help you check your resume or practise an interview.", HELLO);
  }

  // what the conversation is about, shown above the box with a way to drop it
  function about() {
    var bar = $("hb-ctx");
    revive();
    bar.textContent = "";
    bar.hidden = !(FR.data() && ctx && any(ctx.f));
    if (bar.hidden) return;
    bar.appendChild(el("span", null, "Talking about: " + what(ctx.f)));
    var x = el("button", null, "Start over"); x.type = "button";
    x.addEventListener("click", function () { ctx = null; stored = null; remember(); about(); chips(); $("hb-q").focus(); });
    bar.appendChild(x);
  }
  // follow-ups that make sense from here
  function chips() {
    var c = $("hb-chips"); c.textContent = "";
    var here = ""; try { here = localStorage.getItem("fr_country") || ""; } catch (e) {}
    if (here === "none") here = "";
    var list;
    if (ctx && any(ctx.f)) {
      list = [];
      if (ctx.f.ci == null) list.push(here ? "in " + here : "in India");
      if (!ctx.f.remote) list.push("remote only");
      if (!ctx.f.fresher && !ctx.f.intern) list.push("open to freshers");
      if (ctx.intent !== "skills") list.push("which skills?");
      if (ctx.intent !== "pay") list.push("what do they pay?");
      if (ctx.intent !== "companies") list.push("who's hiring?");
    } else list = ["How many startups are hiring?", here ? "Fresher jobs in " + here : "Remote jobs for freshers", "Top skills right now", "Who's hiring freshers?", "How do I apply?"];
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
      var a = answer(q);
      // counted from the jobs loaded so far
      if (a.counted && !FR.complete()) a.t += " (Jobs are still loading, so these numbers will grow.)";
      say("bot", a.t, a.a);
      about(); chips();
    }, still() ? 0 : 420);
  }

  // ---------- reading a question ----------
  var ROLES = ["data analyst", "business analyst", "data scientist", "data engineer", "analytics engineer", "machine learning", "frontend", "front end", "backend", "back end", "full stack", "fullstack", "software engineer", "developer", "devops", "site reliability", "sre", "cloud", "security", "qa", "android", "ios", "mobile", "designer", "product manager", "product designer", "marketing", "sales", "account executive", "customer success", "customer support", "recruiter", "accountant", "accounting", "finance", "analyst", "engineer"];
  var ALIAS = { "usa": "United States", "uk": "United Kingdom", "great britain": "United Kingdom", "britain": "United Kingdom", "uae": "United Arab Emirates", "dubai": "United Arab Emirates", "bangalore": "India", "bengaluru": "India", "hyderabad": "India", "pune": "India", "delhi": "India", "mumbai": "India", "gurgaon": "India", "noida": "India", "chennai": "India", "london": "United Kingdom", "toronto": "Canada", "berlin": "Germany" };
  // names that are also everyday words ("scale", "remote") mean the company only as "at X" or "X jobs"
  var EVERYDAY = /^(the|and|for|jobs?|data|cloud|india|remote|startup|engineer|design|sales|people|product|security|finance|marketing|research|global|digital|software|analytics|platform|network|systems?|labs?|health|money|energy|travel|social|mobile|simple|bright|clear|future|united|states|kingdom|america|europe|africa|asia|scale|match|even|wise|flex|help|notion|mercury|linear|chime|lattice|loom|python|react|golang|kotlin|swift|docker|oracle|intern|senior|junior|manager|freshers?|salary|skills?|hiring|visas?|sponsor|apply|hybrid|lead|level|link|privacy|share|onsite|contract|staff|principal|director|support|legal|operations|company|companies|startups?|work|team|open|pay|india)$/;
  var names = null; // lowercased company name -> the name
  function companies() {
    if (names) return names;
    names = {};
    (FR.data().companies || []).forEach(function (n) { names[n.toLowerCase()] = n; });
    return names;
  }
  function company(l) {
    var best = "", all = companies(), skill = {};
    (FR.data().tags || []).forEach(function (t) { skill[t.toLowerCase()] = 1; });
    Object.keys(all).forEach(function (n) {
      if (n.length < 2 || n.length <= best.length || l.indexOf(n) < 0) return;
      if (!new RegExp("(^|[^a-z0-9])" + esc(n) + "($|[^a-z0-9])").test(l)) return;
      var at = new RegExp("\\b(at|does|do|is|are|about) " + esc(n) + "($|[^a-z0-9])").test(l);
      // a name that is also a skill (Docker, Figma) means the skill, unless it's "at Docker"
      if (skill[n]) { if (at) best = n; return; }
      var asked = at || new RegExp("(^|[^a-z0-9])" + esc(n) + "('s)? (jobs?|roles?|hiring|careers?|openings?|internships?)").test(l) || l.trim() === n;
      if (EVERYDAY.test(n) || ROLES.indexOf(n) >= 0) { if (at) best = n; return; }
      if (asked || n.length >= 6) best = n;
    });
    return best ? all[best] : "";
  }

  function parse(l) {
    var D = FR.data(), f = { words: [] };
    if (!D) return f;
    if (/\bremote|work from home|\bwfh\b/.test(l)) f.remote = 1;
    if (/\bintern(ship)?s?\b/.test(l)) f.intern = 1;
    else if (/fresher|entry|new ?grad|graduate|junior|beginner|no experience|0 ?(-|to)? ?1 ?y/.test(l)) f.fresher = 1;
    if (/visa|sponsor|h-?1b/.test(l)) f.visa = 1;
    if (/\byc\b|y ?combinator/.test(l) && D.company_yc) f.yc = 1;
    // "YC startups" means every YC company; "small" only when asked for
    if (/\bsmall\b.{0,12}(team|compan|start)|early[- ]stage/.test(l) || (!f.yc && /start-?ups?/.test(l))) f.small = 1;
    if (/\b(today|since yesterday|new jobs|newest|latest|just posted)\b/.test(l)) f.posted = 1;
    else if (/\b(this week|last week|past week|7 days)\b/.test(l)) f.posted = 7;
    var pm = l.match(/(?:over|above|more than|at least|min(?:imum)?)\s*\$?\s*(\d{2,3})\s*k\b|\$\s*(\d{2,3})\s*k\b|\b(\d{2,3})\s*k\s*\+/);
    if (pm) f.pay = +(pm[1] || pm[2] || pm[3]) * 1000;
    var co = company(l);
    if (co) { f.co = co; l = l.split(co.toLowerCase()).join(" "); }
    var ci = -1;
    (D.countries || []).forEach(function (c, i) { if (ci < 0 && new RegExp("\\b" + esc(c.toLowerCase()) + "\\b").test(l)) ci = i; });
    if (ci < 0) Object.keys(ALIAS).forEach(function (k) { if (ci < 0 && new RegExp("\\b" + k + "\\b").test(l)) ci = (D.countries || []).indexOf(ALIAS[k]); });
    // "us" only where it means the country, not "help us"
    if (ci < 0 && /\b(in|the|for) us\b|\bus[- ](jobs?|based|remote|only)\b/.test(l)) ci = (D.countries || []).indexOf("United States");
    if (ci >= 0) f.ci = ci;
    for (var i = 0; i < ROLES.length; i++) if (new RegExp("\\b" + ROLES[i] + "s?\\b").test(l)) { f.words = ROLES[i].split(" "); f.role = ROLES[i]; break; }
    {
      var tag = (D.tags || []).filter(function (t) { return t.length > 1 && new RegExp("(^|[^a-z0-9+#])" + esc(t.toLowerCase()) + "($|[^a-z0-9+#])").test(l); }).sort(function (a, b) { return b.length - a.length; })[0];
      // short names like Go or R count only as "go jobs", "r developer"
      var short = tag && /^(go|r|c|ai)$/i.test(tag);
      if (tag && (!short || new RegExp("\\b" + tag.toLowerCase() + " (jobs?|roles?|developers?|engineers?)").test(l)) && tag.toLowerCase() !== f.role && !new RegExp("\\bto " + esc(tag.toLowerCase()) + "\\b").test(l)) f.tag = tag;
    }
    // a place that is not a country: "jobs in new york" searches the location text
    if (ci < 0) {
      var pl = l.match(/\bin ([a-z][a-z .'-]{2,30}?)(?= (?:jobs?|roles?|that|which|with|for|and|at|right|now|today|only)\b|[?!.,]|\s*$)/);
      var place = pl ? pl[1].trim() : "";
      if (place && !/^(the |a |an |demand|general|total|it\b|this|that|tech|my |your |their |which|what|order|case|touch|mind|[0-9])/.test(place) &&
        place !== f.role && ROLES.indexOf(place) < 0 && !(f.tag && f.tag.toLowerCase() === place) && isPlace(place)) f.place = place;
    }
    return f;
  }
  // somewhere at least one job's location names
  function isPlace(p) {
    var w = p.split(/\s+/);
    return FR.jobs().some(function (j) { var loc = j.location.toLowerCase(); for (var i = 0; i < w.length; i++) if (loc.indexOf(w[i]) < 0) return false; return true; });
  }
  function any(f) { return !!(f.remote || f.intern || f.fresher || f.visa || f.yc || f.small || f.posted || f.pay || f.co || f.place || f.ci != null || (f.words && f.words.length) || f.tag); }
  // a follow-up adds to what came before; a new place, role, skill or company replaces the old one
  function merge(a, b) {
    var mine = b.words && b.words.length, f = { words: mine ? b.words : a.words || [] };
    var role = mine ? b.role : a.role; if (role) f.role = role;
    ["remote", "intern", "fresher", "visa", "yc", "small"].forEach(function (k) { if (a[k] || b[k]) f[k] = 1; });
    if (b.intern) delete f.fresher;
    // "startups" after "jobs at Stripe" is a new subject, and so is a company after "startups"
    if (a.co && !b.co && (b.small || b.yc)) a = merge(a, {}), delete a.co;
    if (b.co) { delete f.small; delete f.yc; }
    ["posted", "pay", "co", "tag"].forEach(function (k) { var v = b[k] || a[k]; if (v) f[k] = v; });
    if (b.ci != null) f.ci = b.ci; else if (b.place) f.place = b.place; else { if (a.ci != null) f.ci = a.ci; if (a.place) f.place = a.place; }
    return f;
  }
  // what kind of answer the question wants
  function intent(l) {
    if (/skill|in demand|trend|popular|what should i (learn|study)|\btools?\b|tech stack|ask(ed)? for|require/.test(l)) return "skills";
    if (/salary|salaries|\bpay\b|\bpaid\b|how much|\bearn|\bctc\b|package|\blpa\b|compensation/.test(l)) return "pay";
    if (/which countr|what countr|top countr|countries|where .*(most|more) jobs|\bwhere\b/.test(l)) return "countries";
    if (/how many|number of|\bcount\b|total/.test(l)) return "count";
    if (/compan|who.?s hiring|who is hiring|hiring (the )?most|employer|which start-?ups?|list (of|the)|\bnames?\b/.test(l)) return "companies";
    return "";
  }

  // the jobs the page shows by default: posted in the last 60 days
  function pool() { return FR.jobs().filter(function (j) { return !FR.old(j); }); }
  function match(f) {
    var D = FR.data(), regs = D.country_regions || [], today = Math.floor(Date.now() / 864e5), place = f.place ? f.place.split(/\s+/) : [];
    return pool().filter(function (j) {
      if (f.remote && !(j.flags & 1)) return false;
      if (f.fresher && !(j.flags & 8)) return false;
      if (f.intern && j.type !== "intern") return false;
      if (f.visa && !(j.flags & 2)) return false;
      if (f.yc && !j.yc) return false;
      if (f.small && !j.small) return false;
      if (f.co && j.company !== f.co) return false;
      if (f.posted && j.day < today - f.posted) return false;
      if (f.pay && j.payMax < f.pay) return false;
      if (f.ci != null && !FR.inCountry(j, f.ci, regs[f.ci] || 0)) return false;
      if (f.tag && j.tags.indexOf(f.tag) < 0) return false;
      for (var i = 0; i < f.words.length; i++) if (j.hay.indexOf(f.words[i]) < 0) return false;
      for (var k = 0; k < place.length; k++) if (j.location.toLowerCase().indexOf(place[k]) < 0) return false;
      return true;
    });
  }
  var STEPS = [60000, 100000, 150000, 200000, 250000]; // the page's salary filter
  function hash(f) {
    var D = FR.data(), p = new URLSearchParams(), q = (f.words || []).concat(f.place ? f.place.split(/\s+/) : []);
    if (q.length) p.set("q", q.join(" "));
    if (f.tag) p.set("tag", f.tag);
    if (f.co) p.set("co", f.co);
    if (f.ci != null) p.set("region", "c:" + D.countries[f.ci]);
    if (f.posted) p.set("posted", String(f.posted));
    if (f.pay) p.set("pay", String(STEPS.filter(function (v) { return v <= f.pay; }).pop() || 1));
    if (f.remote) p.set("mode", "remote");
    if (f.intern) p.set("type", "intern");
    if (f.fresher) p.set("fresher", "1");
    if (f.small) p.set("small", "1");
    if (f.visa) p.set("visa", "1");
    if (f.yc) p.set("yc", "1");
    return "#" + p.toString();
  }
  // "remote data analyst jobs at startups and small teams in India that sponsor visas"
  function what(f, n) {
    var D = FR.data(), w = [];
    if (f.posted === 1) w.push("new"); else if (f.posted) w.push("this week's");
    if (f.remote) w.push("remote");
    if (f.tag) w.push(f.tag);
    if (f.role) w.push(f.role);
    w.push((f.intern ? "internship" : "job") + (n === 1 ? "" : "s"));
    if (f.co) w.push("at " + f.co);
    else if (f.yc && f.small) w.push("at small YC startups");
    else if (f.yc) w.push("at YC startups");
    else if (f.small) w.push("at startups and small teams");
    if (f.ci != null) w.push("in " + D.countries[f.ci]); else if (f.place) w.push("in " + f.place.replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); }));
    if (f.fresher) w.push("open to freshers");
    if (f.visa) w.push("that sponsor visas");
    if (f.pay) w.push("paying " + money(f.pay) + "+");
    return w.join(" ");
  }
  // the page's place search also reads titles, and its salary filter has fixed
  // steps: when the page may show a slightly different number, the button doesn't name one
  function show(f, list) { var exact = !f.place && (!f.pay || STEPS.indexOf(f.pay) >= 0); return { t: "Show " + (exact ? fmt(list.length) + (list.length === 1 ? " job" : " jobs") : "them") + " →", hash: hash(f), main: true }; }
  function topBy(list, key, n) {
    var c = {};
    list.forEach(function (j) { key(j).forEach(function (k) { c[k] = (c[k] || 0) + 1; }); });
    return Object.keys(c).sort(function (a, b) { return c[b] - c[a]; }).slice(0, n).map(function (k) { return [k, c[k]]; });
  }
  function distinct(list, key) { var c = {}; list.forEach(function (j) { c[key(j)] = 1; }); return Object.keys(c).length; }
  function median(a) { a = a.slice().sort(function (x, y) { return x - y; }); var m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; }
  function money(n) { return "$" + (n >= 1000 ? Math.round(n / 1000) + "k" : fmt(n)); }

  var TOOLS = [{ t: "Open the resume tools", href: "resume/", main: true }];

  // ---------- answers about the site ----------
  function site(l) {
    if (/^ (hi|hello|hey|hii+|namaste|yo)\b/.test(l) && l.length < 16) return { t: "Hi! What are you looking for? Try \"remote data analyst jobs\", \"how many startups are hiring?\" or \"how do I apply?\"" };
    if (/thank|thx|\bgreat\b|awesome|\bnice\b/.test(l) && l.length < 30 && !/\b(jobs?|roles?|in|at)\b/.test(l)) return { t: "Happy to help. Good luck with the applications!" };
    if (/what (else )?can (you|i) do|what (else )?(do you|does this site) (do|offer)|\bhelp( me)?$|features|services/.test(l)) return { t: "Here's what Fledgeboard does, all free and without an account: find jobs straight from company careers pages, with pay, visa and fresher filters; save a search and see what's new next visit; get new jobs by email through a feed (under \"How it works\"); check how software reads your resume and which skills a job wants that it's missing; and practise an interview out loud for a job or a bucket of jobs, in English, Hinglish or Hindi.", a: [{ t: "Check my resume", href: "resume/", main: true }, { t: "Practise an interview", href: "https://fledgeboard-interview.web.app/" }] };
    if (/who are you|your name|what are you|are you (an? )?(ai|bot|human|real)/.test(l)) return { t: "I'm Pip, Fledgeboard's helper. I'm not an AI: I read your question as filters, count today's jobs and tell you what I found. That also means I can't chat about anything else." };
    if (/\bapply|application|applying/.test(l)) return { t: "Click a job: it opens the company's own application page, and you apply there. Fledgeboard never asks for an account. Before you apply, \"Compare with my resume\" on a job shows which of its skills your resume doesn't mention yet.", a: TOOLS };
    if (/\bats\b|ats score/.test(l)) return { t: "There is no single ATS score: every company's hiring software works differently, and most don't score resumes at all. The resume tools check what all of them need, that software can read your resume's text, sections and dates, and show which of a job's skills it mentions.", a: TOOLS };
    if (/resume|\bcv\b|tailor|cover letter|keyword/.test(l)) return { t: "The resume tools are free and work in your browser with no account. They check that software can read your resume, show the skills a job asks for that yours doesn't mention, and suggest rewording. Nothing is added without your OK.", a: TOOLS };
    if (/interview|\bprepar(e|ation)\b/.test(l)) return { t: "Practise out loud with Fledgeboard Interview: an interviewer asks questions from your resume and the job, in English, Hinglish or Hindi, cross-questions what you say, digs into vague answers, and then shows what to fix (pace, filler words, structure, numbers). Free, no account, in your browser. On a job here, \"Practise the interview\" starts one for that job.", a: [{ t: "Practise an interview", href: "https://fledgeboard-interview.web.app/", main: true }] };
    if (/sign ?up|log ?in|register|my account|an account(?! (exec|manag|direct))|why.*(sign|account)/.test(l)) return { t: "You never need an account: searching, applying and the resume tools all work without one. Signing in is only for keeping your resume on more than one device." };
    if (/(\bold\b|stale|expired|60\+?[- ]day)/.test(l) && /job|listing|posting|day/.test(l)) return { t: "Jobs open for more than 60 days are hidden unless you ask for them: the line above the results says how many, with a link to show them. Saved jobs always show. My counts leave them out too, so they match the page." };
    if (/how (does|do) (this|it|fledgeboard)|how it works|what is (this|fledgeboard)|where.*(jobs|data) come|\bsource|(is|are) (this|it|these|they|the jobs?|fledgeboard) real|real or fake|legit|\bfake|scam/.test(l)) return { t: "Fledgeboard reads each company's own job board every day, through the hiring software the company uses (Greenhouse, Lever, Ashby and others). Every job opens the company's own application page: no reposts and no recruiters. It is free and needs no account." };
    if (/how (do i|to) (use|search|find)|\bfilters?\b/.test(l)) return { t: "Type what you want in plain words, like \"remote python intern india\": words such as remote, intern, fresher, visa and a country are read as filters. The buttons under the search box are one-tap filters, and the row above the jobs narrows by date, level, role, experience, job type and salary." };
    if (/updated?\b|daily|how often|alert|notif|\brss\b|email me/.test(l)) return { t: "Jobs are updated every day. For alerts, set up a search and press \"Get alerts\" above the results: it's saved on this browser (up to 30, no account), and every visit shows how many new jobs match each one. For email, the RSS feeds under \"How it works\" work with a free service like Blogtrottr. Jobs posted since your last visit get a NEW badge." };
    if (/\bsave|\bstar\b|bookmark/.test(l)) return { t: "Click ★ on a job to save it on this browser. Tick \"★ Saved\" in the filters to see only saved jobs." };
    if (/\bshare|copy link/.test(l)) return { t: "\"Copy link\" copies a link that opens exactly this search, with every filter. Send it to a friend or bookmark it." };
    if (/\bfree\b|\bcost|price|paid plan|\btip\b|donat|support (you|this|the site)|\bupi\b|paypal/.test(l)) return { t: "Fledgeboard is free: no ads, no paid plan, no selling your data. If it helped you, an optional tip keeps it running (UPI or PayPal, at the bottom of the page)." };
    if (/privacy|my data|cookie|tracking|is it safe|safe to/.test(l)) return { t: "Searching sets no cookies and needs no account; visits are counted anonymously. In the resume tools your resume stays in your browser unless you choose to sign in and save it to your account, and you can delete it any time. This chat stays in this tab." };
    if (/contact|remove (a|my|our)|\breport|\bbug\b|wrong|mistake|feedback/.test(l)) return { t: "Details like salary and visa are read automatically and can be wrong, so check the company's page before you apply. To report something or get a company removed, contact Arjun from his site.", a: [{ t: "Contact Arjun", href: "https://arjunsinghdev.github.io" }] };
    if (/what does fresher|fresher.?friendly mean|mean.*fresher/.test(l)) return { t: "\"Open to freshers\" means the posting is an internship or new-grad role, or asks for 0–1 years of experience." };
    if (/what does .*visa|visa mean|sponsorship mean/.test(l)) return { t: "\"Sponsors visas\" means the posting says the company sponsors work visas. \"No sponsorship\" means it says it can't. Most postings say nothing, so always confirm with the company." };
    if (/what (is|does) (a )?(yc|y ?combinator)|yc mean/.test(l)) return { t: "YC is Y Combinator, a well-known startup investor. \"YC startups\" are companies it has backed: usually small teams, where early hires get a lot of responsibility." };
    if (/small team.* mean|what.*small team/.test(l)) return { t: "\"Small teams\" are young startups and small companies: fewer applicants per role, and founders often read every application." };
    return null;
  }

  // ---------- answers counted from the jobs ----------
  function market(f, it) {
    var scoped = any(f), list = scoped ? match(f) : pool(), of = scoped ? what(f, list.length) : "jobs posted in the last 60 days";
    if (!list.length) return { t: "No " + of + " right now. Try dropping a word, or tap \"Start over\"." };
    var acts = scoped ? [show(f, list)] : [];

    if (it === "skills") {
      if (list.length < 5) return { t: "Only " + fmt(list.length) + " " + of + ", too few to say which skills they ask for most.", a: acts };
      // postings whose text hasn't been read yet say nothing about skills
      var read = list.filter(function (j) { return !(j.flags & 16); });
      if (read.length < 5) return { t: "The details of these " + fmt(list.length) + " " + of + " haven't been read yet. Ask again in a few days.", a: acts };
      var top = topBy(read, function (j) { return j.tags; }, 8);
      if (!top.length) return { t: "The " + fmt(list.length) + " " + of + " don't name specific tools in their descriptions.", a: acts };
      return { t: "Skills the " + fmt(list.length) + " " + of + " ask for most: " + top.map(function (x) { return x[0] + " (" + Math.round(100 * x[1] / read.length) + "%)"; }).join(", ") + "." + (read.length < list.length ? " Counted over the " + fmt(read.length) + " whose details have been read." : ""), a: acts };
    }
    if (it === "pay") {
      var paid = list.filter(function (j) { return j.payMax > 0; });
      if (paid.length < 5) return { t: (paid.length ? "Only " + fmt(paid.length) : "None") + " of the " + fmt(list.length) + " " + of + " show" + (paid.length === 1 || (!paid.length && list.length === 1) ? "s" : "") + " pay" + (paid.length ? ", too few to say what's typical." : "."), a: acts };
      var mx = median(paid.map(function (j) { return j.payMax; })), mn = median(paid.map(function (j) { return j.payMin || j.payMax; }));
      return { t: fmt(paid.length) + " of the " + fmt(list.length) + " " + of + " show pay. The middle one runs about " + money(mn) + "–" + money(mx) + " a year (converted to US dollars, roughly). Each job shows its pay as written.", a: [{ t: "Show them, highest pay first →", hash: hashPay(f), main: true }] };
    }
    if (it === "countries") {
      var D = FR.data();
      var tcn = topBy(list, function (j) { return j.countries.map(function (i) { return D.countries[i]; }); }, 6);
      if (!tcn.length) return { t: "The " + fmt(list.length) + " " + of + " don't name a country (most are remote).", a: acts };
      return { t: "Where the " + fmt(list.length) + " " + of + " are: " + tcn.map(function (x) { return x[0] + " (" + fmt(x[1]) + ")"; }).join(", ") + ".", a: acts };
    }
    var nco = distinct(list, function (j) { return j.company; });
    var tc = topBy(list, function (j) { return [j.company]; }, it === "companies" ? 8 : 4).map(function (x) { return x[0] + " (" + fmt(x[1]) + ")"; });
    if (it === "companies") return { t: fmt(list.length) + " " + of + ", at " + fmt(nco) + (nco === 1 ? " company: " + list[0].company : " companies. Hiring the most: " + tc.join(", ")) + ".", a: acts };
    if (it === "count" && !scoped) {
      var s = FR.data().stats;
      return { t: fmt(s.jobs) + " open jobs at " + fmt(s.companies) + " companies right now. " + fmt(list.length) + " were posted in the last 60 days, " + fmt(s.new_24h) + " since yesterday. " + fmt(s.fresher) + " are open to freshers, " + fmt(s.remote) + " are remote" + (s.yc ? " and " + fmt(s.yc) + " are at YC startups" : "") + "." };
    }
    // "how many startups": the companies count as much as the jobs
    return { t: fmt(list.length) + " " + of + " right now" + (f.co ? "" : ", at " + fmt(nco) + (nco === 1 ? " company, " + list[0].company : " companies") + (nco > 1 ? ". The most are at " + tc.slice(0, it === "count" ? 4 : 3).join(", ") : "")) + ".", a: acts };
  }
  function hashPay(f) { var p = new URLSearchParams(hash(f).slice(1)); if (!p.get("pay")) p.set("pay", "1"); p.set("sort", "pay"); return "#" + p.toString(); }

  // nothing recognised: the leftover words as a plain search ("real estate jobs")
  var STOP = /^(jobs?|roles?|openings?|positions?|vacanc(y|ies)|work|show|me|find|any|are|there|the|a|an|for|i|im|am|want|need|looking|look|search|list|all|some|please|hiring|with|in|at|of|to|and|or|is|do|does|you|have|has|can|get|give|tell|about|on|my|as|that|this|it|be|what|which|who|how|many|much|related|field|sector|industry|interested|like|would|now|right|currently|available)$/;
  function loose(l) {
    var w = l.replace(/[^a-z0-9+#. -]/g, " ").split(/\s+/).filter(function (x) { return x.length > 1 && !STOP.test(x); });
    if (!w.length || w.length > 3) return null;
    var f = { words: w, role: w.join(" ") };
    return match(f).length ? f : null;
  }
  function answer(q) {
    var l = " " + q.toLowerCase().replace(/[“”"]/g, "").replace(/\s+/g, " ").trim() + " ";
    if (/^ (reset|clear|start over|new search|forget (it|that)|never ?mind) /.test(l)) { ctx = null; return { t: "Okay, starting fresh. What are you looking for?" }; }
    var ready = FR.ready();
    var f2 = ready ? parse(l) : { words: [] }, i2 = intent(l);
    // questions about the site come first, unless the words are plainly a question about jobs
    var s = site(l);
    if (s && !(ready && any(f2) && i2)) return s;
    if (!ready) return { t: "Still loading today's jobs. Ask again in a few seconds." };

    var words = l.trim().split(" ").length;
    var joins = /^ (and|also|what about|how about|only|just|but|in|for|with|at|ok|okay|now|then|same|those|these) /.test(l);
    var refers = /\b(they|them|those|these|that|there|it)\b/.test(l);
    var f, it;
    if (ctx && any(f2) && (joins || refers || (!i2 && words <= 3 && !/\b(jobs?|roles?|openings?)\b/.test(l)))) { f = merge(ctx.f, f2); it = i2 || ctx.intent; } // "in india", "remote only"
    else if (ctx && !any(f2) && i2 && (refers || words <= 5)) { f = ctx.f; it = i2; }                                                            // "what do they pay?"
    else if (any(f2) || i2) { f = f2; it = i2 || "search"; }
    else if ((f = loose(l))) it = "search";
    else return { t: "I'm not sure about that one. I can count jobs for you: try a role, a skill, a company or a place, like \"remote Python jobs\", \"startups in India\" or \"jobs at Stripe\". Or ask how Fledgeboard works." };

    ctx = { f: f, intent: it };
    var a = market(f, it);
    a.counted = true;
    return a;
  }

  // the greeting bubble says hello once, a little after the page settles
  if (!seen()) setTimeout(function () { btn.classList.add("is-hello"); }, 2500);
})();
