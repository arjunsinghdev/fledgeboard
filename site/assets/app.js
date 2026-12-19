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

  // Resume Studio is on once accounts are set up (or on a developer's own machine)
  var studio = !!(CFG.firebase && CFG.firebase.apiKey) || /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  // Resume Studio leaves the first name of whoever is logged in on this browser
  function me() { var n = rawGet("fr_signed"); return n == null ? null : n; }
  if (studio) {
    $("nav-studio").hidden = false; document.body.classList.add("has-studio");
    $("promo").hidden = false;
    var who = me();
    if (who != null) {
      $("me").hidden = false; $("me").textContent = (who || "✓").charAt(0).toUpperCase(); $("me").title = who ? "Logged in as " + who : "Logged in";
      $("promo-cta").firstChild.nodeValue = "Open Resume Studio ";
      $("promo-cta").href = "resume/";
      $("promo-fine").textContent = who ? "Welcome back, " + who + "." : "Welcome back.";
      $("pill-a").href = "resume/";
    } else $("signin").hidden = false;
  }

  // ---------- dark / light ----------
  // index.html sets data-theme before the first paint; this keeps the button in step
  var root = document.documentElement;
  function setTheme(t, remember) {
    root.setAttribute("data-theme", t);
    $("theme").setAttribute("aria-label", t === "light" ? "Switch to dark mode" : "Switch to light mode");
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = t === "light" ? "#f6f7f3" : "#0b0d0c";
    if (remember) { try { localStorage.setItem("fr_theme", t); } catch (e) {} }
  }
  setTheme(root.getAttribute("data-theme") === "light" ? "light" : "dark", false);
  $("theme").addEventListener("click", function () {
    setTheme(root.getAttribute("data-theme") === "light" ? "dark" : "light", true);
  });

  // ---------- skeleton while loading ----------
  for (var i = 0; i < 6; i++) { var li = document.createElement("li"); li.className = "skeleton"; $("results").appendChild(li); }

  // the headline numbers come from a tiny file, so they show before the
  // full dataset has downloaded on a slow connection
  fetch("data/stats.json", { cache: "no-cache" })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (s) { if (s && !data) showStats(s); })
    .catch(function () {});

  // numbers count up the first time they show
  var counted = {};
  function countTo(id, n) {
    var e = $(id), first = !(id in counted);
    counted[id] = n;
    if (!first || !window.requestAnimationFrame || matchMedia("(prefers-reduced-motion: reduce)").matches) { e.textContent = fmt(n); return; }
    var t0 = 0;
    requestAnimationFrame(function step(t) {
      if (counted[id] !== n) return; // newer numbers arrived
      if (!t0) t0 = t;
      var k = Math.min(1, (t - t0) / 900);
      e.textContent = fmt(Math.round(n * (1 - Math.pow(1 - k, 3))));
      if (k < 1) requestAnimationFrame(step);
    });
  }
  function showStats(s) {
    countTo("s-jobs", s.jobs);
    countTo("s-new", s.new_24h);
    countTo("s-pay", s.with_pay);
    countTo("s-visa", s.visa_yes);
    if (s.fresher != null) countTo("s-fresher", s.fresher); else $("s-fresher").textContent = "–";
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
        countries: F.countries != null && r[F.countries] ? r[F.countries] : [], ckey: d.company_keys[r[F.company]],
        type: jobType(r[F.title], r[F.level]),
        tags: tags, url: r[F.url] || ((d.company_urls || [])[r[F.company]] || "").split("{id}").join(r[F.id]), exp: F.exp != null ? r[F.exp] : -1,
        small: !!(d.company_small && d.company_small[r[F.company]]),
        hay: (r[F.title] + " " + company + " " + tags.join(" ") + " " + r[F.location]).toLowerCase()
      };
    });
  }

  // job type from the title: postings rarely say "full-time" in it, so that is the rest
  function jobType(title, level) {
    if (level === 1 || /\bintern(ship)?s?\b|\bco-?op\b|apprentice|\btrainee\b|\bwerkstudent/i.test(title)) return "intern";
    if (/part[- ]time/i.test(title)) return "part";
    if (/\bcontract(or)?\b(?!\s+(operations|onboarding|management|manager|negotiat|admin|specialist|analyst|lifecycle|counsel|attorney|lawyer))|freelanc|\btemp(orary)?\b|fixed[- ]term|\bseasonal\b/i.test(title)) return "contract";
    return "full";
  }
  // years asked; when a posting doesn't say, its level stands in
  function expOk(j, v) {
    if (v === 6) return j.exp >= 5 || (j.exp < 0 && j.level >= 4);
    if (j.exp >= 0) return j.exp <= v;
    return j.level === 1 || j.level === 2 || (v >= 3 && j.level === 3);
  }

  function init(d) {
    data = d;
    levelNames = d.levels;
    jobs = toJobs(d);

    fillSelect("region", d.regions.map(function (n, i) { return [String(1 << i), n === "Anywhere" ? "Remote, open worldwide" : n]; }));
    countryOptions(d);
    fillSelect("level", d.levels.map(function (n, i) { return [String(i), n]; }).slice(1));
    fillSelect("cat", d.categories.map(function (n, i) { return [String(i), n]; }).slice(1).concat([["0", "Other"]]));

    showStats(d.stats);
    var hours = Math.max(0, Math.round((Date.now() / 1000 - d.generated) / 3600));
    $("updated").textContent = "Jobs updated " + (hours < 1 ? "less than an hour" : hours + (hours === 1 ? " hour" : " hours")) + " ago.";

    var feeds = [["all.xml", "Every new job"], ["entry-level.xml", "Freshers (intern, new grad, 0–1 yrs)"], ["india-freshers.xml", "Fresher jobs in India"], ["data-analyst.xml", "Data analyst"], ["remote.xml", "Remote"], ["visa-sponsorship.xml", "Sponsors visas"], ["software-engineering.xml", "Software engineering"], ["ai-ml.xml", "AI / ML"]];
    feeds.forEach(function (f) {
      var li = document.createElement("li"), a = document.createElement("a");
      a.href = "feeds/" + f[0]; a.textContent = f[1]; li.appendChild(a); $("feeds").appendChild(li);
    });

    if (location.hash.indexOf("=") >= 0) readHash();
    else if (myCountry() && hasOption("region", "c:" + myCountry())) $("region").value = "c:" + myCountry();
    run();
    geoAsk();
    // remember this visit for the "new" badges next time, once they've been seen
    setTimeout(function () { store("fr_last_visit", today); }, 3000);
  }

  // ---------- countries ----------
  // a country's jobs: there, open worldwide, or remote and open to its whole region
  function inCountry(j, ci, cr) { return j.countries.indexOf(ci) >= 0 || (j.regions & 128) || ((j.flags & 1) && !j.countries.length && (j.regions & cr)); }
  function countryOptions(d) {
    if (!d.countries) return;
    var regs = d.country_regions || [];
    var n = d.countries.map(function () { return 0; }), here = n.slice();
    jobs.forEach(function (j) { j.countries.forEach(function (c) { here[c]++; }); });
    d.countries.forEach(function (c, i) { if (here[i]) jobs.forEach(function (j) { if (inCountry(j, i, regs[i] || 0)) n[i]++; }); });
    var g = document.createElement("optgroup"); g.label = "Countries";
    d.countries.map(function (name, i) { return [name, n[i]]; }).filter(function (x, i) { return here[d.countries.indexOf(x[0])] > 0; })
      .sort(function (a, b) { return b[1] - a[1]; })
      .forEach(function (x) { var op = document.createElement("option"); op.value = "c:" + x[0]; op.textContent = x[0] + " (" + fmt(x[1]) + ")"; g.appendChild(op); });
    $("region").appendChild(g);
  }
  function hasOption(id, v) { return !!$(id).querySelector('option[value="' + CSS.escape(v) + '"]'); }
  function myCountry() { var c = rawGet("fr_country"); return c && c !== "none" ? c : ""; }
  function rawGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  // a country from the browser's time zone; nothing is sent anywhere
  var TZ = { "Asia/Kolkata": "India", "Asia/Calcutta": "India", "Europe/London": "United Kingdom", "Europe/Berlin": "Germany", "Europe/Paris": "France", "Europe/Amsterdam": "Netherlands", "Europe/Dublin": "Ireland", "Europe/Madrid": "Spain", "Europe/Lisbon": "Portugal", "Europe/Warsaw": "Poland", "Europe/Stockholm": "Sweden", "Europe/Copenhagen": "Denmark", "Europe/Oslo": "Norway", "Europe/Helsinki": "Finland", "Europe/Zurich": "Switzerland", "Europe/Rome": "Italy", "Europe/Vienna": "Austria", "Europe/Brussels": "Belgium", "Europe/Prague": "Czechia", "Europe/Bucharest": "Romania", "Europe/Athens": "Greece", "Europe/Tallinn": "Estonia", "Europe/Vilnius": "Lithuania", "Europe/Kyiv": "Ukraine", "Europe/Kiev": "Ukraine", "Europe/Budapest": "Hungary", "Europe/Belgrade": "Serbia", "Europe/Istanbul": "Turkey", "America/Toronto": "Canada", "America/Vancouver": "Canada", "America/Edmonton": "Canada", "America/Winnipeg": "Canada", "America/Halifax": "Canada", "America/Montreal": "Canada", "America/Mexico_City": "Mexico", "America/Sao_Paulo": "Brazil", "America/Argentina/Buenos_Aires": "Argentina", "America/Buenos_Aires": "Argentina", "America/Bogota": "Colombia", "America/Santiago": "Chile", "Asia/Singapore": "Singapore", "Asia/Tokyo": "Japan", "Asia/Seoul": "South Korea", "Asia/Shanghai": "China", "Asia/Hong_Kong": "Hong Kong", "Asia/Taipei": "Taiwan", "Asia/Manila": "Philippines", "Asia/Jakarta": "Indonesia", "Asia/Ho_Chi_Minh": "Vietnam", "Asia/Saigon": "Vietnam", "Asia/Kuala_Lumpur": "Malaysia", "Asia/Karachi": "Pakistan", "Asia/Dhaka": "Bangladesh", "Asia/Colombo": "Sri Lanka", "Asia/Jerusalem": "Israel", "Asia/Tel_Aviv": "Israel", "Asia/Dubai": "United Arab Emirates", "Asia/Riyadh": "Saudi Arabia", "Africa/Cairo": "Egypt", "Africa/Lagos": "Nigeria", "Africa/Nairobi": "Kenya", "Africa/Johannesburg": "South Africa", "Pacific/Auckland": "New Zealand" };
  function guessCountry() {
    var z = ""; try { z = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
    if (TZ[z]) return TZ[z];
    if (/^Australia\//.test(z)) return "Australia";
    if (/^America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Anchorage|Detroit|Boise|Indiana|Kentucky|North_Dakota|Juneau|Adak)|^Pacific\/Honolulu/.test(z)) return "United States";
    return "";
  }
  function geoAsk() {
    if (rawGet("fr_country") || location.hash.indexOf("=") >= 0) return;
    var c = guessCountry();
    if (!c || !hasOption("region", "c:" + c)) return;
    $("geo-text").textContent = "Looking for jobs in " + c + "? We can show jobs there, plus remote jobs open to it.";
    $("geo-yes").textContent = "Show " + c + " jobs";
    $("geo").hidden = false;
    $("geo-yes").onclick = function () { keep("fr_country", c); $("region").value = "c:" + c; $("geo").hidden = true; writeHash(); run(); };
    $("geo-no").onclick = function () { keep("fr_country", "none"); $("geo").hidden = true; };
  }
  function keep(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  // the last place picked is remembered: a country next visit, or nothing
  $("region").addEventListener("change", function () { var v = $("region").value; keep("fr_country", v.indexOf("c:") === 0 ? v.slice(2) : "none"); $("geo").hidden = true; });

  function fillSelect(id, opts) {
    var sel = $(id);
    opts.forEach(function (o) { var op = document.createElement("option"); op.value = o[0]; op.textContent = o[1]; sel.appendChild(op); });
  }

  // ---------- state <-> URL ----------
  var controls = ["q", "tag", "region", "posted", "level", "cat", "type", "exp", "pay", "mode", "sort"];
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
    var rv = $("region").value, country = rv.indexOf("c:") === 0 ? rv.slice(2) : "";
    var region = country ? 0 : +rv || 0;
    var ci = country && data.countries ? data.countries.indexOf(country) : -1, cr = (data.country_regions || [])[ci] || 0;
    var posted = +$("posted").value || 0;
    var level = $("level").value;
    var cat = $("cat").value;
    var pay = +$("pay").value || 0;
    var mode = $("mode").value, visa = $("visa").checked, fresh = $("fresh").checked, onlySaved = $("saved").checked;
    var fresher = $("fresher").checked, small = $("small").checked, tag = $("tag").value;
    var type = $("type").value, exp = +$("exp").value || 0;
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
      // a country: jobs there, jobs open worldwide, and remote jobs open to its whole region
      if (country && !inCountry(j, ci, cr)) return false;
      if (posted && j.day < today - posted) return false;
      if (fresh && j.day < today - 60) return false;
      if (level !== "" && j.level !== +level) return false;
      if (cat !== "" && j.cat !== +cat) return false;
      if (type && j.type !== type) return false;
      if (exp && !expOk(j, exp)) return false;
      if (pay === 1 && !j.payMax) return false;
      if (pay > 1 && j.payMax < pay) return false;
      if (onlySaved && !saved[j.key]) return false;
      for (var i = 0; i < words.length; i++) if (j.hay.indexOf(words[i]) < 0) return false;
      return true;
    });
    if ($("sort").value === "pay") shown.sort(function (a, b) { return b.payMax - a.payMax || b.day - a.day; });

    skills();
    ["region", "posted", "level", "cat", "type", "exp", "pay", "mode"].forEach(function (k) { $(k).classList.toggle("is-set", $(k).value !== ""); });
    filterCount();
    var companies = {};
    shown.forEach(function (j) { companies[j.company] = 1; });
    $("count").innerHTML = "";
    var b = document.createElement("b"); b.textContent = fmt(shown.length);
    var nco = Object.keys(companies).length;
    $("count").append(b, (shown.length === 1 ? " job" : " jobs") + " at " + fmt(nco) + (nco === 1 ? " company" : " companies"));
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
    $("more").textContent = "Show more jobs (" + fmt(left) + (left === 1 ? " job" : " jobs") + " left)";
  }

  // a button, not endless scrolling, so the page has a bottom to reach
  $("more").addEventListener("click", renderMore);

  // ---------- one job ----------
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  // "Scale AI" -> "Sc", "Ninja Van" -> "NV", "Anthropic" -> "An", "1Password" -> "1P"
  function initials(name) {
    var w = name.replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
    if (w.length > 1 && !/^(ai|inc|labs?|hq|io|app|co)$/i.test(w[1])) return (w[0].charAt(0) + w[1].charAt(0)).toUpperCase();
    var s = w[0] || name;
    var cap = s.slice(1).match(/[A-Z0-9]/);
    return cap ? s.charAt(0).toUpperCase() + cap[0] : s.charAt(0).toUpperCase() + s.charAt(1).toLowerCase();
  }
  function hue(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360; return h; }

  function age(day) {
    var d = today - day;
    if (d <= 0) return "today";
    if (d === 1) return "1 day ago";
    if (d < 30) return d + " days ago";
    var m = Math.round(d / 30);
    return m + (m === 1 ? " month ago" : " months ago");
  }

  function row(j) {
    var li = el("li", "job");
    var logo = el("div", "job__logo", initials(j.company));
    var h = hue(j.company);
    logo.style.background = "linear-gradient(135deg, hsl(" + h + " 62% 52%), hsl(" + ((h + 40) % 360) + " 58% 36%))";
    var lf = window.FR_LOGOS && window.FR_LOGOS[j.ckey];
    if (lf) {
      var img = document.createElement("img");
      img.src = "logos/" + lf; img.alt = ""; img.loading = "lazy"; img.width = 28; img.height = 28;
      img.onerror = function () { img.remove(); logo.classList.remove("job__logo--img"); };
      logo.classList.add("job__logo--img"); logo.appendChild(img);
    }
    logo.setAttribute("aria-hidden", "true");

    var title = el("h3", "job__title");
    var a = el("a", null, j.title);
    a.href = /^https:\/\//.test(j.url) ? j.url : "#";
    a.target = "_blank"; a.rel = "noopener";
    a.addEventListener("click", function (e) { applyGate(e, j); });
    a.addEventListener("auxclick", function (e) { if (e.button === 1) applyGate(e, j); }); // middle-click opens a tab too
    title.appendChild(a);
    if (lastVisit && j.day > lastVisit) title.appendChild(el("span", "job__new", "NEW"));

    var meta = el("p", "job__meta");
    var co = el("button", "job__co", j.company);
    co.type = "button";
    co.title = "Show only " + j.company;
    co.addEventListener("click", function () { $("q").value = j.company.toLowerCase(); run(); window.scrollTo({ top: 0 }); });
    meta.append(co, j.location ? " · " + j.location : "");

    var tags = el("div", "job__tags");
    if (j.pay) tags.appendChild(el("span", "tag tag--pay", j.pay));
    if (j.flags & 1) tags.appendChild(el("span", "tag tag--remote", "Remote"));
    if (j.flags & 2) tags.appendChild(el("span", "tag tag--visa", "Sponsors visas"));
    if (j.flags & 4) tags.appendChild(el("span", "tag tag--novisa", "No sponsorship"));
    if (j.level === 1 || j.level === 2) tags.appendChild(el("span", "tag tag--fresher", levelNames[j.level]));
    else if (j.flags & 8) tags.appendChild(el("span", "tag tag--fresher", j.exp === 0 ? "0–1 yrs experience" : j.exp === 1 ? "1 yr experience" : "Open to freshers"));
    else if (j.exp > 1) tags.appendChild(el("span", "tag", j.exp + "+ yrs experience"));
    if (j.small) tags.appendChild(el("span", "tag", "Startup / small team"));
    if (today - j.day > 60) tags.appendChild(el("span", "tag tag--stale", "Open 60+ days"));
    j.tags.slice(0, 4).forEach(function (t) { tags.appendChild(el("span", "tag", t)); });
    if (studio && /^(greenhouse|lever|ashby)\//.test(j.key)) {
      var tl = el("a", "job__tailor", "Tailor my resume");
      tl.href = "resume/#job=" + encodeURIComponent(j.key);
      tags.appendChild(tl);
    }

    var side = el("div", "job__side");
    side.appendChild(el("span", "job__age", age(j.day)));
    var star = el("button", "star", "★");
    star.type = "button";
    star.setAttribute("aria-pressed", saved[j.key] ? "true" : "false");
    star.setAttribute("aria-label", "Save " + j.title + " at " + j.company);
    star.addEventListener("click", function () {
      if (saved[j.key]) delete saved[j.key]; else saved[j.key] = 1;
      store("fr_saved", saved);
      star.setAttribute("aria-pressed", saved[j.key] ? "true" : "false");
    });
    side.appendChild(star);

    li.append(logo, title, side, meta, tags);
    return li;
  }

  // ---------- applying: 3 jobs free, then a free account ----------
  var FREE = 3;
  function applied() { return load("fr_applied", {}); }
  function applyGate(e, j) {
    if (!studio || me() != null) return;
    var done = applied();
    if (done[j.key]) return; // reopening one already counted
    var n = Object.keys(done).length;
    if (n >= FREE) { e.preventDefault(); openGate(j); return; }
    done[j.key] = Date.now(); store("fr_applied", done);
    var left = FREE - n - 1;
    toast(left > 0 ? left + (left === 1 ? " free application left. " : " free applications left. ") + "Sign up free for unlimited." : "That was your last free application. Sign up free to keep applying.");
  }
  var gateFrom = null;
  function openGate(j) {
    var q = j && /^(greenhouse|lever|ashby)\//.test(j.key) ? "&job=" + encodeURIComponent(j.key) : "";
    $("gatem-signup").href = "resume/#signup" + q;
    $("gatem-login").href = "resume/#login" + q;
    gateFrom = document.activeElement;
    $("gatem").hidden = false;
    $("gatem-signup").focus();
  }
  function closeGate() { $("gatem").hidden = true; if (gateFrom && gateFrom.focus) gateFrom.focus(); }
  $("gatem-x").addEventListener("click", closeGate);
  $("gatem").addEventListener("click", function (e) { if (e.target === $("gatem")) closeGate(); });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    if (!$("gatem").hidden) closeGate();
  });
  $("gatem").addEventListener("keydown", function (e) {
    if (e.key !== "Tab") return;
    var f = $("gatem").querySelectorAll("a[href], button"), first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  // ---------- the Studio pill: shows once the Studio card has scrolled away ----------
  if (studio && rawGet("fr_pill") !== "off") {
    var pillOn = function () {
      var r = $("promo").getBoundingClientRect();
      $("pill").hidden = !(r.bottom < 0 && window.pageYOffset > 900);
    };
    window.addEventListener("scroll", pillOn, { passive: true });
    $("pill-x").addEventListener("click", function () { keep("fr_pill", "off"); $("pill").hidden = true; window.removeEventListener("scroll", pillOn); });
  }

  // ---------- the filter bar folds while scrolling the results ----------
  var search = document.querySelector(".search");
  function filterCount() {
    var n = 0;
    ["region", "posted", "level", "cat", "type", "exp", "pay", "mode", "tag"].forEach(function (k) { if ($(k).value) n++; });
    ["fresher", "small", "visa", "fresh", "saved"].forEach(function (k) { if ($(k).checked) n++; });
    $("filters-n").hidden = !n; $("filters-n").textContent = n;
  }
  function fold() {
    var top = $("results").getBoundingClientRect().top, head = $("finder-top").getBoundingClientRect().top;
    var on = search.classList.contains("is-compact");
    if (!on && head < -160 && top < 200) setCompact(true);
    else if (on && head > -40) setCompact(false);
  }
  // folding changes the bar's height; a bottom margin makes up the difference, so
  // the results don't move, the browser doesn't re-anchor the scroll, and the bar
  // can't flip back and forth on its own
  var fullH = 0;
  function keepSlot() { search.style.marginBottom = search.classList.contains("is-compact") ? (fullH - search.offsetHeight) + "px" : ""; }
  function setCompact(on) {
    if (on) fullH = search.offsetHeight;
    if (!on && search.contains(document.activeElement) && document.activeElement === $("filters")) $("q").focus({ preventScroll: true });
    search.classList.toggle("is-compact", on);
    $("filters").hidden = !on;
    if (!on) openFilters(false);
    keepSlot();
  }
  window.addEventListener("scroll", fold, { passive: true });
  function openFilters(open) {
    search.classList.toggle("is-open", open);
    $("filters").setAttribute("aria-expanded", open ? "true" : "false");
    $("filters-t").textContent = open ? "Hide filters" : "More filters";
    keepSlot();
  }
  $("filters").addEventListener("click", function () { openFilters(!search.classList.contains("is-open")); });

  // ---------- sections ease in as they scroll into view ----------
  if ("IntersectionObserver" in window) {
    root.classList.add("js-reveal");
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (x) { if (x.isIntersecting) { x.target.classList.add("is-in"); io.unobserve(x.target); } });
    }, { rootMargin: "0px 0px -8% 0px" });
    Array.prototype.forEach.call(document.querySelectorAll("[data-reveal]"), function (e) { io.observe(e); });
  }

  // ---------- what the help bot can use ----------
  window.FR = {
    ready: function () { return !!data; },
    data: function () { return data; },
    jobs: function () { return jobs; },
    inCountry: inCountry,
    studio: studio,
    signedIn: function () { return me() != null; },
    freeLeft: function () { return Math.max(0, FREE - Object.keys(applied()).length); },
    go: function (hash) {
      $("gatem").hidden = true;
      if (location.hash === hash) { readHash(); run(); } else location.hash = hash;
      setTimeout(function () { $("finder-top").scrollIntoView({ behavior: "smooth" }); }, 60);
    },
    toast: function (m) { toast(m); }
  };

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
    $("geo").hidden = true;
    readHash(); run();
  });
  // in-page links scroll without touching the hash, which holds the search
  Array.prototype.forEach.call(document.querySelectorAll("a[data-scroll]"), function (a) {
    a.addEventListener("click", function (e) {
      var t = document.getElementById(a.getAttribute("href").slice(1));
      if (!t) return;
      e.preventDefault(); t.scrollIntoView({ behavior: "smooth", block: "start" });
    });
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
    keep("fr_country", "none");
    controls.forEach(function (k) { $(k).value = k === "sort" ? "new" : ""; });
    toggles.forEach(function (k) { $(k).checked = false; });
    $("tag").value = "";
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
