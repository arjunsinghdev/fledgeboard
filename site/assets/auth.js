// Resume tools: where a resume is kept.
//
// Everything works with no account. The working copy always lives in this
// browser (localStorage). An account is optional: when someone is signed in,
// every change is also written to Firestore under users/{their id} (rules: a
// user can read and write only that), so the resume can be opened on another
// device. Signing out leaves the browser's copy in place.
//
// On localhost with no Firebase config, a fake in-browser account stands in
// for Firebase so sign-in can be tried while developing.
const C = (window.FLEDGEBOARD || {}).firebase || {};
const V = "12.9.0";
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
export const mode = C.apiKey ? "firebase" : LOCAL ? "mock" : "off";

let fb = null, user = null;
let ready = false; // this browser's copy and the account have been reconciled for `user`

let authCb = null;
async function sdk() {
  if (fb) return fb;
  const base = "https://www.gstatic.com/firebasejs/" + V + "/";
  const [app, auth, fs] = await Promise.all([import(base + "firebase-app.js"), import(base + "firebase-auth.js"), import(base + "firebase-firestore.js")]);
  const a = app.initializeApp(C);
  fb = { auth: auth.getAuth(a), A: auth, db: fs.getFirestore(a), F: fs };
  return fb;
}

// the job page only needs to know someone is logged in here, and their first name
function hint(u) {
  try { if (u) localStorage.setItem("fr_signed", (u.name || "").split(" ")[0]); else localStorage.removeItem("fr_signed"); } catch (e) {}
}
function setUser(u) { if (!u || !user || u.uid !== user.uid) ready = false; user = u; }

// calls back with {uid, email, name} or null whenever the login changes
export async function start(cb0, onErr) {
  const cb = (u) => { hint(u); cb0(u); };
  if (mode === "firebase") {
    let f;
    try { f = await sdk(); } catch (e) {
      // accounts are optional: without them the page still works on this browser's copy
      cb0(null);
      if (onErr) onErr(new Error("Accounts couldn't load, so your resume is saved in this browser only."));
      return;
    }
    f.A.onAuthStateChanged(f.auth, (u) => { setUser(u ? { uid: u.uid, email: u.email, name: u.displayName || "", verified: u.emailVerified } : null); cb(user); });
    authCb = cb;
    // a Google sign-in that fell back to a full-page redirect lands here
    f.A.getRedirectResult(f.auth).catch((e) => { if (onErr) onErr(nice(e)); });
  } else if (mode === "mock") {
    let u = null; try { u = JSON.parse(localStorage.getItem("fr_mock_user") || "null"); } catch (e) {}
    setUser(u); mockCb = cb; cb(user);
  } else cb(null);
}
let mockCb = null;
function mockSet(u) { setUser(u); localStorage.setItem("fr_mock_user", JSON.stringify(u)); if (mockCb) mockCb(u); }

const MSG = {
  "auth/email-already-in-use": "That email already has an account. Log in instead.",
  "auth/invalid-email": "That email address doesn't look right.",
  "auth/weak-password": "Use at least 6 characters for the password.",
  "auth/invalid-credential": "Wrong email or password.",
  "auth/wrong-password": "Wrong email or password.",
  "auth/user-not-found": "No account with that email. Sign up instead.",
  "auth/too-many-requests": "Too many tries. Wait a minute and try again.",
  "auth/popup-closed-by-user": "The Google window was closed before signing in.",
  "auth/popup-blocked": "The browser blocked the Google window. Allow pop-ups for this site and try again.",
  "auth/network-request-failed": "No internet connection. Check it and try again.",
  "auth/unauthorized-domain": "Login isn't enabled for this address yet."
};
function nice(e) { return new Error(MSG[e && e.code] || (e && e.message) || "Something went wrong. Try again."); }

export async function signUp(email, pw, name) {
  if (mode === "mock") { if (pw.length < 6) throw new Error(MSG["auth/weak-password"]); return mockSet({ uid: "dev-" + email.replace(/\W/g, ""), email, name, verified: true }); }
  const f = await sdk();
  try {
    const r = await f.A.createUserWithEmailAndPassword(f.auth, email, pw);
    if (name) { await f.A.updateProfile(r.user, { displayName: name }); if (user && user.uid === r.user.uid && authCb) { user = Object.assign({}, user, { name }); authCb(user); } } // the page only refreshes the greeting
    try { await f.A.sendEmailVerification(r.user); } catch (e) { /* the account still works */ }
  } catch (e) { throw nice(e); }
}
export async function signIn(email, pw) {
  if (mode === "mock") return mockSet({ uid: "dev-" + email.replace(/\W/g, ""), email, name: "", verified: true });
  const f = await sdk();
  try { await f.A.signInWithEmailAndPassword(f.auth, email, pw); } catch (e) { throw nice(e); }
}
export async function google() {
  if (mode === "mock") return mockSet({ uid: "dev-google", email: "dev@example.com", name: "Dev User", verified: true });
  const f = await sdk();
  // Google refuses to sign in inside apps' own browsers
  if (/FBAN|FBAV|Instagram|LinkedInApp|Line\/|Twitter|; wv\)/.test(navigator.userAgent)) throw new Error("Google login doesn't work inside this app's browser. Open the page in Chrome or Safari (menu → Open in browser), or use email.");
  const p = new f.A.GoogleAuthProvider();
  try { await f.A.signInWithPopup(f.auth, p); } catch (e) {
    // in-app browsers (LinkedIn, Instagram) and some phones can't open the popup
    if (e && (e.code === "auth/popup-blocked" || e.code === "auth/operation-not-supported-in-this-environment" || e.code === "auth/web-storage-unsupported")) { try { return await f.A.signInWithRedirect(f.auth, p); } catch (e2) { throw nice(e2); } }
    throw nice(e);
  }
}
export async function reset(email) {
  if (mode === "mock") return;
  const f = await sdk();
  try { await f.A.sendPasswordResetEmail(f.auth, email); } catch (e) { throw nice(e); }
}
export async function signOut() {
  if (mode === "mock") return mockSet(null);
  const f = await sdk(); await f.A.signOut(f.auth);
}

// ---------- this browser's copy ----------
// One localStorage entry holding {path: document}. Every write reads it fresh
// first, so two tabs can't wipe out each other's other documents.
const LKEY = "fr_local_db", MKEY = "fr_local_meta";
// what is kept in the browser and mirrored to an account; feedback goes to the account only
function kept(path) { return /^(?:data\/(?:resume|original|answers)|versions\/[^/]+)$/.test(path); }
function ldb() { try { return JSON.parse(localStorage.getItem(LKEY)) || {}; } catch (e) { return {}; } }
function lraw() { try { return localStorage.getItem(LKEY) || ""; } catch (e) { return ""; } }
function lwrite(db) {
  try { localStorage.setItem(LKEY, JSON.stringify(db)); return; } catch (e) {}
  // out of room: the stored Word file is the big one, and it can be uploaded again
  if (db["data/original"]) { const d = Object.assign({}, db); delete d["data/original"]; try { localStorage.setItem(LKEY, JSON.stringify(d)); return; } catch (e) {} }
  throw new Error("this browser couldn't store it (its storage is full or blocked)");
}
function lput(path, d) {
  const db = ldb(); db[path] = d;
  if (path === "data/original") { try { localStorage.setItem(LKEY, JSON.stringify(db)); } catch (e) { throw new Error("the Word file is too big for this browser's storage"); } return; }
  lwrite(db);
}
function ldel(path) { const db = ldb(); if (!(path in db)) return; delete db[path]; lwrite(db); }
// meta: which account this browser's copy was last matched with, and the
// updatedAt of each document as the account had it then. A document whose
// updatedAt differs from that was changed here and not yet sent.
function meta() { try { const m = JSON.parse(localStorage.getItem(MKEY)); if (m && m.fp) return m; } catch (e) {} return { uid: null, fp: {} }; }
function setMeta(m) { try { localStorage.setItem(MKEY, JSON.stringify(m)); } catch (e) {} }
function noteSent(path, at) { const m = meta(); if (!user || m.uid !== user.uid) return; if (at == null) delete m.fp[path]; else m.fp[path] = at; setMeta(m); }

export function hasLocal() { const db = ldb(); return Object.keys(db).some((p) => p === "data/resume" || p.indexOf("versions/") === 0); }
// removes the resume and everything made from it from this browser
export function clearLocal() { try { localStorage.removeItem(LKEY); localStorage.removeItem(MKEY); } catch (e) {} }
// "account": changes are also saved to the signed-in account; "browser": this browser only
export function where() { return user && ready ? "account" : "browser"; }
// the account holds everything this browser does
export function synced() { if (!user || !ready) return false; const m = meta(); return m.uid === user.uid && !ahead(ldb(), m); }

// ---------- the account's copy: paths are relative to users/{uid} ----------
function mockDb() { try { return JSON.parse(localStorage.getItem("fr_mock_db")) || {}; } catch (e) { return {}; } }
function mockSave(db) { localStorage.setItem("fr_mock_db", JSON.stringify(db)); }
function full(path) { if (!user) throw new Error("Log in first."); return "users/" + user.uid + "/" + path; }

async function rget(path) {
  const p = full(path);
  if (mode === "mock") return mockDb()[p] || null;
  const f = await sdk();
  const s = await f.F.getDoc(f.F.doc(f.db, p));
  return s.exists() ? s.data() : null;
}
async function rput(path, d) {
  const p = full(path);
  if (mode === "mock") { const db = mockDb(); db[p] = d; mockSave(db); return; }
  const f = await sdk();
  await f.F.setDoc(f.F.doc(f.db, p), d);
}
async function rdel(path) {
  const p = full(path);
  if (mode === "mock") { const db = mockDb(); delete db[p]; mockSave(db); return; }
  const f = await sdk();
  await f.F.deleteDoc(f.F.doc(f.db, p));
}
// documents directly inside a collection, as [{id, ...data}]
async function rlist(coll) {
  const p = full(coll);
  if (mode === "mock") {
    const db = mockDb(), out = [];
    Object.keys(db).forEach((k) => { if (k.indexOf(p + "/") === 0 && k.slice(p.length + 1).indexOf("/") < 0) out.push(Object.assign({ id: k.slice(p.length + 1) }, db[k])); });
    return out;
  }
  const f = await sdk();
  const s = await f.F.getDocs(f.F.collection(f.db, p));
  return s.docs.map((d) => Object.assign({ id: d.id }, d.data()));
}

// ---------- what the page uses ----------
export async function get(path) {
  if (!kept(path)) return user && ready ? rget(path) : null;
  return ldb()[path] || null;
}
export async function list(coll) {
  const db = ldb(), out = [], pre = coll + "/";
  Object.keys(db).forEach((k) => { if (k.indexOf(pre) === 0 && k.slice(pre.length).indexOf("/") < 0) out.push(Object.assign({ id: k.slice(pre.length) }, db[k])); });
  return out;
}
// A write lands in this browser first. With an account it is then sent there
// too; if that fails the error has .browserOnly set, and the next write that
// gets through sends everything that is waiting.
export async function put(path, data) {
  const d = Object.assign({}, data, { updatedAt: Date.now() });
  if (!kept(path)) { if (user && ready) await rput(path, d); return; }
  try { lput(path, d); } catch (e) {
    // no room here: with an account the change is still kept there, and comes back on the next visit
    if (user && ready) { let sent = false; try { await rput(path, d); sent = true; } catch (e2) {} if (sent) throw new Error("saved to your account, but " + e.message); }
    throw e;
  }
  if (!user || !ready) return;
  const uid = user.uid;
  try { await rput(path, d); } catch (e) { throw offline(e); }
  if (user && user.uid === uid) { noteSent(path, d.updatedAt); catchUp(); }
}
export async function del(path) {
  if (!kept(path)) { if (user && ready) await rdel(path); return; }
  ldel(path);
  if (!user || !ready) return;
  const uid = user.uid;
  try { await rdel(path); } catch (e) { throw offline(e); }
  if (user && user.uid === uid) noteSent(path, null);
}
function offline(e) { const x = new Error("your account couldn't be reached (" + ((e && e.message) || "error") + ")"); x.browserOnly = true; return x; }

// ---------- matching this browser's copy with the account ----------
function hasResume(docs) { return Object.keys(docs).some((p) => p === "data/resume" || p.indexOf("versions/") === 0); }
function stamps(docs) { const o = {}; Object.keys(docs).forEach((p) => { if (kept(p) && p !== "data/original") o[p] = docs[p].updatedAt || 0; }); return o; }
// this browser has changes the account never got
function ahead(local, m) {
  const fp = m.fp || {};
  return Object.keys(local).some((p) => kept(p) && (local[p].updatedAt || 0) !== fp[p]) || Object.keys(fp).some((p) => !(p in local));
}
// the account changed since this browser last matched it (another device)
function moved(remote, m) {
  const fp = m.fp || {}, now = stamps(remote);
  return Object.keys(now).some((p) => now[p] !== fp[p]) || Object.keys(fp).some((p) => p !== "data/original" && !(p in now));
}
function sameContent(local, remote) {
  const a = Object.keys(local).filter((p) => kept(p) && p !== "data/original").sort(), b = Object.keys(remote).sort();
  if (a.join("\n") !== b.join("\n")) return false;
  return a.every((p) => (local[p].json || "") === (remote[p].json || ""));
}
async function fetchAccount() {
  const [res, ans, vers] = await Promise.all([rget("data/resume"), rget("data/answers"), rlist("versions")]);
  const remote = {};
  if (res) remote["data/resume"] = res;
  if (ans) remote["data/answers"] = ans;
  vers.forEach((v) => { const c = Object.assign({}, v); delete c.id; remote["versions/" + v.id] = c; });
  return remote;
}
// the account's copy replaces this browser's
async function pull(uid, remote, snap) {
  let orig = null; try { orig = await rget("data/original"); } catch (e) {}
  if (!user || user.uid !== uid) return false;
  if (lraw() !== snap) return false; // something was saved here meanwhile: decide again
  const db = Object.assign({}, remote), fp = stamps(remote);
  if (orig) { db["data/original"] = orig; fp["data/original"] = orig.updatedAt || 0; }
  lwrite(db);
  // a Word file that didn't fit is simply not here; it isn't "deleted here"
  if (orig && !ldb()["data/original"]) delete fp["data/original"];
  setMeta({ uid, fp });
  return true;
}
// this browser's copy replaces the account's
async function push(uid, remote) {
  const local = ldb(), fp = {};
  for (const p of Object.keys(local)) {
    if (!kept(p)) continue;
    if (!remote || !remote[p] || remote[p].updatedAt !== local[p].updatedAt) await rput(p, local[p]);
    if (!user || user.uid !== uid) return false;
    fp[p] = local[p].updatedAt || 0;
  }
  // versions and answers deleted here go from the account too; a stored Word file is left alone
  // (without the account's list, what this browser last matched says what was deleted here since)
  const m0 = meta(), was = remote ? Object.keys(remote) : m0.uid === uid ? Object.keys(m0.fp) : [];
  for (const p of was) { if (!(p in local) && p !== "data/original") { await rdel(p); if (!user || user.uid !== uid) return false; } }
  if (!remote && m0.uid === uid && m0.fp["data/original"] != null && fp["data/original"] == null) fp["data/original"] = m0.fp["data/original"];
  setMeta({ uid, fp });
  return true;
}
// after a failed send, the next one that works sends the rest
let catching = false;
function catchUp() {
  if (catching || !user || !ready) return;
  const m = meta(); if (m.uid !== user.uid || !ahead(ldb(), m)) return;
  catching = true; const uid = user.uid;
  push(uid, null).catch(() => {}).then(() => { catching = false; });
}

// Called once after each login. Decides which copy is current:
//   "none"      both already match
//   "pull"      the account's copy was loaded into this browser (reload the page's state)
//   "push"      this browser's copy was saved to the account
//   "conflict"  both changed, or two different resumes: ask the user, then call resolve()
// Until it has finished (or after a conflict is left undecided) changes stay in this browser.
export async function sync() {
  if (!user) return "none";
  const uid = user.uid;
  ready = false;
  for (let attempt = 0; attempt < 3; attempt++) {
    const remote = await fetchAccount();
    if (!user || user.uid !== uid) return "none";
    const snap = lraw(), local = ldb(), m = meta();
    const lHas = hasResume(local), rHas = hasResume(remote);
    let act;
    if (!lHas) act = "pull";
    // a copy last matched with someone else's account is not this person's to save: ask
    else if (!rHas) act = m.uid && m.uid !== uid ? "conflict" : "push";
    else if (sameContent(local, remote)) act = "same";
    else if (m.uid !== uid) act = "conflict";
    else if (!ahead(local, m)) act = moved(remote, m) ? "pull" : "same";
    else act = moved(remote, m) ? "conflict" : "push";

    if (act === "conflict") return "conflict";
    if (act === "same") {
      // same words, maybe different stamps: record the account's, and catchUp sends whatever differs
      const fp = stamps(remote);
      if (m.uid === uid && m.fp["data/original"] != null) fp["data/original"] = m.fp["data/original"];
      setMeta({ uid, fp });
      if (!user || user.uid !== uid) return "none";
      ready = true; catchUp();
      return "none";
    }
    const ok = act === "pull" ? await pull(uid, remote, snap) : await push(uid, remote);
    if (!user || user.uid !== uid) return "none";
    if (ok) { ready = true; return act; }
  }
  return "conflict";
}
// the user's answer to a conflict: keep "browser" or "account"
export async function resolve(keep) {
  if (!user) return;
  const uid = user.uid, remote = await fetchAccount();
  if (!user || user.uid !== uid) return;
  const ok = keep === "account" ? await pull(uid, remote, lraw()) : await push(uid, remote);
  if (!ok) throw new Error("something changed meanwhile. Try again.");
  if (user && user.uid === uid) ready = true;
}

// removes everything the user stored, here and in the account, then the account
export async function deleteAll() {
  if (!user) throw new Error("Log in first.");
  if (mode === "firebase") {
    // Firebase only deletes an account soon after a login; check before deleting any data
    // both times come from the server, so a wrong device clock doesn't matter
    const f = await sdk(), tok = f.auth.currentUser && await f.auth.currentUser.getIdTokenResult(true);
    if (!tok || Date.parse(tok.issuedAtTime) - Date.parse(tok.authTime) > 4 * 60 * 1000) throw new Error("For your safety, log out and log in again, then delete. Nothing was deleted.");
  }
  ready = false; // nothing written from here on may land in the account again
  for (const c of ["versions", "feedback", "data"]) for (const d of await rlist(c)) await rdel(c + "/" + d.id);
  clearLocal();
  if (mode === "mock") return mockSet(null);
  const f = await sdk();
  try { await f.auth.currentUser.delete(); } catch (e) {
    if (e && e.code === "auth/requires-recent-login") throw new Error("Your data is deleted. To delete the account too, log out, log in again and repeat.");
    throw nice(e);
  }
}
