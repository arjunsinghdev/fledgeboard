// The job page's help box. Not an AI: it matches the question to answers
// about the site, and counts live jobs for questions about the market.
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var FR = window.FR;
  if (!FR || !$("hb")) return;
  var btn = $("hb-btn"), box = $("hb"), log = $("hb-log");

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function fmt(n) { return n.toLocaleString("en-US"); }
  function seen() { try { return localStorage.getItem("fr_hb") === "1"; } catch (e) { return false; } }
  if (seen()) btn.classList.add("is-quiet");

  var opener = null;
  function open() {
    opener = document.activeElement;
    box.hidden = false; btn.setAttribute("aria-expanded", "true"); btn.classList.add("is-quiet");
    try { localStorage.setItem("fr_hb", "1"); } catch (e) {}
    if (!log.childNodes.length) hello();
    chips();
    $("hb-q").focus();
  }
  function close() { box.hidden = true; btn.setAttribute("aria-expanded", "false"); if (opener && opener.focus) opener.focus(); else btn.focus(); }
  btn.addEventListener("click", function () { if (box.hidden) open(); else close(); });
  $("hb-x").addEventListener("click", close);
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !box.hidden) close(); });

  function say(who, text, actions) {
    var m = el("div", "hb__msg hb__msg--" + who);
    m.appendChild(el("p", null, text));
    if (actions && actions.length) {
      var row = el("div", "hb__acts");
      actions.forEach(function (a) {
        var x;
        if (a.href) { x = el("a", "hb__act", a.t); x.href = a.href; }
        else {
          x = el("button", "hb__act", a.t); x.type = "button";
          x.addEventListener("click", function () { FR.go(a.hash); if (window.matchMedia("(max-width: 640px)").matches) close(); });
        }
        if (a.main) x.classList.add("hb__act--main");
        row.appendChild(x);
      });
      m.appendChild(row);
    }
    log.appendChild(m);
    log.scrollTop = log.scrollHeight;
  }
  function hello() {
    say("bot", "Hi! Ask how Fledgeboard works, how to apply, or about the job market: which skills are in demand, who's hiring freshers, remote jobs, visas and pay. I count the answers from today's jobs.");
  }
  function chips() {
    var c = $("hb-chips"); c.textContent = "";
    var here = ""; try { here = localStorage.getItem("fr_country") || ""; } catch (e) {}
    if (here === "none") here = "";
    ["How do I apply?", here ? "Fresher jobs in " + here : "Remote jobs for freshers", "Top skills right now", "Who's hiring freshers?", "How does this work?"].forEach(function (q) {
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
    setTimeout(function () {
      typing.remove();
      var a = answer(q);
      // counted from the jobs loaded so far
      if (FR.ready() && !FR.complete() && /\d/.test(a.t)) a.t += " (Jobs are still loading, so these numbers will grow.)";
      say("bot", a.t, a.a);
    }, 380);
  }

  // ---------- reading a question as a search ----------
  var ROLES = ["data analyst", "business analyst", "data scientist", "data engineer", "analytics engineer", "machine learning", "frontend", "front end", "backend", "back end", "full stack", "fullstack", "software engineer", "developer", "devops", "site reliability", "sre", "cloud", "security", "qa", "android", "ios", "mobile", "designer", "product manager", "product designer", "marketing", "sales", "account executive", "customer success", "customer support", "recruiter", "accountant", "accounting", "finance", "analyst", "engineer"];
  var ALIAS = { "usa": "United States", "uk": "United Kingdom", "uae": "United Arab Emirates", "dubai": "United Arab Emirates", "bangalore": "India", "bengaluru": "India", "hyderabad": "India", "pune": "India", "delhi": "India", "mumbai": "India", "gurgaon": "India", "noida": "India", "chennai": "India", "london": "United Kingdom", "toronto": "Canada", "berlin": "Germany" };
  function parse(l) {
    var D = FR.data(), f = { words: [] };
    if (!D) return f;
    if (/\bremote|work from home|wfh\b/.test(l)) f.remote = 1;
    if (/\bintern(ship)?s?\b/.test(l)) f.intern = 1;
    else if (/fresher|entry|new ?grad|graduate|junior|beginner|no experience|0 ?(-|to)? ?1 ?y/.test(l)) f.fresher = 1;
    if (/visa|sponsor|h-?1b/.test(l)) f.visa = 1;
    if (/\byc\b|y ?combinator/.test(l) && D.company_yc) f.yc = 1;
    var ci = -1;
    (D.countries || []).forEach(function (c, i) { if (ci < 0 && new RegExp("\\b" + c.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b").test(l)) ci = i; });
    if (ci < 0) Object.keys(ALIAS).forEach(function (k) { if (ci < 0 && new RegExp("\\b" + k + "\\b").test(l)) ci = (D.countries || []).indexOf(ALIAS[k]); });
    // "us" only where it means the country, not "help us"
    if (ci < 0 && /\b(in|the|for) us\b|\bus[- ](jobs?|based|remote|only)\b/.test(l)) ci = (D.countries || []).indexOf("United States");
    if (ci >= 0) f.ci = ci;
    for (var i = 0; i < ROLES.length; i++) if (new RegExp("\\b" + ROLES[i] + "s?\\b").test(l)) { f.words = ROLES[i].split(" "); f.role = ROLES[i]; break; }
    if (!f.words.length) {
      var tag = (D.tags || []).filter(function (t) { return t.length > 1 && new RegExp("(^|[^a-z0-9+#])" + t.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "($|[^a-z0-9+#])").test(l); }).sort(function (a, b) { return b.length - a.length; })[0];
      // short names like Go or R count only as "go jobs", "r developer"
      var short = tag && /^(go|r|c|ai)$/i.test(tag);
      if (tag && (!short || new RegExp("\\b" + tag.toLowerCase() + " (jobs?|roles?|developers?|engineers?)").test(l))) f.tag = tag;
    }
    return f;
  }
  // the jobs the page shows by default: posted in the last 60 days
  function pool() { return FR.jobs().filter(function (j) { return !FR.old(j); }); }
  function any(f) { return f.remote || f.intern || f.fresher || f.visa || f.yc || f.ci != null || f.words.length || f.tag; }
  function match(f) {
    var D = FR.data(), regs = D.country_regions || [];
    return pool().filter(function (j) {
      if (f.remote && !(j.flags & 1)) return false;
      if (f.fresher && !(j.flags & 8)) return false;
      if (f.intern && j.type !== "intern") return false;
      if (f.visa && !(j.flags & 2)) return false;
      if (f.yc && !j.yc) return false;
      if (f.ci != null && !FR.inCountry(j, f.ci, regs[f.ci] || 0)) return false;
      if (f.tag && j.tags.indexOf(f.tag) < 0) return false;
      for (var i = 0; i < f.words.length; i++) if (j.hay.indexOf(f.words[i]) < 0) return false;
      return true;
    });
  }
  function hash(f) {
    var D = FR.data(), p = new URLSearchParams();
    if (f.words.length) p.set("q", f.words.join(" "));
    if (f.tag) p.set("tag", f.tag);
    if (f.ci != null) p.set("region", "c:" + D.countries[f.ci]);
    if (f.remote) p.set("mode", "remote");
    if (f.intern) p.set("type", "intern");
    if (f.fresher) p.set("fresher", "1");
    if (f.visa) p.set("visa", "1");
    if (f.yc) p.set("yc", "1");
    return "#" + p.toString();
  }
  // "remote data analyst jobs in India that sponsor visas"
  function what(f) {
    var D = FR.data(), w = [];
    if (f.remote) w.push("remote");
    if (f.yc) w.push("YC startup");
    if (f.tag) w.push(f.tag);
    if (f.role) w.push(f.role);
    w.push(f.intern ? "internships" : "jobs");
    if (f.ci != null) w.push("in " + D.countries[f.ci]);
    if (f.fresher) w.push("open to freshers");
    if (f.visa) w.push("that sponsor visas");
    return w.join(" ");
  }
  function show(f, list) { return { t: "Show " + fmt(list.length) + (list.length === 1 ? " job" : " jobs") + " →", hash: hash(f), main: true }; }
  function topBy(list, key, n) {
    var c = {};
    list.forEach(function (j) { key(j).forEach(function (k) { c[k] = (c[k] || 0) + 1; }); });
    return Object.keys(c).sort(function (a, b) { return c[b] - c[a]; }).slice(0, n).map(function (k) { return [k, c[k]]; });
  }
  function median(a) { a = a.slice().sort(function (x, y) { return x - y; }); var m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; }
  function money(n) { return "$" + (n >= 1000 ? Math.round(n / 1000) + "k" : fmt(n)); }

  var TOOLS = [{ t: "Open the resume tools", href: "resume/", main: true }];

  // ---------- answers ----------
  function answer(q) {
    var l = " " + q.toLowerCase() + " ";
    var ready = FR.ready(), f = ready ? parse(l) : { words: [] };
    var about = /\bmean|what is|what does|what are|how does|how do(es)? (this|it|fledgeboard)/.test(l);

    if (/^\s*(hi|hello|hey|hii+|namaste|yo)\b/.test(l) && l.length < 14) return { t: "Hi! 👋 What are you looking for? Try \"remote data analyst jobs\" or \"how do I apply?\"" };
    if (/thank|thx|great|awesome|nice/.test(l) && l.length < 30) return { t: "Happy to help! Good luck with the applications 🍀" };

    if (/\bapply|application|applying/.test(l)) return { t: "Click a job: it opens the company's own application page, and you apply there. Fledgeboard never asks for an account. Before you apply, \"Compare with my resume\" on a job shows which of its skills your resume doesn't mention yet.", a: TOOLS };
    if (/\bats\b|ats score/.test(l)) return { t: "There is no single ATS score: every company's hiring software works differently, and most don't score resumes at all. The resume tools check what all of them need, that software can read your resume's text, sections and dates, and show which of a job's skills it mentions.", a: TOOLS };
    if (/resume|\bcv\b|tailor|cover letter|keyword/.test(l)) return { t: "The resume tools are free and work in your browser with no account. They check that software can read your resume, show the skills a job asks for that yours doesn't mention, and suggest rewording. Nothing is added without your OK.", a: TOOLS };
    if (/interview|prepare|preparation/.test(l)) return { t: "Start with the skills: \"What these jobs ask for\" next to the results shows what the jobs you're looking at name most. In the resume tools, each skill you're missing comes with free resources and a project idea to learn it.", a: TOOLS };
    if (/sign ?up|log ?in|register|my account|an account(?! (exec|manag|direct))|why.*(sign|account)/.test(l)) return { t: "You never need an account: searching, applying and the resume tools all work without one. Signing in is only for keeping your resume on more than one device." };

    // the market, counted from today's jobs
    if (ready && /skill|in demand|trend|popular|what should i (learn|study)|\btools?\b/.test(l)) {
      var scoped = !!any(f), base = scoped ? match(f) : pool();
      // too few to count: answer for every job, and say so
      var few = scoped && base.length < 5;
      if (few) { base = pool(); scoped = false; }
      var top = topBy(base, function (j) { return j.tags; }, 8);
      return { t: (few ? "Too few " + what(f) + " to count, so across the " + fmt(base.length) + " jobs posted in the last 60 days: " : "Most asked-for skills" + (scoped ? " for " + what(f) : " across the " + fmt(base.length) + " jobs posted in the last 60 days") + ": ") + top.map(function (x) { return x[0] + " (" + Math.round(100 * x[1] / base.length) + "%)"; }).join(", ") + ".", a: scoped ? [show(f, base)] : [] };
    }
    if (ready && /salary|\bpay\b|how much|\bearn|\bctc\b|package|\blpa\b/.test(l)) {
      var list = (any(f) ? match(f) : pool()).filter(function (j) { return j.payMax > 0; });
      if (list.length < 5) return { t: "Too few of these jobs show pay to say. Use the Salary filter to see only jobs that show it.", a: [{ t: "Jobs that show pay →", hash: "#pay=1", main: true }] };
      var mx = median(list.map(function (j) { return j.payMax; })), mn = median(list.map(function (j) { return j.payMin || j.payMax; }));
      return { t: fmt(list.length) + " " + (any(f) ? what(f) : "jobs") + " show pay. The middle one runs about " + money(mn) + "–" + money(mx) + " a year (converted to US dollars, roughly). Each job shows its pay as written.", a: [{ t: "Show them, highest pay first →", hash: hash(f) + (hash(f).length > 1 ? "&" : "") + "pay=1&sort=pay", main: true }] };
    }
    if (ready && /old|stale|expired|60/.test(l) && /job|listing|posting|day/.test(l)) return { t: "Jobs open for more than 60 days are hidden unless you ask for them: the line above the results says how many, with a link to show them. Saved jobs always show." };
    if (ready && /compan|who.?s hiring|who is hiring|hiring (the )?most|employer|startups?/.test(l)) {
      var c = any(f) ? match(f) : pool();
      var tc = topBy(c, function (j) { return [j.company]; }, 6);
      if (!tc.length) return { t: "No company has those jobs open right now." };
      return { t: "Hiring the most " + (any(f) ? what(f) + " " : "") + "right now: " + tc.map(function (x) { return x[0] + " (" + x[1] + ")"; }).join(", ") + ".", a: [show(f, c)].concat(/startup|small/.test(l) ? [{ t: "Small teams →", hash: "#small=1" + (f.fresher ? "&fresher=1" : "") }] : []) };
    }
    if (ready && /which countr|what countr|top countr|countries|where .*(most|more) jobs/.test(l)) {
      var D = FR.data(), base2 = any(f) ? match(f) : pool();
      var tcn = topBy(base2, function (j) { return j.countries.map(function (i) { return D.countries[i]; }); }, 6);
      return { t: "Most " + (any(f) ? what(f) : "jobs") + " by country right now: " + tcn.map(function (x) { return x[0] + " (" + fmt(x[1]) + ")"; }).join(", ") + ". Pick a country in the location box to see its jobs plus remote ones open to it." };
    }
    if (ready && /how many|number of|\bcount\b|total/.test(l) && !any(f)) {
      var s = FR.data().stats;
      return { t: fmt(s.jobs) + " open jobs at " + fmt(s.companies) + " companies right now. " + fmt(s.new_24h) + " were posted since yesterday, " + fmt(s.fresher) + " are open to freshers and " + fmt(s.remote) + " are remote." };
    }

    if (ready && any(f) && !about) return search(f);

    // about the site
    if (/how (does|do) (this|it|fledgeboard)|how it works|what is (this|fledgeboard)|where.*(jobs|data) come|source|real|legit|fake|scam/.test(l)) return { t: "Fledgeboard reads each company's own job board every day, through the hiring software the company uses (Greenhouse, Lever, Ashby and others). Every job opens the company's own application page: no reposts and no recruiters. It is free, open source and needs no account." };
    if (/how (do i|to) (use|search|find)|filter|search/.test(l) && !any(f)) return { t: "Type what you want in plain words, like \"remote python intern india\": words such as remote, intern, fresher, visa and a country are read as filters. The buttons under the search box are one-tap filters, and the row above the jobs narrows by date, level, role, experience, job type and salary." };
    if (/updated?\b|daily|how often|new jobs|alert|notif|rss|email me/.test(l)) return { t: "Jobs are updated every day. To get new ones automatically, use the RSS feeds under \"How it works\" (an RSS reader, or a free service like Blogtrottr to get them by email). Jobs posted since your last visit get a NEW badge, and ones you already opened say OPENED." };
    if (/save|star|bookmark|later/.test(l)) return { t: "Click ★ on a job to save it on this browser. Tick \"★ Saved\" in the filters to see only saved jobs." };
    if (/share|copy link|link/.test(l)) return { t: "\"Copy link\" copies a link that opens exactly this search, with every filter. Send it to a friend or bookmark it." };
    if (/free|cost|price|paid|money|tip|donat|support|upi|paypal/.test(l)) return { t: "Fledgeboard is free and open source: no ads, no paid plan, no selling your data. If it helped you, an optional tip keeps it running (UPI or PayPal, at the bottom of the page)." };
    if (/privacy|my data|cookie|tracking|is it safe|safe to/.test(l)) return { t: "Searching sets no cookies and needs no account; visits are counted anonymously. In the resume tools your resume stays in your browser unless you choose to sign in and save it to your account, and you can delete it any time." };
    if (/contact|remove|report|bug|wrong|mistake|feedback/.test(l)) return { t: "Details like salary and visa are read automatically and can be wrong, so check the company's page before you apply. To report something or get a company removed, contact Arjun from his site.", a: [{ t: "Contact Arjun", href: "https://arjunsinghdev.github.io" }] };
    if (/what does fresher|fresher.?friendly mean|mean.*fresher/.test(l)) return { t: "Fresher-friendly means the posting is an internship or new-grad role, or asks for 0–1 years of experience." };
    if (/what does .*visa|visa mean|sponsorship mean/.test(l)) return { t: "\"Sponsors visas\" means the posting says the company sponsors work visas. \"No sponsorship\" means it says it can't. Most postings say nothing, so always confirm with the company." };

    if (ready && any(f)) return search(f);
    if (!ready) return { t: "Still loading today's jobs. Ask again in a few seconds." };
    return { t: "I'm not sure about that one. I can help with how Fledgeboard works, how to apply, and the job market: try a role, a skill or a country, like \"remote Python jobs\" or \"fresher jobs in India\"." };
  }
  function search(f) {
    var m = match(f);
    if (!m.length) return { t: "No " + what(f) + " right now. Try fewer words, or check back tomorrow: new jobs come in every day." };
    var cos = topBy(m, function (j) { return [j.company]; }, 3).map(function (x) { return x[0]; });
    return { t: fmt(m.length) + " " + what(f) + " right now" + (cos.length ? ", most at " + cos.join(", ") : "") + ".", a: [show(f, m)] };
  }

  // the greeting bubble says hello once, a little after the page settles
  if (!seen()) setTimeout(function () { btn.classList.add("is-hello"); }, 2500);
})();
