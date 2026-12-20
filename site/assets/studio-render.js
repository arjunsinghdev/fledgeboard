// Resume tools: templates. Every template is one column with real text and
// plain headings, so software reads it the same way a person does. They differ
// only in type, spacing and headings.
(function () {
  "use strict";
  var S = window.FRS = window.FRS || {};

  S.TEMPLATES = [
    { id: "own", name: "Your own format", note: "Keeps your file's design. Word (.docx) only." },
    { id: "mit", name: "MIT-style classic", note: "Serif, centred name, ruled headings. The career-office standard." },
    { id: "harvard", name: "Harvard-style", note: "Serif with centred, spaced headings. A favourite of career offices." },
    { id: "latex", name: "LaTeX classic", note: "The popular one-page LaTeX look: small caps, tight rules." },
    { id: "modern", name: "Modern", note: "Clean sans-serif with a coloured rule." },
    { id: "minimal", name: "Minimal", note: "Lots of white space, quiet headings." },
    { id: "compact", name: "Compact one-page", note: "Tighter spacing to fit more on one page." },
    { id: "executive", name: "Executive", note: "Large spaced name, double rules. For senior roles." },
    { id: "fresher", name: "Fresher / campus", note: "Friendly sans, made for students and new grads." },
    { id: "technical", name: "Technical", note: "Uppercase spaced headings, dense skills. For engineers." },
    { id: "elegant", name: "Elegant serif", note: "Georgia with italic headings." },
    { id: "bold", name: "Bold header", note: "Big name, strong rule. Stands out, still one column of plain text." },
    { id: "corporate", name: "Corporate", note: "Calibri-like, the look of a polished Word resume." },
    { id: "timeline", name: "Dates first", note: "Dates on the left of each role, all in one column." },
    { id: "creative", name: "Soft accent", note: "Coloured headings and name, for design and marketing." },
    { id: "academic", name: "Academic CV", note: "For research roles: plain, detailed, numbered sections." }
  ];

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  // the resume as HTML in a template; id "own" uses the plain classic look.
  // Editable parts carry data-f, the path of the field they show.
  S.render = function (R, tpl, opts) {
    opts = opts || {};
    var f = function (node, path) { node.dataset.f = path; return node; };
    var root = el("article", "cv cv--" + (tpl === "own" ? "mit" : tpl));
    var head = el("header", "cv__head");
    head.appendChild(f(el("h1", "cv__name", R.name || (opts.edit ? "Your Name" : "")), "name"));
    if (R.headline || opts.edit) head.appendChild(f(el("p", "cv__headline", R.headline || (opts.edit ? "Headline (optional)" : "")), "headline"));
    if (R.contact.length || opts.edit) {
      var c = el("p", "cv__contact");
      R.contact.forEach(function (x, i) { if (i) c.appendChild(el("span", "cv__sep", " | ")); c.appendChild(f(el("span", null, x), "contact:" + i)); });
      head.appendChild(c);
    }
    root.appendChild(head);
    var n = 0;
    R.sections.forEach(function (s) {
      var empty = s.type === "text" ? !s.text : s.type === "list" ? !s.items.length : !s.entries.length;
      if (empty && !opts.edit) return;
      var P = "s:" + s.id + ":";
      var sec = el("section", "cv__sec");
      sec.dataset.id = s.id;
      n++;
      var h2 = el("h2", "cv__h");
      if (tpl === "academic") h2.appendChild(document.createTextNode(n + ". "));
      h2.appendChild(f(el("span", null, s.title), P + "title"));
      sec.appendChild(h2);
      if (s.type === "text") sec.appendChild(f(el("p", "cv__text", s.text), P + "text"));
      else if (s.type === "list") {
        var ul = el("ul", "cv__list");
        s.items.forEach(function (it, k) {
          var li = f(el("li"), P + "i:" + k);
          if (it.label) { li.appendChild(el("b", null, it.label + ": ")); }
          li.appendChild(document.createTextNode(it.value));
          ul.appendChild(li);
        });
        sec.appendChild(ul);
      } else {
        s.entries.forEach(function (e, k) {
          var E = P + "e:" + k + ":";
          var box = el("div", "cv__entry");
          var r1 = el("div", "cv__row");
          var left = el("span", "cv__title");
          var twoLine = tpl === "mit" || tpl === "harvard" || tpl === "latex" || tpl === "own" || tpl === "executive";
          left.appendChild(f(el("b", null, e.title), E + "title"));
          if ((e.org || opts.edit) && !twoLine) { left.appendChild(document.createTextNode(", ")); left.appendChild(f(el("span", "cv__org", e.org), E + "org")); }
          var dt = f(el("span", "cv__dates", e.dates), E + "dates");
          if (tpl === "timeline") { r1.appendChild(dt); r1.appendChild(left); }
          else { r1.appendChild(left); r1.appendChild(dt); }
          box.appendChild(r1);
          if ((twoLine && e.org) || e.where || opts.edit) {
            var r2 = el("div", "cv__row cv__row--sub");
            r2.appendChild(twoLine ? f(el("span", "cv__org", e.org), E + "org") : el("span"));
            r2.appendChild(f(el("span", "cv__where", e.where), E + "where"));
            box.appendChild(r2);
          }
          if (e.bullets.length) {
            var ul2 = el("ul", "cv__bullets");
            e.bullets.forEach(function (b, j) { ul2.appendChild(f(el("li", b.plain ? "cv__plain" : null, b.t), E + "b:" + j)); });
            box.appendChild(ul2);
          }
          sec.appendChild(box);
        });
      }
      root.appendChild(sec);
    });
    return root;
  };

  // US Letter or A4, in CSS pixels at 96 dpi
  S.PAPER = { letter: [816, 1056, "letter"], a4: [794, 1123, "A4"] };

  // prints only the resume; the browser's "Save as PDF" makes a text PDF
  S.print = function (R, tpl, paper, title) {
    var root = document.getElementById("print-root");
    root.textContent = "";
    root.appendChild(S.render(R, tpl));
    var st = document.getElementById("print-page");
    st.textContent = "@page { size: " + S.PAPER[paper][2] + "; margin: 0.5in 0.6in; }";
    var t = document.title;
    document.title = title || t;
    document.body.classList.add("is-printing");
    var t0 = Date.now(), over = false;
    var done = function () { if (over) return; over = true; document.body.classList.remove("is-printing"); document.title = t; window.removeEventListener("afterprint", later); };
    // phones return from print() at once and may fire afterprint early: keep the print view up a while
    var later = function () { setTimeout(done, Math.max(0, 5000 - (Date.now() - t0))); };
    window.addEventListener("afterprint", later);
    setTimeout(function () { window.print(); setTimeout(done, 120000); }, 60);
  };

  S.download = function (blob, name) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  };

  // a plain text version, for "paste your resume" boxes on application forms
  S.plain = function (R) {
    var out = [R.name, R.headline, R.contact.join(" | "), ""];
    R.sections.forEach(function (s) {
      out.push(s.title.toUpperCase());
      if (s.type === "text") out.push(s.text);
      (s.items || []).forEach(function (i) { out.push((i.label ? i.label + ": " : "") + i.value); });
      (s.entries || []).forEach(function (e) {
        out.push([e.title, e.org, e.where].filter(Boolean).join(", ") + (e.dates ? "  (" + e.dates + ")" : ""));
        e.bullets.forEach(function (b) { out.push((b.plain ? "" : "- ") + b.t); });
      });
      out.push("");
    });
    return out.filter(function (x) { return x != null; }).join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
  };
})();
