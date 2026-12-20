// Resume tools: the honest part. Reads the skills a job asks for, checks
// what resume-reading software can get out of the resume, and suggests
// changes that only rearrange or reword what the resume already says.
// There is no score: every company's applicant tracking system (ATS) works
// differently, and most don't score resumes at all.
(function () {
  "use strict";
  var S = window.FRS = window.FRS || {};

  // ---------- keyword dictionary ----------
  // "Label|other spelling|other spelling"; a leading "!" means case sensitive
  // (for words that are also plain English, like Go or Spark).
  var WORDS = [
    // languages and frameworks
    "Python", "!Go|Golang", "TypeScript", "JavaScript|JS|ES6", "!Java", "Kotlin", "!Swift|SwiftUI", "!Rust", "C++|CPP", "C#|.NET|dotnet", "!C",
    "!Ruby", "!Rails|Ruby on Rails", "PHP", "!Scala", "Elixir", "Dart", "Flutter", "!R", "MATLAB", "Bash|Shell scripting", "Perl",
    "React|React.js|ReactJS", "React Native", "Next.js|NextJS", "Vue|Vue.js", "Angular", "Node.js|NodeJS|Node", "Express|Express.js", "Django", "Flask", "FastAPI",
    "Spring Boot|Spring", "GraphQL", "REST|RESTful|REST APIs", "gRPC", "HTML", "CSS", "Tailwind|Tailwind CSS", "Redux", "jQuery", "Svelte",
    // data and cloud
    "SQL", "PostgreSQL|Postgres", "MySQL", "MongoDB|Mongo", "Redis", "Elasticsearch", "Cassandra", "DynamoDB", "BigQuery", "Snowflake", "Redshift", "Databricks",
    "Kafka", "!Spark|PySpark|Apache Spark", "Hadoop", "Airflow", "dbt", "ETL|ELT", "Data pipelines|data pipeline", "Data warehouse|data warehousing", "Data modeling|data modelling",
    "AWS|Amazon Web Services", "GCP|Google Cloud", "Azure", "Kubernetes|K8s", "Docker", "Terraform", "CI/CD|continuous integration", "Jenkins", "GitHub Actions", "Git", "Linux",
    "Microservices", "Distributed systems", "System design", "Observability", "Prometheus", "Grafana", "Datadog",
    // AI and analysis
    "Machine learning|ML", "Deep learning", "PyTorch", "TensorFlow", "scikit-learn|sklearn", "Pandas", "NumPy", "LLMs|LLM|large language models", "NLP|natural language processing",
    "Computer vision", "RAG|retrieval-augmented generation", "Prompt engineering", "Statistics|statistical analysis", "A/B testing|experimentation", "Regression", "Forecasting",
    "Excel|Microsoft Excel|MS Excel", "PowerPoint|PPT", "Power BI|PowerBI", "Tableau", "Looker", "Google Sheets", "Data visualization|data visualisation", "Dashboards|dashboard", "SAS", "SPSS", "Alteryx",
    // product, design, business
    "Figma", "Sketch", "Adobe XD", "Photoshop", "Illustrator", "UX research|user research", "Wireframing|wireframes", "Prototyping", "Design systems|design system", "Accessibility|WCAG",
    "Product management", "Roadmap|roadmaps", "Agile", "Scrum", "Jira", "Confluence", "Stakeholder management|stakeholders", "Project management", "PMP",
    "Salesforce", "HubSpot", "CRM", "SaaS", "B2B", "Lead generation", "Cold calling", "Pipeline management", "Quota", "Account management", "Negotiation", "Customer success",
    "SEO", "SEM", "Google Analytics", "Content marketing", "Email marketing", "Social media", "Copywriting", "Brand", "Paid ads|paid media|performance marketing",
    "Financial modeling|financial modelling", "Accounting", "GAAP", "IFRS", "FP&A", "Budgeting", "Reconciliation", "Audit", "QuickBooks", "NetSuite", "SAP",
    "Recruiting|recruitment", "Sourcing", "Onboarding", "HRIS", "Workday", "Payroll", "Employee relations",
    "Supply chain", "Logistics", "Procurement", "Operations", "Process improvement", "Six Sigma", "Lean",
    "Technical writing", "Documentation", "Customer support", "Zendesk", "Intercom", "Troubleshooting",
    "Security|cybersecurity", "SOC 2", "IAM", "Penetration testing", "Networking", "TCP/IP",
    "iOS", "Android", "Mobile development", "Embedded", "FPGA", "Verilog", "PCB", "CAD", "SolidWorks",
    "Communication|communication skills", "Leadership", "Mentoring|mentorship", "Cross-functional|cross functional", "Problem solving|problem-solving", "Presentation|presentations"
  ];
  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&"); }
  var DICT = WORDS.map(function (w) {
    var cs = w.charAt(0) === "!"; if (cs) w = w.slice(1);
    var names = w.split("|");
    var alt = names.map(function (n) { return esc(n).replace(/\\ /g, "[ -]?").replace(/ /g, "[ -]?"); }).join("|");
    var re = new RegExp("(?:^|[^A-Za-z0-9_+#.])(?:" + alt + ")(?![A-Za-z0-9_+#])", cs ? "" : "i");
    return { label: names[0], names: names, re: re };
  });
  // words that are only a skill in a list context, never in a sentence
  var CONTEXT = { "Go": /\bGolang\b|\bGo(?:\/[A-Z]| and [A-Z]| or [A-Z]|, [A-Z])|(?:, |\/| and | or | in )Go(?:[\s,.;)\/]|$)/, "C": /(?:^|[,\/(] ?|\band |\bor )C(?:[,\/)]| and | or |$)/, "R": /(?:Python|SQL|SAS|Stata)(?:,| or| and|\/) ?R\b|\bR(?:,| or| and|\/) ?(?:Python|SQL|SAS|Stata)\b|\bR programming\b|\bin R(?:[\s,.;)]|$)/, "Spring Boot": /Spring (?:Boot|Framework|MVC)|(?:Java|Kotlin)(?: and | or |\/|, )Spring\b/, "Node.js": /Node(?:\.js|JS)|\bNode(?=[,\/ ](?:and|or|\/|,)?\s*(?:Express|React|TypeScript|JavaScript))/, "Brand": /\bbrand (?:strategy|marketing|management|awareness)/i, "Operations": /\boperations (?:management|experience|strategy)/i, "Quota": /\bquota\b/i, "ETL": /\bETL\b|\bELT\b/ };
  DICT.forEach(function (d) { if (CONTEXT[d.label]) d.re = CONTEXT[d.label]; });
  S.DICT = DICT;

  function found(d, text) { return d.re.test(text); }

  // ---------- job description ----------
  var NICE = /(?:nice|good|great) to have|preferred|bonus|plus(?:es)?\b|desired|would be a plus|not required|extra credit/i;
  S.jobKeywords = function (text, title) {
    var lines = text.split("\n"), mode = "req", req = "", pref = "";
    lines.forEach(function (l) {
      var t = l.trim();
      if (t.length < 80 && NICE.test(t) && !/^[•\-*]/.test(t)) mode = "pref";
      else if (t.length < 60 && /requirements|qualifications|what you(?:'|’)ll need|you have|about you|must have|you bring|skills/i.test(t)) mode = "req";
      if (mode === "pref") pref += l + "\n"; else req += l + "\n";
    });
    var out = [];
    DICT.forEach(function (d) {
      var r = found(d, req) || found(d, title || ""), p = found(d, pref);
      if (!r && !p) return;
      var n = (text.match(new RegExp(d.re.source, d.re.flags.replace("g", "") + "g")) || []).length;
      out.push({ label: d.label, d: d, must: r, count: n });
    });
    // soft skills are weak signals; keep them after the hard ones
    out.sort(function (a, b) { return (b.must - a.must) || (soft(a) - soft(b)) || (b.count - a.count); });
    return out;
  };
  function soft(k) { return /Communication|Leadership|Mentoring|Cross-functional|Problem solving|Presentation|Stakeholder/.test(k.label) ? 1 : 0; }

  // level a job is aimed at: 1 intern, 2 entry, 3 mid, 4 senior+
  S.jobLevel = function (title) {
    var t = (title || "").toLowerCase();
    if (/\bintern(ship)?\b|\bco-?op\b|\btrainee\b|\bapprentice/.test(t)) return 1;
    if (/new ?grad|graduate|\bjunior\b|\bjr\.?\b|entry|associate|fresher|early career|\bi\b$/.test(t)) return 2;
    if (/senior|\bsr\.?\b|staff|principal|lead|head of|director|manager|vp\b/.test(t)) return 4;
    return 3;
  };

  // ---------- matching ----------
  S.match = function (R, kws) {
    var all = S.text(R), bullets = "", skills = "";
    R.sections.forEach(function (s) {
      if (s.type === "list") skills += s.items.map(function (i) { return i.label + ": " + i.value; }).join("\n") + "\n";
      (s.entries || []).forEach(function (e) { bullets += e.title + "\n" + e.bullets.map(function (b) { return b.t; }).join("\n") + "\n"; });
      if (s.type === "text") bullets += s.text + "\n";
    });
    return kws.map(function (k) {
      var inAll = found(k.d, all);
      return { label: k.label, must: k.must, count: k.count, d: k.d, has: inAll, proof: found(k.d, bullets), listed: found(k.d, skills) };
    });
  };

  // ---------- checks ----------
  // Two groups, never added up into a score:
  //   "read"  what any software needs to read the file (text, contact, headings, layout, dates)
  //   "write" how it reads to the recruiter who opens it (length, numbers, verbs)
  var VERBS = "achieved|added|analy[sz]ed|architected|automated|built|championed|closed|coached|collaborated|conducted|configured|coordinated|created|cut|debugged|decreased|delivered|deployed|designed|developed|devised|directed|doubled|drove|enabled|engineered|established|evaluated|executed|expanded|facilitated|founded|generated|grew|guided|handled|headed|helped|identified|implemented|improved|increased|initiated|integrated|introduced|launched|led|maintained|managed|mentored|migrated|modeled|monitored|negotiated|optimi[sz]ed|organi[sz]ed|oversaw|owned|partnered|performed|pioneered|planned|prepared|presented|produced|programmed|proposed|prototyped|published|ran|realigned|rebuilt|redesigned|reduced|refactored|researched|resolved|restructured|revamped|reviewed|saved|scaled|secured|served|shipped|simplified|solved|spearheaded|streamlined|strengthened|supervised|supported|taught|tested|trained|transformed|tripled|upgraded|validated|won|wrote|wrangled|contributed|assisted|worked|participated|responsible";
  var VERB_RE = new RegExp("^(?:" + VERBS + ")\\b", "i");
  var WEAK_RE = /^(?:responsible for|worked on|assisted (?:in|with)|helped (?:to |with |in )?|participated in|involved in|duties included|tasked with)/i;

  S.checks = function (src, R, opts) {
    var out = [], group = "read", add = function (level, title, detail) { out.push({ level: level, title: title, detail: detail, group: group }); };
    var text = S.text(R), words = text.split(/\s+/).filter(Boolean).length;
    if (src.chars < 250) add("bad", "Almost no text could be read", "This file has very little text in it. It may be a scanned image, or text turned into shapes by a design tool. Software would see a nearly blank page. Export it again as a text PDF (Word or Google Docs: File → Download → PDF), or upload the .docx.");
    else add("ok", "The text can be read", "We read " + words.toLocaleString("en-US") + " words of real text from your file.");

    var email = R.contact.some(function (c) { return /@/.test(c); }), phone = R.contact.some(function (c) { return /\d{3}.*\d{3}/.test(c) && !/@/.test(c); });
    if (email && phone) add("ok", "Email and phone found", "They're in the text, so software can fill in your contact details.");
    else add("bad", "Contact details are missing or unreadable", (email ? "" : "No email address was found. ") + (phone ? "" : "No phone number was found. ") + "Put them as plain text at the top, not in a header, footer or image.");
    group = "write";
    if (!R.contact.some(function (c) { return /linkedin/i.test(c); })) add("warn", "No LinkedIn link", "Most recruiters check LinkedIn. Add the URL as plain text (linkedin.com/in/yourname).");

    group = "read";
    var keys = R.sections.map(function (s) { return s.key; });
    var need = [["experience", "Experience"], ["education", "Education"], ["skills", "Skills"]];
    var missing = need.filter(function (n) { return keys.indexOf(n[0]) < 0 && !(n[0] === "experience" && keys.indexOf("projects") >= 0); });
    if (!missing.length) add("ok", "Standard section headings", "Software can tell where your experience, education and skills start.");
    else add("warn", "Some standard headings weren't found", "We couldn't find: " + missing.map(function (m) { return m[1]; }).join(", ") + ". If the section exists, give it a plain heading like \"" + missing[0][1] + "\" on its own line.");
    var odd = R.sections.filter(function (s) { return s.key === "other"; });
    if (odd.length) add("warn", "Headings software may not recognize", odd.map(function (s) { return "\"" + s.title + "\""; }).join(", ") + ". Plain names (Experience, Projects, Skills) are safest.");

    var w = src.warn || {};
    if (w.columns) add("warn", "Looks like two columns or a table", "Many systems read left to right across the whole page, so two columns get mixed together line by line. A single column is safest.");
    if (w.table) add("warn", "Parts of the resume are inside a table", "Some systems skip table cells or read them out of order. Plain lines are safer.");
    if (w.textbox) add("bad", "Text inside text boxes", "Many systems ignore text boxes entirely. Move that text into the normal page.");
    if (w.icons) add("warn", "Icons in the text", "Icon fonts (phone, mail, location symbols) come out as junk characters. Use words or nothing.");
    if (w.header) add("warn", "Content in the page header", "Some systems skip page headers. Keep your name and contact details in the main page.");
    if (w.images) add("warn", "Images or graphics", "Software can't read photos, logos or skill bars. In many countries a photo can also get a resume filtered out.");

    group = "write";
    if (src.pages) {
      var lvl = opts && opts.level;
      if (src.pages > 2) add("warn", src.pages + " pages", "Two pages is the usual maximum; one page for students and freshers.");
      else if (src.pages === 2 && lvl && lvl <= 2) add("warn", "2 pages for an entry-level job", "For internships and entry-level roles, one page is expected. The suggestions below can help trim.");
      else add("ok", src.pages === 1 ? "One page" : "Two pages", "A good length.");
    } else if (words > 900) add("warn", "Long resume (" + words + " words)", "About 450–700 words fits one page.");

    var bl = [];
    R.sections.forEach(function (s) { (s.entries || []).forEach(function (e) { e.bullets.forEach(function (b) { if (!b.plain) bl.push(b.t); }); }); });
    if (bl.length) {
      var nums = bl.filter(function (b) { return /\d/.test(b); }).length;
      var verbs = bl.filter(function (b) { return VERB_RE.test(b); }).length;
      var weak = bl.filter(function (b) { return WEAK_RE.test(b); }).length;
      var me = bl.filter(function (b) { return /^(?:I|My)\b|\b(?:I|me|my)\b/.test(b); }).length;
      if (nums / bl.length >= 0.35) add("ok", "Results with numbers", nums + " of " + bl.length + " bullets have a number in them.");
      else add("warn", "Few numbers in your bullets", "Only " + nums + " of " + bl.length + " bullets have a number. Recruiters skim for results: how many users, how much faster, how much money. Add real numbers where you know them.");
      if (weak) add("warn", weak + " bullet" + (weak === 1 ? " starts" : "s start") + " with a weak phrase", "\"Responsible for\", \"worked on\" and \"helped\" hide what you did. Start with what you did: built, led, cut, shipped.");
      else if (verbs / bl.length >= 0.6) add("ok", "Bullets start with action verbs", "That's how recruiters expect to read them.");
      if (me) add("warn", "\"I\" or \"my\" in " + me + " bullet" + (me === 1 ? "" : "s"), "Resumes leave out the first person: \"Built X\", not \"I built X\".");
      var long = bl.filter(function (b) { return b.length > 230; }).length;
      if (long) add("warn", long + " very long bullet" + (long === 1 ? "" : "s"), "Bullets over two lines get skimmed past. Keep each to one idea.");
    }
    group = "read";
    var dates = [];
    R.sections.forEach(function (s) { (s.entries || []).forEach(function (e) { if (e.dates) dates.push(e.dates); }); });
    var styles = {};
    dates.forEach(function (d) { if (/\d{1,2}\/\d{2,4}/.test(d)) styles.num = 1; else if (/[A-Za-z]{3}/.test(d)) styles.month = 1; });
    if (Object.keys(styles).length > 1) add("warn", "Dates are written in different ways", "Pick one style, like \"Jun 2022 – Present\", and use it everywhere so software can work out how long you worked where.");
    else if (dates.length) add("ok", "Dates are written one way", "Software can work out how long you worked where.");
    var noDates = 0;
    R.sections.forEach(function (s) { if (s.key === "experience") s.entries.forEach(function (e) { if (!e.dates) noDates++; }); });
    if (noDates) add("warn", noDates + " job" + (noDates === 1 ? " has" : "s have") + " no dates", "Software uses dates to count your years of experience.");
    var order = { bad: 0, warn: 1, ok: 2 };
    return out.sort(function (a, b) { return order[a.level] - order[b.level]; });
  };

  // ---------- suggestions ----------
  // Each suggestion changes the model only when accepted. None of them add a
  // fact: they reorder, rename, or reword what is already there.
  var GERUND = { managing: "Managed", developing: "Developed", building: "Built", leading: "Led", creating: "Created", designing: "Designed", maintaining: "Maintained", handling: "Handled", coordinating: "Coordinated", implementing: "Implemented", writing: "Wrote", testing: "Tested", analyzing: "Analyzed", analysing: "Analysed", running: "Ran", supporting: "Supported", training: "Trained", monitoring: "Monitored", preparing: "Prepared", conducting: "Conducted", overseeing: "Oversaw", organizing: "Organized", planning: "Planned", reviewing: "Reviewed", improving: "Improved", automating: "Automated", deploying: "Deployed", migrating: "Migrated", optimizing: "Optimized", researching: "Researched", tracking: "Tracked", reporting: "Reported on", onboarding: "Onboarded", mentoring: "Mentored", resolving: "Resolved", executing: "Executed", launching: "Launched", owning: "Owned", setting: "Set", hiring: "Hired", selling: "Sold", negotiating: "Negotiated", producing: "Produced", delivering: "Delivered", ensuring: "Ensured", drafting: "Drafted", creating_: "" };
  var PAST = { manage: "Managed", develop: "Developed", build: "Built", lead: "Led", create: "Created", design: "Designed", maintain: "Maintained", handle: "Handled", write: "Wrote", test: "Tested", analyze: "Analyzed", run: "Ran", support: "Supported", implement: "Implemented", coordinate: "Coordinated", plan: "Planned", improve: "Improved", automate: "Automated", deploy: "Deployed", research: "Researched", organize: "Organized" };

  function strengthen(t) {
    var m = t.match(/^(?:Responsible for|Was responsible for|Tasked with|In charge of)\s+(\w+ing)\b\s*(.*)$/i);
    if (m && GERUND[m[1].toLowerCase()]) return GERUND[m[1].toLowerCase()] + (m[2] ? " " + m[2] : "");
    m = t.match(/^(?:Worked on|Involved in)\s+(\w+ing)\b\s*(.*)$/i);
    if (m && GERUND[m[1].toLowerCase()]) return GERUND[m[1].toLowerCase()] + (m[2] ? " " + m[2] : "");
    m = t.match(/^I\s+(?:have\s+)?(\w+)\b\s*(.*)$/);
    if (m && /ed$|^(?:built|led|wrote|ran|grew|won|made|cut|set|drove|sold|oversaw|taught|shipped)$/i.test(m[1])) return m[1].charAt(0).toUpperCase() + m[1].slice(1) + (m[2] ? " " + m[2] : "");
    m = t.match(/^I\s+(\w+)\b\s*(.*)$/);
    if (m && PAST[m[1].toLowerCase()]) return PAST[m[1].toLowerCase()] + (m[2] ? " " + m[2] : "");
    return null;
  }
  S.strengthen = strengthen;

  var MONTHS = { jan: "Jan", feb: "Feb", mar: "Mar", apr: "Apr", may: "May", jun: "Jun", jul: "Jul", aug: "Aug", sep: "Sep", oct: "Oct", nov: "Nov", dec: "Dec" };
  // names grouped under one skill that are not the same skill
  var NOT_SAME = { "c#|.net": 1, "c#|dotnet": 1, "spring boot|spring": 1, "etl|elt": 1, "react|react.js": 0, "statistics|statistical analysis": 0, "a/b testing|experimentation": 1, "node.js|node": 0, "machine learning|ml": 0, "spark|apache spark": 0, "rails|ruby on rails": 0 };
  // a two-digit year: '98 is 1998, '21 is 2021
  function year(y) { if (y.length !== 2) return y; var n = +y, now = new Date().getFullYear() % 100; return (n > now + 10 ? "19" : "20") + y; }
  var MNUM = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function normDate(d) {
    var one = function (x) {
      x = x.trim();
      var m = x.match(/^([A-Za-z]{3})[a-z]*\.?,?\s*'?(\d{2,4})$/);
      if (m && MONTHS[m[1].toLowerCase()]) return MONTHS[m[1].toLowerCase()] + " " + year(m[2]);
      m = x.match(/^(\d{1,2})\/(\d{2,4})$/);
      if (m && +m[1] >= 1 && +m[1] <= 12) return MNUM[+m[1]] + " " + year(m[2]);
      if (/^(present|current|now|ongoing|till date|today)$/i.test(x)) return "Present";
      return x;
    };
    var parts = d.split(/\s*(?:[-–—~]|\bto\b)\s*/);
    if (parts.length === 2) return one(parts[0]) + " – " + one(parts[1]);
    return one(d);
  }
  S.normDate = normDate;

  var STD = { experience: "Experience", education: "Education", projects: "Projects", skills: "Skills", summary: "Summary", certifications: "Certifications", awards: "Awards", leadership: "Leadership & Activities", publications: "Publications", languages: "Languages", interests: "Interests" };

  // R: resume, m: match result (or null), job: {title, level}
  S.suggest = function (R, m, job) {
    var out = [], id = 0;
    var push = function (o) { o.id = o.kind + "-" + (id++); out.push(o); };

    // 1. headings software won't know
    R.sections.forEach(function (s) {
      if (s.key !== "other") return;
      var t = s.title.toLowerCase(), guess = /journey|career|history|work/.test(t) ? "experience" : /stack|toolbox|know|expert/.test(t) ? "skills" : /built|made|portfolio/.test(t) ? "projects" : /stud|school|learn/.test(t) ? "education" : null;
      if (!guess || (guess === "skills" && s.type !== "list") || R.sections.some(function (x) { return x.key === guess; })) return;
      push({ kind: "heading", title: "Rename \"" + s.title + "\" to \"" + STD[guess] + "\"", why: "Resume software looks for standard headings to know what each section is.", before: s.title, after: STD[guess],
        apply: function (R) { var x = find(R, s.id); if (x) { x.title = STD[guess]; x.key = guess; x.type = guess === "skills" ? x.type : x.type; } } });
    });

    // 2. weak openings and "I"
    R.sections.forEach(function (s) {
      (s.entries || []).forEach(function (e, ei) {
        e.bullets.forEach(function (b, bi) {
          var n = strengthen(b.t);
          if (!n || n === b.t) return;
          push({ kind: "verb", title: "Start with what you did", why: "Recruiters read the first two words of each bullet. This keeps your meaning and drops the filler.", before: b.t, after: n,
            apply: function (R) { var x = find(R, s.id); if (x && x.entries[ei] && x.entries[ei].bullets[bi] && x.entries[ei].bullets[bi].t === b.t) x.entries[ei].bullets[bi].t = n; } });
        });
      });
    });

    // 3. one date style
    var changes = [];
    R.sections.forEach(function (s) { (s.entries || []).forEach(function (e, ei) { if (e.dates) { var n = normDate(e.dates); if (n !== e.dates) changes.push([s.id, ei, e.dates, n]); } }); });
    if (changes.length) push({ kind: "dates", title: "Write every date the same way", why: "One style (\"Jun 2022 – Present\") lets software count your years of experience correctly.", before: changes.slice(0, 3).map(function (c) { return c[2]; }).join("  ·  "), after: changes.slice(0, 3).map(function (c) { return c[3]; }).join("  ·  "),
      apply: function (R) { changes.forEach(function (c) { var x = find(R, c[0]); if (x && x.entries[c[1]]) x.entries[c[1]].dates = c[3]; }); } });

    if (m && m.length) {
      var has = m.filter(function (k) { return k.has; });
      var hasSet = {}; has.forEach(function (k) { hasSet[k.label] = 1; });

      // 4. the job's spelling of a skill you have under another name
      has.forEach(function (k) {
        var jobName = k.label, d = k.d;
        if (d.names.length < 2) return;
        var t = S.text(R);
        if (new RegExp("(?:^|[^A-Za-z0-9_+#.])" + jobName.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&") + "(?![A-Za-z0-9_+#])", "i").test(t)) return;
        var other = d.names.slice(1).filter(function (n) { return new RegExp("(?:^|[^A-Za-z0-9_+#.])" + n.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&") + "(?![A-Za-z0-9_+#])", "i").test(t); })[0];
        if (!other || other.length > jobName.length + 12) return;
        if (NOT_SAME[jobName.toLowerCase() + "|" + other.toLowerCase()]) return; // related, not the same skill: that's a Yes/No question
        push({ kind: "spell", title: "Use the job's word: " + jobName, why: "The posting says \"" + jobName + "\", your resume says \"" + other + "\". Some systems only match the exact word, so write both.", before: other, after: jobName + " (" + other + ")",
          apply: function (R) { replaceWord(R, other, jobName + " (" + other + ")"); } });
      });

      // 5. skills the job wants, first in your skills lists
      R.sections.forEach(function (s) {
        if (s.type !== "list" || s.key !== "skills") return;
        s.items.forEach(function (it, ii) {
          var parts = it.value.split(/\s*,\s*/);
          if (parts.length < 3) return;
          var score = function (p) { return has.some(function (k) { return k.d.re.test(" " + p + " "); }) ? 1 : 0; };
          var sorted = parts.map(function (p, i) { return [p, i]; }).sort(function (a, b) { return (score(b[0]) - score(a[0])) || (a[1] - b[1]); }).map(function (x) { return x[0]; });
          if (sorted.join() === parts.join()) return;
          var next = sorted.join(", ");
          push({ kind: "order", title: "Put the skills this job asks for first" + (it.label ? " in \"" + it.label + "\"" : ""), why: "Recruiters skim the start of each line.", before: it.value, after: next,
            apply: function (R) { var x = find(R, s.id); if (x && x.items[ii] && x.items[ii].value === it.value) x.items[ii].value = next; } });
        });
      });

      // 6. bullets that prove the job's skills, first in each role
      R.sections.forEach(function (s) {
        if (s.key !== "experience" && s.key !== "projects") return;
        s.entries.forEach(function (e, ei) {
          if (e.bullets.length < 3) return;
          var score = function (b) { return has.filter(function (k) { return k.d.re.test(b.t); }).length; };
          var idx = e.bullets.map(function (b, i) { return i; });
          var sorted = idx.slice().sort(function (a, b) { return (score(e.bullets[b]) - score(e.bullets[a])) || (a - b); });
          if (sorted.join() === idx.join() || score(e.bullets[sorted[0]]) === 0) return;
          var moved = e.bullets[sorted[0]].t;
          push({ kind: "bullets", title: "Lead with your most relevant bullet" + (e.title ? " (" + e.title + ")" : ""), why: "This bullet shows skills the job asks for. Moving it up means a recruiter sees it in the first seconds.", before: e.bullets[0].t, after: moved,
            apply: function (R) { var x = find(R, s.id); if (!x || !x.entries[ei]) return; var bs = x.entries[ei].bullets; if (bs.length !== idx.length) return; x.entries[ei].bullets = sorted.map(function (i) { return bs[i]; }); } });
        });
      });

      // 7. summary that names the matching skills you already have
      // only skills your experience or projects show, not ones that are only listed
      var top = has.filter(function (k) { return k.must && k.proof && !soft(k); }).slice(0, 3).map(function (k) { return k.label; });
      var sum = R.sections.filter(function (s) { return s.key === "summary"; })[0];
      if (top.length >= 2) {
        var line = "Experienced with " + list(top) + ".";
        if (sum && !top.every(function (t) { return sum.text.toLowerCase().indexOf(t.toLowerCase()) >= 0; })) {
          var next = sum.text.replace(/\s+$/, "") + (/[.!]$/.test(sum.text.trim()) ? " " : ". ") + line;
          push({ kind: "summary", title: "Name the job's key skills in your summary", why: "Your experience and projects already show " + list(top) + ". Saying it up front helps a recruiter who searches or skims. Only these words are added.", before: sum.text, after: next,
            apply: function (R) { var x = find(R, sum.id); if (x) x.text = next; } });
        }
      }

      // 8. order of sections for the level of the job
      if (job && job.level) {
        var ki = function (k) { for (var i = 0; i < R.sections.length; i++) if (R.sections[i].key === k) return i; return -1; };
        var ex = ki("experience"), ed = ki("education"), pr = ki("projects");
        var jobsHeld = ex >= 0 ? R.sections[ex].entries.length : 0;
        if (job.level <= 2 && ed > ex && ex >= 0 && jobsHeld <= 1) {
          push({ kind: "move", title: "Move Education" + (pr > ex ? " and Projects" : "") + " above Experience", why: "For internships and entry-level jobs, recruiters look at your degree and projects first.", before: R.sections.map(function (s) { return s.title; }).join(" → "), after: "",
            apply: function (R) { moveBefore(R, "education", "experience"); if (pr > ex) moveBefore(R, "projects", "experience"); } , preview: true });
        } else if (job.level >= 3 && ed >= 0 && ex > ed && jobsHeld >= 2) {
          push({ kind: "move", title: "Move Experience above Education", why: "For experienced roles, recruiters look at your recent work first.", before: R.sections.map(function (s) { return s.title; }).join(" → "), after: "",
            apply: function (R) { moveBefore(R, "experience", "education"); }, preview: true });
        }
      }
    }
    out.forEach(function (s) {
      if (s.kind === "move") { var c = JSON.parse(JSON.stringify(R)); s.apply(c); s.after = c.sections.map(function (x) { return x.title; }).join(" → "); }
    });
    return out;
  };

  // the questions to ask: skills the job wants that the resume doesn't show
  S.questions = function (m) {
    return (m || []).filter(function (k) { return !k.has && !soft(k); }).sort(function (a, b) { return (b.must - a.must) || ((b.jobs || 1) - (a.jobs || 1)); }).slice(0, 10);
  };

  // adds a skill the user says they have, to the first skills list
  S.addSkill = function (R, label) {
    var s = R.sections.filter(function (x) { return x.key === "skills" && x.type === "list"; })[0];
    if (!s) { s = { id: "skills-" + Math.random().toString(36).slice(2, 7), key: "skills", type: "list", title: "Skills", items: [], entries: [], text: "" }; R.sections.push(s); }
    if (s.type !== "list") return;
    var it = s.items.filter(function (i) { return /tool|tech|framework|software|platform|skill/i.test(i.label); })[0] ||
      s.items.filter(function (i) { return /programming|coding/i.test(i.label) || !/language|interest|hobb|soft/i.test(i.label); })[0] || s.items[s.items.length - 1];
    if (!it) { s.items.push({ label: "", value: label }); return; }
    it.value = it.value.replace(/[\s,.;]+$/, "") + ", " + label;
  };

  function list(a) { return a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]; }
  function find(R, id) { return R.sections.filter(function (s) { return s.id === id; })[0]; }
  function moveBefore(R, key, beforeKey) {
    var a = -1, b = -1;
    R.sections.forEach(function (s, i) { if (s.key === key && a < 0) a = i; if (s.key === beforeKey && b < 0) b = i; });
    if (a < 0 || b < 0 || a < b) return;
    var s = R.sections.splice(a, 1)[0];
    R.sections.splice(b, 0, s);
  }
  function replaceWord(R, from, to) {
    var re = new RegExp("(^|[^A-Za-z0-9_+#.])" + from.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&") + "(?![A-Za-z0-9_+#])", "i");
    var once = false;
    var fix = function (s) { if (once || !re.test(s)) return s; once = true; return s.replace(re, "$1" + to); };
    R.sections.forEach(function (s) {
      (s.items || []).forEach(function (i) { i.value = fix(i.value); });
      (s.entries || []).forEach(function (e) { e.bullets.forEach(function (b) { b.t = fix(b.t); }); });
      if (s.type === "text") s.text = fix(s.text);
    });
  }
  S.find = find;
})();
