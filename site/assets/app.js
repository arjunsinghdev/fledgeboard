// Freshroles: loads one JSON file of jobs and filters it in the browser.
// Every filter lives in the URL hash, so any search can be shared.
(function () {
  "use strict";

  var CFG = window.FRESHROLES || {};
  var PAGE = 40;
  var DAY = 86400;
  var $ = function (id) { return document.getElementById(id); };

  var data = null;       // the dataset
  var jobs = [];         // decoded rows
  var shown = [];        // current filtered + sorted list
  var rendered = 0;
  var levelNames = [];
  var previewed = false, failed = false; // first.json shown; jobs.json failed
  var today = Math.floor(Date.now() / 1000 / DAY);
  var saved = load("fr_saved", {});
  var lastVisit = load("fr_last_visit", 0);

  function load(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function store(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function fmt(n) { return n.toLocaleString("en-US"); }

  // ---------- visitor counter (GoatCounter: no cookies, no personal data) ----------
  if (/^[a-z0-9-]+$/.test(CFG.goatcounter || "")) {
    var gc = document.createElement("script");
    gc.async = true;
    gc.src = "https://gc.zgo.at/count.js";
    gc.setAttribute("data-goatcounter", "https://" + CFG.goatcounter + ".goatcounter.com/count");
    document.head.appendChild(gc);
  }

  // ---------- tip / author links from config ----------
  var hasPaypal = /^https:\/\//.test(CFG.paypal || "");
  var hasUpi = /^[\w.\-]+@[\w.\-]+$/.test(CFG.upiId || "");
  if (hasPaypal || hasUpi) {
    $("support").hidden = false;
    $("tip-top").hidden = false;
    $("tip-bottom").hidden = false;
  }
  if (hasPaypal) {
    $("support-paypal").hidden = false;
    $("pay-paypal").href = CFG.paypal;
  }
  if (hasUpi) {
    $("support-upi").hidden = false;
    $("copy-upi").textContent = CFG.upiId;
    $("copy-upi").addEventListener("click", function () {
      if (navigator.clipboard) navigator.clipboard.writeText(CFG.upiId).then(function () { toast("UPI ID copied"); });
    });
    // upi:// links only work on phones with a UPI app
    if (/Android|iPhone|iPad/i.test(navigator.userAgent)) {
      $("pay-upi").href = "upi://pay?pa=" + encodeURIComponent(CFG.upiId) + "&pn=" + encodeURIComponent(CFG.upiName || "") + "&cu=INR&tn=" + encodeURIComponent("Freshroles tip");
      $("pay-upi").hidden = false;
    }
  }
  if (CFG.authorUrl) $("author").href = CFG.authorUrl;

  // ---------- the dateline: today's issue, counted from the first one ----------
  var FIRST_ISSUE = Date.UTC(2026, 11, 18) / 1000 / DAY; // 18 Dec 2026; the dateline and issue number both use UTC days
  function dateline(sec) {
    var d = new Date(sec * 1000);
    $("d-date").textContent = d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
    var no = Math.floor(sec / DAY) - FIRST_ISSUE + 1;
    $("d-no").textContent = "Vol. I · No. " + Math.max(1, no);
  }
  dateline(Date.now() / 1000);

  // ---------- skeleton while loading ----------
  for (var i = 0; i < 6; i++) { var li = document.createElement("li"); li.className = "skeleton"; $("results").appendChild(li); }

  // the headline numbers come from a tiny file, so they show before the
  // full dataset has downloaded on a slow connection
  fetch("data/stats.json", { cache: "no-cache" })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (s) { if (s && !data) showStats(s); })
    .catch(function () {});

  function showStats(s) {
    $("s-jobs").textContent = fmt(s.jobs);
    $("s-new").textContent = fmt(s.new_24h);
    $("s-pay").textContent = fmt(s.with_pay);
    $("s-visa").textContent = fmt(s.visa_yes);
    $("s-fresher").textContent = s.fresher != null ? fmt(s.fresher) : "–";
    $("h-companies").textContent = fmt(s.companies);
    if (!previewed) $("count").textContent = "Loading " + fmt(s.jobs) + " jobs…";
  }

  // the newest jobs come from a small file too, so the list fills in while
  // the full dataset downloads; filters start working once that arrives
  if (location.hash.indexOf("=") < 0) {
    fetch("data/first.json", { cache: "no-cache" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || data || failed) return;
        previewed = true;
        levelNames = d.levels;
        shown = toJobs(d);
        $("results").textContent = "";
        rendered = 0;
        renderMore();
        $("more").hidden = true;
        $("count").textContent = "Newest jobs. Loading all " + fmt(d.stats.jobs) + " to search…";
      })
      .catch(function () {});
  }

  fetch("data/jobs.json", { cache: "no-cache" })
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(init)
    .catch(function (e) {
      failed = true;
      $("results").textContent = "";
      $("count").textContent = "Could not load jobs (" + e.message + "). Refresh to try again.";
    });

  // the dataset's rows as job objects; a row with no link uses its company's pattern
  function toJobs(d) {
    var F = {};
    d.fields.forEach(function (f, i) { F[f] = i; });
    return d.jobs.map(function (r) {
      var company = d.companies[r[F.company]];
      var tags = r[F.tags].map(function (t) { return d.tags[t]; });
      return {
        key: d.company_keys[r[F.company]] + "#" + r[F.id],
        company: company, title: r[F.title], location: r[F.location],
        flags: r[F.flags], regions: r[F.regions], level: r[F.level], cat: r[F.category],
        payMin: r[F.pay_min], payMax: r[F.pay_max], pay: r[F.pay], day: r[F.posted_day],
        tags: tags, url: r[F.url] || ((d.company_urls || [])[r[F.company]] || "").split("{id}").join(r[F.id]), exp: F.exp != null ? r[F.exp] : -1,
        small: !!(d.company_small && d.company_small[r[F.company]]),
        hay: (r[F.title] + " " + company + " " + tags.join(" ") + " " + r[F.location]).toLowerCase()
      };
    });
  }

  function init(d) {
    data = d;
    levelNames = d.levels;
    jobs = toJobs(d);

    fillSelect("region", d.regions.map(function (n, i) { return [String(1 << i), n]; }));
    fillSelect("level", d.levels.map(function (n, i) { return [String(i), n]; }).slice(1));
    fillSelect("cat", d.categories.map(function (n, i) { return [String(i), n]; }).slice(1).concat([["0", "Other"]]));

    showStats(d.stats);
    dateline(d.generated);
    var hours = Math.max(0, Math.round((Date.now() / 1000 - d.generated) / 3600));
    $("updated").textContent = "Jobs updated " + (hours < 1 ? "less than an hour" : hours + (hours === 1 ? " hour" : " hours")) + " ago.";

    var feeds = [["all.xml", "Every new job"], ["entry-level.xml", "Freshers (intern, new grad, 0–1 yrs)"], ["india-freshers.xml", "Fresher jobs in India"], ["data-analyst.xml", "Data analyst"], ["remote.xml", "Remote"], ["visa-sponsorship.xml", "Sponsors visas"], ["software-engineering.xml", "Software engineering"], ["ai-ml.xml", "AI / ML"]];
    feeds.forEach(function (f) {
      var li = document.createElement("li"), a = document.createElement("a");
      a.href = "feeds/" + f[0]; a.textContent = f[1]; li.appendChild(a); $("feeds").appendChild(li);
    });

    if (location.hash.indexOf("=") >= 0) readHash();
    run();
    // remember this visit for the "new" badges next time, once they've been seen
    setTimeout(function () { store("fr_last_visit", today); }, 3000);
  }

  function fillSelect(id, opts) {
    var sel = $(id);
    opts.forEach(function (o) { var op = document.createElement("option"); op.value = o[0]; op.textContent = o[1]; sel.appendChild(op); });
  }

  // ---------- state <-> URL ----------
  var controls = ["q", "tag", "region", "posted", "level", "cat", "pay", "mode", "sort"];
  var toggles = ["fresher", "small", "visa", "fresh", "saved"];

  function readHash() {
    var p = new URLSearchParams(location.hash.slice(1));
    controls.forEach(function (k) {
      var v = p.get(k) || "";
      var el = $(k);
      if (el.tagName === "SELECT" && v && !el.querySelector('option[value="' + CSS.escape(v) + '"]')) v = "";
      el.value = v || (k === "sort" ? "new" : "");
    });
    toggles.forEach(function (k) { $(k).checked = p.get(k) === "1"; });
    if (p.get("remote") === "1") $("mode").value = "remote"; // links shared before "mode" existed
  }

  function writeHash() {
    if (location.hash.length > 1 && location.hash.indexOf("=") < 0) return; // leave "#how" alone
    var p = new URLSearchParams();
    controls.forEach(function (k) { var v = $(k).value; if (v && !(k === "sort" && v === "new")) p.set(k, v); });
    toggles.forEach(function (k) { if ($(k).checked && k !== "saved") p.set(k, "1"); });
    var h = p.toString();
    history.replaceState(null, "", h ? "#" + h : location.pathname + location.search);
  }

  // ---------- filtering ----------
  function run() {
    if (!data) return;
    var words = $("q").value.toLowerCase().split(/\s+/).filter(Boolean);
    var region = +$("region").value || 0;
    var posted = +$("posted").value || 0;
    var level = $("level").value;
    var cat = $("cat").value;
    var pay = +$("pay").value || 0;
    var mode = $("mode").value, visa = $("visa").checked, fresh = $("fresh").checked, onlySaved = $("saved").checked;
    var fresher = $("fresher").checked, small = $("small").checked, tag = $("tag").value;
    $("tag-chip").hidden = !tag;
    $("tag-chip").textContent = "Skill: " + tag + " ✕";

    shown = jobs.filter(function (j) {
      if (mode === "remote" && !(j.flags & 1)) return false;
      if (mode === "onsite" && (j.flags & 1)) return false;
      if (fresher && !(j.flags & 8)) return false;
      if (tag && j.tags.indexOf(tag) < 0) return false;
      if (small && !j.small) return false;
      if (visa && !(j.flags & 2)) return false;
      if (region && !(j.regions & region) && !(j.regions & 128 && region !== 128)) return false;
      if (posted && j.day < today - posted) return false;
      if (fresh && j.day < today - 60) return false;
      if (level !== "" && j.level !== +level) return false;
      if (cat !== "" && j.cat !== +cat) return false;
      if (pay === 1 && !j.payMax) return false;
      if (pay > 1 && j.payMax < pay) return false;
      if (onlySaved && !saved[j.key]) return false;
      for (var i = 0; i < words.length; i++) if (j.hay.indexOf(words[i]) < 0) return false;
      return true;
    });
    if ($("sort").value === "pay") shown.sort(function (a, b) { return b.payMax - a.payMax || b.day - a.day; });

    skills();
    ["region", "posted", "level", "cat", "pay", "mode"].forEach(function (k) { $(k).classList.toggle("is-set", $(k).value !== ""); });
    var companies = {};
    shown.forEach(function (j) { companies[j.company] = 1; });
    $("count").innerHTML = "";
    var b = document.createElement("b"); b.textContent = fmt(shown.length);
    $("count").append(b, " jobs at " + fmt(Object.keys(companies).length) + " companies");
    $("results").textContent = "";
    rendered = 0;
    $("empty").hidden = shown.length > 0;
    renderMore();
    writeHash();
  }

  function renderMore() {
    var frag = document.createDocumentFragment();
    var end = Math.min(shown.length, rendered + PAGE);
    for (var i = rendered; i < end; i++) frag.appendChild(row(shown[i]));
    $("results").appendChild(frag);
    rendered = end;
    $("more").hidden = rendered >= shown.length;
    var left = shown.length - rendered;
    $("more").textContent = "Turn the page: " + fmt(left) + (left === 1 ? " more job" : " more jobs");
  }

  // a button, not endless scrolling, so the page has a bottom to reach
  $("more").addEventListener("click", renderMore);

  // ---------- one job ----------
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  function age(day) {
    var d = today - day;
    if (d <= 0) return "today";
    if (d === 1) return "1 day ago";
    if (d < 30) return d + " days ago";
    var m = Math.round(d / 30);
    return m + (m === 1 ? " month ago" : " months ago");
  }

  // one job, set like a classified ad: company, title, place, then the terms
  function row(j) {
    var li = el("li", "ad");

    var head = el("div", "ad__head");
    var co = el("button", "ad__co", j.company);
    co.type = "button";
    co.title = "Show only " + j.company;
    co.addEventListener("click", function () { $("q").value = j.company.toLowerCase(); run(); window.scrollTo({ top: 0 }); });
    var clip = el("button", "clip");
    clip.type = "button";
    clip.setAttribute("aria-label", "Clip (save) " + j.title + " at " + j.company);
    function clipState() {
      var on = !!saved[j.key];
      clip.setAttribute("aria-pressed", on ? "true" : "false");
      clip.textContent = on ? "✂ Clipped" : "✂ Clip";
    }
    clipState();
    clip.addEventListener("click", function () {
      if (saved[j.key]) delete saved[j.key]; else saved[j.key] = 1;
      store("fr_saved", saved);
      clipState();
    });
    head.append(co, el("span", "ad__age", age(j.day)), clip);

    var title = el("h3", "ad__title");
    var a = el("a", null, j.title);
    a.href = /^https:\/\//.test(j.url) ? j.url : "#";
    a.target = "_blank"; a.rel = "noopener";
    title.appendChild(a);
    if (lastVisit && j.day > lastVisit) title.appendChild(el("span", "ad__new", "New"));

    li.append(head, title);
    if (j.location) li.appendChild(el("p", "ad__where", j.location));

    var terms = el("p", "ad__terms");
    if (j.pay) terms.appendChild(el("span", "t-pay", j.pay));
    if (j.flags & 1) terms.appendChild(el("span", null, "Remote"));
    if (j.flags & 2) terms.appendChild(el("span", null, "Sponsors visas"));
    if (j.flags & 4) terms.appendChild(el("span", "t-bad", "No sponsorship"));
    if (j.level === 1 || j.level === 2) terms.appendChild(el("span", null, levelNames[j.level]));
    else if (j.flags & 8) terms.appendChild(el("span", null, j.exp === 0 ? "0–1 yrs experience" : j.exp === 1 ? "1 yr experience" : "Open to freshers"));
    else if (j.exp > 1) terms.appendChild(el("span", null, j.exp + "+ yrs experience"));
    if (j.small) terms.appendChild(el("span", null, "Startup / small team"));
    if (today - j.day > 60) terms.appendChild(el("span", "t-old", "Open 60+ days"));
    if (terms.firstChild) li.appendChild(terms);
    if (j.tags.length) li.appendChild(el("p", "ad__skills", j.tags.slice(0, 5).join(" · ")));
    return li;
  }

  // ---------- "what to put on your resume" ----------
  function skills() {
    var box = $("skills");
    if (shown.length < 10) { box.hidden = true; return; }
    var counts = {};
    shown.forEach(function (j) { j.tags.forEach(function (t) { counts[t] = (counts[t] || 0) + 1; }); });
    var top = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; }).slice(0, 10)
      .filter(function (t) { return counts[t] / shown.length >= 0.04; });
    if (!top.length) { box.hidden = true; return; }
    box.hidden = false;
    $("skills-lede").textContent = "The tools and skills these " + fmt(shown.length) + " jobs ask for most, read from their descriptions:";
    var list = $("skills-list");
    list.textContent = "";
    top.forEach(function (t) {
      var pct = Math.round(100 * counts[t] / shown.length);
      var b = el("button", "skill");
      b.type = "button";
      b.style.setProperty("--pct", pct + "%");
      b.append(el("span", "skill__name", t), el("span", "skill__pct", pct + "%"));
      b.title = "Show only jobs that ask for " + t;
      b.addEventListener("click", function () { $("tag").value = t; run(); });
      list.appendChild(b);
    });
  }

  // ---------- events ----------
  var timer;
  $("q").addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(run, 120); });
  controls.concat(toggles).forEach(function (k) { if (k !== "q") $(k).addEventListener("change", run); });
  // only search links change the search; "#how" is just a jump on the page
  window.addEventListener("hashchange", function () {
    if (location.hash.indexOf("=") < 0 && location.hash.length > 1) return;
    readHash(); run();
  });
  // "Support" links: the bottom one sits right under the section, so a plain
  // jump barely moves. Scroll it clear of the sticky header and flash it.
  Array.prototype.forEach.call(document.querySelectorAll('a[href="#support"]'), function (a) {
    a.addEventListener("click", function (e) {
      var sec = $("support");
      if (sec.hidden) return;
      e.preventDefault();
      // the search bar stops sticking at the end of the results, so only the header covers the section
      var head = document.querySelector(".top");
      var off = 16;
      if (head && /sticky|fixed/.test(getComputedStyle(head).position)) off += head.offsetHeight;
      window.scrollTo({ top: sec.getBoundingClientRect().top + window.pageYOffset - off, behavior: "smooth" });
      sec.classList.remove("support--flash");
      void sec.offsetWidth; // restart the animation on repeat clicks
      sec.classList.add("support--flash");
    });
  });
  $("tag-chip").addEventListener("click", function () { $("tag").value = ""; run(); });
  $("reset").addEventListener("click", function () {
    controls.forEach(function (k) { $(k).value = k === "sort" ? "new" : ""; });
    toggles.forEach(function (k) { $(k).checked = false; });
    run();
  });
  $("share").addEventListener("click", function () {
    writeHash();
    var url = location.href;
    (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject())
      .then(function () { toast("Link copied. Anyone who opens it sees this search."); })
      .catch(function () { prompt("Copy this link:", url); });
  });
  function toast(msg) {
    var t = $("toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 2600);
  }
})();
