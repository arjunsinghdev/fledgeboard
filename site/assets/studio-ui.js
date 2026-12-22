// Resume tools: the page. Upload or create, the checks, job buckets,
// suggestions, editing in the preview, downloads, apply help and the helper.
// Nothing here needs an account: the resume is kept in this browser, and an
// account only adds a copy that can be opened on another device (see auth.js).
(function () {
  "use strict";
  var S = window.FRS, CFG = window.FLEDGEBOARD || {};
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  var here = document.currentScript.src;

  function blank() { return { user: null, R: null, base: null, src: null, tpl: "mit", baseTpl: "mit", paper: "letter", buckets: [], target: "", jobs: {}, answers: {}, skipped: {}, history: [], editing: false, kws: null, match: null, level: null, jobsRead: 0, asked: false, srcId: null, blocked: true, forJob: null }; }
  var st = blank();
  var A = null; // the auth module: accounts, and where the resume is stored
  var epoch = 0; // goes up whenever the resume on screen is replaced by another copy
  var syncing = false; // this browser's copy is being matched with the account: nothing is saved meanwhile
  var startHash = location.hash;

  // ---------- theme (same switch as the job page) ----------
  function setTheme(t, remember) {
    document.documentElement.setAttribute("data-theme", t);
    $("theme").setAttribute("aria-label", t === "light" ? "Switch to dark mode" : "Switch to light mode");
    var m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
    if (remember) try { localStorage.setItem("fr_theme", t); } catch (e) {}
  }
  setTheme(document.documentElement.getAttribute("data-theme") || "light");
  $("theme").addEventListener("click", function () { setTheme(document.documentElement.getAttribute("data-theme") === "light" ? "dark" : "light", true); });

  function toast(msg) {
    var t = el("div", "toast", msg); t.setAttribute("role", "status"); document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 2600);
  }

  // ---------- modal ----------
  var opener = null;
  function modal(build) {
    var m = $("modal"), body = $("modal-body");
    if (m.hidden) opener = document.activeElement;
    body.parentNode.classList.remove("modal__box--wide");
    body.textContent = ""; build(body); m.hidden = false;
    var h = body.querySelector("h2"); if (h) { h.id = "modal-h"; body.parentNode.setAttribute("aria-labelledby", "modal-h"); } else body.parentNode.removeAttribute("aria-labelledby");
    var f = body.querySelector("input, button, select, textarea"); if (f) f.focus();
  }
  function closeModal() { $("modal").hidden = true; if (opener && opener.focus && document.body.contains(opener)) opener.focus(); opener = null; }
  $("modal").addEventListener("click", function (e) { if (e.target === $("modal") || e.target.classList.contains("modal__x")) closeModal(); });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    if (!$("modal").hidden) closeModal();
    else if (!$("bot").hidden) { $("bot").hidden = true; $("bot-btn").setAttribute("aria-expanded", "false"); $("bot-btn").focus(); }
  });
  // keeps Tab inside an open dialog
  $("modal").addEventListener("keydown", function (e) {
    if (e.key !== "Tab") return;
    var f = Array.prototype.filter.call($("modal").querySelectorAll("a[href], button, input, select, textarea"), function (x) { return !x.disabled && x.offsetParent; });
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  });

  // ---------- login ----------
  function authForm(kind) {
    modal(function (b) {
      b.appendChild(el("h2", "modal__title", kind === "signup" ? "Save your resume to an account" : kind === "reset" ? "Reset your password" : "Log in"));
      b.appendChild(el("p", "modal__lede", kind === "signup" ? "Optional. Everything here works without one. An account keeps a private copy, so you can open your resume on another device." : kind === "reset" ? "We'll email you a link to set a new password." : "Open the resume saved in your account on this device."));
      if (kind !== "reset") {
        var g = el("button", "btn btn--google", "Continue with Google"); g.type = "button";
        g.prepend(googleIcon());
        g.addEventListener("click", function () { busy(g, A.google()).then(closeModal, showErr); });
        b.appendChild(g);
        b.appendChild(el("div", "or", "or with email"));
      }
      var f = el("form", "form");
      var name = input("text", "Your name", "name"), email = input("email", "Email", "email"), pw = input("password", "Password (6+ characters)", kind === "signup" ? "new-password" : "current-password");
      if (kind === "signup") f.appendChild(name);
      f.appendChild(email);
      if (kind !== "reset") f.appendChild(pw);
      var err = el("p", "form__err"); err.setAttribute("role", "alert");
      var go = el("button", "btn btn--solid btn--wide", kind === "signup" ? "Sign up" : kind === "reset" ? "Send reset link" : "Log in"); go.type = "submit";
      f.append(err, go);
      f.addEventListener("submit", function (e) {
        e.preventDefault(); err.textContent = "";
        var p = kind === "signup" ? A.signUp(email.value.trim(), pw.value, name.value.trim()) : kind === "reset" ? A.reset(email.value.trim()) : A.signIn(email.value.trim(), pw.value);
        busy(go, p).then(function () { if (kind === "reset") { err.textContent = "Sent. Check your inbox (and spam)."; err.className = "form__ok"; } else closeModal(); }, function (x) { err.textContent = x.message; });
      });
      b.appendChild(f);
      var alt = el("p", "modal__alt");
      if (kind === "login") { alt.append(link("Forgot password?", function () { authForm("reset"); }), " · ", "New here? ", link("Sign up", function () { authForm("signup"); })); }
      else alt.append(kind === "signup" ? "Have an account? " : "", link(kind === "signup" ? "Log in" : "Back to log in", function () { authForm("login"); }));
      b.appendChild(alt);
      if (kind === "signup") b.appendChild(el("p", "fine", "By signing up you agree that we store your resume in your account (its text, and a copy of your Word file if you upload one, so it can be rebuilt in your own format). Only you can read it. The resume in this browser is copied to the account. Delete it any time from the account menu."));
    });
    function showErr(x) { var e = $("modal-body").querySelector(".form__err"); if (e) e.textContent = x.message; }
  }
  function input(type, ph, ac) { var i = el("input", "field"); i.type = type; i.placeholder = ph; i.required = type !== "text" || ac === "name" ? type !== "text" : false; i.autocomplete = ac; i.setAttribute("aria-label", ph); return i; }
  function link(text, fn) { var a = el("button", "linkbtn", text); a.type = "button"; a.addEventListener("click", fn); return a; }
  function busy(btn, p) {
    btn.disabled = true; btn.classList.add("is-busy");
    return Promise.resolve(p).then(function (v) { btn.disabled = false; btn.classList.remove("is-busy"); return v; }, function (e) { btn.disabled = false; btn.classList.remove("is-busy"); throw e; });
  }
  function googleIcon() {
    var s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("viewBox", "0 0 48 48"); s.setAttribute("aria-hidden", "true"); s.classList.add("gicon");
    [["#EA4335", "M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.8 6C12.4 13.7 17.7 9.5 24 9.5z"], ["#4285F4", "M46.1 24.6c0-1.6-.1-3.1-.4-4.6H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17z"], ["#FBBC05", "M10.5 28.7c-.5-1.5-.8-3-.8-4.7s.3-3.2.8-4.7l-7.8-6C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.8-6z"], ["#34A853", "M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.2-13.5-9.9l-7.8 6C6.6 42.6 14.6 48 24 48z"]].forEach(function (p) {
      var path = document.createElementNS("http://www.w3.org/2000/svg", "path"); path.setAttribute("fill", p[0]); path.setAttribute("d", p[1]); s.appendChild(path);
    });
    return s;
  }

  $("save-acct").addEventListener("click", function () { authForm("signup"); });
  $("acct").addEventListener("click", function () {
    if (!st.user) return;
    modal(function (b) {
      b.appendChild(el("h2", "modal__title", st.user.name || "Your account"));
      b.appendChild(el("p", "modal__lede", st.user.email));
      var out = el("button", "btn btn--wide", "Log out"); out.type = "button";
      out.addEventListener("click", function () { leaving(); A.signOut().then(closeModal); });
      var wipe = el("button", "btn btn--wide", "Log out and remove my resume from this browser"); wipe.type = "button";
      wipe.addEventListener("click", function () {
        // the account may not have the latest copy (it couldn't be reached, or a choice was left open)
        var safe = A.synced();
        if (!safe && wipe.dataset.sure !== "1") { wipe.dataset.sure = "1"; wipe.textContent = "Your account doesn't have your latest resume. Click again to remove it from this browser anyway."; return; }
        leaving(); onUser.quiet = true;
        busy(wipe, A.signOut()).then(function () { A.clearLocal(); dropFor(); closeModal(); reload(); toast(safe ? "Logged out. Nothing is left in this browser; your account still has your resume." : "Logged out. Nothing is left in this browser."); }, function (e) { onUser.quiet = false; wipe.textContent = e.message; });
      });
      var del = el("button", "btn btn--wide btn--danger", "Delete my account and data"); del.type = "button";
      del.addEventListener("click", function () {
        if (del.dataset.sure !== "1") { del.dataset.sure = "1"; del.textContent = "Click again to delete everything, here and in your account. This can't be undone."; return; }
        pending = null; clearTimeout(saveSoon.t); st.blocked = true; onUser.quiet = true;
        busy(del, A.deleteAll()).then(function () { dropFor(); closeModal(); reload(); toast("Your account and data are deleted."); }, function (e) {
          st.blocked = false; onUser.quiet = false; del.textContent = e.message;
          if (!A.hasLocal()) reload(); // the data did go; only the account is left to delete
        });
      });
      b.append(out, el("p", "fine", "Logging out leaves a copy of your resume in this browser, so you can keep working. On a shared computer, use the second button."), wipe, del);
    });
  });
  $("wipe").addEventListener("click", function () {
    var w = $("wipe");
    if (w.dataset.sure !== "1") { w.dataset.sure = "1"; w.textContent = "Click again to remove it. This can't be undone."; setTimeout(function () { w.dataset.sure = ""; w.textContent = "Remove my resume from this browser"; }, 6000); return; }
    w.dataset.sure = ""; w.textContent = "Remove my resume from this browser";
    pending = null; clearTimeout(saveSoon.t);
    A.clearLocal(); dropFor(); reload(); toast("Removed. Nothing is stored in this browser now.");
  });

  // ---------- start ----------
  var booted = false, bootTimer = 0;
  import(new URL("auth.js?v=5", here).href).then(function (mod) {
    A = mod;
    if (A.mode === "mock") $("devnote").hidden = false;
    header();
    // someone was logged in here last time: wait for the login before showing this
    // browser's copy, in case the account has a newer one from another device
    var expect = false; try { expect = localStorage.getItem("fr_signed") != null; } catch (e) {}
    if (!expect || A.mode === "off") boot();
    else { veil(true); bootTimer = setTimeout(function () { if (!booted && !st.user) { veil(false); boot(); } }, 7000); }
    return A.start(onUser, function (e) { toast(e.message); });
  }).catch(function (e) {
    if (booted) return;
    $("start").hidden = true; veil(false);
    var box = el("div", "loadfail"); box.appendChild(el("p", null, "This page couldn't finish loading (" + ((e && e.message) || "error") + "). Check your connection and refresh."));
    $("app").insertBefore(box, $("app").firstChild);
  });
  function boot() { booted = true; clearTimeout(bootTimer); loadAll(); }

  // greys the page out while this browser's copy is matched with the account
  function veil(on) {
    syncing = on;
    $("app").classList.toggle("is-syncing", on);
    $("syncing").hidden = !on;
    if (on && document.activeElement && $("app").contains(document.activeElement)) document.activeElement.blur();
  }

  // the login changed. Logged out, nothing on screen changes: the resume lives in
  // this browser. Logged in, this browser's copy is matched with the account once.
  function onUser(u) {
    var was = st.user;
    st.user = u; header();
    if (u && was && was.uid === u.uid) return; // e.g. the name was just set
    if (!u) {
      if (!booted) { veil(false); boot(); }
      else if (was && !onUser.quiet) { $("saved").textContent = ""; toast("Logged out. Your resume is still in this browser."); }
      onUser.quiet = false;
      // sent from the job page's "Sign up" or "Log in": open that form once
      var want = startHash.match(/^#(signup|login)\b/);
      if (want && !onUser.asked && A.mode !== "off") { onUser.asked = true; authForm(want[1]); }
      return;
    }
    onUser.asked = true;
    if (/^#(signup|login)\b/.test(location.hash) && !/job=/.test(location.hash)) history.replaceState(null, "", location.pathname);
    if (!$("modal").hidden) closeModal(); // the login form
    var live = booted; // logging in on a page already in use, not arriving logged in
    if (booted) leaving(); // what is on screen goes into this browser's copy first
    veil(true);
    var uid = u.uid;
    A.sync().then(function (r) {
      if (!st.user || st.user.uid !== uid) return;
      veil(false); header();
      if (!booted) boot(); else if (r === "pull") reload(); else flush();
      if (r === "conflict") choose();
      else if (live && r === "push") toast("Saved to your account. Log in on another device to open it there.");
      else if (live && r === "pull") toast("Opened the resume saved in your account.");
      if (r !== "conflict" && st.R) $("saved").textContent = savedMsg();
    }, function (e) {
      if (!st.user || st.user.uid !== uid) return;
      veil(false); if (!booted) boot(); else flush();
      toast("Couldn't reach your account (" + ((e && e.message) || "error") + "). Your changes stay in this browser for now.");
    });
  }
  // this browser and the account hold different resumes: only the user knows which is right
  function choose() {
    modal(function (b) {
      b.appendChild(el("h2", "modal__title", "Which resume do you want to keep?"));
      b.appendChild(el("p", "modal__lede", "The resume in this browser is not the one in your account (it may be from before you logged in, or from someone else who used this browser). The one you pick replaces the other; if your account is empty, picking it clears this browser."));
      var err = el("p", "form__err"); err.setAttribute("role", "alert");
      var mine = el("button", "btn btn--wide", "Keep the one in this browser"), theirs = el("button", "btn btn--wide", "Use the one in my account"); mine.type = theirs.type = "button";
      var go = function (btn, keep) {
        err.textContent = ""; leaving(); var e0 = epoch;
        mine.disabled = theirs.disabled = true;
        busy(btn, A.resolve(keep)).then(function () {
          if (e0 !== epoch) return;
          closeModal(); header();
          if (keep === "account") { reload(); toast("Opened the resume saved in your account."); }
          else { $("saved").textContent = savedMsg(); toast("Saved to your account."); }
        }, function (e) { mine.disabled = theirs.disabled = false; err.textContent = "That didn't work: " + ((e && e.message) || "error"); });
      };
      mine.addEventListener("click", function () { go(mine, "browser"); });
      theirs.addEventListener("click", function () { go(theirs, "account"); });
      b.append(mine, theirs, err, el("p", "fine", "Not sure? Close this and keep working. Nothing is replaced, your changes stay in this browser, and you'll be asked again next time."));
    });
  }

  function header() {
    var u = st.user;
    $("acct").hidden = !u;
    $("save-acct").hidden = !!u || !A || A.mode === "off";
    $("wipe").hidden = !!u; $("wipe-sep").hidden = !!u;
    if (u) { $("acct").textContent = (u.name || u.email || "?").charAt(0).toUpperCase(); $("acct").title = u.email || "Your account"; }
    $("hello").textContent = u && u.name ? "Hi, " + u.name.split(" ")[0] : "Your resume";
    $("where").textContent = !u ? "Kept in this browser only. No account needed." : A.where() === "account" ? "Kept in this browser and in your account." : "Kept in this browser. Not saved to your account yet.";
  }
  // a different copy of the resume takes over the page (the account's, or none)
  function reload() {
    epoch++; pending = null; clearTimeout(saveSoon.t); retargetN++;
    var u = st.user, jobs = st.jobs; st = blank(); st.user = u; st.jobs = jobs;
    $("work").hidden = true; $("create").hidden = true; $("start").hidden = false; $("paper").textContent = "";
    ["paste", "job-link"].forEach(function (id) { if ($(id)) $(id).value = ""; });
    $("drop-msg").textContent = ""; $("saved").textContent = "";
    if ($("loadfail")) $("loadfail").remove();
    editUi(); $("undo").disabled = true;
    header(); loadAll();
  }
  function loadAll() {
    var e0 = epoch;
    Promise.all([A.get("data/resume"), A.list("versions"), A.get("data/answers")]).then(function (r) {
      if (e0 !== epoch) return;
      st.buckets = r[1].filter(function (v) { return v.kind === "bucket"; }).map(function (v) { var b = JSON.parse(v.json); b.id = v.id; return b; });
      st.buckets.sort(function (a, b) { return (a.made || 0) - (b.made || 0); });
      var d = r[0];
      if (d && d.json) {
        var x = JSON.parse(d.json);
        st.base = x.R; st.R = clone(x.R); st.tpl = st.baseTpl = x.tpl || "mit"; st.paper = x.paper || "letter";
        var mine = { kind: x.kind, warn: x.warn || {}, pages: x.pages, chars: x.chars, id: x.srcId };
        st.src = mine;
        if (x.kind === "docx" && x.srcId) A.get("data/original").then(function (o) {
          if (!o || !o.b64 || o.srcId !== x.srcId) return;
          return S.readFile(new File([b64ToBuf(o.b64)], o.name || "resume.docx")).then(function (src) { mine.files = src.files; mine.xml = src.xml; mine.lines = src.lines; });
        }).catch(function () {});
      }
      if (r[2] && r[2].json) st.answers = JSON.parse(r[2].json);
      st.blocked = false;
      pickupHash();
      showResume();
      drawBuckets();
    }).catch(function (e) {
      if (e0 !== epoch) return;
      // looks like an empty page otherwise, and the next upload would overwrite the real one
      st.blocked = true; $("start").hidden = true; $("work").hidden = true;
      var box = $("loadfail") || el("div", "loadfail"); box.id = "loadfail"; box.textContent = "";
      box.appendChild(el("p", null, "Couldn't open your saved resume (" + e.message + "). Nothing was changed."));
      var again = el("button", "btn btn--solid", "Try again"); again.type = "button";
      again.addEventListener("click", function () { box.remove(); $("start").hidden = false; loadAll(); });
      box.appendChild(again); $("app").insertBefore(box, $("app").firstChild);
    });
  }

  // A job sent from the job list (#job=greenhouse/acme/123). It is named at the
  // top of the page, and kept for this tab so a refresh doesn't lose it.
  var FOR = "fr_for_job", forNow = null;
  try { forNow = sessionStorage.getItem(FOR); } catch (e) {}
  function forKey(k) { // works for this visit even where the browser blocks storage
    if (k === undefined) return forNow;
    forNow = k;
    try { if (k) sessionStorage.setItem(FOR, k); else sessionStorage.removeItem(FOR); } catch (e) {}
  }
  function dropFor() { forKey(null); st.forJob = null; $("for-job").hidden = true; }
  function pickupHash() {
    var m = location.hash.match(/job=([^&]+)/), key;
    if (m) {
      history.replaceState(null, "", location.pathname);
      try { key = decodeURIComponent(m[1]).replace("#", "/"); } catch (e) { return; } // a mangled link
      forKey(key);
    } else key = forKey();
    if (!key) return;
    var e0 = epoch;
    forNote("Reading the job you picked…");
    fetchJob(key).then(function (j) {
      if (e0 !== epoch || forKey() !== key) return; // cleared meanwhile
      var b = st.buckets.filter(function (b) { return b.jobs.some(function (x) { return x.key === key; }); })[0];
      if (!b) {
        b = st.buckets.filter(function (b) { return b.name === guessBucket(j.title); })[0];
        if (!b) { b = newBucket(guessBucket(j.title)); }
        b.jobs.push(slim(j)); saveBucket(b);
      }
      st.forJob = j; st.target = b.id; drawBuckets(); drawTarget();
      if (st.R) { tab("resume"); retarget(); }
    }, function (e) { if (e0 !== epoch || forKey() !== key) return; forKey(null); forNote("Couldn't read the job you picked: " + e.message + "."); });
  }
  function forNote(text) { $("for-job-t").textContent = text; $("for-job").hidden = false; }
  // which job this is about, for as long as its bucket is the one picked
  function drawFor() {
    var j = st.forJob; if (!j) return;
    var b = bucket(st.target);
    if (!b || !b.jobs.some(function (x) { return x.key === j.key; })) { dropFor(); return; }
    var p = $("for-job-t"), more = b.jobs.length - 1; p.textContent = "";
    p.append(st.R ? "Comparing your resume with " : "Add or create your resume to compare it with ", el("b", null, j.title), " at " + j.company);
    p.append(st.R && more ? ", along with " + more + " other job" + (more === 1 ? "" : "s") + " in your " + b.name + " bucket." : ".");
    $("for-job").hidden = false;
  }
  $("for-job-x").addEventListener("click", function () {
    var was = st.forJob; dropFor();
    if (was) { st.target = ""; drawTarget(); if (st.R) retarget(); }
  });

  // ---------- tabs ----------
  Array.prototype.forEach.call(document.querySelectorAll(".tab"), function (t) {
    t.addEventListener("click", function () { tab(t.dataset.tab); });
  });
  function tab(name) {
    Array.prototype.forEach.call(document.querySelectorAll(".tab"), function (t) { t.classList.toggle("is-on", t.dataset.tab === name); t.setAttribute("aria-selected", t.dataset.tab === name ? "true" : "false"); });
    ["resume", "buckets", "apply"].forEach(function (n) { $("tab-" + n).hidden = n !== name; });
    if (name === "apply") drawApply();
    if (name === "resume") fit();
  }

  // ---------- upload ----------
  var drop = $("drop"), file = $("file");
  file.addEventListener("change", function () { if (file.files[0]) take(file.files[0]); file.value = ""; });
  ["dragenter", "dragover"].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add("is-over"); }); });
  ["dragleave", "drop"].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove("is-over"); }); });
  drop.addEventListener("drop", function (e) { var f = e.dataTransfer.files[0]; if (f) take(f); });
  $("paste-go").addEventListener("click", function () {
    var t = $("paste").value.trim();
    if (t.length < 80) { toast("Paste the whole resume text."); return; }
    useSource(S.readText(t), null);
  });

  function take(f) {
    if (f.size > 8e6) { toast("That file is over 8 MB. Use a smaller PDF or Word file."); return; }
    drop.classList.add("is-busy"); $("drop-msg").textContent = "Reading " + f.name + "…";
    var e0 = epoch;
    S.readFile(f).then(function (src) {
      drop.classList.remove("is-busy"); $("drop-msg").textContent = "";
      if (e0 !== epoch) return;
      useSource(src, f);
    }, function (e) {
      drop.classList.remove("is-busy"); $("drop-msg").textContent = "Couldn't read it: " + readErr(e) + ".";
    });
  }

  // a new main resume: tailored versions made from the old one no longer apply
  // (the job being tailored for stays picked, so a job sent from the job list is compared right after the upload)
  function freshBase() {
    var had = st.buckets.filter(function (b) { return b.R; });
    had.forEach(function (b) { delete b.R; delete b.tpl; saveBucket(b); });
    if (had.length) toast("Your buckets will be tailored again from the new resume.");
  }

  function readErr(e) {
    var m = (e && e.message) || "unknown error";
    if (/password/i.test(m)) return "the PDF is password-protected. Remove the password (open it and print to PDF) and upload that";
    if (/import|fetch|network|load/i.test(m)) return "the PDF reader couldn't load. Check your connection, or upload the Word file instead";
    return m;
  }
  function useSource(src, f, sure) {
    if (st.blocked || syncing) { toast("Your saved resume is still loading. Try again in a moment."); return; }
    var R = S.parse(src);
    // nothing usable: keep what's saved instead of replacing it with a blank
    if (!R.sections.length || (src.chars != null && src.chars < 250)) {
      var msg = src.chars != null && src.chars < 250 ? "We could read almost no text in this file. It may be a scanned image. Export it again as a text PDF (Word or Google Docs: File → Download → PDF), or upload the .docx." : "We couldn't find any sections. Check that the file has headings like Experience and Education.";
      $("drop-msg").textContent = msg; toast("Nothing was changed. " + msg.split(".")[0] + "."); return;
    }
    var tailored = st.buckets.filter(function (b) { return b.R; }).length;
    if (st.base && tailored && !sure) {
      modal(function (b) {
        b.appendChild(el("h2", "modal__title", "Replace your resume?"));
        b.appendChild(el("p", "modal__lede", tailored + (tailored === 1 ? " bucket has" : " buckets have") + " its own tailored version. They'll be tailored again from the new resume, and the old versions can't be brought back."));
        var go = el("button", "btn btn--solid", "Replace"), no = el("button", "btn", "Keep my current resume"); go.type = no.type = "button";
        go.addEventListener("click", function () { closeModal(); useSource(src, f, true); }); no.addEventListener("click", closeModal);
        var row = el("div", "row"); row.append(go, no); b.appendChild(row);
      });
      return;
    }
    var e0 = epoch;
    S.bind(src, R);
    flush(); freshBase();
    src.id = "f" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    st.src = src; st.base = R; st.R = clone(R); st.history = []; st.skipped = {};
    st.tpl = st.baseTpl = src.kind === "docx" ? "own" : "mit";
    status(saveBase());
    if (src.kind === "docx" && f && f.size < 700000) f.arrayBuffer().then(function (b) { if (e0 !== epoch) return; return A.put("data/original", { name: f.name, b64: bufToB64(b), srcId: src.id }); }).catch(function (e) { if (!e || !e.browserOnly) src.storeFailed = true; });
    else A.del("data/original").catch(function () {});
    showResume();
  }

  // ---------- create from scratch ----------
  var ROLES = {
    "Software engineering": ["Python", "Java", "JavaScript", "TypeScript", "Go", "C++", "React", "Node.js", "SQL", "AWS", "Docker", "Kubernetes", "Git", "REST", "System design", "Linux"],
    "Data / analytics": ["SQL", "Excel", "Python", "Power BI", "Tableau", "Statistics", "Pandas", "A/B testing", "Looker", "BigQuery", "dbt", "Google Sheets", "Data visualization", "Dashboards"],
    "AI / ML": ["Python", "PyTorch", "TensorFlow", "Machine learning", "Deep learning", "LLMs", "NLP", "Computer vision", "scikit-learn", "Pandas", "NumPy", "SQL", "RAG"],
    "Design": ["Figma", "Prototyping", "Wireframing", "UX research", "Design systems", "Accessibility", "Illustrator", "Photoshop", "HTML", "CSS"],
    "Product": ["Product management", "Roadmap", "Agile", "Jira", "SQL", "A/B testing", "Stakeholder management", "Figma", "Google Analytics"],
    "Sales": ["Salesforce", "HubSpot", "CRM", "Lead generation", "Cold calling", "Pipeline management", "Negotiation", "Account management", "B2B", "SaaS"],
    "Marketing": ["SEO", "SEM", "Google Analytics", "Content marketing", "Email marketing", "Social media", "Copywriting", "HubSpot", "Paid ads"],
    "Operations & finance": ["Excel", "Financial modeling", "Accounting", "Budgeting", "FP&A", "Reconciliation", "SAP", "NetSuite", "Process improvement", "Supply chain"],
    "People & recruiting": ["Recruiting", "Sourcing", "Onboarding", "HRIS", "Workday", "Employee relations", "Payroll"],
    "Customer support": ["Customer support", "Zendesk", "Intercom", "Troubleshooting", "CRM", "Documentation", "Customer success"]
  };
  $("create-go").addEventListener("click", function () { showCreate(); });
  function showCreate() {
    var box = $("create"); box.textContent = ""; box.hidden = false; $("start").hidden = true;
    var c = { role: "", level: "", skills: {} };
    var h = el("div", "create__head");
    h.append(el("h2", null, "Build your resume"), el("p", "muted", "Three short steps. You can change everything afterwards, right in the preview."));
    box.appendChild(h);

    var s1 = el("div", "step"); s1.appendChild(el("h3", null, "1. What kind of job are you after?"));
    var roles = el("div", "pills"); Object.keys(ROLES).forEach(function (r) { roles.appendChild(pill(r, function (on) { c.role = r; single(roles, on); drawSkills(); })); });
    s1.appendChild(roles);
    s1.appendChild(el("h3", null, "Your experience"));
    var lv = el("div", "pills");
    [["fresher", "Student / fresher"], ["junior", "1–3 years"], ["mid", "3–7 years"], ["senior", "7+ years"]].forEach(function (x) { lv.appendChild(pill(x[1], function (on) { c.level = x[0]; single(lv, on); })); });
    s1.appendChild(lv);

    var s2 = el("div", "step"); s2.appendChild(el("h3", null, "2. Skills you really have"));
    s2.appendChild(el("p", "muted", "Pick only what you could talk about in an interview."));
    var sk = el("div", "pills"); s2.appendChild(sk);
    var more = el("input", "field"); more.placeholder = "Other skills, comma separated"; s2.appendChild(more);
    function drawSkills() {
      sk.textContent = "";
      (ROLES[c.role] || []).forEach(function (s) { sk.appendChild(pill(s, function (on) { if (on) c.skills[s] = 1; else delete c.skills[s]; }, true)); });
    }

    var s3 = el("div", "step"); s3.appendChild(el("h3", null, "3. The basics"));
    var g = el("div", "grid2");
    var f = {};
    [["name", "Full name"], ["headline", "Headline, e.g. Data Analyst"], ["email", "Email"], ["phone", "Phone"], ["city", "City, Country"], ["linkedin", "LinkedIn URL"]].forEach(function (x) { f[x[0]] = el("input", "field"); f[x[0]].placeholder = x[1]; f[x[0]].setAttribute("aria-label", x[1]); g.appendChild(f[x[0]]); });
    if (st.user && st.user.name) f.name.value = st.user.name; if (st.user && st.user.email) f.email.value = st.user.email;
    s3.appendChild(g);
    s3.appendChild(el("h3", null, "Latest education"));
    var g2 = el("div", "grid2");
    [["school", "College / university"], ["degree", "Degree, e.g. B.Tech Computer Science"], ["edates", "Years, e.g. 2021 – 2025"], ["grade", "CGPA / GPA (optional)"]].forEach(function (x) { f[x[0]] = el("input", "field"); f[x[0]].placeholder = x[1]; f[x[0]].setAttribute("aria-label", x[1]); g2.appendChild(f[x[0]]); });
    s3.appendChild(g2);
    s3.appendChild(el("h3", null, "Latest job, internship or project"));
    var g3 = el("div", "grid2");
    [["title", "Title, e.g. Data Analyst Intern"], ["org", "Company or project name"], ["jdates", "Dates, e.g. Jun 2024 – Present"], ["where", "City or Remote"]].forEach(function (x) { f[x[0]] = el("input", "field"); f[x[0]].placeholder = x[1]; f[x[0]].setAttribute("aria-label", x[1]); g3.appendChild(f[x[0]]); });
    s3.appendChild(g3);
    var bl = el("textarea", "field field--area"); bl.rows = 4; bl.placeholder = "What you did, one per line. Start with a verb and add a number:\nBuilt a Power BI dashboard used by 30 managers\nCut report time from 3 hours to 20 minutes with Python";
    s3.appendChild(bl);

    var go = el("button", "btn btn--solid", "Make my resume"); go.type = "button";
    var back = el("button", "btn", "Back"); back.type = "button";
    back.addEventListener("click", function () { box.hidden = true; $("start").hidden = false; });
    var row = el("div", "row"); row.append(back, go);
    box.append(s1, s2, s3, row);
    go.addEventListener("click", function () {
      if (!f.name.value.trim()) { toast("Add your name first."); f.name.focus(); return; }
      var skills = Object.keys(c.skills).concat(more.value.split(",").map(function (x) { return x.trim(); }).filter(Boolean));
      var R = { name: f.name.value.trim(), headline: f.headline.value.trim(), contact: [f.email.value, f.phone.value, f.city.value, f.linkedin.value].map(function (x) { return x.trim(); }).filter(Boolean), sections: [], kind: "new" };
      var sec = function (key, type, title) { var s = { id: key + "-" + Math.random().toString(36).slice(2, 7), key: key, type: type, title: title, text: "", entries: [], items: [] }; R.sections.push(s); return s; };
      var fresher = c.level === "fresher" || !c.level;
      sec("summary", "text", "Summary").text = "";
      var job = { title: f.title.value.trim(), org: f.org.value.trim(), where: f.where.value.trim(), dates: f.jdates.value.trim(), bullets: bl.value.split("\n").map(function (x) { return x.replace(/^[\s•\-*]+/, "").trim(); }).filter(Boolean).map(function (t) { return { t: t }; }) };
      var edu = { title: f.degree.value.trim(), org: f.school.value.trim(), where: "", dates: f.edates.value.trim(), bullets: f.grade.value.trim() ? [{ t: (/gpa|cgpa|%/i.test(f.grade.value) ? "" : "CGPA: ") + f.grade.value.trim(), plain: true }] : [] };
      var isProject = /project/i.test(job.title + job.org) || (fresher && !/intern|analyst|engineer|developer|associate|manager/i.test(job.title));
      if (fresher) {
        sec("education", "entries", "Education").entries.push(edu);
        sec("skills", "list", "Skills").items.push({ label: "Skills", value: skills.join(", ") });
        sec(isProject ? "projects" : "experience", "entries", isProject ? "Projects" : "Experience").entries.push(job);
        if (!isProject) sec("projects", "entries", "Projects");
      } else {
        sec("experience", "entries", "Experience").entries.push(job);
        sec("skills", "list", "Skills").items.push({ label: "Skills", value: skills.join(", ") });
        sec("education", "entries", "Education").entries.push(edu);
      }
      R.sections.forEach(function (s) { if (s.type === "entries") s.entries = s.entries.filter(function (e) { return e.title || e.org || e.bullets.length; }); });
      flush(); freshBase();
      A.del("data/original").catch(function () {});
      st.src = { kind: "new", warn: {}, pages: null, chars: 9999 }; st.base = R; st.R = clone(R); st.tpl = st.baseTpl = fresher ? "fresher" : "modern"; st.history = []; st.answers = {};
      box.hidden = true;
      status(saveBase()); showResume(); setEdit(true);
      toast("Done. Click any text in the preview to change it.");
    });
  }
  function pill(text, fn, multi) {
    var b = el("button", "pill", text); b.type = "button"; b.setAttribute("aria-pressed", "false");
    b.addEventListener("click", function () { var on = b.getAttribute("aria-pressed") !== "true"; if (!multi) on = true; b.setAttribute("aria-pressed", on ? "true" : "false"); fn(on ? b : null); });
    return b;
  }
  function single(box, on) { Array.prototype.forEach.call(box.children, function (c) { if (c !== on) c.setAttribute("aria-pressed", "false"); }); }

  // ---------- the working view ----------
  function showResume() {
    var has = !!st.R;
    $("start").hidden = has || !$("create").hidden; $("work").hidden = !has;
    if (!has) return;
    fillTemplates(); $("paper-size").value = st.paper;
    drawTarget(); retarget();
  }

  function fillTemplates() {
    var sel = $("tpl"); sel.textContent = "";
    S.TEMPLATES.forEach(function (t) {
      if (t.id === "own" && st.src.kind !== "docx") return;
      var o = el("option", null, t.name); o.value = t.id; sel.appendChild(o);
    });
    if (st.tpl === "own" && st.src.kind !== "docx") st.tpl = "mit";
    sel.value = st.tpl;
    $("tpl-note").textContent = st.tpl === "own" ? "This preview is approximate. The Word download keeps your file's own fonts, colours and layout, with only your accepted changes." : st.src.kind === "pdf" ? "A PDF's own design can't be edited in the browser, so it's shown in a template. To keep your exact design, upload the Word (.docx) version." : "";
  }
  $("tpl").addEventListener("change", function () { st.tpl = $("tpl").value; if (!st.target) st.baseTpl = st.tpl; fillTemplates(); draw(); saveSoon(); });
  $("tpl-all").addEventListener("click", function () { gallery(); });
  $("paper-size").addEventListener("change", function () { st.paper = $("paper-size").value; draw(); saveSoon(); if (st.target) status(saveBase()); });

  function gallery() {
    modal(function (b) {
      b.appendChild(el("h2", "modal__title", "Choose a look (optional)"));
      b.appendChild(el("p", "modal__lede", "Every template is one column of plain text, which is what resume software reads most reliably. Keep your own format if you like it."));
      var g = el("div", "gallery");
      S.TEMPLATES.forEach(function (t) {
        if (t.id === "own" && st.src.kind !== "docx") return;
        var card = el("button", "gcard" + (t.id === st.tpl ? " is-on" : "")); card.type = "button";
        var thumb = el("div", "gcard__thumb"), page = el("div", "paper paper--thumb");
        if (t.id === "own") { thumb.classList.add("gcard__thumb--own"); thumb.appendChild(el("span", null, "Your Word file, exactly as you designed it")); }
        else { page.appendChild(S.render(st.R, t.id)); thumb.appendChild(page); }
        card.append(thumb, el("b", null, t.name), el("span", null, t.note));
        card.addEventListener("click", function () { st.tpl = t.id; if (!st.target) st.baseTpl = t.id; fillTemplates(); draw(); saveSoon(); closeModal(); });
        g.appendChild(card);
      });
      b.appendChild(g);
      b.parentNode.classList.add("modal__box--wide");
      setTimeout(function () { b.parentNode.scrollTop = 0; }, 0);
    });
  }

  // which resume the view shows: the base one, or a bucket's own version
  function drawTarget() {
    var sel = $("target"); sel.textContent = "";
    var o = el("option", null, "No job yet: general check"); o.value = ""; sel.appendChild(o);
    st.buckets.forEach(function (b) { var x = el("option", null, b.name + " (" + b.jobs.length + " job" + (b.jobs.length === 1 ? "" : "s") + ")"); x.value = b.id; sel.appendChild(x); });
    sel.value = st.target;
    drawFor();
  }
  $("target").addEventListener("change", function () { st.target = $("target").value; drawFor(); retarget(); });
  $("add-job").addEventListener("click", function () { tab("buckets"); $("job-link").focus(); });

  var retargetN = 0;
  function retarget() {
    var a = document.activeElement; if (a && a.dataset && a.dataset.f && paper.contains(a)) { commit(a); a.blur(); }
    flush();
    var n = ++retargetN;
    var b = bucket(st.target);
    st.R = b && b.R ? clone(b.R) : clone(st.base);
    st.tpl = b ? (b.tpl || st.baseTpl || st.tpl) : (st.baseTpl || st.tpl);
    st.history = []; st.skipped = {};
    draw(); // so nothing is typed into the old version's preview
    $("version").textContent = b ? "Version for " + b.name : "Main resume";
    $("reset-v").hidden = !b; $("reset-sep").hidden = !b;
    fillTemplates();
    st.kws = null; st.match = null;
    if (!b || !b.jobs.length) { analyse(); return; }
    $("match-card").hidden = false; $("match-for").textContent = b.name; $("match-n").textContent = ""; $("match-sum").textContent = "Reading the job" + (b.jobs.length > 1 ? "s" : "") + "…"; $("match-note").textContent = ""; $("kw").textContent = ""; $("kw-tip").textContent = "";
    Promise.all(b.jobs.map(function (j) { return j.board === "text" ? Promise.resolve(j.text ? j : null) : fetchJob(j.key).catch(function () { return null; }); })).then(function (list) {
      if (n !== retargetN) return;
      var got = list.filter(Boolean);
      var all = {}, level = 9;
      got.forEach(function (j) {
        level = Math.min(level, S.jobLevel(j.title));
        S.jobKeywords(j.text, j.title).forEach(function (k) {
          var a = all[k.label] || (all[k.label] = { label: k.label, d: k.d, must: false, count: 0, jobs: 0 });
          a.must = a.must || k.must; a.count += k.count; a.jobs++;
        });
      });
      var kws = Object.keys(all).map(function (k) { return all[k]; });
      var min = got.length >= 4 ? 2 : 1;
      kws = kws.filter(function (k) { return k.jobs >= min; }).sort(function (a, b) { return (b.jobs - a.jobs) || (b.must - a.must) || (b.count - a.count); }).slice(0, 30);
      st.kws = kws; st.jobsRead = got.length; st.level = level === 9 ? 3 : level;
      analyse();
    });
  }

  function analyse() {
    st.match = st.kws ? S.match(st.R, st.kws) : null;
    var b = bucket(st.target);
    // checks: what software needs to read the file, then how it reads to a person. No score.
    var all = S.checks(st.src, st.R, { level: st.level });
    var drawChecks = function (listId, group) {
      var cl = $(listId); cl.textContent = "";
      var mine = all.filter(function (c) { return c.group === group; });
      mine.forEach(function (c, i) {
        var li = el("li", "check check--" + c.level);
        li.style.animationDelay = i * 40 + "ms";
        var ic = el("span", "check__ic", c.level === "ok" ? "✓" : c.level === "warn" ? "!" : "✕"); ic.setAttribute("aria-hidden", "true");
        var tx = el("div"); tx.append(el("b", null, c.title), el("p", null, c.detail));
        li.append(ic, el("span", "vh", c.level === "ok" ? "Fine: " : "To fix: "), tx); cl.appendChild(li);
      });
      return mine;
    };
    var read = drawChecks("checks", "read"), write = drawChecks("wchecks", "write");
    var fix = read.filter(function (c) { return c.level !== "ok"; }).length;
    $("read-sum").textContent = fix ? fix + " thing" + (fix === 1 ? "" : "s") + " to fix" : "Yes";
    $("read-sum").className = "badge " + (fix ? "badge--warn" : "badge--ok");
    var tips = write.filter(function (c) { return c.level !== "ok"; }).length;
    $("write-card").hidden = !write.length;
    $("write-sum").textContent = tips ? tips + " tip" + (tips === 1 ? "" : "s") : "Looks good";
    $("write-sum").className = "badge " + (tips ? "badge--warn" : "badge--ok");

    // keywords
    if (st.match) {
      $("match-card").hidden = false;
      var have = st.match.filter(function (k) { return k.has; }).length;
      $("match-for").textContent = b ? b.name : "this job";
      $("match-n").textContent = have + " of " + st.match.length;
      $("match-sum").textContent = "skills " + (st.jobsRead > 1 ? "these " + st.jobsRead + " jobs ask for" : "this job asks for") + " are in your resume.";
      $("match-note").textContent = "A count, not a score. These are the words the posting" + (st.jobsRead > 1 ? "s use" : " uses") + ", so they're the likely ones a recruiter searches for.";
      var kw = $("kw"); kw.textContent = "";
      st.match.forEach(function (k) {
        var s = el("span", "kw " + (k.has ? (k.proof ? "kw--proof" : "kw--listed") : "kw--miss"), k.label);
        s.title = k.has ? (k.proof ? "Shown in your experience or projects" : "Only in your skills list. A bullet that uses it is stronger.") : "Not in your resume";
        if (st.jobsRead > 1 && k.jobs) s.appendChild(el("small", null, " " + k.jobs + "/" + st.jobsRead));
        kw.appendChild(s);
      });
      var listed = st.match.filter(function (k) { return k.has && !k.proof && k.must; }).map(function (k) { return k.label; });
      $("kw-tip").textContent = listed.length ? "Tip: " + listed.slice(0, 4).join(", ") + (listed.length > 4 ? "…" : "") + (listed.length === 1 ? " is only in your skills list. If you used it in a job or project, say so in that bullet: recruiters trust that more than a list." : " are only in your skills list. If you used them in a job or project, say so in that bullet: recruiters trust that more than a list.") : "";
    } else $("match-card").hidden = !(b && b.jobs.length);

    // questions
    // "yes" elsewhere but missing in this version: ask again so it can be added here too
    var qs = S.questions(st.match).filter(function (k) { return !st.answers[k.label] || st.answers[k.label] === "yes"; });
    $("ask-card").hidden = !qs.length;
    var ask = $("ask"); ask.textContent = "";
    qs.forEach(function (k) {
      var li = el("li", "ask");
      li.appendChild(el("span", "ask__q", "Have you worked with " + k.label + "?"));
      var g = el("div", "ask__a");
      [["yes", "Yes, add it"], ["learning", "Learning it"], ["no", "No"]].forEach(function (x) {
        var btn = el("button", "btn btn--sm" + (x[0] === "yes" ? " btn--solid" : ""), x[1]); btn.type = "button";
        btn.addEventListener("click", function () {
          if (li.classList.contains("is-gone")) return; // a double click
          Array.prototype.forEach.call(li.querySelectorAll("button"), function (y) { y.disabled = true; });
          st.answers[k.label] = x[0]; saveAnswers();
          if (x[0] === "yes") { snapshot(); S.addSkill(st.R, k.label); toast(k.label + " added to your skills. Add a bullet that shows where you used it, if you can."); draw(); saveSoon(); }
          else learnModal(k.label, x[0]);
          li.classList.add("is-gone"); setTimeout(function () { analyse(); }, 250);
        });
        g.appendChild(btn);
      });
      var how = el("button", "linkbtn ask__learn", "How long to learn it?"); how.type = "button";
      how.addEventListener("click", function () { learnModal(k.label); });
      li.appendChild(g); li.appendChild(how); ask.appendChild(li);
    });

    // suggestions
    var sg = S.suggest(st.R, st.match, st.match ? { level: st.level } : null).filter(function (s) { return !st.skipped[key(s)]; });
    var box = $("sugs"); box.textContent = "";
    $("sug-n").textContent = sg.length ? sg.length : "";
    if (!sg.length) box.appendChild(el("p", "muted", st.match ? "Nothing left to suggest for this job." : "Nothing to suggest yet. Add a job to a bucket to get suggestions for it."));
    sg.forEach(function (s, i) {
      var c = el("div", "sug"); c.style.animationDelay = i * 50 + "ms";
      c.appendChild(el("b", "sug__t", s.title));
      c.appendChild(el("p", "sug__why", s.why));
      if (s.before || s.after) {
        var d = el("div", "diff");
        if (s.before) d.appendChild(el("p", "diff__a", s.before));
        if (s.after) d.appendChild(el("p", "diff__b", s.after));
        c.appendChild(d);
      }
      var row = el("div", "row");
      var ok = el("button", "btn btn--sm btn--solid", "Accept"), no = el("button", "btn btn--sm", "Skip"); ok.type = no.type = "button";
      ok.addEventListener("click", function () { if (c.classList.contains("is-gone")) return; ok.disabled = no.disabled = true; sg = sg.filter(function (x) { return x !== s; }); snapshot(); s.apply(st.R); c.classList.add("is-gone"); setTimeout(function () { draw(); analyse(); saveSoon(); }, 220); });
      no.addEventListener("click", function () { if (c.classList.contains("is-gone")) return; ok.disabled = no.disabled = true; sg = sg.filter(function (x) { return x !== s; }); st.skipped[key(s)] = 1; c.classList.add("is-gone"); setTimeout(analyse, 220); });
      row.append(ok, no); c.appendChild(row); box.appendChild(c);
    });
    $("sug-all").hidden = sg.length < 2;
    $("sug-all").onclick = function () { if (!sg.length) return; var all = sg; sg = []; snapshot(); all.forEach(function (s) { s.apply(st.R); }); draw(); analyse(); saveSoon(); toast("Applied " + all.length + " suggestions. Undo brings them back."); };
    draw();
  }
  function key(s) { return s.kind + ":" + s.title + ":" + (s.before || "").slice(0, 40); }

  // ---------- preview ----------
  var paper = $("paper");
  function draw() {
    if (!st.R) return;
    var a = document.activeElement;
    if (a && a.dataset && a.dataset.f && paper.contains(a)) commit(a); // keep what's being typed
    paper.textContent = "";
    var tpl = st.tpl === "own" ? "own" : st.tpl;
    var cv = S.render(st.R, tpl, { edit: st.editing });
    paper.className = "paper paper--" + st.paper + (st.editing ? " is-editing" : "");
    paper.appendChild(cv);
    if (st.editing) editable(cv);
    $("undo").disabled = !st.history.length;
    fit();
  }
  function fit() {
    var wrap = $("paper-wrap"); if (!wrap.offsetWidth) return;
    var P = S.PAPER[st.paper], sc = Math.min(1, wrap.clientWidth / P[0]);
    // on a phone the shrunk page is too small to edit: edit at full size and scroll sideways
    if (st.editing && sc < .7) sc = 1;
    wrap.style.overflowX = sc === 1 && wrap.clientWidth < P[0] ? "auto" : "";
    paper.style.width = P[0] + "px"; paper.style.transform = "scale(" + sc + ")";
    var h = Math.max(P[1], paper.scrollHeight);
    wrap.style.height = h * sc + "px";
    var inner = P[1] - 96, pages = Math.max(1, Math.ceil((paper.scrollHeight - 96) / inner));
    paper.style.setProperty("--page", P[1] + "px");
    $("pages").textContent = pages === 1 ? "Fits on 1 page" : "About " + pages + " pages" + (pages > 1 && st.level && st.level <= 2 ? " (one page is expected for entry-level jobs)" : "");
    $("pages").className = "pages" + (pages > 2 || (pages > 1 && st.level && st.level <= 2) ? " pages--warn" : "");
  }
  window.addEventListener("resize", function () { clearTimeout(fit.t); fit.t = setTimeout(fit, 120); });

  // ---------- editing in the preview ----------
  $("edit").addEventListener("click", function () { setEdit(!st.editing); });
  function setEdit(on) {
    st.editing = on;
    editUi();
    draw();
  }
  function editUi() {
    var on = st.editing;
    $("edit").setAttribute("aria-pressed", on ? "true" : "false");
    $("edit").textContent = on ? "✓ Done editing" : "✎ Edit";
    $("edit-tip").hidden = !on;
  }
  function editable(cv) {
    Array.prototype.forEach.call(cv.querySelectorAll("[data-f]"), function (n) {
      n.contentEditable = "true"; n.spellcheck = true;
      n.addEventListener("focus", function () { n.dataset.before = n.textContent; n.dataset.snapped = ""; });
      n.addEventListener("input", function () { clearTimeout(n.t); n.t = setTimeout(function () { commit(n, true); }, 400); });
      n.addEventListener("keydown", function (e) {
        if (e.key === "Enter" && /:b:\d+$/.test(n.dataset.f)) { e.preventDefault(); commit(n); addBullet(n.dataset.f); }
        else if (e.key === "Enter") { e.preventDefault(); n.blur(); }
      });
      n.addEventListener("paste", function (e) { e.preventDefault(); document.execCommand("insertText", false, (e.clipboardData || window.clipboardData).getData("text").replace(/\s+/g, " ")); });
      n.addEventListener("blur", function () { commit(n); });
    });
    // controls: add a bullet, an entry, a line; move or remove a section
    Array.prototype.forEach.call(cv.querySelectorAll(".cv__sec"), function (sec) {
      var s = S.find(st.R, sec.dataset.id); if (!s) return;
      var bar = el("div", "edbar");
      bar.append(mini("↑", "Move section up", function () { move(s, -1); }), mini("↓", "Move section down", function () { move(s, 1); }), mini("✕", "Remove section", function () { snapshot(); st.R.sections.splice(st.R.sections.indexOf(s), 1); draw(); analyse(); saveSoon(); }));
      sec.insertBefore(bar, sec.firstChild);
      if (s.type === "entries") {
        Array.prototype.forEach.call(sec.querySelectorAll(".cv__entry"), function (box, k) {
          var add = mini("+ bullet", "Add a bullet", function () { snapshot(); s.entries[k].bullets.push({ t: "" }); draw(); focusLast(s.id, k); });
          var rm = mini("remove", "Remove this entry", function () { snapshot(); s.entries.splice(k, 1); draw(); analyse(); saveSoon(); });
          var r = el("div", "edrow"); r.append(add, rm); box.appendChild(r);
        });
        sec.appendChild(mini("+ add " + (s.key === "education" ? "education" : s.key === "projects" ? "project" : "entry"), "Add", function () { snapshot(); s.entries.push({ title: "Title", org: "Organisation", where: "", dates: "", bullets: [{ t: "" }] }); draw(); }));
      } else if (s.type === "list") sec.appendChild(mini("+ add line", "Add", function () { snapshot(); s.items.push({ label: "", value: "" }); draw(); }));
    });
    var addSec = el("div", "edrow edrow--sec");
    addSec.appendChild(el("span", "muted", "Add a section: "));
    [["summary", "text", "Summary"], ["experience", "entries", "Experience"], ["projects", "entries", "Projects"], ["education", "entries", "Education"], ["skills", "list", "Skills"], ["certifications", "list", "Certifications"], ["awards", "list", "Achievements"], ["leadership", "entries", "Leadership & Activities"]].forEach(function (x) {
      if (st.R.sections.some(function (s) { return s.key === x[0]; })) return;
      addSec.appendChild(mini(x[2], "Add " + x[2], function () { snapshot(); st.R.sections.push({ id: x[0] + "-" + Math.random().toString(36).slice(2, 7), key: x[0], type: x[1], title: x[2], text: x[1] === "text" ? "" : "", entries: x[1] === "entries" ? [{ title: "Title", org: "", where: "", dates: "", bullets: [{ t: "" }] }] : [], items: x[1] === "list" ? [{ label: "", value: "" }] : [] }); draw(); }));
    });
    var c = el("p", "cv__contact edrow"); c.appendChild(mini("+ contact (email, phone, link)", "Add contact", function () { snapshot(); st.R.contact.push("new"); if (st.R.contactIds) st.R.contactIds.push(-1); draw(); }));
    cv.querySelector(".cv__head").appendChild(c);
    cv.appendChild(addSec);
  }
  function mini(t, label, fn) { var b = el("button", "mini", t); b.type = "button"; b.title = label; b.setAttribute("aria-label", label); b.contentEditable = "false"; b.addEventListener("mousedown", function (e) { e.preventDefault(); });
    b.addEventListener("click", function () { var a = document.activeElement; if (a && a.dataset && a.dataset.f && paper.contains(a)) commit(a); fn(); });
    return b; }
  function focusLast(id, k) { var n = paper.querySelectorAll('[data-f^="s:' + id + ':e:' + k + ':b:"]'); if (n.length) n[n.length - 1].focus(); }
  function move(s, d) { var i = st.R.sections.indexOf(s), j = i + d; if (j < 0 || j >= st.R.sections.length) return; snapshot(); st.R.sections.splice(i, 1); st.R.sections.splice(j, 0, s); draw(); analyse(); saveSoon(); }
  function addBullet(path) {
    var p = path.split(":"), s = S.find(st.R, p[1]), k = +p[3], j = +p[5];
    snapshot(); s.entries[k].bullets.splice(j + 1, 0, { t: "" }); draw();
    var n = paper.querySelector('[data-f="s:' + p[1] + ':e:' + k + ':b:' + (j + 1) + '"]'); if (n) n.focus();
  }
  // live: while typing, so nothing is lost if the tab closes; an emptied field is removed only on blur
  function commit(n, live) {
    clearTimeout(n.t);
    var v = n.textContent.replace(/\s+/g, " ").trim(), p = n.dataset.f.split(":");
    if (n.dataset.before === n.textContent) return;
    if (live && !v) return;
    n.dataset.before = n.textContent;
    if (!n.dataset.snapped) { snapshot(); n.dataset.snapped = live ? "1" : ""; }
    var R = st.R;
    if (p[0] === "name") R.name = v;
    else if (p[0] === "headline") R.headline = v === "Headline (optional)" ? "" : v;
    else if (p[0] === "contact") { if (v) R.contact[+p[1]] = v; else { R.contact.splice(+p[1], 1); if (R.contactIds) R.contactIds.splice(+p[1], 1); draw(); } }
    else if (p[0] === "s") {
      var s = S.find(R, p[1]); if (!s) return;
      if (p[2] === "title") s.title = v;
      else if (p[2] === "text") s.text = v;
      else if (p[2] === "i") { var c = v.match(/^([^:]{1,40}):\s*(.*)$/); var it = s.items[+p[3]]; if (!v) { s.items.splice(+p[3], 1); draw(); } else if (c) { it.label = c[1].trim(); it.value = c[2]; } else { it.label = ""; it.value = v; } }
      else if (p[2] === "e") {
        var e = s.entries[+p[3]]; if (!e) return;
        if (p[4] === "b") { if (!v) { e.bullets.splice(+p[5], 1); draw(); } else e.bullets[+p[5]].t = v; }
        else e[p[4]] = v;
      }
    }
    clearTimeout(commit.t); commit.t = setTimeout(analyseQuiet, 600);
    saveSoon();
  }
  // re-check without redrawing the preview (keeps the cursor where it is)
  function analyseQuiet() { var e = st.editing; var a = document.activeElement; if (a && a.isContentEditable) return; analyse(); st.editing = e; }

  function snapshot() { st.history.push(JSON.stringify(st.R)); if (st.history.length > 40) st.history.shift(); $("undo").disabled = false; }
  $("undo").addEventListener("click", function () { if (!st.history.length) return; st.R = JSON.parse(st.history.pop()); draw(); analyse(); saveSoon(); });
  $("reset-v").addEventListener("click", function () {
    var b = bucket(st.target); if (!b) return;
    flush(); snapshot(); st.R = clone(st.base); delete b.R; saveBucket(b);
    draw(); analyse(); toast("Back to your main resume for this bucket. Undo brings your changes back.");
  });
  $("replace").addEventListener("click", function () { $("work").hidden = true; $("start").hidden = false; $("create").hidden = true; });

  // ---------- saving ----------
  // remembers which version the change belongs to, so switching quickly can't misfile it
  var pending = null;
  function saveSoon() {
    pending = { target: st.target, R: st.R, tpl: st.tpl };
    clearTimeout(saveSoon.t); saveSoon.t = setTimeout(flush, 800); $("saved").textContent = "Saving…";
  }
  function flush() {
    clearTimeout(saveSoon.t);
    var w = pending; pending = null;
    if (syncing) { pending = w; return; } // kept; sent once the account check is done
    if (!w || st.blocked) return;
    var b = bucket(w.target), p;
    if (w.target && !b) return;
    if (b) {
      // a bucket keeps its own copy only once it differs from the main resume
      if (JSON.stringify(w.R) === JSON.stringify(st.base)) delete b.R; else b.R = clone(w.R);
      b.tpl = w.tpl; p = saveBucket(b);
    } else { st.base = clone(w.R); st.baseTpl = w.tpl; p = saveBase(); }
    Promise.resolve(p).then(function () { $("saved").textContent = savedMsg(); }, function (e) { $("saved").textContent = failMsg(e); });
  }
  function leaving() { var a = document.activeElement; if (a && a.dataset && a.dataset.f && paper.contains(a)) commit(a, true); flush(); }
  window.addEventListener("pagehide", leaving);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") leaving(); });
  // every write says whether it worked
  function status(p) {
    $("saved").textContent = "Saving…";
    return Promise.resolve(p).then(function (v) { $("saved").textContent = savedMsg(); return v; }, function (e) { $("saved").textContent = failMsg(e); if (!e || !e.browserOnly) toast("Not saved: " + ((e && e.message) || "error") + "."); });
  }
  function savedMsg() { return A && A.where() === "account" ? "Saved to your account" : "Saved in this browser"; }
  // a change that reached this browser but not the account is not lost: it goes with the next one that gets through
  function failMsg(e) { return e && e.browserOnly ? "Saved in this browser. Your account couldn't be reached; it gets this with your next change." : "Not saved: " + ((e && e.message) || "error"); }
  function saveAnswers() { A.put("data/answers", { json: JSON.stringify(st.answers) }).catch(function () {}); }
  function saveBase() {
    if (st.blocked || syncing) return Promise.reject(new Error("your saved resume is still loading"));
    var s = st.src || {};
    return A.put("data/resume", { json: JSON.stringify({ R: st.base, tpl: st.baseTpl || st.tpl, paper: st.paper, kind: s.kind, warn: s.warn, pages: s.pages, chars: s.chars, srcId: s.id || null }) });
  }

  // ---------- downloads ----------
  $("dl").addEventListener("click", function () {
    modal(function (b) {
      b.appendChild(el("h2", "modal__title", "Download"));
      var name = (st.R.name || "Resume").replace(/[^\w\- ]+/g, "").trim() || "Resume";
      var bk = bucket(st.target), suffix = bk ? " - " + bk.name.replace(/[^\w\- ]+/g, "") : "";
      var opts = el("div", "dlopts");
      var tpl = S.TEMPLATES.filter(function (t) { return t.id === st.tpl; })[0];
      if (st.src.kind === "docx" && st.src.xml) {
        var ex; try { ex = S.exportDocx(st.src, st.R); } catch (e) { ex = { gaps: ["your changes (the Word file couldn't be rebuilt: " + e.message + ")"] }; }
        opts.appendChild(dlopt("Word (.docx), your own format", "Your file with your changes, same fonts and layout. To make a PDF: open it in Word or Google Docs → File → Download / Save as → PDF.", function () {
          try { S.download(S.exportDocx(st.src, st.R).blob, name + suffix + ".docx"); after(); }
          catch (e) { toast("The Word file couldn't be rebuilt (" + e.message + "). Use a PDF below instead."); }
        }));
        if (ex.gaps.length) opts.appendChild(el("p", "fine warnline", "Not in the Word file: " + ex.gaps.slice(0, 5).join("; ") + (ex.gaps.length > 5 ? "…" : "") + ". Add those in Word yourself, or use a PDF template below, which has everything."));
      }
      else if (st.src.kind === "docx") opts.appendChild(el("p", "fine", st.src.files === undefined && st.src.id && !st.src.storeFailed ? "Your original Word file is still loading, or wasn't stored (files over 700 KB aren't). Wait a moment and open Download again, or upload the file again." : "Your original Word file isn't stored, so it can't be rebuilt in your own format. Upload it again to get the Word download."));
      opts.appendChild(dlopt("PDF" + (st.tpl === "own" ? " (MIT-style classic look)" : " (" + tpl.name + ")"), "A PDF with real, selectable text. Your browser's print window opens: choose \"Save as PDF\" (on iPhone: Share → Save to Files).", function () {
        S.print(st.R, st.tpl === "own" ? "mit" : st.tpl, st.paper, name + suffix); closeModal(); setTimeout(after, 1200);
      }));
      opts.appendChild(dlopt("Plain text", "For application forms that ask you to paste your resume.", function () {
        S.download(new Blob([S.plain(st.R)], { type: "text/plain" }), name + suffix + ".txt"); after();
      }));
      b.appendChild(opts);
    });
  });
  function dlopt(title, note, fn) { var x = el("button", "dlopt"); x.type = "button"; x.append(el("b", null, title), el("span", null, note)); x.addEventListener("click", fn); return x; }

  // after a download: did it help, and a tip if it did
  function after() {
    if (st.asked) { closeModal(); return; }
    st.asked = true;
    modal(function (b) {
      b.appendChild(el("h2", "modal__title", "Did this help?"));
      var row = el("div", "faces");
      [["yes", "😊", "Yes!"], ["meh", "😐", "Somewhat"], ["no", "🙁", "Not really"]].forEach(function (x) {
        var btn = el("button", "face"); btn.type = "button"; btn.append(el("span", "face__e", x[1]), el("span", null, x[2]));
        btn.addEventListener("click", function () { rate(b, x[0]); });
        row.appendChild(btn);
      });
      b.appendChild(row);
    });
  }
  // ratings are stored for people with an account; without one nothing is sent anywhere
  function rate(b, v) {
    if (st.user) A.put("feedback/" + Date.now(), { rating: v }).catch(function () {});
    else if (v !== "yes") { closeModal(); toast("Thanks for telling us."); return; }
    b.textContent = "";
    if (v === "yes") {
      b.appendChild(el("h2", "modal__title", "Glad it helped!"));
      b.appendChild(el("p", "modal__lede", "Fledgeboard is free and built by one person. If it saved you time, a small tip keeps it running. Totally optional."));
      var row = el("div", "row row--center");
      if (/^[\w.\-]+@[\w.\-]+$/.test(CFG.upiId || "")) {
        var up = el("a", "btn btn--solid", "Tip with UPI"); up.href = "upi://pay?pa=" + encodeURIComponent(CFG.upiId) + "&pn=" + encodeURIComponent(CFG.upiName || "") + "&cu=INR&tn=" + encodeURIComponent("Fledgeboard tip");
        row.appendChild(up);
      }
      if (/^https:\/\//.test(CFG.paypal || "")) { var pp = el("a", "btn", "PayPal"); pp.href = CFG.paypal; pp.target = "_blank"; pp.rel = "noopener"; row.appendChild(pp); }
      b.appendChild(row);
      if (CFG.upiId) {
        var q = el("div", "tipqr"); var img = el("img"); img.src = "../assets/upi-qr.png"; img.alt = "UPI QR code for " + CFG.upiId; img.width = 132; img.height = 132;
        q.append(img, el("span", null, "Scan with any UPI app · " + CFG.upiId)); b.appendChild(q);
      }
      b.appendChild(link("No thanks", closeModal));
    } else {
      b.appendChild(el("h2", "modal__title", "Thanks for telling us"));
      b.appendChild(el("p", "modal__lede", "What should be better? One line is plenty."));
      var t = el("textarea", "field field--area"); t.rows = 3; b.appendChild(t);
      var go = el("button", "btn btn--solid", "Send"); go.type = "button";
      go.addEventListener("click", function () { A.put("feedback/" + Date.now(), { rating: v, text: t.value.slice(0, 1000) }).catch(function () {}); closeModal(); toast("Thanks! Read and noted."); });
      b.appendChild(go);
    }
  }

  // ---------- jobs ----------
  function boardOf(url) {
    var m;
    if ((m = url.match(/greenhouse\.io\/(?:embed\/job_app\?for=)?([\w-]+)\/jobs\/(\d+)/))) return "greenhouse/" + m[1] + "/" + m[2];
    if ((m = url.match(/[?&]for=([\w-]+).*[?&]token=(\d+)/))) return "greenhouse/" + m[1] + "/" + m[2];
    if ((m = url.match(/jobs\.lever\.co\/([\w.-]+)\/([0-9a-f-]{36})/))) return "lever/" + m[1] + "/" + m[2];
    if ((m = url.match(/jobs\.ashbyhq\.com\/([\w.%-]+)\/([0-9a-f-]{36})/))) return "ashby/" + m[1] + "/" + m[2];
    return null;
  }
  function htmlText(html) {
    var doc = new DOMParser().parseFromString(html, "text/html"), out = "";
    var walk = function (n) {
      for (var c = n.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3) out += c.nodeValue;
        else if (c.nodeType === 1) {
          var t = c.tagName;
          if (t === "SCRIPT" || t === "STYLE") continue;
          if (t === "LI") out += "\n• ";
          else if (/^(P|DIV|H\d|UL|OL|BR|TR|SECTION)$/.test(t)) out += "\n";
          walk(c);
          if (/^(P|DIV|H\d|UL|OL|TR)$/.test(t)) out += "\n";
        }
      }
    };
    walk(doc.body);
    return out.replace(/[ \t\u00a0]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
  }
  function fetchJob(key) {
    if (st.jobs[key]) return Promise.resolve(st.jobs[key]);
    try { var c = JSON.parse(sessionStorage.getItem("fr_job:" + key)); if (c) { st.jobs[key] = c; return Promise.resolve(c); } } catch (e) {}
    var p = key.split("/"), board = p[0], slug = p[1], id = p.slice(2).join("/");
    var get = function (u) { return fetch(u).then(function (r) { if (!r.ok) throw new Error(r.status === 404 ? "the job is closed or gone" : "HTTP " + r.status); return r.json(); }); };
    var job;
    if (board === "greenhouse") job = get("https://boards-api.greenhouse.io/v1/boards/" + slug + "/jobs/" + id + "?questions=true").then(function (d) {
      var html = new DOMParser().parseFromString(d.content || "", "text/html").documentElement.textContent;
      return { key: key, board: board, title: d.title, company: d.company_name || slug, location: d.location && d.location.name, url: d.absolute_url, apply: d.absolute_url, text: htmlText(html),
        questions: (d.questions || []).map(function (q) { return { label: q.label, required: q.required, type: q.fields && q.fields[0] && q.fields[0].type }; }) };
    });
    else if (board === "lever") job = get("https://api.lever.co/v0/postings/" + slug + "/" + id).then(function (d) {
      var t = (d.descriptionPlain || "") + "\n" + (d.lists || []).map(function (l) { return l.text + "\n" + htmlText(l.content); }).join("\n") + "\n" + (d.additionalPlain || "");
      return { key: key, board: board, title: d.text, company: slug, location: d.categories && d.categories.location, url: d.hostedUrl, apply: d.applyUrl || d.hostedUrl, text: t };
    });
    else if (board === "ashby") job = get("https://api.ashbyhq.com/posting-api/job-board/" + slug).then(function (d) {
      var j = (d.jobs || []).filter(function (x) { return x.id === id; })[0];
      if (!j) throw new Error("the job is closed or gone");
      return { key: key, board: board, title: j.title, company: slug, location: j.location, url: j.jobUrl, apply: j.applyUrl || j.jobUrl, text: j.descriptionPlain || htmlText(j.descriptionHtml || "") };
    });
    else if (board === "text") return Promise.reject(new Error("missing pasted text"));
    else return Promise.reject(new Error("unknown job board"));
    return job.then(function (j) {
      j.company = prettyCo(j.company);
      st.jobs[key] = j;
      try { sessionStorage.setItem("fr_job:" + key, JSON.stringify(j)); } catch (e) {}
      return j;
    });
  }
  function prettyCo(s) { return /[A-Z ]/.test(s) ? s : s.replace(/[-_]+/g, " ").replace(/\b\w/g, function (c) { return c.toUpperCase(); }); }
  function slim(j) { return { key: j.key, title: j.title, company: j.company, url: j.url, board: j.board, text: j.board === "text" ? j.text : undefined }; }

  // a sensible bucket name for a job title
  function guessBucket(title) {
    var t = (title || "").toLowerCase();
    var rules = [[/data (?:analyst|analytics)|business analyst|bi analyst|analytics/, "Data & analytics"], [/data scien|machine learning|\bml\b|\bai\b|research scien/, "AI / ML"], [/data engineer/, "Data engineering"],
      [/front ?end|web developer|ui engineer/, "Frontend"], [/back ?end|platform|infrastructure|devops|sre|site reliability/, "Backend & infra"], [/software|engineer|developer|sde/, "Software engineering"],
      [/design|ux|ui\b/, "Design"], [/product manager|product owner|\bpm\b/, "Product"], [/sales|account executive|sdr|bdr|business development/, "Sales"], [/market|growth|seo|content/, "Marketing"],
      [/recruit|talent|people|\bhr|hris|payroll/, "People & recruiting"], [/support|customer success|solutions/, "Customer-facing"], [/financ|accounting|accountant|controller|fp&a|audit|tax|operations|\bops\b/, "Ops & finance"]];
    for (var i = 0; i < rules.length; i++) if (rules[i][0].test(t)) return rules[i][1];
    return "Other jobs";
  }

  // ---------- buckets ----------
  function bucket(id) { return st.buckets.filter(function (b) { return b.id === id; })[0]; }
  function newBucket(name) { var b = { id: "b" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name: name, jobs: [], made: Date.now() }; st.buckets.push(b); return b; }
  function saveBucket(b) { if (st.blocked || syncing) return Promise.reject(new Error("your saved resume is still loading")); var c = Object.assign({}, b); delete c.id; return A.put("versions/" + b.id, { kind: "bucket", json: JSON.stringify(c) }); }
  function dropBucket(b) {
    flush();
    st.buckets.splice(st.buckets.indexOf(b), 1);
    if (st.target === b.id) { st.target = ""; drawTarget(); if (st.R) retarget(); }
    return A.del("versions/" + b.id);
  }

  $("job-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var v = $("job-link").value.trim(); if (!v) return;
    var k = boardOf(v);
    var go = $("job-add");
    if (!k) {
      if (v.length > 300) { var j = { key: "text/" + Date.now(), board: "text", title: v.split("\n")[0].slice(0, 80), company: "Pasted job", text: v.slice(0, 30000) }; st.jobs[j.key] = j; addTo(j); }
      else $("job-msg").textContent = "That link isn't a Greenhouse, Lever or Ashby job. Paste the job description text instead (the whole thing).";
      return;
    }
    $("job-msg").textContent = "";
    busy(go, fetchJob(k)).then(addTo, function (x) { $("job-msg").textContent = "Couldn't read that job: " + x.message + "."; });
  });
  function addTo(j) {
    var sel = $("job-bucket").value || "__auto", b;
    if (sel === "__auto") { var n = guessBucket(j.title); b = st.buckets.filter(function (x) { return x.name === n; })[0] || newBucket(n); }
    else if (sel === "__new") { b = newBucket("New bucket " + (st.buckets.length + 1)); toast("Click the bucket's name to rename it."); }
    else b = bucket(sel);
    if (b.jobs.some(function (x) { return x.key === j.key; })) { toast("Already in " + b.name); return; }
    b.jobs.push(slim(j)); status(saveBucket(b));
    $("job-link").value = "";
    drawBuckets(); drawTarget();
    toast("Added to " + b.name);
  }

  // jobs starred on the job list (this browser), offered for import
  function starred() { try { return Object.keys(JSON.parse(localStorage.getItem("fr_saved")) || {}); } catch (e) { return []; } }
  $("import-stars").addEventListener("click", function () {
    var keys = starred().map(function (k) { return k.replace("#", "/"); });
    var have = {}; st.buckets.forEach(function (b) { b.jobs.forEach(function (j) { have[j.key] = 1; }); });
    keys = keys.filter(function (k) { return !have[k]; });
    if (!keys.length) { toast("No new starred jobs. Star jobs on the job list first (the ★ button)."); return; }
    var btn = $("import-stars");
    busy(btn, Promise.all(keys.map(function (k) { return fetchJob(k).catch(function () { return null; }); }))).then(function (list) {
      var n = 0;
      list.filter(Boolean).forEach(function (j) {
        var name = guessBucket(j.title), b = st.buckets.filter(function (x) { return x.name === name; })[0] || newBucket(name);
        b.jobs.push(slim(j)); n++;
      });
      st.buckets.forEach(saveBucket);
      drawBuckets(); drawTarget();
      var gone = list.length - n;
      toast("Sorted " + n + " job" + (n === 1 ? "" : "s") + " into " + st.buckets.length + " bucket" + (st.buckets.length === 1 ? "" : "s") + (gone ? ". " + gone + " are closed." : "."));
    });
  });

  function drawBuckets() {
    var sel = $("job-bucket"); sel.textContent = "";
    [["__auto", "Sort it for me"]].concat(st.buckets.map(function (b) { return [b.id, b.name]; })).concat([["__new", "New bucket…"]]).forEach(function (x) { var o = el("option", null, x[1]); o.value = x[0]; sel.appendChild(o); });
    $("stars-n").textContent = starred().length ? " (" + starred().length + " starred)" : "";
    var box = $("buckets"); box.textContent = "";
    $("bucket-sum").textContent = st.buckets.length ? "You need " + st.buckets.length + " resume version" + (st.buckets.length === 1 ? "" : "s") + ": one per bucket. Jobs in the same bucket ask for the same things." : "";
    if (!st.buckets.length) { box.appendChild(el("p", "none", "No buckets yet. Add a job link above, or import the jobs you starred.")); return; }
    st.buckets.forEach(function (b, i) {
      var c = el("div", "bucket"); c.style.animationDelay = i * 60 + "ms";
      var h = el("div", "bucket__head");
      var name = el("h3", null, b.name); name.contentEditable = "true"; name.spellcheck = false; name.title = "Click to rename";
      name.addEventListener("blur", function () { var v = name.textContent.trim().slice(0, 40); if (v && v !== b.name) { b.name = v; saveBucket(b); drawTarget(); } });
      name.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); name.blur(); } });
      h.appendChild(name);
      h.appendChild(el("span", "badge" + (b.R ? " badge--ok" : ""), b.R ? "Tailored version saved" : "Not tailored yet"));
      c.appendChild(h);
      var ul = el("ul", "bjobs");
      b.jobs.forEach(function (j, k) {
        var li = el("li");
        var a = el("a", null, j.title); a.href = web(j.url); a.target = "_blank"; a.rel = "noopener";
        li.append(a, el("span", "muted", " · " + j.company));
        var mv = el("select", "mini-sel"); mv.setAttribute("aria-label", "Move to bucket");
        var o0 = el("option", null, "Move…"); o0.value = ""; mv.appendChild(o0);
        st.buckets.forEach(function (x) { if (x !== b) { var o = el("option", null, x.name); o.value = x.id; mv.appendChild(o); } });
        mv.addEventListener("change", function () { var to = bucket(mv.value); if (!to) return; to.jobs.push(b.jobs.splice(k, 1)[0]); saveBucket(b); saveBucket(to); drawBuckets(); drawTarget(); });
        li.appendChild(mv);
        li.appendChild(mini("✕", "Remove from bucket", function () { b.jobs.splice(k, 1); saveBucket(b); drawBuckets(); drawTarget(); }));
        ul.appendChild(li);
      });
      c.appendChild(ul);
      var row = el("div", "row");
      var go = el("button", "btn btn--sm btn--solid", "Tailor my resume for these"); go.type = "button";
      go.addEventListener("click", function () {
        if (!st.base) { toast("Upload or create your resume first."); tab("resume"); return; }
        st.target = b.id; drawTarget(); tab("resume"); retarget();
      });
      var rm = el("button", "btn btn--sm btn--ghost", "Delete bucket"); rm.type = "button";
      rm.addEventListener("click", function () { if (rm.dataset.sure !== "1") { rm.dataset.sure = "1"; rm.textContent = "Click again to delete"; return; } dropBucket(b).then(function () { drawBuckets(); drawTarget(); }); });
      // the interview site asks for the bucket by id (see assets/handoff.js)
      var iv = el("a", "btn btn--sm btn--ghost", "Practise an interview for these");
      iv.href = "https://fledgeboard-interview.web.app/#/?bucket=" + encodeURIComponent(b.id); iv.target = "_blank"; iv.rel = "noopener";
      iv.title = "An interviewer asks what these jobs have in common, from your resume";
      row.append(go, iv, rm); c.appendChild(row);
      box.appendChild(c);
    });
  }

  // ---------- apply help ----------
  var BOARD = {
    greenhouse: { name: "Greenhouse", account: "No account needed.", steps: ["One page: name, email, phone and your resume upload. Some companies add a cover letter box and their own questions (listed below).", "Some forms show \"Autofill with MyGreenhouse\". It's an optional free account that remembers your details for the next Greenhouse application.", "Upload the version tailored for this bucket. PDF or Word both work."] },
    lever: { name: "Lever", account: "No account needed.", steps: ["Upload your resume first: Lever reads it and fills in your name, email and phone. Check those fields, it sometimes gets them wrong.", "Then your links (LinkedIn, GitHub, portfolio) and any extra questions the company added.", "Some Lever forms also offer \"Apply with LinkedIn\". Either way, attach your tailored resume."] },
    ashby: { name: "Ashby", account: "No account needed.", steps: ["Upload your resume first: Ashby autofills the form from it. Check every autofilled field.", "Then the company's own questions, which can include short essays.", "Ashby forms often ask for your LinkedIn URL, so have it ready."] },
    text: { name: "the company's site", account: "Check the careers page.", steps: ["Workday, iCIMS, Taleo and SuccessFactors usually make you create an account for each company. Use the same email as on your resume and save the password in a password manager.", "LinkedIn Easy Apply sends your LinkedIn profile with the resume you upload, so keep the two consistent.", "If the form asks you to paste your resume, use Download → Plain text."] }
  };
  function drawApply() {
    var box = $("apply"); box.textContent = "";
    var all = [];
    st.buckets.forEach(function (b) { b.jobs.forEach(function (j) { all.push([b, j]); }); });
    if (!all.length) { box.appendChild(el("p", "none", "Add jobs to a bucket first. Then this page tells you, job by job, how the company's application works.")); return; }
    all.forEach(function (x, i) {
      var b = x[0], j = x[1], info = BOARD[j.board] || BOARD.text;
      var c = el("details", "apply" + (j.applied ? " is-done" : "")); if (i === 0) c.open = true;
      var sm = el("summary");
      sm.append(el("b", null, j.title), el("span", "muted", " · " + j.company), el("span", "badge" + (j.applied ? " badge--ok" : ""), j.applied ? "Applied " + new Date(j.applied).toLocaleDateString() : b.name));
      c.appendChild(sm);
      var body = el("div", "apply__body");
      body.appendChild(el("p", "apply__acct", info.account + " The form is on " + info.name + "."));
      var ol = el("ol"); info.steps.forEach(function (s) { ol.appendChild(el("li", null, s)); }); body.appendChild(ol);
      var you = el("div", "copyrow");
      var R = b.R || st.base;
      if (R) {
        var mail = (R.contact || []).filter(function (c) { return /@/.test(c); })[0], tel = (R.contact || []).filter(function (c) { return /\d{3}.*\d{3}/.test(c) && !/@/.test(c); })[0], li = (R.contact || []).filter(function (c) { return /linkedin/i.test(c); })[0];
        [["Name", R.name], ["Email", mail], ["Phone", tel], ["LinkedIn", li]].forEach(function (f) { if (f[1]) you.appendChild(copyBtn(f[0], f[1])); });
        body.appendChild(el("p", "muted", "Copy into the form:")); body.appendChild(you);
      }
      var qbox = el("div", "qs"); body.appendChild(qbox);
      if (j.board === "greenhouse") fetchJob(j.key).then(function (full) {
        var std = /^(first name|last name|email|phone|resume\/cv|cover letter|linkedin profile|website)$/i;
        var qs = (full.questions || []).filter(function (q) { return !std.test(q.label.trim()); });
        if (!qs.length) return;
        qbox.appendChild(el("p", "muted", "This form also asks:"));
        var ul = el("ul", "qlist");
        qs.forEach(function (q) {
          var li = el("li"); li.appendChild(el("span", null, q.label.trim()));
          if (q.required) li.appendChild(el("span", "req", "required"));
          var tip = qtip(q.label, full);
          if (tip) li.appendChild(el("p", "qtip", tip));
          ul.appendChild(li);
        });
        qbox.appendChild(ul);
      }).catch(function () {});
      var row = el("div", "row");
      var open = el("a", "btn btn--solid", "Open the application ↗"); open.href = web(j.board === "ashby" && j.url ? j.url.replace(/\/?$/, "/application") : j.url); open.target = "_blank"; open.rel = "noopener";
      var done = el("button", "btn", j.applied ? "Not applied yet" : "I applied"); done.type = "button";
      done.addEventListener("click", function () { j.applied = j.applied ? null : Date.now(); saveBucket(b); drawApply(); if (j.applied) toast("Nice! Check your email for the confirmation (and spam)."); });
      row.append(open, done); body.appendChild(row);
      if (j.applied) body.appendChild(el("p", "fine", "After applying: a confirmation email usually arrives within minutes. If you hear nothing in 1–2 weeks, a short, polite note to the recruiter on LinkedIn is fine. Keep applying meanwhile."));
      c.appendChild(body); box.appendChild(c);
    });
  }
  function qtip(label, job) {
    var l = label.toLowerCase();
    if (/sponsor|visa|authori[sz]/.test(l)) return "Answer honestly. A wrong answer here can cancel an offer later.";
    if (/why .*\?|why do you want|why are you interested|what excites/.test(l)) return "Write 2–3 sentences yourself: one specific thing about " + job.company + "'s product or mission, and one piece of your experience that fits this role.";
    if (/salary|compensation|pay/.test(l)) return "Give a range based on the role's posted pay or market data. Many forms accept \"Open to discuss\".";
    if (/start|notice|earliest/.test(l)) return "Your real notice period. \"2 weeks\" or \"Immediately\" are common.";
    if (/relocat|in-?person|office|hybrid|on-?site/.test(l)) return "Answer for this job's location: " + (job.location || "check the posting") + ".";
    if (/hear about|source|referr/.test(l)) return "\"Company careers page\" is accurate if you found it here.";
    if (/ai policy|use of ai/.test(l)) return "Read the company's AI policy text on the form before answering.";
    if (/gender|race|ethnic|veteran|disabilit|pronoun/.test(l)) return "Voluntary. \"Decline to answer\" is always fine.";
    if (/linkedin|github|portfolio|website/.test(l)) return "Paste the full URL.";
    return "";
  }
  function copyBtn(label, value) {
    var b = el("button", "copy"); b.type = "button"; b.append(el("small", null, label), el("span", null, value));
    b.addEventListener("click", function () { (navigator.clipboard ? navigator.clipboard.writeText(value) : Promise.reject()).then(function () { toast(label + " copied"); }, function () { toast(value); }); });
    return b;
  }

  // ---------- helper bot ----------
  var KB = [
    [/\bats\b|applicant tracking|tracking system/, "An ATS (applicant tracking system) is the software companies use to collect applications. It reads your resume as plain text, fills the candidate profile, and lets recruiters search by keywords. So: plain text, standard headings, and the words the job uses."],
    [/score|percent|%|rating|pass the ats|beat the ats/, "There's no single \"ATS score\". Every company's system works differently and most don't score resumes at all; sites that show a score make up their own formula. What you control: software can read your text (the first checklist), and your resume uses the words the job uses (the skills count for your bucket)."],
    [/how many pages|length|long|one page|two page|1 page|2 page/, "One page for students, freshers and up to ~5 years. Two pages is fine with more experience. Never pad to fill space."],
    [/photo|picture|image/, "Leave the photo out for jobs in the US, UK, Canada and India tech roles. Software can't read images, and photos can trigger bias filters."],
    [/column|table|text ?box|graphic|icon/, "Use one column. Two columns, tables and text boxes are the most common reason an ATS jumbles a resume."],
    [/font|size|typeface/, "Any standard font works: Arial, Calibri, Georgia, Times. Body text 10–11 pt, your name 16–22 pt."],
    [/pdf|docx|word|format|file type/, "Both PDF and Word work with modern ATS, as long as the PDF has real text (you can select it). Some old systems prefer Word, so keep both."],
    [/keyword|missing skill|add skill/, "Add a skill only if you've really used it. The best place is a bullet that shows where you used it, not just the skills list. I'll ask you about each missing one, and nothing is added unless you say yes."],
    [/fake|lie|exaggerat|honest/, "Never add skills or results you don't have. Interviews and background checks catch it, and offers get withdrawn. This tool never adds a fact on its own."],
    [/fresher|no experience|student|graduate|new grad|campus/, "As a fresher: put Education and Projects first, give each project 2–3 bullets with what you built and a number (users, accuracy, speed), and list internships, hackathons and leadership roles."],
    [/gap|break|career gap/, "A gap is fine. Put the dates honestly. If you studied, freelanced or built something during it, add it as an entry. You can explain the rest in one line in an interview."],
    [/cgpa|gpa|percentage|marks|grade/, "Show CGPA if it's 7.5+/10 (or 3.3+/4), or if the company asks. Drop school (10th/12th) marks once you have a degree, unless the job asks."],
    [/bullet|achievement|quantif|number|metric|impact/, "A strong bullet: verb + what you did + result with a number. \"Cut report time from 3 hours to 20 minutes by automating it with Python.\" If you don't know the exact number, an honest estimate (\"~30%\") is OK."],
    [/summary|objective|profile/, "A summary is optional. If you write one, keep it to 2 lines: who you are, your strongest skills for this job, and one result. Skip generic lines like \"hard-working team player\"."],
    [/cover letter/, "If the form has an optional cover letter, a short one helps: 3 paragraphs, why this company, your best matching result, and a thank you. Write it yourself; recruiters spot templates."],
    [/bucket|how many resume|versions?/, "Make one resume version per kind of job. Data analyst jobs and software jobs ask for different things, so they get different buckets. Jobs in the same bucket share one version."],
    [/template|design|look|style/, "All templates here are one column of plain text, which resume software reads most reliably. Pick by taste. If you uploaded a Word file, \"Your own format\" keeps your design exactly."],
    [/greenhouse/, "Greenhouse forms don't need an account: one page with your details, resume and the company's questions. The Apply tab lists the exact questions for each job."],
    [/lever/, "Lever forms don't need an account. Upload your resume first: Lever fills the form from it. Check the fields after."],
    [/ashby/, "Ashby forms don't need an account. Upload your resume first, check the autofilled fields, then answer the questions."],
    [/workday|taleo|icims|successfactors|account to apply|sign ?up to apply|login to apply/, "Workday, Taleo, iCIMS and SuccessFactors ask you to make an account for each company. Use the email on your resume and a password manager. Greenhouse, Lever and Ashby (most jobs here) don't need one."],
    [/linkedin/, "Keep LinkedIn consistent with your resume: same titles and dates. Put the URL on your resume as plain text, like linkedin.com/in/yourname."],
    [/follow ?up|didn.?t hear|no reply|ghost/, "No reply after 1–2 weeks is normal. A short polite message to the recruiter on LinkedIn is fine; keep applying meanwhile."],
    [/download|save as pdf|print/, "Press Download. For a PDF, the print window opens: choose \"Save as PDF\" as the printer. For your own Word format, pick the .docx option."],
    [/edit|change text|type/, "Press ✎ Edit above the preview, then click any text to change it. Enter adds a new bullet. Done editing saves it."],
    [/undo|revert|original/, "Undo steps back one change. \"Start over\" puts back your main resume for this bucket."],
    [/delete|privacy|data|safe|who can see|account|log ?in|sign ?up|another device/, "Your resume is kept in this browser and nowhere else, unless you choose to save it to an account. Then a private copy only you can read is kept there too, including your Word file so it can be rebuilt in your format. Remove it from this browser with the link under the preview, or delete the account from the account button (top right)."],
    [/tip|donat|support|upi|paypal|free|cost|price/, "Fledgeboard is free. If it helped, you can tip with UPI or PayPal after a download. Totally optional."],
    [/hi|hello|hey|namaste/, "Hi! Ask me about resume length, freshers, buckets, how software reads a resume, or how to apply on Greenhouse, Lever or Ashby."],
    [/thank/, "Happy to help. Good luck with the applications!"]
  ];
  // ---------- learning a missing skill ----------
  function learnModal(label, answer) {
    var info = S.learnInfo(label);
    modal(function (b) {
      b.parentNode.classList.add("modal__box--wide");
      b.appendChild(el("h2", null, answer ? "No problem. Here's how to learn " + label : "Learning " + label));
      if (answer) b.appendChild(el("p", "muted", "Not added to your resume. Once you've built something with it, add it with a bullet that shows the project."));
      var facts = el("div", "learn__facts");
      var f1 = el("div", "learn__fact"); f1.appendChild(el("b", null, info.days ? S.weeks(info.days) : "a few weeks")); f1.appendChild(el("span", null, info.days ? "to job-ready basics at 1–2 hours a day" : "for the basics, at 1–2 hours a day (rough guess)"));
      var f2 = el("div", "learn__fact learn__fact--load"); f2.appendChild(el("b", null, "…")); f2.appendChild(el("span", null, "open jobs on Fledgeboard ask for it"));
      var f3 = el("div", "learn__fact learn__fact--load"); f3.appendChild(el("b", null, "…")); f3.appendChild(el("span", null, "more jobs you'd fully match"));
      facts.append(f1, f2, f3); b.appendChild(facts);
      var note = el("p", "muted learn__note", "Counting jobs…"); b.appendChild(note);
      b.appendChild(el("h3", null, "Free ways to learn"));
      var ul = el("ul", "learn__res");
      info.res.forEach(function (r) { var li = el("li"), a = el("a", null, r[0]); a.href = r[1]; a.target = "_blank"; a.rel = "noopener"; li.appendChild(a); ul.appendChild(li); });
      b.appendChild(ul);
      b.appendChild(el("h3", null, "A project to prove it"));
      b.appendChild(el("p", "learn__proj", info.project));
      var ok = el("button", "btn btn--solid", "Got it"); ok.type = "button"; ok.addEventListener("click", closeModal); b.appendChild(ok);
      S.loadJobs().then(function (D) {
        if (!b.isConnected) return;
        var d = S.demand(D, label, st.R ? S.haveTags(st.R, D.tags) : {}, S.myCountry());
        [f2, f3].forEach(function (f) { f.classList.remove("learn__fact--load"); });
        if (!d) { f2.remove(); f3.remove(); note.textContent = st.match ? "We don't count this skill across the job list yet. Your bucket's jobs ask for it." : "We don't count this skill across the job list yet."; return; }
        f2.querySelector("b").textContent = d.need.toLocaleString("en-US");
        f2.querySelector("span").textContent = "of " + d.total.toLocaleString("en-US") + " open jobs on Fledgeboard ask for it" + (d.country ? " (" + d.here.toLocaleString("en-US") + " of them open to " + d.country + ")" : "");
        if (d.has) { f3.querySelector("b").textContent = "✓"; f3.querySelector("span").textContent = "your resume already shows it"; }
        else f3.querySelector("b").textContent = "+" + d.unlock.toLocaleString("en-US");
        if (!d.has) f3.querySelector("span").textContent = "jobs where it's the only listed skill your resume is missing";
        note.textContent = "Counted from the tech skills each posting names. Today your resume shows every listed skill for " + d.now.toLocaleString("en-US") + " jobs.";
      }).catch(function () { if (b.isConnected) { f2.remove(); f3.remove(); note.textContent = ""; } });
    });
  }
  S.learnModal = learnModal;

  function botAnswer(q) {
    var l = q.toLowerCase();
    var lm = l.match(/(?:learn|master|study|get good at|how long (?:does it take )?(?:to learn )?)\s+([a-z0-9+#./ -]{1,30}?)(?:\?|$| in | fast| quickly)/);
    if (lm) {
      var sk = S.DICT.filter(function (d) { return d.names.some(function (n) { return n.toLowerCase() === lm[1].trim(); }); })[0];
      if (sk) { setTimeout(function () { learnModal(sk.label); }, 600); var li = S.learnInfo(sk.label); return (li.days ? sk.label + ": " + S.weeks(li.days) + " to job-ready basics at 1–2 hours a day. " : "") + "I've opened free resources, a project idea and how many jobs ask for it."; }
    }
    if (/what.*(missing|lack)|which skill|what should i add|what to add/.test(l)) {
      if (!st.match) return "Add a job to a bucket and pick it in \"Tailoring for\". Then I can tell you which of its skills your resume doesn't show.";
      var miss = st.match.filter(function (k) { return !k.has; }).map(function (k) { return k.label; });
      var listed = st.match.filter(function (k) { return k.has && !k.proof; }).map(function (k) { return k.label; });
      return (miss.length ? "Not in your resume: " + miss.slice(0, 8).join(", ") + ". Add only the ones you've used (I asked you about each). " : "Your resume shows every skill these jobs ask for. ") + (listed.length ? "Only in your skills list, not in a bullet: " + listed.slice(0, 6).join(", ") + "." : "");
    }
    if (/my resume|how.*(is|does) (it|mine)|check|review|feedback|what.*fix/.test(l) && st.R) {
      var c = S.checks(st.src, st.R, { level: st.level }).filter(function (x) { return x.level !== "ok"; });
      return c.length ? "Things to fix first: " + c.slice(0, 3).map(function (x) { return x.title.toLowerCase(); }).join("; ") + ". Details are in the two checklists beside your resume." : "Both checklists look clean. Next: add a job bucket and go through the suggestions.";
    }
    var best = null;
    KB.forEach(function (k) { if (!best && k[0].test(l)) best = k[1]; });
    return best || "I know resume and application basics. Try asking: \"what's missing?\", \"how long should my resume be?\", \"do I need an account for Greenhouse?\"";
  }
  $("bot-btn").addEventListener("click", function () {
    var b = $("bot"), open = b.hidden;
    b.hidden = !open; $("bot-btn").setAttribute("aria-expanded", open ? "true" : "false");
    if (open && !$("bot-log").children.length) say("bot", "Hi! Ask me about your resume or about applying.");
    if (open) $("bot-q").focus();
  });
  $("bot-x").addEventListener("click", function () { $("bot").hidden = true; $("bot-btn").setAttribute("aria-expanded", "false"); });
  ["What's missing for my jobs?", "Check my resume", "How long should it be?", "How do I learn SQL?", "Do I need an account to apply?", "I'm a fresher, tips?"].forEach(function (q) {
    var c = el("button", "chipq", q); c.type = "button"; c.addEventListener("click", function () { ask(q); }); $("bot-chips").appendChild(c);
  });
  $("bot-form").addEventListener("submit", function (e) { e.preventDefault(); var q = $("bot-q").value.trim(); if (q) ask(q); $("bot-q").value = ""; });
  function ask(q) {
    say("me", q);
    var t = el("div", "msg msg--bot msg--typing"); t.append(el("i"), el("i"), el("i")); $("bot-log").appendChild(t); scrollLog();
    setTimeout(function () { t.remove(); say("bot", botAnswer(q)); }, 450 + Math.random() * 300);
  }
  function say(who, text) { $("bot-log").appendChild(el("div", "msg msg--" + who, text)); scrollLog(); }
  function scrollLog() { var l = $("bot-log"); l.scrollTop = l.scrollHeight; }

  // ---------- little things ----------
  function web(u) { return /^https?:\/\//i.test(u || "") ? u : "#"; }
  function clone(x) { return x ? JSON.parse(JSON.stringify(x)) : x; }
  function bufToB64(b) { var u = new Uint8Array(b), s = ""; for (var i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
  function b64ToBuf(s) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; }
})();
