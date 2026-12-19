// Resume Studio: reading resumes. Turns a PDF, Word file or pasted text into
// the resume model, and writes changes back into the user's own Word file.
// Everything runs in the browser; files are never uploaded anywhere.
(function () {
  "use strict";
  var S = window.FRS = window.FRS || {};

  // ---------- zip (for .docx) ----------
  var CRC = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(b) { var c = 0xffffffff; for (var i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

  // the files in a zip, each with its raw (possibly compressed) bytes
  function unzip(buf) {
    var u = new Uint8Array(buf), v = new DataView(buf), e = -1;
    for (var i = u.length - 22; i >= Math.max(0, u.length - 65600); i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error("not a zip file");
    var n = v.getUint16(e + 10, true), p = v.getUint32(e + 16, true), out = [];
    for (var k = 0; k < n; k++) {
      if (v.getUint32(p, true) !== 0x02014b50) throw new Error("bad zip directory");
      var method = v.getUint16(p + 10, true), crc = v.getUint32(p + 16, true), csize = v.getUint32(p + 20, true), usize = v.getUint32(p + 24, true);
      var nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
      var name = new TextDecoder().decode(u.subarray(p + 46, p + 46 + nl));
      var start = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true);
      out.push({ name: name, method: method, crc: crc, usize: usize, raw: u.slice(start, start + csize) });
      p += 46 + nl + xl + cl;
    }
    return out;
  }
  function inflate(f) {
    if (f.method === 0) return Promise.resolve(f.raw);
    if (f.method !== 8 || typeof DecompressionStream === "undefined") return Promise.reject(new Error("this browser can't open .docx files"));
    var ds = new DecompressionStream("deflate-raw");
    var w = ds.writable.getWriter(); w.write(f.raw); w.close();
    return new Response(ds.readable).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }
  // build a zip; files keep their original compressed bytes unless given new data
  function zip(files) {
    var enc = new TextEncoder(), parts = [], dir = [], off = 0;
    files.forEach(function (f) {
      var name = enc.encode(f.name);
      var raw = f.data ? f.data : f.raw, method = f.data ? 0 : f.method;
      var crc = f.data ? crc32(f.data) : f.crc, usize = f.data ? f.data.length : f.usize;
      var h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(8, method, true);
      h.setUint32(14, crc, true); h.setUint32(18, raw.length, true); h.setUint32(22, usize, true); h.setUint16(26, name.length, true);
      parts.push(new Uint8Array(h.buffer), name, raw);
      var c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(10, method, true);
      c.setUint32(16, crc, true); c.setUint32(20, raw.length, true); c.setUint32(24, usize, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
      dir.push(new Uint8Array(c.buffer), name);
      off += 30 + name.length + raw.length;
    });
    var dsize = dir.reduce(function (s, x) { return s + x.length; }, 0);
    var end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, dsize, true); end.setUint32(16, off, true);
    return new Blob(parts.concat(dir, [new Uint8Array(end.buffer)]), { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  }

  S.zip = zip; S.unzip = unzip;

  // ---------- reading files ----------
  var W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

  function paraText(p) {
    var s = "";
    var walk = function (n) {
      for (var c = n.firstChild; c; c = c.nextSibling) {
        if (c.nodeType !== 1) continue;
        if (c.namespaceURI === W && c.localName === "t") s += c.textContent;
        else if (c.namespaceURI === W && (c.localName === "tab" || c.localName === "ptab")) s += "\t";
        else if (c.namespaceURI === W && (c.localName === "br" || c.localName === "cr")) s += " ";
        else if (!(c.namespaceURI === W && (c.localName === "pPr" || c.localName === "rPr" || c.localName === "instrText" || c.localName === "delText"))) walk(c);
      }
    };
    walk(p);
    return s;
  }

  function readDocx(buf) {
    var files = unzip(buf);
    var doc = files.filter(function (f) { return f.name === "word/document.xml"; })[0];
    if (!doc) return Promise.reject(new Error("this doesn't look like a Word file"));
    return inflate(doc).then(function (bytes) {
      var xml = new DOMParser().parseFromString(new TextDecoder().decode(bytes), "application/xml");
      var paras = Array.prototype.slice.call(xml.getElementsByTagNameNS(W, "p"));
      var lines = [], warn = {};
      paras.forEach(function (p, i) {
        var t = paraText(p).replace(/\u00a0/g, " ");
        if (!t.trim()) return;
        var bullet = p.getElementsByTagNameNS(W, "numPr").length > 0;
        lines.push({ t: t, p: i, bullet: bullet });
        for (var a = p.parentNode; a; a = a.parentNode) if (a.localName === "tbl") { warn.table = true; break; } else if (a.localName === "txbxContent") { warn.textbox = true; break; }
      });
      if (xml.getElementsByTagNameNS(W, "drawing").length) warn.images = true;
      var cols = xml.getElementsByTagNameNS(W, "cols")[0];
      if (cols && +cols.getAttributeNS(W, "num") > 1) warn.columns = true;
      var hdr = files.some(function (f) { return /^word\/header\d*\.xml$/.test(f.name) && f.usize > 1200; });
      if (hdr) warn.header = true;
      return { kind: "docx", lines: lines, warn: warn, files: files, xml: xml, pages: null, chars: lines.reduce(function (s, l) { return s + l.t.length; }, 0) };
    });
  }

  var PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/";
  function readPdf(buf) {
    return import(PDFJS + "pdf.min.mjs").then(function (lib) {
      lib.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.mjs";
      return lib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise;
    }).then(function (pdf) {
      var lines = [], links = [], warn = {}, wide = 0, total = 0, chars = 0;
      var page = function (n) {
        if (n > pdf.numPages) return Promise.resolve();
        return pdf.getPage(n).then(function (pg) {
          var vw = pg.getViewport({ scale: 1 }).width;
          return Promise.all([pg.getTextContent(), pg.getAnnotations()]).then(function (r) {
            r[1].forEach(function (a) { if (a.url) links.push(a.url); });
            var rows = [];
            r[0].items.forEach(function (it) {
              if (!it.str || !it.str.trim()) return;
              var x = it.transform[4], y = Math.round(it.transform[5]);
              var row = rows.filter(function (q) { return Math.abs(q.y - y) <= 2; })[0];
              if (!row) { row = { y: y, items: [] }; rows.push(row); }
              row.items.push({ x: x, w: it.width, s: it.str });
            });
            rows.sort(function (a, b) { return b.y - a.y; });
            rows.forEach(function (row) {
              row.items.sort(function (a, b) { return a.x - b.x; });
              var s = "", end = null, gap = false;
              row.items.forEach(function (it) {
                if (end != null) {
                  var d = it.x - end;
                  if (d > 40) { s += "\t"; if (it.x < vw * 0.75 && d > 60) gap = true; } else if (d > 1.5 && !/\s$/.test(s) && !/^\s/.test(it.s)) s += " ";
                }
                s += it.s; end = it.x + it.w;
              });
              s = s.replace(/[ \u00a0]+/g, " ").trim();
              if (!s) return;
              total++; if (gap) wide++;
              chars += s.length;
              if (/[\ue000-\uf8ff]/.test(s)) warn.icons = true;
              lines.push({ t: s.replace(/[\ue000-\uf8ff]/g, "").trim() });
            });
          });
        }).then(function () { return page(n + 1); });
      };
      return page(1).then(function () {
        if (total > 12 && wide / total > 0.25) warn.columns = true;
        return { kind: "pdf", lines: lines.filter(function (l) { return l.t; }), warn: warn, links: links, pages: pdf.numPages, chars: chars };
      });
    });
  }

  S.readFile = function (file) {
    var name = (file.name || "").toLowerCase();
    return file.arrayBuffer().then(function (buf) {
      if (/\.pdf$/.test(name) || file.type === "application/pdf") return readPdf(buf);
      if (/\.docx$/.test(name)) return readDocx(buf);
      if (/\.(txt|md)$/.test(name) || /^text\//.test(file.type)) return S.readText(new TextDecoder().decode(buf));
      if (/\.doc$/.test(name)) throw new Error("old .doc files can't be read. Save it as .docx or PDF and try again");
      throw new Error("use a PDF, a Word (.docx) or a text file");
    });
  };
  S.readText = function (text) {
    var lines = text.replace(/\r/g, "").split("\n").map(function (t) { return { t: t.replace(/\s+$/, "") }; }).filter(function (l) { return l.t.trim(); });
    return { kind: "text", lines: lines, warn: {}, pages: null, chars: text.length };
  };

  // ---------- parsing into the model ----------
  var M = "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
  var D1 = "(?<![\\d.])(?:" + M + "\\.?,? ?'?\\d{2,4}|(?:0?[1-9]|1[0-2])/(?:19|20)?\\d{2}|(?:19|20)\\d{2})(?![\\d.%])";
  var DR = new RegExp("(" + D1 + "\\s*(?:[-–—~]|to)\\s*(?:" + D1 + "|[Pp]resent|[Cc]urrent|[Nn]ow|[Oo]ngoing|[Tt]ill [Dd]ate|[Tt]oday)|(?:Expected |Exp\\.? )?" + D1 + ")\\s*$");
  S.DATE_RE = DR;

  // known section headings, by kind
  var HEADS = [
    ["summary", "text", "summary|professional summary|career summary|profile|professional profile|about|about me|objective|career objective|overview|introduction"],
    ["experience", "entries", "experience|work experience|professional experience|relevant experience|employment|employment history|work history|career history|internships?|internship experience|industry experience"],
    ["education", "entries", "education|academic background|academics|educational qualifications?|academic qualifications?|qualifications|education & certifications"],
    ["projects", "entries", "projects|academic projects|personal projects|key projects|selected projects|project experience|projects & research"],
    ["skills", "list", "skills|technical skills|core skills|key skills|skills & tools|skills and tools|tools|technologies|tech stack|core competencies|competencies|areas of expertise|expertise|skill set|skills & interests|skills and interests"],
    ["certifications", "list", "certifications?|certificates?|licenses?(?: & certifications)?|courses|coursework|relevant coursework|trainings?|online courses"],
    ["awards", "list", "awards|honou?rs|achievements|accomplishments|awards & achievements|honou?rs & awards|scholastic achievements"],
    ["leadership", "entries", "leadership|positions? of responsibility|extra[- ]?curricular(?: activities)?|activities|volunteer(?:ing| experience)?|community|leadership & activities"],
    ["publications", "list", "publications|research|papers|research experience"],
    ["languages", "list", "languages|spoken languages"],
    ["interests", "list", "interests|hobbies|hobbies & interests|personal interests"],
    ["references", "list", "references"]
  ].map(function (h) { return { key: h[0], type: h[1], re: new RegExp("^(?:" + h[2] + ")$", "i") }; });
  S.HEADS = HEADS;

  function headingOf(line, known) {
    var t = line.t.replace(/[:\-–—_|•·]+$/, "").replace(/^[\s#*]+|\s+$/g, "").replace(/\s+/g, " ");
    if (!t || t.length > 40 || line.bullet) return null;
    var low = t.toLowerCase();
    for (var i = 0; i < HEADS.length; i++) if (HEADS[i].re.test(low)) return { key: HEADS[i].key, type: HEADS[i].type, title: t };
    // an unknown heading: short, all capitals, no digits or punctuation of a sentence
    if (!known && t === t.toUpperCase() && /[A-Z]/.test(t) && !/\d|@|,/.test(t) && t.split(" ").length <= 4 && t.length >= 4) return { key: "other", type: "entries", title: t };
    return null;
  }
  S.headingOf = headingOf;

  var BUL = /^\s*(?:[•●▪◦‣∙·○■□➢➤►▶✓✔\-*–—]|\d{1,2}[.)])\s+/;
  var EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
  var PHONE = /(?:\+?\d[\d\s().-]{7,}\d)/;
  var URL = /(?:https?:\/\/)?(?:www\.)?(?:linkedin\.com\/[\w\/-]+|github\.com\/[\w-]+|[\w-]+\.(?:dev|io|me|com|in|net|org|app|site)\/?[\w\/-]*)/i;

  function splitHeader(s) {
    return s.split(/\s*(?:\t+|\s\|\s|\|| • | · | ⋄ | \u2022 | ♦ )\s*/).map(function (x) { return x.trim(); }).filter(Boolean);
  }

  function entryHeader(text, edu) {
    var m = text.match(DR), dates = "";
    if (m) { dates = m[1].trim(); text = text.slice(0, m.index).replace(/[\s,|–—-]+$/, ""); }
    var parts = text.split(/\t+|\s+\|\s+|\s+[–—]\s+|\s+-\s+/).map(function (x) { return x.trim(); }).filter(Boolean);
    if (parts.length === 1 && / at /.test(parts[0])) parts = parts[0].split(/ at /);
    else if (parts.length === 1 && edu) { var u = parts[0].match(/^(.*?),\s*((?:[^,]*\b(?:University|College|Institute|School|Academy|IIT|NIT|IIIT|BITS|Polytechnic|Universit\w+)\b.*))$/); if (u) parts = [u[1], u[2]]; }
    else if (parts.length === 1) { var c = parts[0].split(/,\s+/); if (c.length >= 2 && c[0].length < 60) parts = [c[0], c.slice(1).join(", ")]; }
    return { title: parts[0] || "", org: parts[1] || "", where: parts.slice(2).join(", "), dates: dates };
  }

  S.parse = function (src) {
    var lines = src.lines, R = { name: "", headline: "", contact: [], sections: [], kind: src.kind };
    var i = 0;
    // header block: everything before the first heading
    var head = [];
    while (i < lines.length && !headingOf(lines[i], true)) head.push(lines[i++]);
    head.forEach(function (l, k) {
      var bits = splitHeader(l.t), rest = [];
      bits.forEach(function (b) {
        if (EMAIL.test(b) || URL.test(b) || (PHONE.test(b) && b.replace(/\D/g, "").length >= 8 && b.replace(/\D/g, "").length <= 15)) R.contact.push(b);
        else rest.push(b);
      });
      if (!rest.length) return;
      var txt = rest.join(" · ");
      if (!R.name && txt.length <= 40 && !/\d/.test(txt)) { R.name = txt; R.nameP = l.p; }
      else if (!R.headline && txt.length <= 90 && k <= 3) { R.headline = txt; R.headlineP = l.p; }
      else if (txt.length <= 40 && /,/.test(txt) && !R.contact.some(function (c) { return c === txt; })) R.contact.push(txt);
      else { // a summary with no heading
        if (!R.sections.length) R.sections.push({ key: "summary", type: "text", title: "Summary", text: "", ps: [] });
        var sm = R.sections[0]; sm.text = (sm.text ? sm.text + " " : "") + txt; sm.ps.push(l.p);
      }
    });
    (src.links || []).forEach(function (u) {
      var short = u.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
      if (/^mailto:/.test(u) || R.contact.some(function (c) { return c.toLowerCase().indexOf(short.toLowerCase()) >= 0 || short.toLowerCase().indexOf(c.toLowerCase().replace(/^https?:\/\/(www\.)?/, "")) >= 0; })) return;
      if (/linkedin|github|behance|dribbble|portfolio|\.dev|\.me|\.io/i.test(u)) R.contact.push(short);
    });

    var sec = null, ent = null, last = null;
    for (; i < lines.length; i++) {
      var l = lines[i], h = headingOf(l);
      if (h) { sec = { key: h.key, type: h.type, title: h.title, text: "", ps: [], entries: [], items: [], hp: l.p }; R.sections.push(sec); ent = null; last = null; continue; }
      var raw = l.t, isB = l.bullet || BUL.test(raw), t = raw.replace(BUL, "").trim();
      if (sec.type === "text") { sec.text = (sec.text ? sec.text + " " : "") + t; sec.ps.push(l.p); continue; }
      if (sec.type === "list") {
        if (last && !isB && /^[a-z(&]/.test(t)) { last.value += " " + t; continue; }
        var c = t.match(/^([^:]{2,40}):\s*(.+)$/);
        last = c ? { label: c[1].trim(), value: c[2].trim(), p: l.p } : { label: "", value: t, p: l.p };
        sec.items.push(last);
        continue;
      }
      // entries
      if (isB) {
        if (!ent) { ent = { title: "", org: "", where: "", dates: "", bullets: [], hp: [] }; sec.entries.push(ent); }
        last = { t: t, p: l.p }; ent.bullets.push(last);
        continue;
      }
      if (last && ent && ent.bullets.length && /^[a-z(&,]/.test(t)) { last.t += " " + t; last.more = (last.more || []).concat(l.p); continue; }
      var hasDate = DR.test(t);
      if (ent && /^(?:c?gpa|grade|percentage|score|marks|relevant coursework|coursework|honou?rs|thesis|minor)\b/i.test(t)) { last = { t: t, p: l.p, plain: true }; ent.bullets.push(last); continue; }
      if (ent && !ent.bullets.length && ent.hp.length < 3 && (!hasDate || !ent.dates)) {
        var x = entryHeader(t, sec.key === "education");
        if (!ent.dates && x.dates) ent.dates = x.dates;
        if (!ent.org && x.title) { ent.org = x.title; if (x.org && !ent.where) ent.where = x.org; }
        else if (!ent.where && x.title && x.title.length < 40) ent.where = x.title;
        else { last = { t: t, p: l.p, plain: true }; ent.bullets.push(last); continue; }
        ent.hp.push(l.p); ent.lines = (ent.lines || []).concat(t);
        continue;
      }
      if (ent && ent.bullets.length && !hasDate && t.length > 70) { last = { t: t, p: l.p, plain: true }; ent.bullets.push(last); continue; }
      var e = entryHeader(t, sec.key === "education");
      ent = { title: e.title, org: e.org, where: e.where, dates: e.dates, bullets: [], hp: [l.p], lines: [t] };
      sec.entries.push(ent); last = null;
    }
    R.sections.forEach(function (s) { s.id = s.key + "-" + Math.random().toString(36).slice(2, 7); });
    return R;
  };

  // ---------- plain text of a model (for matching and for the ATS view) ----------
  S.text = function (R) {
    var out = [R.name, R.headline, R.contact.join(" | ")];
    R.sections.forEach(function (s) {
      out.push(s.title.toUpperCase());
      if (s.type === "text") out.push(s.text);
      (s.items || []).forEach(function (it) { out.push((it.label ? it.label + ": " : "") + it.value); });
      (s.entries || []).forEach(function (e) {
        out.push([e.title, e.org, e.where, e.dates].filter(Boolean).join(" | "));
        e.bullets.forEach(function (b) { out.push("• " + b.t); });
      });
    });
    return out.filter(Boolean).join("\n");
  };

  // ---------- writing changes back into the user's own Word file ----------
  function setParaText(p, next) {
    var ts = Array.prototype.slice.call(p.getElementsByTagNameNS(W, "t"));
    var old = ts.map(function (t) { return t.textContent; }).join("");
    if (old === next) return;
    if (!ts.length) return;
    var a = 0; while (a < old.length && a < next.length && old[a] === next[a]) a++;
    var b = 0; while (b < old.length - a && b < next.length - a && old[old.length - 1 - b] === next[next.length - 1 - b]) b++;
    var from = a, to = old.length - b, ins = next.slice(a, next.length - b), pos = 0, done = false;
    ts.forEach(function (t) {
      var s = t.textContent, st = pos, en = pos + s.length; pos = en;
      var cutA = Math.max(from, st), cutB = Math.min(to, en);
      var keepL = s.slice(0, Math.max(0, cutA - st)), keepR = s.slice(Math.max(0, cutB - st));
      if (cutA > cutB) { keepL = s; keepR = ""; }
      var mid = "";
      if (!done && from >= st && from <= en) { mid = ins; done = true; }
      if (cutA <= cutB || mid) { t.textContent = keepL + mid + (cutA <= cutB ? keepR : ""); t.setAttributeNS("http://www.w3.org/XML/1998/namespace", "xml:space", "preserve"); }
    });
  }
  S.setParaText = setParaText;

  // the top-level block (a body child) that holds paragraph i
  function block(paras, i) {
    var n = paras[i];
    while (n && n.parentNode && n.parentNode.localName !== "body") n = n.parentNode;
    return n;
  }
  function reorder(nodes, order) {
    var marks = nodes.map(function (n) { var m = n.ownerDocument.createComment("x"); n.parentNode.insertBefore(m, n); return m; });
    nodes.forEach(function (n) { n.parentNode.removeChild(n); });
    marks.forEach(function (m, k) { m.parentNode.insertBefore(order[k], m); m.parentNode.removeChild(m); });
  }

  // writes the model into a copy of the original document and returns the .docx
  S.exportDocx = function (src, R) {
    var xml = src.xml.cloneNode(true);
    var paras = Array.prototype.slice.call(xml.getElementsByTagNameNS(W, "p"));
    var P = function (i) { return paras[i]; };
    var orig = {};
    src.lines.forEach(function (l) { orig[l.p] = l.t; });
    var set = function (i, text) { if (i != null && P(i) && orig[i] !== text) setParaText(P(i), text); };

    if (R.nameP != null) set(R.nameP, R.name);
    if (R.headlineP != null) set(R.headlineP, R.headline);
    var body = xml.getElementsByTagNameNS(W, "body")[0];

    R.sections.forEach(function (s) {
      if (s.hp != null && orig[s.hp] != null) {
        var o = orig[s.hp], core = o.replace(/[:\s]+$/, "");
        set(s.hp, s.title + o.slice(core.length));
      }
      if (s.type === "text" && s.ps && s.ps.length) {
        set(s.ps[0], s.text);
        s.ps.slice(1).forEach(function (i) { var n = P(i); if (n && n.parentNode) n.parentNode.removeChild(n); });
      }
      (s.items || []).forEach(function (it) {
        if (it.p == null) return;
        var o = orig[it.p] || "", lead = (o.match(BUL) || [""])[0];
        set(it.p, lead + (it.label ? it.label + ": " : "") + it.value);
      });
      (s.entries || []).forEach(function (e) {
        // header lines: swap each changed field inside the original line
        (e.hp || []).forEach(function (i, k) {
          var line = orig[i]; if (line == null) return;
          var o = e.orig || {}, next = line;
          ["title", "org", "where", "dates"].forEach(function (f) { if (o[f] && e[f] !== o[f] && next.indexOf(o[f]) >= 0) next = next.replace(o[f], e[f]); });
          set(i, next);
        });
        // bullets: text, order, added and removed
        var bound = e.bullets.filter(function (b) { return b.p != null && P(b.p); });
        bound.forEach(function (b) {
          var o = orig[b.p] || "", lead = (o.match(BUL) || [""])[0];
          set(b.p, lead + b.t);
          (b.more || []).forEach(function (j) { var n = P(j); if (n && n.parentNode) n.parentNode.removeChild(n); });
        });
        var slots = (e.origPs || []).filter(function (i) { return P(i) && P(i).parentNode; }).map(P);
        var now = bound.map(function (b) { return P(b.p); });
        // removed bullets
        slots.forEach(function (n) { if (now.indexOf(n) < 0) n.parentNode.removeChild(n); });
        var keep = slots.filter(function (n) { return now.indexOf(n) >= 0; });
        if (keep.length === now.length && keep.some(function (n, k) { return n !== now[k]; })) reorder(keep, now);
        // added bullets: copy the paragraph before them
        var prev = now.length ? now[now.length - 1] : null;
        e.bullets.forEach(function (b) {
          if (b.p != null && P(b.p)) { prev = P(b.p); return; }
          var tmpl = prev || slots[0];
          if (!tmpl) return;
          var n = tmpl.cloneNode(true), o = paraText(tmpl), lead = (o.match(BUL) || [""])[0];
          setParaText(n, lead + b.t);
          tmpl.parentNode.insertBefore(n, tmpl.nextSibling);
          prev = n;
        });
      });
    });

    // section order: move whole blocks, heading to the next heading
    var heads = R.srcOrder || [];
    var nowOrder = R.sections.map(function (s) { return s.hp; }).filter(function (p) { return p != null && heads.indexOf(p) >= 0; });
    if (nowOrder.join() !== heads.filter(function (p) { return nowOrder.indexOf(p) >= 0; }).join()) {
      var kids = Array.prototype.slice.call(body.childNodes).filter(function (n) { return n.nodeType === 1 && n.localName !== "sectPr"; });
      var startOf = heads.map(function (p) { return kids.indexOf(block(paras, p)); });
      var groups = {};
      heads.forEach(function (p, k) {
        var a = startOf[k], b = k + 1 < heads.length ? startOf[k + 1] : kids.length;
        groups[p] = a >= 0 && b > a ? kids.slice(a, b) : [];
      });
      var anchor = kids[startOf[0]];
      var mark = xml.createComment("sections");
      if (anchor) {
        anchor.parentNode.insertBefore(mark, anchor);
        heads.forEach(function (p) { groups[p].forEach(function (n) { n.parentNode.removeChild(n); }); });
        nowOrder.concat(heads.filter(function (p) { return nowOrder.indexOf(p) < 0; })).forEach(function (p) {
          groups[p].forEach(function (n) { mark.parentNode.insertBefore(n, mark); });
        });
        mark.parentNode.removeChild(mark);
      }
    }

    var out = new TextEncoder().encode(new XMLSerializer().serializeToString(xml));
    return zip(src.files.map(function (f) { return f.name === "word/document.xml" ? { name: f.name, data: out } : f; }));
  };

  // remember what came from the file, so the export can tell what changed
  S.bind = function (src, R) {
    R.srcOrder = R.sections.map(function (s) { return s.hp; }).filter(function (p) { return p != null; });
    R.sections.forEach(function (s) {
      (s.entries || []).forEach(function (e) {
        e.orig = { title: e.title, org: e.org, where: e.where, dates: e.dates };
        e.origPs = e.bullets.map(function (b) { return b.p; }).filter(function (p) { return p != null; });
      });
    });
  };
})();
