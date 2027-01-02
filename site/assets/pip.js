// How Pip reads a question and answers it from the jobs. No page code in here:
// bot.js draws the chat, and tests/pip.test.js asks it questions.
//
// A question becomes a filter object, f:
//   words/role, tag, co, place, cn   one role, skill, company, city, country
//   ro, tg, cos, wh                  several of them: any one will do ("Pune or
//                                    Mumbai"), or every skill when f.all is set
//   lv, exp, type, pay, posted       level, years, job type, pay floor, age
//   ty                               several job types
//   mode                             "remote or on-site": every job, but said back
//   remote, onsite, intern, fresher, visa, yc, small
//   no                               a list of smaller filters to leave out
window.PipBrain = function (FR) {
  "use strict";
  var ctx = null; // what the conversation is about: { f, intent, at }

  function fmt(n) { return n.toLocaleString("en-US"); }
  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  function cap(s) { return caps(s).replace(/(^|[\s-])[a-z]/g, function (c) { return c.toUpperCase(); }); }
  function caps(s) { return s.replace(/\b(ai|hr|ux|ui|qa|sre|bi|pr)\b/g, function (c) { return c.toUpperCase(); }).replace(/\bios\b/g, "iOS"); }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function spaces(s) { return s.replace(/[^]/g, " "); }

  // ---------- reading a question ----------
  var ROLES = ["data analyst", "business analyst", "data scientist", "data engineer", "analytics engineer", "machine learning", "frontend", "front end", "backend", "back end", "full stack", "fullstack", "software engineer", "developer", "devops", "site reliability", "sre", "cloud", "security", "qa", "android", "ios", "mobile", "designer", "product manager", "product designer", "ai", "hr", "marketing", "sales", "account executive", "customer success", "customer support", "recruiter", "accountant", "accounting", "finance", "analyst", "engineer"];
  var ALIAS = { "usa": "United States", "uk": "United Kingdom", "great britain": "United Kingdom", "britain": "United Kingdom", "uae": "United Arab Emirates" };
  // cities search the location text, under every name a posting may use;
  // the first name is the one the page's search box is given
  var CITY = { "bengaluru": ["bengaluru", "bangalore"], "gurugram": ["gurugram", "gurgaon"], "mumbai": ["mumbai", "bombay"], "delhi": ["delhi"], "hyderabad": ["hyderabad"], "pune": ["pune"], "chennai": ["chennai"], "noida": ["noida"], "kolkata": ["kolkata", "calcutta"], "ahmedabad": ["ahmedabad"], "kochi": ["kochi", "cochin"], "jaipur": ["jaipur"], "london": ["london"], "dubai": ["dubai"], "toronto": ["toronto"], "berlin": ["berlin"], "new york": ["new york"], "san francisco": ["san francisco"] };
  var CITY_NAME = {}; Object.keys(CITY).forEach(function (c) { CITY[c].forEach(function (n) { CITY_NAME[n] = c; }); });
  CITY_NAME.bangalore = "bengaluru"; CITY_NAME.gurgaon = "gurugram"; CITY_NAME.nyc = "new york"; CITY_NAME.sf = "san francisco";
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
      if (EVERYDAY.test(n) || TITLE.test(n) || PLAIN.test(n) || /^(summer|winter|spring|autumn|customer|service|services|quality|remotely|nursing|content|media|creative|general|local|urgent|night|shift|weekend)$/.test(n) || ROLES.indexOf(n) >= 0) { if (at) best = n; return; }
      if (asked || n.length >= 6) best = n;
    });
    return best ? all[best] : "";
  }

  var STOP = /^(jobs?|roles?|openings?|positions?|vacanc(y|ies)|work|show|me|find|any|are|there|the|a|an|for|i|im|am|want|need|looking|look|search|list|all|some|please|hiring|with|in|at|of|to|and|or|is|do|does|you|have|has|can|get|give|tell|about|on|my|as|that|this|it|be|what|which|who|how|many|much|related|field|sector|industry|interested|like|would|now|right|currently|available)$/;
  // words that carry no filter of their own, so leaving them out needs no mention
  var PLAIN = /^(compan(y|ies)|employers?|start-?ups?|teams?|hire|hires|hired|recruiting|engineers?|developers?|dev|analysts?|experience|experienced|exp|years?|yrs?|skills?|tools?|salar(y|ies)|pay|pays|paying|paid|compensation|package|earn|earning|ctc|lpa|cit(y|ies)|countr(y|ies)|place|places|located|location|based|only|just|also|but|not|no|than|then|more|less|most|best|good|great|top|better|higher|highest|high|well|between|compare|comparison|versus|vs|difference|same|those|these|them|they|their|from|by|any|one|each|so|if|when|where|why|who|whos|who's|what's|whats|i'm|i've|ive|don't|dont|we|us|our|me|we're|hi|hello|hey|pls|plz|thanks|today|todays|today's|new|newest|latest|recent|recently|posted|open|opening|week|this|last|past|month|year|annum|per|time|level|people|someone|person|candidates?|number|count|total|demand|demanded|popular|trend|trending|require|required|requires|requirements?|ask|asks|asked|asking|learn|learning|study|should|could|will|use|used|using|see|display|sort|fit|suits?|suitable|apply|applying|typical|average|really|very|too|other|another|else|sure|matter|idea|long|least|minimum|min|over|above|under|below|remotely|anywhere|world|worldwide|global|mujhe|chahiye|chaiye|naukri|job|ka|ke|ki|ko|hai|hain|mein|main|koi|wala|wale|aur|ya|se|liye|batao|dikhao|kaam|kya|there's|it's|got|going|start|starting|career|careers|background|graduates?|degree|fields?|type|types|kind|kinds|sponsors?|sponsored|sponsoring|sponsorship|visas?|offer|offers|offering|provide|provides|let's|out|up|off|both|either|neither|nor|without|except|excluding|exclude|outside|via|within|role's|backed|know|knows|knowing|help|find|seeking|interested|needed|necessary|can't|won't|doesn't|isn't)$/;
  // a word like these narrows a title, so it joins the search instead of being dropped
  var TITLE = /^(lead|manager|director|engineering|head|architect|consultant|specialist|coordinator|associate|assistant|administrator|nurse|teacher|writer|editor|technician|operator|driver|scientist|researcher|lawyer|counsel|tester|trainer|tutor|planner|strategist)s?$/;

  var JOIN = /\b(or|and|vs|versus|than|nor)\b|[,\/&]/, WORDJOIN = /\b(or|and|vs|versus|than|nor)\b|[\/&]/;
  var LINK = /^(?:\s|,|\/|&|\b(?:or|and|vs|versus|than|nor|either|in|for|at|from|with|the|a|an|jobs?|roles?|positions?)\b)*$/;
  // the hits that belong together ("Pune, Delhi or Mumbai"), starting from the
  // one that matters most; anything else in the question stays on its own
  function chain(l, hits, lead) {
    hits.sort(function (a, b) { return a.at - b.at; });
    var g = [], found = false;
    for (var i = 0; i < hits.length; i++) {
      var p = g[g.length - 1], gap = p ? l.slice(p.at + p.n, hits[i].at) : "";
      if (p && !(LINK.test(gap) && (p.kind === hits[i].kind ? JOIN : WORDJOIN).test(gap))) { if (found) break; g = []; }
      g.push(hits[i]);
      if (hits[i] === lead) found = true;
    }
    return g;
  }
  // every place a pattern matches; what it matched is blanked so a shorter name can't match inside it
  function hits(st, re, v, kind) {
    var out = [], m, r = new RegExp(re, "g");
    while ((m = r.exec(st.l))) {
      var pre = m[1] || "", n = m[0].length - pre.length, at = m.index + pre.length;
      if (!n) { r.lastIndex++; continue; }
      out.push({ at: at, n: n, v: v, kind: kind });
      st.l = st.l.slice(0, at) + spaces(st.l.substr(at, n)) + st.l.slice(at + n);
      r.lastIndex = at + n;
    }
    return out;
  }

  // ---------- pay ----------
  var RATE = { "$": 1, "\u20b9": 0.012, "\u00a3": 1.27, "\u20ac": 1.08 }; // the crawler's own rates (toUSD in extract.go)
  var SIGN = { rs: "\u20b9", "rs.": "\u20b9", inr: "\u20b9", usd: "$", gbp: "\u00a3", eur: "\u20ac" };
  var AMOUNT = /(\b(?:under|below|less than|up ?to|max(?:imum)?|at most)\s+)?(\b(?:over|above|more than|at least|min(?:imum)?|paying|pays?|salary|earn(?:s|ing)?)\s+(?:(?:of|is|over|above|more than|at least|min(?:imum)?)\s+)*)?([$\u20b9\u00a3\u20ac]|\b(?:rs\.?|inr|usd|gbp|eur)(?=[\s\d]))?\s*(\d[\d,]*(?:\.\d+)?)\s*(?:(k|lpa|lakhs?|lacs?|l|crores?|cr)?\s*(?:-|\u2013|to)\s*[$\u20b9\u00a3\u20ac]?\s*\d[\d,]*(?:\.\d+)?\s*)?(k|lpa|lakhs?|lacs?|l|crores?|cr)?(?![a-z0-9])\s*(\+)?(?:\s*(?:\/|per |an? )\s*(month|hour|hr|year|yr|annum)\b)?/g;
  function readPay(f, st, notes) {
    AMOUNT.lastIndex = 0;
    var m;
    while ((m = AMOUNT.exec(st.l))) {
      var sign = m[3] ? SIGN[m[3]] || m[3] : "", n = parseFloat(m[4].replace(/,/g, "")), unit = (m[6] || m[5] || "").charAt(0), per = (m[8] || "").charAt(0);
      var indian = /^\d{1,2}(,\d{2})+,\d{3}$/.test(m[4]); // 12,00,000
      if (!(unit || sign || indian || (per && n >= 1000) || (m[2] && n >= 10000)) || (n === 401 && unit === "k")) continue;
      if (/^\s*(years?|yrs?|days?|people|employees)/.test(st.l.slice(m.index + m[0].length))) continue;
      var lakh = unit === "l" || unit === "c";
      // nobody quotes dollars by the month: "50k a month" is rupees
      if (!sign) sign = lakh || indian || per === "m" || (!unit && n >= 400000) ? "\u20b9" : "$";
      var own = n * (unit === "k" ? 1e3 : unit === "l" ? 1e5 : unit === "c" ? 1e7 : 1), v = own * (per === "m" ? 12 : per === "h" ? 2080 : 1) * RATE[sign];
      if (v < 1000) continue;
      st.l = st.l.slice(0, m.index) + spaces(m[0]) + st.l.slice(m.index + m[0].length);
      if (m[1]) { notes.push("I can set a minimum pay but not a maximum, so I left that out."); return; }
      f.pay = Math.floor(v);
      f.payl = sign === "\u20b9" && !per && own >= 1e5 ? "\u20b9" + Math.round(own / 1e3) / 100 + " LPA" : (sign === "$" && !per ? money(own) : sign + (own >= 1000 && own % 1000 === 0 ? own / 1000 + "k" : fmt(own))) + (per === "m" ? " a month" : per === "h" ? " an hour" : "");
      return;
    }
  }

  // ---------- "not", "no", "except" ----------
  var NO = /\b(?:but not|not|no|without|except(?: for)?|excluding|exclude|other than|apart from|outside(?: of)?|non|isn't|aren't|don't want|dont want|avoid)\b[\s-]+(?:(?:in|at|for|from|any|the|a|an|of|to|be|want|interested|looking)\s+)*/;
  var ENDS = /^(but|that|with|which|who|paying|pays?|above|over|in|at|for|from|only|please|also|open|near|posted)$/;
  var ADJ = /\b(senior|sr|junior|jr|staff|principal|mid[- ]level|interns?|internships?|freshers?|entry[- ]level|remote|remotely|on-?site|hybrid|start-?ups?|yc|contract|part[- ]time|full[- ]time|visas?|sponsor\w*|h-?1b)\b/g;
  function kinds(f) {
    var k = {};
    Object.keys(f).forEach(function (x) { if (x !== "words" || f.words.length) k[/^(words|role|ro)$/.test(x) ? "role" : /^(tag|tg|all)$/.test(x) ? "tag" : /^(place|cn|wh)$/.test(x) ? "where" : /^(co|cos)$/.test(x) ? "co" : /^(lv|intern|fresher|type|ty|exp)$/.test(x) ? "level" : /^(remote|onsite|mode)$/.test(x) ? "mode" : x] = 1; });
    return k;
  }
  // takes the negated parts out of the question and returns them as filters
  function negated(st) {
    var no = [], m, from = 0;
    while ((m = NO.exec(st.l.slice(from)))) {
      var at = from + m.index, start = at + m[0].length, tail = st.l.slice(start);
      if (/^(only|just) /.test(tail)) { st.l = st.l.slice(0, at) + spaces(m[0]) + tail.replace(/^\w+( (remote|on-?site|hybrid|internships?|freshers?)\b)?/, spaces); from = start; continue; } // "not only remote" is no filter
      var len = tail.search(/[,.;?!](\s|$)/); if (len < 0) len = tail.length;
      var ws = tail.slice(0, len).match(/\S+\s*/g) || [], seg = "", prev = "";
      for (var i = 0; i < ws.length; i++) {
        var w = ws[i].trim();
        if (ENDS.test(w) && !/^(or|and|nor)$/.test(prev)) break;
        seg += ws[i]; prev = w;
      }
      var parts = seg.split(/\b(or|and|nor)\b|[\/&]/), first = null, back = [];
      for (i = 0; i < parts.length; i += 2) {
        var g = positive({ l: " " + parts[i].trim() + " ", neg: true }, []), k = kinds(g);
        if (!Object.keys(k).length) { st.lost = (st.lost || "") + " " + parts[i]; continue; } // must not come back as a wish
        // "no internships and remote": the second half is a wish, not an exception
        if (first && parts[i - 1] === "and" && !Object.keys(k).some(function (x) { return first[x]; })) { back.push(parts[i]); continue; }
        first = first || k;
        // "not senior python jobs" still wants Python
        if ((k.role || k.tag) && Object.keys(k).some(function (x) { return !/^(role|tag|where|co)$/.test(x); })) { back.push(parts[i].replace(ADJ, " ")); g = positive({ l: " " + (parts[i].match(ADJ) || []).join(" ") + " ", neg: true }, []); }
        split(g).forEach(function (x) { no.push(x); });
      }
      // what wasn't an exception goes back in, at the end so it joins nothing
      st.l = st.l.slice(0, at) + spaces(m[0] + seg) + st.l.slice(start + seg.length) + (back.length ? " ; " + back.join(" ") + " " : "");
      from = start;
    }
    return no;
  }
  // each excluded thing on its own: "no sales or marketing" rules out both
  function split(f) {
    var out = [];
    alts(f).forEach(function (a) {
      var g = a[1];
      if (g.words.length) out.push({ words: g.words, role: g.role });
      ["tag", "co", "place", "cn", "remote", "onsite", "intern", "fresher", "visa", "yc", "small", "type"].forEach(function (k) { if (g[k]) { var o = { words: [] }; o[k] = g[k]; out.push(o); } });
      // whoever rules out senior roles doesn't want the ones above either
      if (g.lv) out.push({ words: [], lv: g.lv.indexOf(4) >= 0 ? [4, 5] : g.lv });
    });
    return out;
  }

  // ---------- the whole question ----------
  // returns the filters, and in notes what Pip has to own up to
  function parse(l, notes) {
    if (!FR.data()) return { words: [] };
    var st = { l: l }, no = negated(st);
    st.l0 = st.l; // the question without its exceptions
    var f = positive(st, notes);
    no.forEach(function (x) {
      if (x.remote) { if (!f.remote) f.onsite = 1; return; }
      if (x.onsite) { f.remote = 1; return; }
      if (x.intern && (f.type || f.ty)) return; // "full time, no internships" says it once
      (f.no = f.no || []).push(x);
    });
    // "mechanical engineer", "customer service jobs": words Pip has no filter for
    // are searched as text when they lead up to the noun, or when the question
    // names no other kind of job, if any job has them
    var NOUN = new RegExp("^(?:engineer|developer|analyst|designer|jobs?|roles?|openings?|internship|" + TITLE.source.slice(2, TITLE.source.indexOf(")")) + ")s?$");
    var left = [], lost = (st.lost || "").trim().split(/\s+/), toks = [], titles = [], tm, tr = /[a-z0-9+#.'-]+/g;
    while ((tm = tr.exec(st.l0))) {
      var w = tm[0].replace(/^[.'-]+|[.'-]+$/g, "").replace(/'s$/, ""), used = st.l.substr(tm.index, tm[0].length) !== tm[0];
      var idle = used || (w.length < 3 && !/^(ui|ux|bi|pr|ar|vr)$/.test(w)) || /^\d+$/.test(w) || STOP.test(w) || PLAIN.test(w);
      if (!idle && TITLE.test(w) && !f.ro) { titles.push(w.replace(/s$/, "")); idle = true; }
      toks.push({ w: w, idle: idle, at: tm.index, end: tm.index + tm[0].length });
    }
    for (var i = toks.length - 2; i >= 0; i--) {
      var a = toks[i], b = toks[i + 1];
      a.led = !a.idle && /^\s+$/.test(st.l0.slice(a.end, b.at)) && (b.led || NOUN.test(b.w));
    }
    var free = toks.filter(function (t) { return !t.idle; }), kind = f.words.length || titles.length || f.tag || f.tg || f.co || f.cos || f.ro;
    var textual = f.ro ? [] : free.filter(function (t) { return t.led; });
    if (!textual.length && !kind && free.length < 4) textual = free;
    var tw = textual.map(function (t) { return t.w; });
    if (tw.length && !FR.jobs().some(text(tw))) textual = tw = [];
    if (tw.length || titles.length) { f.words = uniq(tw.concat(f.words, titles)); f.role = f.words.join(" "); }
    free.forEach(function (t) { if (textual.indexOf(t) < 0 && left.indexOf(t.w) < 0) left.push(t.w); });
    (st.missed || []).forEach(function (w) { left.push(w); });
    lost.forEach(function (w) { if (w.length > 2 && !STOP.test(w) && !PLAIN.test(w) && left.indexOf(w) < 0) left.push(w); });
    if (left.length) f.left = left;
    return f;
  }
  var AWAY = /\b(remote|remotely|work from home|wfh)\b/;
  function positive(st, notes) {
    var D = FR.data(), f = { words: [] }, l = st.l, whole = st.l, m;
    function see(re) { // the word counts as understood, but stays for the patterns after it
      if (!re.test(l)) return false;
      st.l = st.l.replace(new RegExp(re.source, "g"), spaces);
      return true;
    }
    if (see(AWAY)) f.remote = 1;
    var hybrid = see(/\bhybrid\b/);
    if (see(/\b(on-?site|on site|in[- ]office|in[- ]person|work from office|wfo)\b/) || hybrid) {
      if (f.remote) { delete f.remote; f.mode = hybrid ? "remote, hybrid or on-site" : "remote or on-site"; } // that is every job
      else { f.onsite = 1; if (hybrid) notes.push("Postings rarely say which are hybrid, so this is on-site and hybrid together."); }
    }
    if (see(/\bintern(ship)?s?\b/)) f.intern = 1;
    if (see(/\b(freshers?|fresh graduates?|entry[- ]?level|entry|new ?grads?|graduates?|junior|jr|beginners?|no experience|0 ?(-|to) ?1 ?y\w*)\b/)) { f.fresher = 1; if (f.intern && /\bor\b|\band\b/.test(l)) delete f.intern; } // that tag covers internships
    if (f.intern) delete f.fresher;
    if (see(/\b(visas?|sponsor\w*|h-?1b)\b/)) f.visa = 1;
    if (D.company_yc && see(/\b(yc|y ?combinator)\b/)) f.yc = 1;
    // "YC startups" means every YC company; "small" only when asked for
    if (/\bsmall\b.{0,12}(team|compan|start)|early[- ]stage/.test(l) || (!f.yc && /start-?ups?/.test(l))) { f.small = 1; see(/\b(small|early[- ]stage)\b/); }
    if (see(/\b(today|since yesterday|yesterday|new jobs|newest|latest|just posted)\b/)) f.posted = 1;
    else if (see(/\b(this week|last week|past week|(last |past )?(7|seven) days)\b/)) f.posted = 7;
    var ty = [];
    if (see(/\bfull[- ]?time\b/)) ty.push("full");
    if (see(/\bpart[- ]?time\b/)) ty.push("part");
    if (see(/\b(contract|freelance|temporary) ?(jobs?|roles?|work|positions?)?\b/)) ty.push("contract");
    if (ty.length && f.intern) { ty.push("intern"); delete f.intern; }
    if (ty.length > 1) f.ty = ty; else if (ty.length) f.type = ty[0]; // a job has one type, so two of them means either
    var lv = [];
    if (see(/\b(mid[- ]?(level|senior)|intermediate)\b/)) lv.push(3);
    if (see(/\b(senior|sr)\b/)) lv.push(4);
    if (see(/\b(principal|staff(?= (software|engineer|level|data|product|backend|frontend|designer|scientist|machine)))\b/)) lv.push(5);
    if (lv.length && f.fresher) { lv.push("f"); delete f.fresher; } // "junior or senior"
    if (lv.length) f.lv = lv;
    if (!f.fresher && (m = st.l.match(/\b(?:(over|more than|at least)\s+)?(\d{1,2})\s*(\+)?\s*(?:(?:-|\u2013|to)\s*(\d{1,2})\s*)?(\+)?\s*(?:years?|yrs?|yoe)\b(?! ago)/))) {
      var y = +(m[4] || m[2]);
      // the page's own steps; someone with 4 years is shown jobs asking for 3, not 5
      f.exp = y > 5 || (y === 5 && (m[1] || m[3] || m[5])) ? 6 : y === 5 ? 5 : y >= 3 ? 3 : y === 2 ? 2 : 1;
      st.l = st.l.replace(m[0], spaces(m[0]));
    }
    readPay(f, st, notes);

    // "jobs like senior data analyst": the title's own words, without the level
    l = st.l;
    var like = l.match(/\b(?:jobs?|roles?|openings?|positions?|something|more|anything) (?:like|similar to) (?:a |an |the )?(.+?)(?= in | at | for | that | which | paying | with | over | above | near |[?!.,]|\s*$)/);
    if (like) {
      var lw = like[1].replace(/[^a-z0-9+#. -]/g, " ").split(/\s+/).filter(function (x) { return x.length > 1 && !/^(senior|sr|junior|jr|lead|staff|principal|associate|ii|iii|iv|i|mine|this|that|these|those|one|it|remote|hybrid|onsite|intern|internships?|fresher|freshers|entry|level|visa|sponsor|startups?)$/.test(x) && !STOP.test(x) && !CITY_NAME.hasOwnProperty(x) && !(D.countries || []).some(function (c) { return c.toLowerCase() === x; }); }).slice(0, 3);
      if (lw.length) { f.words = lw; f.role = lw.join(" "); st.l = st.l.replace(new RegExp("\\b(" + lw.map(esc).join("|") + ")\\b|" + "\\b(like|similar)\\b", "g"), spaces); }
    }

    // companies: a second one only where it is joined to the first ("Stripe or OpenAI")
    var cos = [], co;
    while (cos.length < 4 && (co = company(cos.length ? st.l : st.l === l ? whole : st.l))) {
      var ce = esc(co.toLowerCase()), cm = new RegExp("(^|[^a-z0-9])" + ce + "($|[^a-z0-9])").exec(st.l);
      if (!cm && cos.length) break;
      if (cos.length && !new RegExp("(\\b(or|and|vs|versus|than)|[,/&])\\s*(at )?" + ce + "|" + ce + "\\s*(\\b(or|and|vs|versus|than)\\b|[,/&])").test(st.l)) break;
      cos.push(co); st.l = st.l.split(co.toLowerCase()).join(spaces(co));
    }
    if (cos.length > 1) f.cos = cos; else if (cos.length) f.co = cos[0];

    // skills
    l = st.l;
    var tags = [];
    (D.tags || []).slice().sort(function (a, b) { return b.length - a.length; }).forEach(function (t) {
      var e = esc(t.toLowerCase());
      // short names like Go or R count only as "go jobs", "r developer", or beside another skill
      if (t.length < 3 && /^(go|r|c|ai)$/i.test(t)) {
        if (new RegExp("\\b" + e + " (jobs?|roles?|developers?|engineers?)").test(l)) tags = tags.concat(hits(st, "(^|[^a-z0-9+#])" + e + "(?![a-z0-9+#])", t, "tag"));
        else if (tags.length && new RegExp("(\\b(or|and|vs|versus)|[,/&])\\s*" + e + "(?![a-z0-9+#])|\\b" + e + "\\s*(\\b(or|and|vs|versus)\\b|[,/&])").test(l)) tags = tags.concat(hits(st, "(^|[^a-z0-9+#])" + e + "(?![a-z0-9+#])", t, "tag"));
        return;
      }
      if (t.toLowerCase() === f.role || new RegExp("\\bto " + e + "\\b").test(l)) return;
      tags = tags.concat(hits(st, "(^|[^a-z0-9+#])" + e + "(?![a-z0-9+#])", t, "tag"));
    });
    if (tags.length) {
      var tc = chain(whole, tags, tags[0]), tv = uniq(tc.map(function (x) { return x.v; }));
      // side by side with no "or" ("python django jobs") every one is wanted
      var tor = tc.length > 1 && (/\bcompar|\bdifference\b/.test(whole) || /\b(or|vs|versus|than|nor)\b|\//.test(whole.slice(tc[0].at, tc[tc.length - 1].at)));
      if (!tor) tv = uniq(tags.map(function (x) { return x.v; }));
      if (tv.length > 1) { f.tg = tv.slice(0, 5); if (!tor) f.all = 1; } else f.tag = tv[0];
    }

    // roles
    if (!f.role) {
      var roles = [];
      ROLES.forEach(function (r, i) { hits(st, "(^|[^a-z0-9])" + esc(r) + "s?(?![a-z0-9])", r, "role").forEach(function (h) { h.i = i; roles.push(h); }); });
      if (roles.length) {
        var PLAINROLE = /^(engineer|developer)$/, lead = roles.reduce(function (a, b) { var x = PLAINROLE.test(a.v), y = PLAINROLE.test(b.v); return x !== y ? (x ? b : a) : b.i < a.i ? b : a; }), rv = [];
        chain(whole, roles, lead).forEach(function (h) { if (rv.indexOf(h.v) < 0) rv.push(h.v); });
        // "AI product manager", "marketing analyst": roles side by side are one role.
        // A plain "engineer" after a field adds nothing: titles say it many ways.
        roles.sort(function (x, y) { return x.at - y.at; });
        rv = uniq(rv.map(function (r) {
          var i = roles.findIndex(function (x) { return x.v === r; }), a = i, b = i;
          function touch(x, y) { return /^\s*$/.test(whole.slice(x.at + x.n, y.at)); }
          while (a > 0 && touch(roles[a - 1], roles[a])) a--;
          while (b < roles.length - 1 && touch(roles[b], roles[b + 1])) b++;
          var run = uniq(roles.slice(a, b + 1).map(function (x) { return x.v; })), own = run.filter(function (v) { return v !== "engineer" && v !== "developer"; });
          return (own.length ? own : run).join(" ");
        }));
        if (rv.length > 1) f.ro = rv.slice(0, 4).map(function (r) { return { role: r, words: r.split(" ") }; });
        else { f.role = rv[0]; f.words = rv[0].split(" "); }
      }
    }

    // places: cities, countries, and any other place a job names after "in"
    var wh = [];
    Object.keys(CITY_NAME).forEach(function (c) { wh = wh.concat(hits(st, "(^|[^a-z0-9])" + esc(c) + "(?![a-z0-9])", { place: CITY_NAME[c] }, "city")); });
    (D.countries || []).slice().sort(function (a, b) { return b.length - a.length; }).forEach(function (c) {
      if (st.l.indexOf(" new " + low(c)) >= 0) wh = wh.concat(hits(st, "(^|[^a-z0-9])new " + esc(low(c)) + "(?![a-z0-9])", { place: "new " + low(c) }, "city")); // New Mexico, New Jersey
      wh = wh.concat(hits(st, "(^|[^a-z0-9])" + esc(c.toLowerCase()) + "(?![a-z0-9])", { cn: c }, "country"));
    });
    Object.keys(ALIAS).forEach(function (k) { if ((D.countries || []).indexOf(ALIAS[k]) >= 0) wh = wh.concat(hits(st, "(^|[^a-z0-9])" + k + "(?![a-z0-9])", { cn: ALIAS[k] }, "country")); });
    // "us" only where it means the country, not "help us"
    if ((D.countries || []).indexOf("United States") >= 0) wh = wh.concat(hits(st, st.neg ? "(^|\\s)us(?=\\s)" : "(\\b(?:in|the|for|or|and|vs) )us\\b|()\\bus(?=[- ](?:jobs?|based|remote|only|or|vs)\\b)", { cn: "United States" }, "country"));
    var inn = st.l.match(/\bin +([a-z ,.\/&'-]{3,60}?)(?= (?:jobs?|roles?|that|which|with|for|paying|at|right|now|today|only)\b|[?!;]|\s*$)/);
    if (inn) inn[1].split(/\b(?:or|and|in)\b|[,\/&.]/).forEach(function (p) {
      p = p.trim();
      if (p.length < 3 || /^(the |a |an |demand|general|total|it\b|this|that|tech|my |your |their |which|what|order|case|touch|mind)/.test(p) || STOP.test(p) || PLAIN.test(p) || !isPlace(p)) return;
      wh = wh.concat(hits(st, "(^|[^a-z0-9])" + esc(p) + "(?![a-z0-9])", { place: p }, "city"));
    });
    if (wh.length) {
      // "Pune or remote": working from home is one of the places
      if (f.remote) {
        var rm = AWAY.exec(whole), withR = wh.concat({ at: rm.index, n: rm[0].length, v: { remote: 1 }, kind: "remote" });
        var gr = chain(whole, withR, withR[withR.length - 1]);
        if (gr.length > 1 && /\bor\b/.test(whole.slice(gr[0].at, gr[gr.length - 1].at))) { wh = gr; delete f.remote; }
      }
      wh.sort(function (a, b) { return a.at - b.at; });
      // "Austin, Texas" and "Berlin, Germany" are one place each
      for (var wi = 0; wi < wh.length - 1; wi++) {
        var one = wh[wi], two = wh[wi + 1];
        if (one.kind === "city" && /^\s*,?\s*$/.test(whole.slice(one.at + one.n, two.at)) && (two.kind === "country" || (two.kind === "city" && within(one.v.place, two.v.place)))) {
          one.n = two.at + two.n - one.at; one.cn = one.cn || two.v.cn; wh.splice(wi + 1, 1); wi--;
        }
      }
      var gw = chain(whole, wh, wh[0]), names = {}, opts = gw.map(function (x) { return x.v; }).filter(function (v) { var k = JSON.stringify(v); return !names[k] && (names[k] = 1); });
      if (opts.length > 1) f.wh = opts.slice(0, 5);
      else { if (opts[0].place) f.place = opts[0].place; if (opts[0].cn || gw[0].cn) f.cn = opts[0].cn || gw[0].cn; if (opts[0].remote) f.remote = 1; }
      // "jobs in India ... in Pune": a country and a city hold together; anything more is owned up to
      wh.forEach(function (h) {
        if (gw.indexOf(h) >= 0) return;
        if (h.v.cn && !f.cn && !(f.wh && f.wh.some(function (v) { return v.cn; }))) f.cn = h.v.cn;
        else if (h.v.place && !f.place && !f.wh) f.place = h.v.place;
        else if (h.v.cn !== f.cn && h.v.place !== f.place) (st.missed = st.missed || []).push(low(h.v.cn || h.v.place));
      });
    }
    return f;
  }
  function uniq(a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }); }
  // whether b is where a is: a fair share of the jobs naming a name b too
  function within(a, b) {
    var n = 0, both = 0;
    FR.jobs().forEach(function (j) { if (j.hay.indexOf(a) < 0) return; var l = j.location.toLowerCase(); if (l.indexOf(a) < 0) return; n++; if (l.indexOf(b) >= 0) both++; });
    return both * 7 > n;
  }
  // somewhere at least one job's location names
  function isPlace(p) {
    var w = p.split(/\s+/);
    function named(t) { return w.every(function (x) { return t.indexOf(x) >= 0; }); }
    return FR.jobs().some(function (j) { return named(j.hay) && named(j.location.toLowerCase()); });
  }

  // ---------- spelling ----------
  var KEYWORDS = "remote internship internships fresher freshers startup startups salary company companies developer engineer experience interview resume senior junior hiring sponsorship skills compare without".split(" ");
  // one letter wrong, missing, extra or swapped; two in a long word
  function near(a, b) {
    var max = b.length >= 8 ? 2 : 1;
    if (a.charAt(0) !== b.charAt(0) || Math.abs(a.length - b.length) > max) return 9;
    var d = [];
    for (var i = 0; i <= a.length; i++) { d[i] = [i]; for (var j = 1; j <= b.length; j++) d[i][j] = i ? 0 : j; }
    for (i = 1; i <= a.length; i++) for (j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return d[a.length][b.length] <= max ? d[a.length][b.length] : 9;
  }
  var vocab = null, coWords = null;
  function spell(l, fixes) {
    var D = FR.data();
    if (!vocab) {
      var v = {}; vocab = []; coWords = {};
      KEYWORDS.concat(ROLES.join(" ").split(" "), Object.keys(CITY_NAME), (D.countries || []).map(low), (D.tags || []).map(low)).forEach(function (w) { if (w.length >= 5 && /^[a-z]+$/.test(w) && !v[w]) { v[w] = 1; vocab.push(w); } });
      (D.companies || []).forEach(function (n) { low(n).split(/[^a-z0-9]+/).forEach(function (w) { coWords[w] = 1; }); });
    }
    return l.replace(/[a-z]{5,}/g, function (w, at) {
      if (/[a-z0-9.+#'-]/.test(l.charAt(at + w.length)) || /[.'-]/.test(l.charAt(at - 1))) return w;
      if (STOP.test(w) || PLAIN.test(w) || TITLE.test(w) || vocab.indexOf(w) >= 0 || vocab.indexOf(w.replace(/s$/, "")) >= 0 || has(coWords, w)) return w;
      var best = "", bd = 9;
      vocab.forEach(function (x) { var d = near(w, x); if (d < bd) { bd = d; best = x; } });
      if (!best || common(w)) return w; // a word postings use is a word, not a slip
      fixes.push([w, best]);
      return best;
    });
  }
  function low(s) { return s.toLowerCase(); }
  function common(w) {
    var n = 0, re = new RegExp("(^|[^a-z0-9])" + w + "($|[^a-z0-9])");
    return FR.jobs().some(function (j) { return j.hay.indexOf(w) >= 0 && re.test(j.hay) && ++n > 8; });
  }

  // ---------- filters ----------
  function any(f) { return Object.keys(f).some(function (k) { return k === "words" ? f.words.length : k !== "role" && k !== "left" && k !== "payl" && k !== "all"; }); }
  // a follow-up adds to what came before; a new place, role, skill or company replaces the old one
  var SETS = [["words", "role", "ro"], ["tag", "tg", "all"], ["co", "cos"], ["place", "cn", "wh"], ["pay", "payl"], ["posted"], ["type", "intern", "ty"], ["lv", "fresher", "exp"], ["remote", "onsite", "mode"], ["visa"], ["yc"], ["small"]];
  function merge(a, b) {
    var f = { words: [] };
    SETS.forEach(function (set) {
      var mine = set.some(function (k) { return k === "words" ? b.words.length : b[k] != null; }), from = mine ? b : a;
      set.forEach(function (k) { if (from[k] != null) f[k] = from[k]; });
    });
    // "startups" after "jobs at Stripe" is a new subject, and so is a company after "startups"
    if (b.co || b.cos) { delete f.small; delete f.yc; } else if (b.small || b.yc) { delete f.co; delete f.cos; }
    // asking for something lifts an earlier "not", and a "not" drops what was asked for
    var no = (a.no || []).filter(function (x) { return !clash(x, b); });
    (b.no || []).forEach(function (x) {
      if (clash(x, f)) Object.keys(x).forEach(function (k) { if (k === "words") { if (x.words.length) { f.words = []; delete f.role; } } else delete f[k]; });
      if (!no.some(function (y) { return JSON.stringify(y) === JSON.stringify(x); })) no.push(x);
    });
    if (no.length) f.no = no;
    return f;
  }
  function clash(x, f) {
    return Object.keys(x).some(function (k) {
      if (k === "words") return x.words.length && f.words.join(" ") === x.words.join(" ");
      if (k === "lv") return f.lv && f.lv.some(function (v) { return x.lv.indexOf(v) >= 0; });
      return k !== "role" && f[k] != null && f[k] === x[k];
    });
  }
  // a question with a choice in it, as one question for each option: [name, filters]
  function alts(f) {
    function each(list, drop, put) {
      return list.map(function (v) { var g = {}; Object.keys(f).forEach(function (k) { if (k !== drop && k !== "all") g[k] = f[k]; }); return [put(g, v), g]; });
    }
    if (f.ro) return each(f.ro, "ro", function (g, v) { g.words = v.words; g.role = v.role; return cap(v.role); });
    if (f.tg && !f.all) return each(f.tg, "tg", function (g, v) { g.tag = v; return v; });
    if (f.wh) return each(f.wh, "wh", function (g, v) { Object.keys(v).forEach(function (k) { g[k] = v[k]; }); return where(v); });
    if (f.ty) return each(f.ty, "ty", function (g, v) { if (v === "intern") g.intern = 1; else g.type = v; return cap(TYPE[v]) + (v === "intern" ? "s" : ""); });
    if (f.cos) return each(f.cos, "cos", function (g, v) { g.co = v; return v; });
    return [["", f]];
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
  // short words count only as whole words of the title: "ai" is not in "retail",
  // and the "HR" in "Gurgaon, HR" is Haryana
  function text(words) {
    var t = words.map(function (w) { return w.length > 3 ? null : new RegExp("(^|[^a-z0-9])" + esc(w) + "($|[^a-z0-9])"); });
    return function (j) { return words.every(function (w, i) { return j.hay.indexOf(w) >= 0 && (!t[i] || t[i].test(j.title.toLowerCase())); }); };
  }
  // one test for a job, with everything that doesn't change per job worked out first
  function tester(f) {
    var D = FR.data(), regs = D.country_regions || [], today = Math.floor(Date.now() / 864e5);
    function country(name) { var i = (D.countries || []).indexOf(name); return function (j) { return i >= 0 && FR.inCountry(j, i, regs[i] || 0); }; }
    function city(name) {
      var alt = has(CITY, name) ? CITY[name] : null, w = name.split(/\s+/);
      function named(t) { return alt ? alt.some(function (a) { return t.indexOf(a) >= 0; }) : w.every(function (x) { return t.indexOf(x) >= 0; }); }
      return function (j) { return named(j.hay) && named(j.location.toLowerCase()); }; // most jobs stop at the first
    }
    function some(tests) { return function (j) { return tests.some(function (t) { return t(j); }); }; }
    var t = [];
    if (f.remote) t.push(function (j) { return !!(j.flags & 1); });
    if (f.onsite) t.push(function (j) { return !(j.flags & 1); });
    if (f.fresher) t.push(function (j) { return !!(j.flags & 8); });
    if (f.intern) t.push(function (j) { return j.type === "intern"; });
    if (f.type) t.push(function (j) { return j.type === f.type; });
    if (f.ty) t.push(function (j) { return f.ty.indexOf(j.type) >= 0; });
    if (f.visa) t.push(function (j) { return !!(j.flags & 2); });
    if (f.yc) t.push(function (j) { return j.yc; });
    if (f.small) t.push(function (j) { return j.small; });
    if (f.lv) t.push(function (j) { return f.lv.indexOf(j.level) >= 0 || (f.lv.indexOf("f") >= 0 && !!(j.flags & 8)); });
    if (f.exp) t.push(function (j) { return FR.expOk(j, f.exp); });
    if (f.posted) t.push(function (j) { return j.day >= today - f.posted; });
    if (f.pay) t.push(function (j) { return j.payMax >= f.pay; });
    if (f.co) t.push(function (j) { return j.company === f.co; });
    if (f.cos) t.push(function (j) { return f.cos.indexOf(j.company) >= 0; });
    if (f.tag) t.push(function (j) { return j.tags.indexOf(f.tag) >= 0; });
    if (f.tg) t.push(function (j) { var on = function (x) { return j.tags.indexOf(x) >= 0; }; return f.all ? f.tg.every(on) : f.tg.some(on); });
    if (f.words.length) t.push(text(f.words));
    if (f.ro) t.push(some(f.ro.map(function (r) { return text(r.words); })));
    if (f.cn) t.push(country(f.cn));
    if (f.place) t.push(city(f.place));
    if (f.wh) t.push(some(f.wh.map(function (w) { return w.cn ? country(w.cn) : w.place ? city(w.place) : function (j) { return !!(j.flags & 1); }; })));
    var no = (f.no || []).map(function (x) { return x.cn ? inside(x.cn) : tester(x); });
    return function (j) {
      for (var i = 0; i < t.length; i++) if (!t[i](j)) return false;
      for (i = 0; i < no.length; i++) if (no[i](j)) return false;
      return true;
    };
  }
  // "not in the US" drops the jobs that name the US. It keeps those open worldwide,
  // which a search for US jobs would also find.
  // Some postings name only a state, which the data leaves without a country or,
  // for Georgia, under the wrong one.
  var STATE = /\b(united states|usa|alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming)\b/i;
  function unitedStates(j) {
    var names = j.countries.map(function (i) { return FR.data().countries[i]; });
    // "Tucker, Georgia" is the state; "Tbilisi, Georgia" is the country
    if ((!names.length || (names.length === 1 && names[0] === "Georgia")) && /[a-z], *georgia\b/i.test(j.location)) return !/tbilisi|batumi|kutaisi|remote, *georgia/i.test(j.location);
    return !names.length && STATE.test(j.location + " " + j.title);
  }
  function inside(name) {
    var D = FR.data(), i = (D.countries || []).indexOf(name), bit = 1 << (D.regions || []).indexOf(name), own = (D.regions || []).indexOf(name) >= 0;
    return function (j) { return j.countries.indexOf(i) >= 0 || (name === "United States" && unitedStates(j)) || (own && !j.countries.length && !!(j.regions & bit) && !(j.regions & 128)); };
  }
  // one answer asks for the same search several times over, so its lists are kept until the next question
  var lists = {};
  function match(f) { var k = JSON.stringify(f); return lists[k] || (lists[k] = pool().filter(tester(f))); }

  // ---------- opening a search in the page's list ----------
  var STEPS = [60000, 100000, 150000, 200000, 250000]; // the page's salary filter
  // null when the page has no filter for it: a button must not open a different search
  function hash(f) {
    if (f.no || f.wh || f.ro || f.cos || f.ty || (f.tg && !f.all) || (f.lv && (f.lv.length > 1 || f.lv[0] === "f"))) return null;
    if (f.words.some(function (w) { return w.length < 3; })) return null; // the page would find "ai" in "retail"
    var p = new URLSearchParams(), q = (f.words || []).concat(f.place ? f.place.split(/\s+/) : []), tags = f.tg || (f.tag ? [f.tag] : []);
    // the page takes one skill; it finds the others as words
    // ("java" is also in "javascript", so that one goes in the skill filter)
    var loosely = function (t) { return t.length < 3 || (FR.data().tags || []).some(function (x) { return x !== t && low(x).indexOf(low(t)) >= 0; }); };
    if (tags.length > 1) { tags = tags.filter(loosely).concat(tags.filter(function (t) { return !loosely(t); })); if (tags.slice(1).some(loosely)) return null; }
    // the page would read the Mexico in "new mexico" as the country
    if (f.place && (FR.data().countries || []).some(function (c) { return (" " + f.place + " ").indexOf(" " + low(c) + " ") >= 0; })) return null;
    q = q.concat(tags.slice(1).map(low));
    if (q.length) p.set("q", q.join(" "));
    if (tags.length) p.set("tag", tags[0]);
    if (f.co) p.set("co", f.co);
    if (f.cn) p.set("region", "c:" + f.cn);
    if (f.posted) p.set("posted", String(f.posted));
    if (f.pay) { var step = STEPS.filter(function (v) { return v <= f.pay; }).pop() || 1; p.set("pay", String(step)); if (step !== f.pay) p.set("sort", "pay"); }
    if (f.remote || f.onsite) p.set("mode", f.remote ? "remote" : "onsite");
    if (f.intern || f.type) p.set("type", f.intern ? "intern" : f.type);
    if (f.lv) p.set("level", String(f.lv[0]));
    if (f.exp) p.set("exp", String(f.exp));
    if (f.fresher) p.set("fresher", "1");
    if (f.small) p.set("small", "1");
    if (f.visa) p.set("visa", "1");
    if (f.yc) p.set("yc", "1");
    return p.toString() ? "#" + p.toString() : null;
  }
  function hashPay(f) { var h = hash(f); if (!h) return null; var p = new URLSearchParams(h.slice(1)); if (!p.get("pay")) p.set("pay", "1"); p.set("sort", "pay"); return "#" + p.toString(); }
  // the page's place search also reads titles, and its salary filter has fixed
  // steps: when the page may show a slightly different number, the button doesn't name one
  function exact(f) { return !f.place && !f.tg && !f.words.some(function (w) { return w.length < 4; }) && (!f.pay || STEPS.indexOf(f.pay) >= 0); }
  function show(f, list) {
    return { t: "Show " + (exact(f) ? fmt(list.length) + (list.length === 1 ? " job" : " jobs") : "them") + (f.pay && STEPS.indexOf(f.pay) < 0 ? ", highest pay first" : "") + " \u2192", hash: hash(f), main: true };
  }
  // one button for the search, or one for each option when the page can't hold them together
  function buttons(f, list) {
    if (hash(f)) return [show(f, list)];
    var a = alts(f);
    if (a.length < 2) return [];
    return a.slice(0, 4).map(function (x) { var h = hash(x[1]), n = h ? match(x[1]).length : 0; return n ? { t: x[0] + (exact(x[1]) ? " (" + fmt(n) + ")" : "") + " \u2192", hash: h } : null; }).filter(Boolean);
  }

  // ---------- saying it back ----------
  var TYPE = { full: "full-time", part: "part-time", contract: "contract", intern: "internship" };
  var LEVEL = { 3: "mid-level", 4: "senior", 5: "staff or principal", f: "fresher" }, YEARS = { 1: "asking for up to 1 year's experience", 2: "asking for up to 2 years' experience", 3: "asking for up to 3 years' experience", 5: "asking for up to 5 years' experience", 6: "asking for 5+ years' experience" };
  function land(n) { return /^(United |Netherlands|Philippines|Czech Rep|Dominican Rep|Bahamas|Maldives)/.test(n) ? "the " + n : n; }
  function where(v) { return v.cn || (v.remote ? "Remote" : cap(v.place)); }
  function either(a) { return a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " or " + a[a.length - 1]; }
  // "remote data analyst jobs at startups and small teams in India that sponsor visas"
  function what(f, n) {
    var w = [];
    if (f.posted === 1) w.push("new"); else if (f.posted) w.push("this week's");
    if (f.remote) w.push("remote"); else if (f.onsite) w.push("on-site or hybrid");
    if (f.mode) w.push(f.mode);
    if (f.type) w.push(TYPE[f.type]); else if (f.ty) w.push(either(f.ty.map(function (v) { return TYPE[v]; })));
    if (f.lv) w.push(either(f.lv.map(function (v) { return LEVEL[v]; })));
    if (f.tg) w.push(f.all ? f.tg.join(" + ") : either(f.tg)); else if (f.tag) w.push(f.tag);
    if (f.ro) w.push(either(f.ro.map(function (r) { return caps(r.role); }))); else if (f.role) w.push(caps(f.role));
    w.push((f.intern ? "internship" : "job") + (n === 1 ? "" : "s"));
    if (f.co || f.cos) w.push("at " + either(f.cos || [f.co]));
    else if (f.yc && f.small) w.push("at small YC startups");
    else if (f.yc) w.push("at YC startups");
    else if (f.small) w.push("at startups and small teams");
    if (f.wh) { var spots = f.wh.filter(function (v) { return !v.remote; }); w.push("in " + either(spots.map(function (v) { return v.cn ? land(v.cn) : where(v); })) + (spots.length < f.wh.length ? " or remote" : "")); }
    if (f.place) w.push("in " + cap(f.place) + (f.cn ? ", " + f.cn : "")); else if (f.cn) w.push("in " + land(f.cn));
    if (f.fresher) w.push("open to freshers");
    if (f.visa) w.push("that sponsor visas");
    if (f.exp) w.push(YEARS[f.exp]);
    if (f.pay) w.push("paying " + (f.payl || money(f.pay)) + "+");
    return w.join(" ") + (f.no ? " (leaving out " + f.no.map(out).join(" and ") + ")" : "");
  }
  function out(x) {
    if (x.cn) return "jobs in " + land(x.cn);
    if (x.place) return "jobs in " + cap(x.place);
    if (x.lv) return x.lv.map(function (v) { return LEVEL[v]; }).join(", ").replace("senior, staff or", "senior, staff and") + " roles";
    return x.co ? x.co : x.tag ? x.tag + " jobs" : x.words.length ? caps(x.role) + " jobs" : x.intern ? "internships" : x.fresher ? "fresher roles" : x.visa ? "jobs that sponsor visas" : x.yc ? "YC startups" : x.small ? "startups and small teams" : TYPE[x.type] + " jobs";
  }

  // ---------- jobs shown in the chat ----------
  var CARDS = 4;
  // one from each company before a second from any, and no title twice. Newest
  // first; within a day the ones that show pay, then in no particular order, as
  // the data lists each day's companies from A.
  function picks(list, at) {
    var seen = {}, count = {}, rows = [];
    function mix(s) { for (var h = 7, i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 99991; return h; }
    list.forEach(function (j) {
      var k = j.ckey + "|" + low(j.title).trim();
      if (seen[k]) return;
      seen[k] = 1; count[j.ckey] = (count[j.ckey] || 0) + 1;
      rows.push({ j: j, r: count[j.ckey], m: mix(j.ckey) });
    });
    rows.sort(function (a, b) { return a.r - b.r || b.j.day - a.j.day || !a.j.pay - !b.j.pay || a.m - b.m; });
    return { more: rows.length > at + CARDS, cards: rows.slice(at, at + CARDS).map(function (x) {
      return { k: x.j.key, t: x.j.title, c: x.j.company, l: x.j.location, p: x.j.pay || "", d: x.j.day, u: x.j.url };
    }) };
  }

  // ---------- answers counted from the jobs ----------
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
    if (/what (else )?can (you|i) do|what (else )?(do you|does this site) (do|offer)|\bhelp( me)?$|features|services/.test(l)) return { t: "Ask me about jobs in plain words: a role, a skill, a company, a city, pay, visas, freshers or remote. You can say \"not in the US\", \"Pune or Mumbai\", \"senior\", \"2 years experience\" or \"above 10 LPA\", and compare two roles or places. I count today's jobs and can open them in the list. Fledgeboard also has, free and without an account: a resume check, job buckets that group the jobs you want, alerts for a search, daily email through a feed, and interview practice.", a: [{ t: "Check my resume", href: "resume/", main: true }, { t: "Email alerts", to: "how" }, { t: "Practise an interview", href: "https://fledgeboard-interview.web.app/" }] };
    if (/who are you|your name|what are you|are you (an? )?(ai|bot|human|real)/.test(l)) return { t: "I'm Pip, Fledgeboard's helper. Ask me about today's jobs and I'll count them, tell you who's hiring and what they ask for, and open them in the list. I only know about jobs and this site." };
    if (/\bapply|application|applying/.test(l)) return { t: "Click a job to open the company's own application page, and apply there. Before you do, \"Match my resume\" on a job shows which of its skills your resume doesn't mention yet.", a: TOOLS };
    if (/\bats\b|ats score/.test(l)) return { t: "There's no single ATS score: every company's hiring software works differently, and most don't score resumes at all. The resume check tests what all of them need (readable text, sections and dates) and shows which of a job's skills your resume mentions.", a: TOOLS };
    if (/resume|\bcv\b|tailor|cover letter|keyword/.test(l)) return { t: "The resume tools are free and work in your browser with no account. They check that software can read your resume, show the skills a job asks for that yours doesn't mention, and suggest rewording. Nothing is added without your OK.", a: TOOLS };
    if (/interview|\bprepar(e|ation)\b/.test(l)) return { t: "Fledgeboard Interview lets you practise out loud. It asks questions from your resume and the job, follows up on vague answers, and then shows what to fix: pace, filler words, structure and numbers. Free, no account. On a job here, \"Practise interview\" starts one for that job.", a: [{ t: "Practise an interview", href: "https://fledgeboard-interview.web.app/", main: true }] };
    if (/bucket|group (the |my )?jobs|resume versions?|many (jobs|roles) at once|different roles/.test(l)) return { t: "Job buckets, in the resume tools, group the jobs you want by what they ask for, and give each group its own version of your resume. Add a job by pasting its link or description. You can then practise an interview for a whole bucket.", a: [{ t: "Open the resume tools", href: "resume/", main: true }] };
    if (/sign ?up|log ?in|register|my account|an account(?! (exec|manag|direct))|why.*(sign|account)/.test(l)) return { t: "You never need an account: searching, applying and the resume tools all work without one. Signing in is only for keeping your resume on more than one device." };
    if (/(\bold\b|stale|expired|60\+?[- ]day)/.test(l) && /job|listing|posting|day/.test(l)) return { t: "Jobs open for more than 60 days are hidden unless you ask for them: the line above the results says how many, with a link to show them. Saved jobs always show, and my counts leave the old ones out too." };
    if (/how (does|do) (this|it|fledgeboard)|how it works|what is (this|fledgeboard)|where.*(jobs|data) come|\bsource|(is|are) (this|it|these|they|the jobs?|fledgeboard) real|real or fake|legit|\bfake|scam/.test(l)) return { t: "Fledgeboard reads each company's own job board twice a day, through the hiring software the company uses (Greenhouse, Lever, Ashby and others). Every job opens the company's own application page: no reposts and no recruiters. It is free and needs no account." };
    if (/how (do i|to) (use|search|find)|\bfilters?\b/.test(l)) return { t: "Type what you want in plain words, like \"remote python intern india\": remote, intern, fresher, visa and a country become filters. The buttons under the search box are one-tap filters, and the row above the jobs narrows by date, level, role, job type and salary. Or ask me, and press \"Show\" to see the jobs." };
    if (/updated?\b|daily|how often|alert|notif|\brss\b|\bfeeds?\b|email me/.test(l)) return { t: "Jobs are updated twice a day. For alerts, set up a search and press \"Get alerts\" above the results: it's saved on this browser, and each visit shows how many new jobs match. For email, pick a feed under \"How it works\" and a free service like Blogtrottr sends it daily. Jobs posted since your last visit get a NEW badge.", a: [{ t: "Email alerts", to: "how", main: true }] };
    if (/\bsave|\bstar\b|bookmark/.test(l)) return { t: "Click ★ on a job to save it on this browser. Tick \"★ Saved\" in the filters to see only saved jobs." };
    if (/\bshare|copy link/.test(l)) return { t: "\"Copy link\" copies a link that opens exactly this search, with every filter. Send it to a friend or bookmark it." };
    if (/\bfree\b|\bcost|price|paid plan|\btip\b|donat|support (you|this|the site)|\bupi\b|paypal/.test(l)) return { t: "Fledgeboard is free: no ads, no paid plan, no selling your data. If it helped you, an optional tip keeps it running (UPI or PayPal, at the bottom of the page)." };
    if (/privacy|my data|cookie|tracking|is it safe|safe to/.test(l)) return { t: "Searching sets no cookies and needs no account; visits are counted anonymously. In the resume tools your resume stays in your browser unless you choose to sign in and save it to your account, and you can delete it any time. This chat stays in this tab." };
    if (/contact|remove (a|my|our)|\breport|\bbug\b|wrong|mistake|feedback/.test(l)) return { t: "Details like salary and visa are read automatically and can be wrong, so check the company's page before you apply. To report something or get a company removed, contact Arjun from his site.", a: [{ t: "Contact Arjun", href: "https://arjunsinghdev.github.io" }] };
    if (/what does fresher|fresher.?friendly mean|mean.*fresher/.test(l)) return { t: "\"Open to freshers\" means the posting is an internship or new-grad role, or asks for 0–1 years of experience. Jobs that need a professional licence or a doctorate are left out." };
    if (/what does .*visa|visa mean|sponsorship mean/.test(l)) return { t: "\"Sponsors visas\" means the posting says the company sponsors work visas. \"No sponsorship\" means it says it can't. Most postings say nothing, so always confirm with the company." };
    if (/what (is|does) (a )?(yc|y ?combinator)|yc mean/.test(l)) return { t: "YC is Y Combinator, a well-known startup investor. \"YC startups\" are companies it has backed: usually small teams, where early hires get a lot of responsibility." };
    if (/small team.* mean|what.*small team/.test(l)) return { t: "\"Small teams\" are young startups and small companies: fewer applicants per role, and founders often read every application." };
    return null;
  }

  function payOf(list) {
    var paid = list.filter(function (j) { return j.payMax > 0; });
    return { n: paid.length, text: paid.length < 5 ? "" : money(median(paid.map(function (j) { return j.payMin || j.payMax; }))) + "\u2013" + money(median(paid.map(function (j) { return j.payMax; }))) };
  }
  function compare(f) {
    var acts = [], lines = alts(f).slice(0, 4).map(function (a) {
      var list = match(a[1]), p = payOf(list), h = hash(a[1]);
      if (h && list.length) acts.push({ t: a[0] + " \u2192", hash: h });
      var skills = topBy(list, function (j) { return j.tags; }, 3).map(function (x) { return x[0]; });
      return a[0] + ": " + fmt(list.length) + (list.length === 1 ? " job" : " jobs") + (p.text ? ", typical pay " + p.text + " a year (" + fmt(p.n) + " show it)" : ", too few show pay to say what's typical") + (skills.length && !f.tag && !f.tg ? ". Asks most for " + skills.join(", ") : "") + ".";
    });
    return { t: lines.join("\n") + "\nPay is converted to US dollars, roughly.", a: acts };
  }
  // nothing matched: the same search with one thing let go. A looser job name
  // first ("nurse" for "staff nurse"), then whichever leaves the fewest jobs
  function closest(f) {
    var tries = [], best = null;
    function without(keys, put) { var g = { words: f.words }; Object.keys(f).forEach(function (k) { if (keys.indexOf(k) < 0) g[k] = f[k]; }); if (put) put(g); tries.push(g); }
    if (f.all) without(["all"]);
    if (f.words.length > 1) without(["role"], function (g) { g.words = f.words.slice(1); g.role = g.words.join(" "); });
    for (var i = 0; i < tries.length; i++) { var near = match(tries[i]); if (near.length) return { f: tries[i], list: near }; }
    tries = [];
    SETS.slice(1).concat([["no"]]).forEach(function (set) { if (set.some(function (k) { return f[k] != null; })) without(set); });
    tries.forEach(function (g) { if (!any(g)) return; var l = match(g); if (l.length && (!best || l.length < best.list.length)) best = { f: g, list: l }; });
    return best;
  }
  function market(f, it) {
    var scoped = any(f), list = scoped ? match(f) : pool(), of = scoped ? what(f, list.length) : "jobs posted in the last 60 days";
    if (!list.length) {
      var c = closest(f);
      if (!c) return { t: "No " + of + " right now. Try dropping a word, or tap \"Start over\"." };
      return { t: "No " + of + " right now. The closest: " + fmt(c.list.length) + " " + what(c.f, c.list.length) + ".", a: buttons(c.f, c.list) };
    }
    var acts = scoped ? buttons(f, list) : [];
    if (alts(f).length > 1 && (it === "pay" || it === "compare")) return compare(f);

    if (it === "skills") {
      if (list.length < 5) return { t: "Only " + fmt(list.length) + " " + of + ", too few to say which skills they ask for most.", a: acts };
      // postings whose text hasn't been read yet say nothing about skills
      var read = list.filter(function (j) { return !(j.flags & 16); });
      if (read.length < 5) return { t: "The details of these " + fmt(list.length) + " " + of + " haven't been read yet. Ask again in a few days.", a: acts };
      var top = topBy(read, function (j) { return j.tags; }, 8);
      if (!top.length) return { t: "The " + fmt(list.length) + " " + of + " don't name specific tools in their descriptions.", a: acts };
      return { t: "Skills the " + fmt(list.length) + " " + of + " ask for most: " + top.map(function (x) { return x[0] + " (" + Math.round(100 * x[1] / read.length) + "%)"; }).join(", ") + "." + (read.length < list.length ? " Counted over the " + fmt(read.length) + " whose details have been read." : ""), a: acts.concat([{ t: "Check my resume for these", href: "resume/" }]) };
    }
    if (it === "pay") {
      var p = payOf(list), hp = hashPay(f);
      if (!p.text) return { t: (p.n ? "Only " + fmt(p.n) : "None") + " of the " + fmt(list.length) + " " + of + " show" + (p.n === 1 || (!p.n && list.length === 1) ? "s" : "") + " pay" + (p.n ? ", too few to say what's typical." : "."), a: acts };
      return { t: (p.n === list.length ? "All " : fmt(p.n) + " of the ") + fmt(list.length) + " " + of + " show pay. The middle one runs about " + p.text + " a year (converted to US dollars, roughly). Each job shows its pay as written.", a: hp ? [{ t: "Show them, highest pay first \u2192", hash: hp, main: true }] : acts };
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

  // nothing recognised: the leftover words as a plain search ("real estate jobs")
  function loose(l) {
    var w = l.replace(/[^a-z0-9+#. -]/g, " ").split(/\s+/).filter(function (x) { return x.length > 1 && !STOP.test(x); });
    if (!w.length || w.length > 3) return null;
    var f = { words: w, role: w.join(" ") };
    return match(f).length ? f : null;
  }

  // ---------- one question in, one answer out ----------
  // { t: text, a: buttons, j: job cards, more: there are more cards, go: a search to open }
  function answer(q) {
    lists = {};
    var l = " " + q.toLowerCase().replace(/[\u201c\u201d"]/g, "").replace(/\u2019/g, "'").replace(/\s+/g, " ").trim() + " ";
    // the same thing said another way
    l = l.replace(/\bdata science\b/g, "data scientist").replace(/\b(front|back)[- ]end\b/g, "$1end").replace(/\b(full)[- ]?stack\b/g, "full stack").replace(/\bml engineer/g, "machine learning engineer")
      .replace(/\bu\.s\.(a\.)?/g, "us").replace(/\bgolang\b/g, "go developer").replace(/\b(node|react|next|vue)\.?js\b/g, function (x, n) { return n === "node" || n === "next" ? n + ".js" : n; }).replace(/\bnode\b(?!\.)/g, "node.js").replace(/\b(artificial intelligence|gen ?ai)\b/g, "ai").replace(/\bhuman resources?\b/g, "hr").replace(/\bui ?[\/&] ?ux\b/g, "ux").replace(/\bpostgres\b/g, "postgresql").replace(/\bpowerbi\b/g, "power bi").replace(/\bllm\b/g, "llms").replace(/\b(js|k8s)\b/g, function (x) { return x === "js" ? "javascript" : "kubernetes"; }).replace(/node\.javascript/g, "node.js").replace(/next\.javascript/g, "next.js");
    if (/^ (reset|clear|start over|new search|forget (it|that)|never ?mind) /.test(l)) { ctx = null; return { t: "Okay, starting fresh. What are you looking for?" }; }
    l = l.replace(/\b(no|without|zero)( any| prior| work)* (experience|exp)\b|\b(don't|dont|doesn't|doesnt|not) (need|require|requiring|ask(ing)? for|want)( any| prior| work)* experience\b/g, " fresher ");
    l = l.replace(/\b(?:don't|dont|doesn't|doesnt|won't|wont|do not|does not|will not|can't|cannot) (?:need|require|sponsor|ask for|want|use|know|like|offer|provide|involve|have)(?= )/g, function (x) { return /sponsor$/.test(x) ? "no sponsor" : "not"; });
    var ready = FR.ready(), fixes = [], notes = [];
    if (ready) l = spell(l, fixes);
    if (/^ (show( me)?( them| those| these| it| the jobs)?|open (them|those|it)|take me there|apply (the )?filters?|see (them|those)|list them)( please)?[.!]? $/.test(l)) {
      if (!ready || !ctx || !any(ctx.f)) return { t: "Show what? Ask me for some jobs first, like \"remote data analyst jobs\"." };
      var sl = match(ctx.f), h = hash(ctx.f);
      if (!sl.length) return { t: "No " + what(ctx.f) + " right now, so there's nothing to show.", counted: true };
      if (!h) { ctx.at = 0; ctx.intent = "search"; var sp = picks(sl, 0); return { t: "The list can't hold that exact search, so here are the newest " + what(ctx.f, 2) + ":", a: buttons(ctx.f, sl), j: sp.cards, more: sp.more, counted: true }; }
      return { t: "Here they are in the list: " + (exact(ctx.f) ? fmt(sl.length) + " " : "") + what(ctx.f, sl.length) + ".", go: h, counted: true };
    }
    if (/^ (show |see |any |some |give )?(me )?(more|next|more jobs|more of (them|these|those))( please)?[.!?]? $/.test(l)) {
      if (!ready || !ctx || !any(ctx.f)) return { t: "More of what? Ask me for some jobs first, like \"remote data analyst jobs\"." };
      ctx.at = (ctx.intent === "search" ? ctx.at || 0 : -CARDS) + CARDS; ctx.intent = "search";
      var ml = match(ctx.f), mp = picks(ml, ctx.at);
      if (!mp.cards.length) return { t: "That's all of them.", a: buttons(ctx.f, ml) };
      return { t: "More " + what(ctx.f, 2) + ":", j: mp.cards, more: mp.more, a: mp.more ? [] : buttons(ctx.f, ml) };
    }
    var f2 = ready ? parse(l, notes) : { words: [] }, i2 = intent(l), left = f2.left || [];
    delete f2.left;
    // "jobs that pay over $100k" sets a floor; it doesn't ask what they pay
    if (i2 === "pay" && f2.pay && !/how much|what .{0,20}(pay|earn|salar)|typical|average/.test(l)) i2 = "";
    if (alts(f2).length > 1 && /\bcompar|\bvs\b|\bversus\b|\bdifference\b|\b(better|more|higher)\b.*\b(or|than)\b/.test(l)) i2 = "compare";
    // questions about the site come first, unless the words are plainly a question about jobs
    var s = site(l);
    if (s && !(ready && any(f2) && i2)) return s;
    if (!ready) return { t: "Still loading today's jobs. Ask again in a few seconds." };

    var words = l.trim().split(" ").length;
    var joins = /^ (and|or|also|what about|how about|only|just|but|not|no|without|except|excluding|in|for|with|at|ok|okay|now|then|same|those|these) /.test(l);
    // "that" and "it" refer back only when the question names no jobs of its own ("remote jobs that pay well")
    var refers = /\b(they|them|those|these|there)\b/.test(l) || (/\b(that|it)\b/.test(l) && !/\b(jobs?|roles?|internships?|openings?)\b/.test(l));
    var f, it;
    if (ctx && any(f2) && (joins || refers || (!i2 && words <= 3 && !/\b(jobs?|roles?|openings?)\b/.test(l)))) { // "in india", "remote only", "not senior"
      f = merge(ctx.f, f2); it = i2 || (ctx.intent === "compare" && alts(f).length < 2 ? "search" : ctx.intent);
      // "or mumbai" after Pune adds a place instead of replacing it
      var was = spots(ctx.f), now = spots(f2);
      if (/^ or /.test(l) && was.length && now.length) { delete f.place; delete f.cn; f.wh = was.concat(now.filter(function (v) { return !was.some(function (w) { return JSON.stringify(w) === JSON.stringify(v); }); })); if (f.wh.length < 2) { var one = f.wh[0]; delete f.wh; Object.keys(one).forEach(function (k) { f[k] = one[k]; }); } }
    }
    else if (ctx && !any(f2) && i2 && (refers || words <= 5)) { f = ctx.f; it = i2; } // "what do they pay?"
    else if (any(f2) || i2) { f = f2; it = i2 || "search"; }
    else if ((f = loose(l))) { it = "search"; left = []; }
    else return { t: "I didn't catch that. Try a role, a skill, a company or a city, like \"remote Python jobs\", \"freshers in Pune\" or \"jobs at Stripe\"." };

    ctx = { f: f, intent: it, at: 0 };
    var a = market(f, it);
    if (it === "search" && any(f) && a.a) { var p = picks(match(f), 0); a.j = p.cards; a.more = p.more; }
    if (fixes.length) a.t = "Reading " + fixes.map(function (x) { return "\u201c" + x[0] + "\u201d as " + cap(x[1]); }).join(" and ") + ". " + a.t;
    if (left.length && any(f2)) notes.push("I couldn't use " + left.slice(0, 3).map(function (w) { return "\u201c" + w + "\u201d"; }).join(", ") + ", so that part isn't counted here.");
    if (notes.length) a.t += "\n" + notes.join(" ");
    a.counted = true;
    return a;
  }
  function spots(f) { return f.wh || (f.place ? [{ place: f.place }] : f.cn ? [{ cn: f.cn }] : []); }

  return {
    answer: answer, what: what, any: any,
    get: function () { return ctx; },
    set: function (c) { ctx = c; }
  };
};
