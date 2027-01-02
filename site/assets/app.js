// Fledgeboard: loads the day's jobs in pieces and filters them in the browser.
// Every filter lives in the URL hash, so any search can be shared.
(function () {
  "use strict";

  var CFG = window.FLEDGEBOARD || {};
  var PAGE = 40;
  var DAY = 86400;
  var OLD = 60; // days after which a job is hidden unless asked for
  var $ = function (id) { return document.getElementById(id); };

  var data = null;       // the dataset without its jobs
  var jobs = [];         // decoded rows loaded so far, newest first
  var total = 0;         // rows the page loads up front
  var done = false;      // every piece the page needs has arrived (jobs posted in the last 60 days)
  var allIn = false;     // the long-open jobs have arrived too
  var loadRest = function () {}; // asks for them
  var broken = false;    // a piece failed to load
  var shown = [];        // current filtered + sorted list
  var cards = [];        // shown, with repeats of one title at one company folded into one card
  var rendered = 0;      // cards on screen
  var levelNames = [];
  var today = Math.floor(Date.now() / 1000 / DAY);
  var saved = load("fr_saved", {});
  var opened = load("fr_applied", {});
  var lastVisit = load("fr_last_visit", 0);
  var lastKey = ""; // the filters behind the list on screen

  function load(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function store(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function rawGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function keep(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function fmt(n) { return n.toLocaleString("en-US"); }
  function smooth() { return matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"; }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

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
      $("pay-upi").href = "upi://pay?pa=" + encodeURIComponent(CFG.upiId) + "&pn=" + encodeURIComponent(CFG.upiName || "") + "&cu=INR&tn=" + encodeURIComponent("Fledgeboard tip");
      $("pay-upi").hidden = false;
    }
  }
  if (CFG.authorUrl) $("author").href = CFG.authorUrl;

  // the resume tools leave the first name of whoever is signed in on this browser
  function me() { var n = rawGet("fr_signed"); return n == null ? null : n; }
  var who = me();
  if (who != null) {
    $("me").hidden = false; $("me").textContent = (who || "✓").charAt(0).toUpperCase(); $("me").title = who ? "Signed in as " + who : "Signed in";
  }

  // ---------- dark / light ----------
  // index.html sets data-theme before the first paint; this keeps the button in step
  var root = document.documentElement;
  function setTheme(t, remember) {
    root.setAttribute("data-theme", t);
    $("theme").setAttribute("aria-label", t === "light" ? "Switch to dark mode" : "Switch to light mode");
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = t === "light" ? "#f8f4ed" : "#131110";
    if (remember) keep("fr_theme", t);
  }
  setTheme(root.getAttribute("data-theme") === "light" ? "light" : "dark", false);
  $("theme").addEventListener("click", function () {
    setTheme(root.getAttribute("data-theme") === "light" ? "dark" : "light", true);
  });

  // ---------- skeleton while loading ----------
  for (var i = 0; i < 6; i++) $("results").appendChild(el("li", "skeleton"));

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
  function showStats(s, generated) {
    countTo("s-jobs", s.jobs);
    countTo("h-companies", s.companies);
    if (s.yc > 0) $("start-yc").hidden = false;
    if (generated) {
      var hours = Math.max(0, Math.round((Date.now() / 1000 - generated) / 3600));
      $("updated").textContent = "Updated " + (hours < 1 ? "less than an hour" : hours + (hours === 1 ? " hour" : " hours")) + " ago";
    }
  }

  // The number on each quick filter is what the list holds once it is on, with
  // every other filter left as it is. One pass: a job counts for a filter if it
  // passes that filter and everything else that is set.
  var TILES = [
    ["new", function (j) { return j.day >= today - 1; }, function (s, j) { return !s.posted || j.day >= today - s.posted; }],
    ["fresher", function (j) { return !!(j.flags & 8); }, function (s, j) { return !s.fresher || !!(j.flags & 8); }],
    ["remote", function (j) { return !!(j.flags & 1); }, function (s, j) { return !s.mode || (s.mode === "remote") === !!(j.flags & 1); }],
    ["pay", function (j) { return !!j.payMax; }, function (s, j) { return !s.pay || (s.pay === 1 ? !!j.payMax : j.payMax >= s.pay); }],
    ["visa", function (j) { return !!(j.flags & 2); }, function (s, j) { return !s.visa || !!(j.flags & 2); }],
    ["yc", function (j) { return j.yc; }, function (s, j) { return !s.yc || j.yc; }]
  ];
  var recentIn = false; // every job of the last 60 days has arrived
  function tiles(s, withOld) {
    if (!recentIn) {
      // until then a count here would be too low: use the crawl's own, which
      // cover a place with or without freshers, or a dash for "not yet"
      var pre = ready && ready[$("region").value], q = new URLSearchParams(query());
      q.delete("region"); q.delete("fresher");
      if (q.toString() || $("saved").checked) pre = null;
      var late = today - readyDay; // days since the crawl, by this visitor's clock
      TILES.forEach(function (t, i) {
        var n = pre && pre[s.fresher ? "fresher" : "all"][i];
        if (pre && i === 0 && late) n = late === 1 ? pre.new_next[s.fresher ? 1 : 0] : null;
        if (n != null) countTo("s-" + t[0], n);
        else { delete counted["s-" + t[0]]; $("s-" + t[0]).textContent = "–"; }
      });
      return;
    }
    var base = Object.assign({}, s, { posted: 0, fresher: false, mode: "", pay: 0, visa: false, yc: false });
    var n = TILES.map(function () { return 0; });
    jobs.forEach(function (j) {
      if ((!withOld && j.day < today - OLD) || !fits(base, j)) return;
      var miss = -1;
      for (var i = 0; i < TILES.length; i++) if (!TILES[i][2](s, j)) { if (miss >= 0) return; miss = i; }
      for (i = 0; i < TILES.length; i++) if ((miss < 0 || miss === i) && TILES[i][1](j)) n[i]++;
    });
    TILES.forEach(function (t, i) { countTo("s-" + t[0], n[i]); });
  }

  // the companies with the most open jobs in the place picked; a tap shows them
  var WALL = 8, wallKey = null, wallShown = "";
  var ready = null, readyDay = 0; // data/now.json: the wall and the filter numbers for every place, from the crawl
  function wallWait() { $("now-list").textContent = ""; for (var w = 0; w < WALL; w++) $("now-list").appendChild(el("li", "now__wait")); }
  wallWait();
  function wall() {
    var rv = $("region").value;
    if (!recentIn) {
      var pre = ready && ready[rv];
      if (pre) drawWall(rv, pre.companies.map(function (c) { return { name: c.name, logo: (window.FR_LOGOS || {})[c.key], n: c.n }; }).filter(function (c) { return c.logo; }));
      else {
        if (wallShown) { wallShown = ""; $("now-h").textContent = "Hiring now"; wallWait(); }
        $("now").hidden = broken; // the empty tiles hold its place while jobs load
      }
      return;
    }
    if (rv === wallKey) return;
    wallKey = rv;
    var s = fromQuery(new URLSearchParams({ region: rv }).toString()), by = {};
    jobs.forEach(function (j) {
      var logo = (window.FR_LOGOS || {})[j.ckey];
      if (!logo || j.day < today - OLD || !fits(s, j)) return;
      (by[j.ckey] || (by[j.ckey] = { name: j.company, logo: logo, n: 0 })).n++;
    });
    drawWall(rv, Object.keys(by).map(function (k) { return by[k]; })
      .sort(function (a, b) { return b.n - a.n || (a.name < b.name ? -1 : 1); }));
  }
  function drawWall(rv, top) {
    top = top.slice(0, WALL);
    var key = rv + JSON.stringify(top);
    if (key === wallShown) return; // the full count agrees with the crawl's: leave it be
    wallShown = key;
    var place = rv ? $("region").selectedOptions[0].textContent.replace(/\s*\([\d,]+\)$/, "") : "";
    $("now-h").textContent = rv.indexOf("c:") === 0 ? "Hiring now in " + place : "Hiring now";
    $("now").hidden = top.length < 4; // a wall of two logos is not a wall
    var list = $("now-list"); list.textContent = "";
    top.forEach(function (c, i) {
      var li = el("li"), b = el("button", "now__co"), img = document.createElement("img"), many = fmt(c.n) + (c.n === 1 ? " job" : " jobs");
      b.type = "button"; b.title = c.name + ": " + many;
      li.style.setProperty("--i", i);
      img.fetchPriority = "high"; img.alt = ""; img.width = 32; img.height = 32; img.src = "logos/" + c.logo; // ahead of the job pieces
      img.onerror = function () { img.replaceWith(el("span", "now__in", initials(c.name))); };
      b.append(img, el("span", "now__name", c.name), el("span", "now__n", many));
      b.addEventListener("click", function () {
        var p = new URLSearchParams(); if (rv) p.set("region", rv); p.set("co", c.name);
        FR.go("#" + p.toString());
      });
      li.appendChild(b); list.appendChild(li);
    });
  }

  // ---------- loading ----------
  // The headline numbers come from a tiny file. Then the dataset's description
  // (meta.json), then its jobs in pieces, newest first: the first piece is small,
  // so any search, shared links included, shows results before the rest arrives.
  function getJSON(url) {
    return fetch(url, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
  }
  getJSON("data/stats.json").then(function (s) { if (!data) showStats(s, s.generated); }).catch(function () {});

  // the top of the page needs only this and meta.json, whichever comes last
  function early() { if (data && ready && !recentIn) { tiles(fromControls(), $("old").checked); wall(); } }
  // The wall is drawn once meta.json is in, and by then the big job pieces are
  // downloading and its small logos would wait behind them: ask for them first.
  var wallImgs = []; // held so the browser keeps them until the wall uses them
  function wallLogos() {
    if (data) return; // the wall is about to ask for them itself
    var c = rawGet("fr_country"), rv = "";
    if (location.hash.indexOf("=") >= 0) rv = new URLSearchParams(location.hash.slice(1)).get("region") || "";
    else if (c !== "none" && (c = c || guessCountry())) rv = "c:" + c;
    var p = ready[rv] || ready[""];
    if (!p) return;
    wallImgs = p.companies.map(function (c) { return (window.FR_LOGOS || {})[c.key]; }).filter(Boolean).slice(0, WALL).map(function (f) {
      var img = new Image(); img.fetchPriority = "high"; img.src = "logos/" + f; return img;
    });
  }
  getJSON("data/now.json").then(function (n) { ready = n.places; readyDay = Math.floor(n.generated / DAY); wallLogos(); early(); }).catch(function () {});

  // the first piece has a fixed name: ask for it alongside meta.json rather than after it
  var first0 = getJSON("data/jobs-0.json"); first0.catch(function () {});
  getJSON("data/meta.json")
    .then(function (m) {
      setup(m);
      var n = (m.chunks || []).length, at = 0, got = [];
      // Pieces come newest first. The ones whose newest job is over 60 days old
      // hold only jobs the page hides by default: they wait until someone asks.
      var first = n, nw = m.chunk_newest;
      if (nw && nw.length === n) for (first = 1; first < n && nw[first] >= today - OLD; first++);
      var upTo = first, resting = false;
      total = 0; for (var k = 0; k < first; k++) total += m.chunks[k]; // what the progress line counts towards
      function ask(i) { return (got[i] = got[i] || (i === 0 ? first0 : getJSON("data/jobs-" + i + ".json"))); }
      function fail() { broken = true; allIn = true; resting = false; finish(); }
      function next() {
        if (at >= upTo) { allIn = upTo >= n; resting = false; finish(); return; }
        ask(at).then(function (c) {
          // a piece from another day's run (the site was updated mid-load) would put
          // jobs under the wrong companies: start over once, then give up on the rest
          if (c.generated && c.generated !== m.generated) {
            var tried = false; try { tried = sessionStorage.getItem("fr_reload") === String(m.generated); sessionStorage.setItem("fr_reload", String(m.generated)); } catch (e) { tried = true; }
            if (!tried) { location.reload(); return; }
            fail(); return;
          }
          // the first piece alone, so results show as early as possible; then
          // the rest are asked for together and added in order as they arrive
          if (at === 0 || at === first) for (var i = at + 1; i < upTo; i++) ask(i).catch(function () {});
          at++; add(c.jobs); next();
        }).catch(fail);
      }
      loadRest = function () {
        if (allIn || resting || broken || !done) { wantRest = !done; return; }
        resting = true; upTo = n; next();
      };
      loading = function () { return resting; };
      next();
    })
    .catch(function () {
      // a site built before the dataset was split has one file
      return getJSON("data/jobs.json").then(function (d) { setup(d); add(d.jobs); finish(); });
    })
    .catch(function (e) {
      broken = true;
      $("now").hidden = true;
      $("results").textContent = "";
      $("count").textContent = "Could not load jobs (" + e.message + "). Refresh to try again.";
    });

  var F = {};
  function setup(d) {
    data = d;
    levelNames = d.levels;
    total = d.stats.jobs;
    d.fields.forEach(function (f, i) { F[f] = i; });

    fillSelect("region", d.regions.map(function (n, i) { return [String(1 << i), n === "Anywhere" ? "Remote, open worldwide" : n]; }));
    countryOptions(false);
    fillSelect("level", d.levels.map(function (n, i) { return [String(i), n]; }).slice(1));
    fillSelect("cat", d.categories.map(function (n, i) { return [String(i), n]; }).slice(1).concat([["0", "Other"]]));
    showStats(d.stats, d.generated);

    var feeds = [["all.xml", "Every new job"], ["entry-level.xml", "Freshers"], ["india-freshers.xml", "Freshers in India"], ["data-analyst.xml", "Data analyst"], ["remote.xml", "Remote"], ["visa-sponsorship.xml", "Sponsors visas"], ["software-engineering.xml", "Software engineering"], ["ai-ml.xml", "AI / ML"]];
    feeds.forEach(function (f) {
      var li = document.createElement("li"), a = document.createElement("a");
      a.href = "feeds/" + f[0]; a.textContent = f[1]; li.appendChild(a); $("feeds").appendChild(li);
    });
    feedPicker();

    if (location.hash.indexOf("=") >= 0) readHash();
    else { geo(); firstTime(); }
    early();
  }

  // a piece of rows arrived
  function add(rows) {
    var d = data;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i], ci = r[F.company], company = d.companies[ci];
      var tags = r[F.tags].map(function (t) { return d.tags[t]; });
      jobs.push({
        key: d.company_keys[ci] + "#" + r[F.id], ckey: d.company_keys[ci],
        company: company, title: r[F.title], location: r[F.location],
        flags: r[F.flags], regions: r[F.regions], level: r[F.level], cat: r[F.category],
        payMin: r[F.pay_min], payMax: r[F.pay_max], pay: r[F.pay], day: r[F.posted_day],
        countries: F.countries != null && r[F.countries] ? r[F.countries] : [],
        type: jobType(r[F.title], r[F.level]),
        tags: tags, url: r[F.url] || ((d.company_urls || [])[ci] || "").split("{id}").join(r[F.id]), exp: F.exp != null ? r[F.exp] : -1,
        small: !!(d.company_small && d.company_small[ci]), yc: !!(d.company_yc && d.company_yc[ci]),
        hay: (r[F.title] + " " + company + " " + tags.join(" ") + " " + r[F.location]).toLowerCase()
      });
    }
    run(true);
  }

  var wantRest = false, loading = function () { return false; };
  function finish() {
    done = true;
    if (!broken) recentIn = true;
    if (wantRest) { wantRest = false; loadRest(); }
    countryOptions(true);
    run(true);
    // remember this visit for the "new" badges next time, once they've been seen
    if (!broken) setTimeout(function () { store("fr_last_visit", today); }, 3000); // jobs that never loaded stay "new"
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

  // ---------- countries ----------
  // A country's jobs: there, remote and open worldwide, or remote and open to its
  // whole region. "Open worldwide" counts only for remote jobs: a posting whose
  // location says "all locations" is not one you can do from anywhere.
  function inCountry(j, ci, cr) {
    return j.countries.indexOf(ci) >= 0 || ((j.flags & 1) && ((j.regions & 128) || (!j.countries.length && (j.regions & cr))));
  }
  // before every job has loaded the list has names only; the counts come at the end
  function countryOptions(counts) {
    var d = data;
    if (!d.countries) return;
    var sel = $("region"), was = sel.value, old = sel.querySelector("optgroup");
    if (old) old.remove();
    var regs = d.country_regions || [], list = d.countries.map(function (name, i) { return [name, 0, i]; });
    if (counts) {
      var here = d.countries.map(function () { return 0; });
      jobs.forEach(function (j) { j.countries.forEach(function (c) { here[c]++; }); });
      list = list.filter(function (x) { return here[x[2]] > 0; });
      list.forEach(function (x) { var i = x[2], cr = regs[i] || 0, n = 0; for (var k = 0; k < jobs.length; k++) if (inCountry(jobs[k], i, cr)) n++; x[1] = n; });
      list.sort(function (a, b) { return b[1] - a[1]; });
    } else list.sort(function (a, b) { return a[0] < b[0] ? -1 : 1; });
    var g = document.createElement("optgroup"); g.label = "Countries";
    list.forEach(function (x) { var op = document.createElement("option"); op.value = "c:" + x[0]; op.textContent = counts ? x[0] + " (" + fmt(x[1]) + ")" : x[0]; g.appendChild(op); });
    sel.appendChild(g);
    sel.value = hasOption("region", was) ? was : "";
  }
  function hasOption(id, v) { return !!$(id).querySelector('option[value="' + CSS.escape(v) + '"]'); }
  // a country from the browser's time zone; nothing is sent anywhere
  var TZ = { "Asia/Kolkata": "India", "Asia/Calcutta": "India", "Europe/London": "United Kingdom", "Europe/Berlin": "Germany", "Europe/Paris": "France", "Europe/Amsterdam": "Netherlands", "Europe/Dublin": "Ireland", "Europe/Madrid": "Spain", "Europe/Lisbon": "Portugal", "Europe/Warsaw": "Poland", "Europe/Stockholm": "Sweden", "Europe/Copenhagen": "Denmark", "Europe/Oslo": "Norway", "Europe/Helsinki": "Finland", "Europe/Zurich": "Switzerland", "Europe/Rome": "Italy", "Europe/Vienna": "Austria", "Europe/Brussels": "Belgium", "Europe/Prague": "Czechia", "Europe/Bucharest": "Romania", "Europe/Athens": "Greece", "Europe/Tallinn": "Estonia", "Europe/Vilnius": "Lithuania", "Europe/Kyiv": "Ukraine", "Europe/Kiev": "Ukraine", "Europe/Budapest": "Hungary", "Europe/Belgrade": "Serbia", "Europe/Istanbul": "Turkey", "America/Toronto": "Canada", "America/Vancouver": "Canada", "America/Edmonton": "Canada", "America/Winnipeg": "Canada", "America/Halifax": "Canada", "America/Montreal": "Canada", "America/Mexico_City": "Mexico", "America/Sao_Paulo": "Brazil", "America/Argentina/Buenos_Aires": "Argentina", "America/Buenos_Aires": "Argentina", "America/Bogota": "Colombia", "America/Santiago": "Chile", "Asia/Singapore": "Singapore", "Asia/Tokyo": "Japan", "Asia/Seoul": "South Korea", "Asia/Shanghai": "China", "Asia/Hong_Kong": "Hong Kong", "Asia/Taipei": "Taiwan", "Asia/Manila": "Philippines", "Asia/Jakarta": "Indonesia", "Asia/Ho_Chi_Minh": "Vietnam", "Asia/Saigon": "Vietnam", "Asia/Kuala_Lumpur": "Malaysia", "Asia/Karachi": "Pakistan", "Asia/Dhaka": "Bangladesh", "Asia/Colombo": "Sri Lanka", "Asia/Jerusalem": "Israel", "Asia/Tel_Aviv": "Israel", "Asia/Dubai": "United Arab Emirates", "Asia/Riyadh": "Saudi Arabia", "Africa/Cairo": "Egypt", "Africa/Lagos": "Nigeria", "Africa/Nairobi": "Kenya", "Africa/Johannesburg": "South Africa", "Pacific/Auckland": "New Zealand" };
  function guessCountry() {
    var z = ""; try { z = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
    if (TZ[z]) return TZ[z];
    if (/^Australia\//.test(z)) return "Australia";
    if (/^America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Anchorage|Detroit|Boise|Indiana|Kentucky|North_Dakota|Juneau|Adak)|^Pacific\/Honolulu/.test(z)) return "United States";
    return "";
  }
  // Without a shared link, start in the visitor's country: the one picked last
  // time, or on a first visit the one their clock suggests, with one tap to undo.
  function geo() {
    var c = rawGet("fr_country");
    if (c === "none") return;
    var guessed = !c;
    if (guessed) c = guessCountry();
    if (!c || !hasOption("region", "c:" + c)) return;
    $("region").value = "c:" + c;
    if (!guessed) return;
    $("geo-text").textContent = "Jobs in " + c + ", plus remote ones open to it.";
    $("geo").hidden = false;
  }
  // Someone new starts with the jobs open to freshers, with one tap to see them
  // all. The choice is kept, so it's the same on the next visit; people who
  // were here before this existed keep the list they know.
  var autoFresher = false;
  function firstTime() {
    var c = rawGet("fr_fresher");
    if (c === "0" || (c == null && lastVisit)) return;
    if (c == null) keep("fr_fresher", "1");
    $("fresher").checked = autoFresher = true;
    $("fresh-note").hidden = false;
  }
  function fresherChosen() { // the filter was switched by hand
    autoFresher = false; $("fresh-note").hidden = true;
    if (rawGet("fr_fresher") != null) keep("fr_fresher", $("fresher").checked ? "1" : "0");
  }
  // asking for senior jobs must not come back empty because of a filter we set
  function notFresher() {
    if (!autoFresher || !$("fresher").checked) return;
    if (+$("level").value >= 3 || +$("exp").value >= 3 || /\b(senior|sr|staff|principal|lead|manager|director|head of|vp)\b/i.test($("q").value)) {
      $("fresher").checked = autoFresher = false; $("fresh-note").hidden = true;
    }
  }
  $("fresh-no").addEventListener("click", function () { $("fresher").checked = false; fresherChosen(); run(); });
  $("geo-no").addEventListener("click", function () { keep("fr_country", "none"); $("region").value = ""; $("geo").hidden = true; run(); });
  // the last place picked is remembered: a country next visit, or nothing
  $("region").addEventListener("change", function () { var v = $("region").value; keep("fr_country", v.indexOf("c:") === 0 ? v.slice(2) : "none"); $("geo").hidden = true; });

  function fillSelect(id, opts) {
    var sel = $(id);
    opts.forEach(function (o) { var op = document.createElement("option"); op.value = o[0]; op.textContent = o[1]; sel.appendChild(op); });
  }

  // ---------- reading the search box ----------
  // "remote python intern india" is a search for python, with remote, internship
  // and India as filters. The words stay in the box; a line under it says how
  // they were read.
  // no "america" or "england": "Latin America", "Bank of America" and "New England" are not those countries
  var ALIAS = { "usa": "United States", "us": "United States", "uk": "United Kingdom", "uae": "United Arab Emirates" };
  var FILLER = /^(jobs?|roles?|openings?|positions?|in|for|at|the|a|an|with|and|that|which|to)$/;
  // cities postings name two ways: either one finds both
  var SAME = { bengaluru: "bangalore", bangalore: "bengaluru", gurugram: "gurgaon", gurgaon: "gurugram", mumbai: "bombay", bombay: "mumbai", kolkata: "calcutta", calcutta: "kolkata", kochi: "cochin", cochin: "kochi" };
  function understand(q) {
    var u = { words: [], said: [] }, l = " " + q.toLowerCase().replace(/\s+/g, " ").trim() + " ";
    function take(re) { if (!re.test(l)) return false; l = l.replace(re, " "); return true; }
    if (take(/\b(remote|wfh|work from home)\b/g)) { u.remote = 1; u.said.push("Remote"); }
    if (take(/\b(internships?|interns?)\b/g)) { u.intern = 1; u.said.push("Internships"); }
    if (take(/\b(freshers?|entry[- ]level|new[- ]?grads?|no experience)\b/g)) { u.fresher = 1; u.said.push("Open to freshers"); }
    if (take(/\b(visa sponsorship|sponsors? visas?|visa|sponsorship|h-?1b)\b/g)) { u.visa = 1; u.said.push("Sponsors visas"); }
    if (take(/\b(yc|y combinator|ycombinator)\b/g) && data && data.company_yc) { u.yc = 1; u.said.push("YC startups"); }
    var names = data && data.countries ? data.countries : [];
    for (var i = 0; i < names.length && !u.country; i++) {
      var n = names[i].toLowerCase();
      if (l.indexOf(" " + n + " ") >= 0 && hasOption("region", "c:" + names[i])) { u.country = names[i]; l = l.split(" " + n + " ").join(" "); }
    }
    if (!u.country) Object.keys(ALIAS).forEach(function (k) {
      // "us" only after "in" or before "only"/"based": "join us" is not the country
      var re = k === "us" ? /\b(in (the )?us|us (only|based))\b/ : new RegExp("\\b" + k + "\\b");
      if (!u.country && re.test(l) && hasOption("region", "c:" + ALIAS[k])) { u.country = ALIAS[k]; l = l.replace(re, " "); }
    });
    if (u.country) u.said.push(u.country);
    u.words = l.split(" ").filter(function (w) { return w && !(u.said.length && FILLER.test(w)); });
    return u;
  }

  // ---------- state <-> URL ----------
  var controls = ["q", "tag", "co", "region", "posted", "level", "cat", "type", "exp", "pay", "mode", "sort"];
  var toggles = ["fresher", "small", "visa", "yc", "old", "saved"];

  function readHash() {
    var p = new URLSearchParams(location.hash.slice(1));
    controls.forEach(function (k) {
      var v = p.get(k) || "";
      var e = $(k);
      if (e.tagName === "SELECT" && v && !e.querySelector('option[value="' + CSS.escape(v) + '"]')) v = "";
      e.value = v || (k === "sort" ? "new" : "");
    });
    // "saved" is this browser's own list: a link can't carry it
    toggles.forEach(function (k) { $(k).checked = k !== "saved" && p.get(k) === "1"; });
    if (p.get("remote") === "1") $("mode").value = "remote"; // links shared before "mode" existed
  }

  function writeHash() {
    var p = new URLSearchParams();
    controls.forEach(function (k) { var v = $(k).value; if (v && !(k === "sort" && v === "new")) p.set(k, v); });
    toggles.forEach(function (k) { if ($(k).checked && k !== "saved") p.set(k, "1"); });
    var h = p.toString();
    if (!h && location.hash.length > 1 && location.hash.indexOf("=") < 0) return; // nothing to say: leave "#how" alone
    history.replaceState(null, "", h ? "#" + h : location.pathname + location.search);
  }

  // ---------- filtering ----------
  // A search, read from the controls or from a link, as a test on one job.
  function searchFrom(get, on) {
    var u = understand(get("q")), rv = get("region"), country = u.country || (rv.indexOf("c:") === 0 ? rv.slice(2) : "");
    var ci = country && data.countries ? data.countries.indexOf(country) : -1;
    return {
      u: u, words: u.words, country: country, region: country ? 0 : +rv || 0, ci: ci, cr: (data.country_regions || [])[ci] || 0,
      posted: +get("posted") || 0, level: get("level"), cat: get("cat"), pay: +get("pay") || 0,
      mode: u.remote ? "remote" : get("mode"), visa: on("visa") || !!u.visa, onlySaved: on("saved"),
      fresher: on("fresher") || !!u.fresher, small: on("small"), yc: on("yc") || !!u.yc, tag: get("tag"), co: get("co"),
      type: u.intern ? "intern" : get("type"), exp: +get("exp") || 0, old: on("old")
    };
  }
  function fromControls() { return searchFrom(function (k) { return $(k).value; }, function (k) { return $(k).checked; }); }
  function fromQuery(q) { var p = new URLSearchParams(q); return searchFrom(function (k) { return p.get(k) || ""; }, function (k) { return k !== "saved" && p.get(k) === "1"; }); }
  // everything but the 60-day rule, which the caller decides
  function fits(s, j) {
    if (s.mode === "remote" && !(j.flags & 1)) return false;
    if (s.mode === "onsite" && (j.flags & 1)) return false;
    if (s.fresher && !(j.flags & 8)) return false;
    if (s.co && j.company !== s.co) return false;
    if (s.tag && j.tags.indexOf(s.tag) < 0) return false;
    if (s.small && !j.small) return false;
    if (s.yc && !j.yc) return false;
    if (s.visa && !(j.flags & 2)) return false;
    // "remote, open worldwide" (128) is for remote jobs; under another region it adds them
    if (s.region === 128 && !((j.regions & 128) && (j.flags & 1))) return false;
    if (s.region && s.region !== 128 && !(j.regions & s.region) && !((j.regions & 128) && (j.flags & 1))) return false;
    if (s.country && !inCountry(j, s.ci, s.cr)) return false;
    if (s.posted && j.day < today - s.posted) return false;
    if (s.level !== "" && j.level !== +s.level) return false;
    if (s.cat !== "" && j.cat !== +s.cat) return false;
    if (s.type && j.type !== s.type) return false;
    if (s.exp && !expOk(j, s.exp)) return false;
    if (s.pay === 1 && !j.payMax) return false;
    if (s.pay > 1 && j.payMax < s.pay) return false;
    if (s.onlySaved && !saved[j.key]) return false;
    for (var w = 0; w < s.words.length; w++) if (j.hay.indexOf(s.words[w]) < 0 && !(SAME.hasOwnProperty(s.words[w]) && j.hay.indexOf(SAME[s.words[w]]) >= 0)) return false;
    return true;
  }

  // keepList: more jobs arrived but the filters did not change, so the rows on
  // screen stay as they are and the new matches join the end
  function run(keepList) {
    if (!data) return;
    notFresher();
    var s = fromControls(), u = s.u, words = s.words, tag = s.tag, co = s.co;
    // old postings stay out unless asked for; saved ones always show
    var withOld = s.old || s.onlySaved, older = 0;
    if (withOld && !allIn) loadRest();

    var out = [];
    for (var k = 0; k < jobs.length; k++) {
      var j = jobs[k];
      if (!fits(s, j)) continue;
      if (j.day < today - OLD) { older++; if (!withOld) continue; }
      out.push(j);
    }
    var byPay = $("sort").value === "pay";
    if (byPay) out.sort(function (a, b) { return b.payMax - a.payMax || b.day - a.day; });
    shown = out;
    var before = cards;
    cards = fold(out, s, byPay);

    // what the page is showing, in the controls and under the search box
    $("understood").hidden = !u.said.length;
    if (u.said.length) { $("understood").textContent = "Read as: "; $("understood").appendChild(el("b", null, u.said.join(" · "))); if (words.length) $("understood").append(" + “" + words.join(" ") + "”"); }
    ["region", "posted", "level", "cat", "type", "exp", "pay", "mode"].forEach(function (id) { $(id).classList.toggle("is-set", $(id).value !== ""); });
    Array.prototype.forEach.call(document.querySelectorAll(".start"), function (b) { b.setAttribute("aria-pressed", startOn(b) ? "true" : "false"); });
    $("tag-chip").hidden = !tag;
    $("tag-chip").textContent = "Skill: " + tag + " ✕";
    $("co-chip").hidden = !co;
    $("co-chip").textContent = "Only " + co + " ✕";
    var any = controls.some(function (id) { return id !== "sort" && $(id).value; }) || toggles.some(function (id) { return $(id).checked; });
    $("reset").hidden = !any;

    tiles(s, withOld);
    wall();
    count(older, withOld);
    skills();
    alertsSeen();

    writeHash();
    var key = location.hash + "|" + $("q").value + "|" + $("saved").checked + "|" + byPay;
    if (keepList && !byPay && key === lastKey && rendered > 0 && keepCards(before)) {
      if (rendered < PAGE && cards.length > rendered) renderMore(PAGE); else moreButton(); // top the first page up, no further
    } else {
      var had = keepList ? rendered : 0; // sorted by pay, new pieces reshuffle the list: keep its length
      $("results").textContent = "";
      rendered = 0;
      if (shown.length || done || broken) renderMore(Math.max(PAGE, had));
      else for (var s = 0; s < 4; s++) $("results").appendChild(el("li", "skeleton")); // nothing yet, and more is on the way
    }
    lastKey = key;
    $("empty").hidden = shown.length > 0 || !(done || broken) || loading();
    if (!$("empty").hidden) {
      $("empty-hint").textContent = !allIn && !withOld ? "Jobs open " + OLD + "+ days are not included: use the link above to add them, or try fewer filters." : older && !withOld ? fmt(older) + (older === 1 ? " older job matches." : " older jobs match.") + " Use “show them” above, or try fewer filters." : "Try fewer filters or a shorter search.";
      $("empty-reset").hidden = !any;
    }
  }

  function count(older, withOld) {
    var c = $("count"), companies = {};
    shown.forEach(function (j) { companies[j.company] = 1; });
    var nco = Object.keys(companies).length;
    c.textContent = "";
    c.append(el("b", null, fmt(shown.length)), (shown.length === 1 ? " job" : " jobs") + " at " + fmt(nco) + (nco === 1 ? " company" : " companies"));
    if (!allIn && $("saved").checked) c.append(" · loading the rest of your saved jobs…");
    else if (!allIn) {
      // how many long-open jobs match isn't known until they are loaded
      if (withOld) c.append(" · loading jobs open " + OLD + "+ days…");
      else if (done) {
        var ob = el("button", "textbtn", "show jobs open " + OLD + "+ days too");
        ob.type = "button";
        ob.addEventListener("click", function () { $("old").checked = true; run(); $("results").focus({ preventScroll: true }); });
        c.append(" · ", ob);
      }
    } else if (older && !$("saved").checked) {
      var b = el("button", "textbtn", withOld ? "hide them" : "show them");
      b.type = "button";
      b.addEventListener("click", function () { $("old").checked = !withOld; run(); var nb = $("count").querySelector("button"); if (nb) nb.focus(); });
      c.append(" · " + fmt(older) + (withOld ? " open " : " more open ") + OLD + "+ days, ", b);
    }
    if (broken) c.append(" · some jobs could not be loaded, refresh to try again");
    else if (!done) c.append(" · loading the rest (" + Math.min(99, Math.round(100 * jobs.length / Math.max(1, total))) + "%)");
  }

  // One company can post hundreds of jobs in a day, often one title in many
  // places. Repeats of a title become one card, and the first page takes at most
  // PERCO cards from a company: the rest follow right after it, still in order.
  // Jobs only ever join the end of the list while it loads, so a full first page
  // stays as it is.
  var PERCO = 3;
  function fold(list, s, byPay) {
    if (s.onlySaved) return list.map(function (j) { return { j: j, more: [] }; });
    var by = new Map(), all = [];
    list.forEach(function (j) {
      var k = j.ckey + "|" + j.title.trim().toLowerCase(), c = by.get(k);
      if (c) c.more.push(j); else { c = { j: j, more: [] }; by.set(k, c); all.push(c); }
    });
    if (s.co) return all;
    var top = [], rest = [], n = {}, i = 0;
    for (; i < all.length && top.length < PAGE; i++) {
      var co = all[i].j.company;
      n[co] = (n[co] || 0) + 1;
      (n[co] <= PERCO ? top : rest).push(all[i]);
    }
    return top.concat(rest, all.slice(i));
  }
  // the cards on screen carry on if they are still the first ones, with any new repeats added
  function keepCards(before) {
    for (var i = 0; i < rendered; i++) if (!cards[i] || !before[i] || cards[i].j !== before[i].j) return false;
    for (i = 0; i < rendered; i++) { var o = before[i], c = cards[i]; c.li = o.li; c.btn = o.btn; c.extra = o.extra; repeats(c); }
    return true;
  }
  // "+ 7 more like this" on a card, which lists them under it
  function repeats(c) {
    if (!c.more.length) return;
    if (!c.btn) {
      c.btn = el("button", "job__more"); c.btn.type = "button";
      c.li.querySelector(".job__tags").appendChild(c.btn);
    }
    c.btn.onclick = function () {
      if (c.extra) { c.extra.forEach(function (li) { li.remove(); }); c.extra = null; } else c.extra = [];
      repeats(c);
    };
    if (c.extra) for (var i = c.extra.length; i < c.more.length; i++) {
      var li = row(c.more[i]); li.classList.add("job--same");
      (c.extra[i - 1] || c.li).after(li); c.extra.push(li);
    }
    c.btn.setAttribute("aria-expanded", c.extra ? "true" : "false");
    c.btn.textContent = c.extra ? "Hide the other " + fmt(c.more.length) : "+ " + fmt(c.more.length) + " more with this title";
  }

  function moreButton() {
    var left = 0;
    for (var i = rendered; i < cards.length; i++) left += 1 + cards[i].more.length;
    $("more").hidden = left <= 0;
    $("more").textContent = "Show more jobs (" + fmt(left) + " left)";
  }
  function renderMore(upTo) {
    var frag = document.createDocumentFragment();
    var end = Math.min(cards.length, typeof upTo === "number" ? upTo : rendered + PAGE);
    for (var i = rendered; i < end; i++) { var c = cards[i], li = c.li = row(c.j); c.btn = c.extra = null; repeats(c); li.style.setProperty("--i", Math.min(i - rendered, 12)); frag.appendChild(li); }
    $("results").appendChild(frag);
    rendered = end;
    moreButton();
  }
  // a button, not endless scrolling, so the page has a bottom to reach
  $("more").addEventListener("click", renderMore);

  // ---------- the quick filters under the search box ----------
  function startOn(b) {
    var s = b.getAttribute("data-set").split("=");
    return s.length > 1 ? $(s[0]).value === s[1] : $(s[0]).checked;
  }
  Array.prototype.forEach.call(document.querySelectorAll(".start"), function (b) {
    b.addEventListener("click", function () {
      var s = b.getAttribute("data-set").split("="), on = startOn(b);
      if (s.length > 1) $(s[0]).value = on ? "" : s[1]; else $(s[0]).checked = !on;
      if (s[0] === "fresher") fresherChosen();
      run();
    });
  });

  // ---------- one job ----------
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
    if (d === 1) return "yesterday";
    if (d < 30) return d + " days ago";
    var m = Math.round(d / 30);
    return m + (m === 1 ? " month ago" : " months ago");
  }

  var SVG = "http://www.w3.org/2000/svg";
  function arrow() {
    var s = document.createElementNS(SVG, "svg"), p = document.createElementNS(SVG, "path");
    s.setAttribute("class", "job__go"); s.setAttribute("viewBox", "0 0 20 20"); s.setAttribute("aria-hidden", "true");
    p.setAttribute("d", "M6 14 14 6M7.5 6H14v6.5"); s.appendChild(p);
    return s;
  }

  function row(j) {
    var li = el("li", "job");
    var logo = el("div", "job__logo", initials(j.company));
    var h = hue(j.company);
    logo.style.setProperty("--h", h); // the stylesheet picks a quiet shade of it for each theme
    var lf = window.FR_LOGOS && window.FR_LOGOS[j.ckey];
    if (lf) {
      var img = document.createElement("img");
      img.src = "logos/" + lf; img.alt = ""; img.loading = "lazy"; img.width = 30; img.height = 30;
      img.onerror = function () { img.remove(); logo.classList.remove("job__logo--img"); };
      logo.classList.add("job__logo--img"); logo.appendChild(img);
    }
    logo.setAttribute("aria-hidden", "true");

    var title = el("h3", "job__title");
    var a = el("a", null, j.title);
    a.href = /^https:\/\//.test(j.url) ? j.url : "#";
    a.target = "_blank"; a.rel = "noopener";
    var seen = null;
    function mark() {
      if (!opened[j.key]) { opened[j.key] = Date.now(); trim(opened, 600); store("fr_applied", opened); }
      if (!seen) { seen = el("span", "job__seen", "OPENED"); title.appendChild(seen); }
    }
    a.addEventListener("click", mark);
    a.addEventListener("auxclick", function (e) { if (e.button === 1) mark(); }); // middle-click opens a tab too
    title.appendChild(a);
    if (opened[j.key]) { seen = el("span", "job__seen", "OPENED"); title.appendChild(seen); }
    else if (lastVisit && j.day > lastVisit) title.appendChild(el("span", "job__new", "NEW"));

    var meta = el("p", "job__meta");
    var co = el("button", "job__co", j.company);
    co.type = "button";
    co.title = "Show only " + j.company;
    co.addEventListener("click", function () { onlyCompany(j.company); });
    meta.appendChild(co);
    if (j.yc) { var y = el("span", "job__yc", "YC"); y.title = "Backed by Y Combinator"; meta.appendChild(y); }
    if (j.location) meta.append(" · " + j.location);
    meta.appendChild(el("span", "job__age2", " · " + age(j.day))); // narrow screens show the age here

    var tags = el("div", "job__tags");
    if (j.pay) tags.appendChild(el("span", "tag tag--pay", j.pay));
    if (j.flags & 1) tags.appendChild(el("span", "tag tag--remote", "Remote"));
    if (j.flags & 2) tags.appendChild(el("span", "tag tag--visa", "Sponsors visas"));
    if (j.flags & 4) tags.appendChild(el("span", "tag tag--novisa", "No sponsorship"));
    if (j.level === 1 || j.level === 2) tags.appendChild(el("span", "tag tag--fresher", levelNames[j.level]));
    else if (j.flags & 8) tags.appendChild(el("span", "tag tag--fresher", j.exp === 0 ? "0–1 yrs experience" : j.exp === 1 ? "1 yr experience" : "Open to freshers"));
    else if (j.exp > 1) tags.appendChild(el("span", "tag", j.exp + "+ yrs experience"));
    if (j.small) tags.appendChild(el("span", "tag", "Small team"));
    if (today - j.day > OLD) tags.appendChild(el("span", "tag tag--stale", "Open " + OLD + "+ days"));
    j.tags.slice(0, 4).forEach(function (t) { tags.appendChild(el("span", "tag tag--skill", t)); });
    if (j.flags & 16) { var nd = el("span", "tag tag--stale", "Details not read yet"); nd.title = "This posting's salary, skills and experience haven't been read yet. They appear within a few days."; tags.appendChild(nd); }
    // every job can be practised: the interview site reads these three boards itself,
    // and for the rest it gets what the card knows (title, company, skills, link)
    var readable = /^(greenhouse|lever|ashby)\//.test(j.key);
    var acts = el("div", "job__acts");
    if (readable) {
      var tl = el("a", "job__tailor", "Match my resume");
      tl.href = "resume/#job=" + encodeURIComponent(j.key);
      acts.appendChild(tl);
    }
    var iv = el("a", "job__tailor job__tailor--iv", "Practise interview");
    iv.href = IV + "#/?" + (readable ? "job=" + encodeURIComponent(j.key.replace("#", "/"))
      : "jt=" + encodeURIComponent(j.title.slice(0, 160)) + "&jc=" + encodeURIComponent(j.company.slice(0, 120)) + (j.tags.length ? "&js=" + encodeURIComponent(j.tags.slice(0, 12).join("|")) : "") + (/^https:\/\//.test(j.url || "") ? "&ju=" + encodeURIComponent(j.url) : ""));
    iv.target = "_blank"; iv.rel = "noopener";
    iv.title = "Pip interviews you out loud for this job, free, in your browser";
    acts.appendChild(iv);
    tags.appendChild(acts);

    var side = el("div", "job__side");
    var facts = el("div", "job__facts"); // wide screens: pay and age line up down the right edge
    if (j.pay) facts.appendChild(el("span", "job__pay", j.pay));
    facts.appendChild(el("span", "job__age", age(j.day)));
    side.appendChild(facts);
    var star = el("button", "star", "★");
    star.type = "button";
    star.setAttribute("aria-pressed", saved[j.key] ? "true" : "false");
    star.setAttribute("aria-label", "Save " + j.title + " at " + j.company);
    star.addEventListener("click", function () {
      if (saved[j.key]) delete saved[j.key]; else saved[j.key] = 1;
      store("fr_saved", saved);
      star.setAttribute("aria-pressed", saved[j.key] ? "true" : "false");
      toast(saved[j.key] ? "Saved on this browser. Find it under ★ Saved." : "Removed from your saved jobs.");
    });
    side.append(star, arrow());

    li.append(logo, title, side, meta, tags);
    return li;
  }
  // keep only the newest n entries of a {key: time} map
  function trim(map, n) {
    var keys = Object.keys(map);
    if (keys.length <= n) return;
    keys.sort(function (a, b) { return map[a] - map[b]; }).slice(0, keys.length - n).forEach(function (k) { delete map[k]; });
  }
  function onlyCompany(name) {
    $("co").value = name;
    run();
    $("finder-top").scrollIntoView({ behavior: smooth(), block: "start" });
  }

  // ---------- sections ease in as they scroll into view ----------
  if ("IntersectionObserver" in window) {
    root.classList.add("js-reveal");
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (x) { if (x.isIntersecting) { x.target.classList.add("is-in"); io.unobserve(x.target); } });
    }, { rootMargin: "0px 0px -8% 0px" });
    Array.prototype.forEach.call(document.querySelectorAll("[data-reveal]"), function (e) { io.observe(e); });
  }

  // ---------- what the help box can use ----------
  window.FR = {
    ready: function () { return !!data && jobs.length > 0; },
    complete: function () { return done; },
    data: function () { return data; },
    jobs: function () { return jobs; },
    inCountry: inCountry,
    expOk: expOk,
    opened: function (key) { if (!opened[key]) { opened[key] = Date.now(); trim(opened, 600); store("fr_applied", opened); } },
    old: function (j) { return j.day < today - OLD; }, // hidden on the page unless asked for
    signedIn: function () { return me() != null; },
    go: function (hash) {
      if (location.hash === hash) { readHash(); run(); } else location.hash = hash;
      setTimeout(function () { $("finder-top").scrollIntoView({ behavior: smooth() }); }, 60);
    },
    toast: function (m) { toast(m); }
  };

  // ---------- "what these jobs ask for" ----------
  var skillsKey = "";
  function skills() {
    var box = $("skills");
    if (shown.length < 10) { box.hidden = true; skillsKey = ""; return; }
    var counts = {};
    shown.forEach(function (j) { j.tags.forEach(function (t) { counts[t] = (counts[t] || 0) + 1; }); });
    var top = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; }).slice(0, 10)
      .filter(function (t) { return counts[t] / shown.length >= 0.04; });
    if (!top.length) { box.hidden = true; skillsKey = ""; return; }
    box.hidden = false;
    $("skills-lede").textContent = "The tools and skills these " + fmt(shown.length) + " jobs name most. Put the ones you really know on your resume, and show each in a project.";
    // while more jobs load the numbers shift a little: redraw only when the picture changes
    var key = top.map(function (t) { return t + Math.round(100 * counts[t] / shown.length); }).join();
    if (key === skillsKey) return;
    skillsKey = key;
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

  // the less used filters open on request; one that is set always shows
  $("more-f").addEventListener("click", function () {
    var open = this.parentNode.classList.toggle("is-open");
    this.setAttribute("aria-expanded", open ? "true" : "false");
    this.textContent = open ? "Fewer filters" : "More filters";
  });

  // interview practice links are handled by assets/handoff.js
  var IV = "https://fledgeboard-interview.web.app/";

  // ---------- a feed for a country and a kind of job ----------
  // feeds/index.json lists the feeds the last run wrote: country-<c>[-<kind>].xml
  // and role-<kind>[-remote].xml; only ones with jobs in them are listed.
  function feedPicker() {
    getJSON("feeds/index.json").then(function (list) {
      if (!Array.isArray(list) || !list.length) return;
      var have = {}, where = {}, what = { "": "All new jobs", freshers: "Freshers (intern, new grad, 0–1 yrs)", remote: "Remote" };
      list.forEach(function (f) { if (f && typeof f.File === "string") have[f.File] = f; });
      var slug = function (s) { return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); };
      (data.countries || []).forEach(function (c) { if (have["country-" + slug(c) + ".xml"]) where[slug(c)] = c; });
      (data.categories || []).slice(1).forEach(function (c) { what[slug(c)] = c; });
      var W = $("fp-where"), K = $("fp-what");
      W.textContent = ""; K.textContent = "";
      W.appendChild(new Option("Anywhere", ""));
      Object.keys(where).sort(function (a, b) { return where[a] < where[b] ? -1 : 1; }).forEach(function (s) { W.appendChild(new Option(where[s], s)); });
      Object.keys(what).forEach(function (s) { K.appendChild(new Option(what[s], s)); });
      // start from the country the page picked for this visitor
      var rv = $("region").value; if (rv.indexOf("c:") === 0 && where[slug(rv.slice(2))]) W.value = slug(rv.slice(2));
      function file() {
        var w = W.value, k = K.value;
        if (!w) return k === "" ? "all.xml" : k === "freshers" ? "entry-level.xml" : k === "remote" ? "remote.xml" : "role-" + k + ".xml";
        return "country-" + w + (k ? "-" + k : "") + ".xml";
      }
      function show() {
        var f = file(), ok = !!have[f], url = new URL("feeds/" + f, location.href).href;
        $("fp-link").textContent = ok ? have[f].Title.replace(/^New /, "Feed: new ") + " →" : "No feed yet: nothing new of that kind lately";
        // with no feed it is plain text: no link to follow or tab to
        if (ok) $("fp-link").href = url; else $("fp-link").removeAttribute("href");
        $("fp-copy").hidden = !ok;
        $("fp-copy").onclick = function () {
          (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () { toast("Feed link copied. Paste it into Blogtrottr or an RSS reader."); }).catch(function () { prompt("Copy this link:", url); });
        };
      }
      W.onchange = show; K.onchange = show;
      show();
      $("feedpick").hidden = false;
    }).catch(function () {});
  }

  // ---------- alerts: saved searches that say what's new ----------
  // Kept on this browser. An alert remembers which day's data it was last
  // opened on (gen); "new" is every matching job that was not in that data.
  // What that data held is kept once per day (fr_alert_days: short hashes of
  // every job posted on or after that day), not per alert, so a broad alert
  // is exact and thirty alerts cost no more than one.
  var MAXALERTS = 30;
  var alerts = load("fr_alerts", []);
  if (!Array.isArray(alerts)) alerts = [];
  alerts = alerts.filter(function (a) { return a && typeof a.q === "string" && typeof a.t === "string"; }).slice(0, MAXALERTS)
    .map(function (a) { return { q: a.q, t: a.t, gen: typeof a.gen === "number" ? a.gen : 0, pending: !!a.pending }; });
  var alertDays = load("fr_alert_days", {});
  if (!alertDays || typeof alertDays !== "object" || Array.isArray(alertDays)) alertDays = {};
  function h36(k) { var h = 2166136261; for (var i = 0; i < k.length; i++) { h ^= k.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
  function saveAlerts() {
    // keep only the days some alert still points to
    var used = {}; alerts.forEach(function (a) { used[a.gen] = 1; });
    Object.keys(alertDays).forEach(function (g) { if (!used[g]) delete alertDays[g]; });
    try {
      localStorage.setItem("fr_alerts", JSON.stringify(alerts));
      localStorage.setItem("fr_alert_days", JSON.stringify(alertDays));
      return true;
    } catch (e) { return false; }
  }
  // the current search as it would go in a link, without the sort order
  function query() {
    var p = new URLSearchParams();
    controls.forEach(function (k) { var v = $(k).value; if (v && k !== "sort") p.set(k, v); });
    toggles.forEach(function (k) { if ($(k).checked && k !== "saved") p.set(k, "1"); });
    return p.toString();
  }
  var TOGGLE = { fresher: "Open to freshers", small: "Small teams", visa: "Sponsors visas", yc: "YC startups", old: "incl. 60+ days" };
  function label() {
    var w = [], q = $("q").value.trim();
    if (q) w.push("“" + q + "”");
    if ($("co").value) w.push($("co").value);
    if ($("tag").value) w.push($("tag").value);
    ["region", "posted", "level", "cat", "type", "exp", "pay", "mode"].forEach(function (k) {
      var e = $(k); if (e.value && e.selectedOptions[0]) w.push(e.selectedOptions[0].textContent.replace(/\s*\([\d,]+\)$/, ""));
    });
    Object.keys(TOGGLE).forEach(function (k) { if ($(k).checked) w.push(TOGGLE[k]); });
    return w.join(" · ") || "All jobs";
  }
  // the jobs a saved search matches that are new since it was last opened;
  // counting goes over the recent jobs, so it runs once per alert per day of data
  var freshCache = {}, dayCache = {};
  function fresh(a) {
    if (!done || broken || a.pending || a.gen === data.generated) return [];
    var ck = a.q + "|" + a.gen;
    return freshCache[ck] || (freshCache[ck] = freshNow(a));
  }
  function freshNow(a) {
    var s = fromQuery(a.q), d = Math.floor(a.gen / DAY), out = [];
    var had = dayCache[a.gen];
    if (!had && typeof alertDays[a.gen] === "string") {
      had = dayCache[a.gen] = {};
      alertDays[a.gen].split(",").forEach(function (k) { had[k] = 1; });
    }
    for (var i = 0; i < jobs.length; i++) {
      var j = jobs[i];
      // without a record of that day, only later days count (never too many)
      if (j.day < d || j.day < today - OLD || (j.day === d && (!had || had[h36(j.key)])) || !fits(s, j)) continue;
      out.push(j);
    }
    return out;
  }
  // mark a saved search as seen on today's data
  function seenNow(a) {
    var g = data.generated, d = Math.floor(g / DAY);
    if (typeof alertDays[g] !== "string") {
      var hs = [];
      for (var i = 0; i < jobs.length; i++) if (jobs[i].day >= d) hs.push(h36(jobs[i].key));
      alertDays[g] = hs.join(",");
    }
    a.gen = g; a.pending = false;
  }
  function alertsSeen() {
    var q = query(), a = alerts.filter(function (x) { return x.q === q; })[0];
    $("alert").hidden = !q;
    $("alert").setAttribute("aria-pressed", a ? "true" : "false");
    $("alert-t").textContent = a ? "Alert on" : "Get alerts";
    // one saved before the jobs finished loading records them now
    var changed = false;
    if (done && !broken) alerts.forEach(function (x) { if (x.pending) { seenNow(x); changed = true; } });
    if (changed) saveAlerts();
    drawAlerts();
  }
  function drawAlerts(focus) {
    var box = $("alerts"), list = $("alerts-list"), total = 0;
    box.hidden = !alerts.length;
    list.textContent = "";
    alerts.forEach(function (a, i) {
      var n = fresh(a).length, li = el("li"), go = el("button", "alerts__go"), x = el("button", "alerts__x", "×");
      total += n;
      go.type = "button"; x.type = "button";
      go.append(el("span", "alerts__t", a.t), el("span", n ? "alerts__n" : "alerts__n is-zero", !done ? "…" : n ? fmt(n) + " new" : "nothing new"));
      // opening an alert is what counts as having seen what's new in it
      go.addEventListener("click", function () {
        if (done && !broken) { seenNow(a); saveAlerts(); }
        FR.go("#" + a.q);
      });
      x.setAttribute("aria-label", "Stop the alert for " + a.t);
      x.addEventListener("click", function () { alerts.splice(i, 1); saveAlerts(); alertsSeen(); drawAlerts(i); });
      li.append(go, x); list.appendChild(li);
    });
    // after a removal keep the keyboard where it was: the next alert, or the button
    if (typeof focus === "number") {
      var gos = list.querySelectorAll(".alerts__go");
      (gos[Math.min(focus, gos.length - 1)] || $("alert")).focus();
    }
    document.title = (total ? "(" + total + ") " : "") + document.title.replace(/^\(\d+\) /, "");
  }
  $("alert").addEventListener("click", function () {
    var q = query(); if (!q || !data) return;
    var i = -1; alerts.forEach(function (x, k) { if (x.q === q) i = k; });
    var msg;
    if (i >= 0) { alerts.splice(i, 1); msg = "Alert stopped."; }
    else {
      if (alerts.length >= MAXALERTS) { toast("You have " + MAXALERTS + " alerts. Stop one to add another."); return; }
      var a = { q: q, t: label(), gen: data.generated, pending: true };
      if (done && !broken) seenNow(a);
      alerts.unshift(a);
      msg = "Saved. Next time you visit, it shows how many new jobs match.";
    }
    if (!saveAlerts()) msg = "This browser's storage is full, so the alert can't be kept after you leave.";
    toast(msg); alertsSeen();
  });

  // ---------- events ----------
  var timer;
  $("q").addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(run, 140); });
  $("q").addEventListener("keydown", function (e) { if (e.key === "Enter") { clearTimeout(timer); run(); $("q").blur(); } });
  controls.concat(toggles).forEach(function (k) { if (k !== "q") $(k).addEventListener("change", function () { run(); }); });
  // "/" goes to the search box from anywhere, unless something is being typed
  $("find-go").addEventListener("click", function () { clearTimeout(timer); run(); $("finder-top").scrollIntoView({ behavior: smooth(), block: "start" }); });
  function toSearch() { $("q").focus({ preventScroll: true }); $("q").select(); document.querySelector(".find").scrollIntoView({ behavior: smooth(), block: "center" }); }
  document.addEventListener("keydown", function (e) {
    if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== "checkbox") || e.target.isContentEditable) return;
    e.preventDefault(); toSearch();
  });
  // and a button in the header does the same once the box has scrolled away
  $("top-find").addEventListener("click", toSearch);
  if ("IntersectionObserver" in window) new IntersectionObserver(function (es) {
    var x = es[es.length - 1]; $("top-find").hidden = x.isIntersecting || x.boundingClientRect.top > 0;
  }, { rootMargin: "-64px 0px 0px 0px" }).observe(document.querySelector(".find"));
  // only search links change the search; "#how" is just a jump on the page
  window.addEventListener("hashchange", function () {
    if (location.hash.indexOf("=") < 0 && location.hash.length > 1) return;
    $("geo").hidden = true; $("fresh-note").hidden = true; autoFresher = false;
    if (data) { readHash(); run(); }
  });
  // in-page links scroll without touching the hash, which holds the search
  Array.prototype.forEach.call(document.querySelectorAll("a[data-scroll]"), function (a) {
    a.addEventListener("click", function (e) {
      var t = document.getElementById(a.getAttribute("href").slice(1));
      if (!t) return;
      e.preventDefault(); t.scrollIntoView({ behavior: smooth(), block: "start" });
      if (t.tabIndex === -1) t.focus({ preventScroll: true });
    });
  });
  Array.prototype.forEach.call(document.querySelectorAll('a[href="#support"]'), function (a) {
    a.addEventListener("click", function (e) {
      var sec = $("support");
      if (sec.hidden) return;
      e.preventDefault();
      sec.scrollIntoView({ behavior: smooth(), block: "start" });
      sec.classList.remove("support--flash");
      void sec.offsetWidth; // restart the animation on repeat clicks
      sec.classList.add("support--flash");
    });
  });
  $("tag-chip").addEventListener("click", function () { $("tag").value = ""; run(); });
  $("co-chip").addEventListener("click", function () { $("co").value = ""; run(); });
  function reset() {
    keep("fr_country", "none");
    controls.forEach(function (k) { $(k).value = k === "sort" ? "new" : ""; });
    toggles.forEach(function (k) { $(k).checked = false; });
    fresherChosen();
    $("geo").hidden = true;
    run();
  }
  $("reset").addEventListener("click", reset);
  $("empty-reset").addEventListener("click", reset);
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
