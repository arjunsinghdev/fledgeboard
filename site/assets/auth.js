// Resume Studio accounts. Firebase Auth for login and Firestore for each
// user's own data (rules: a user can only read and write users/{their id}).
// On localhost with no Firebase config, a fake in-browser account is used so
// the Studio can be tried while developing. It is never used on the live site.
const C = (window.FRESHROLES || {}).firebase || {};
const V = "12.9.0";
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
export const mode = C.apiKey ? "firebase" : LOCAL ? "mock" : "off";

let fb = null, user = null;

let authCb = null;
async function sdk() {
  if (fb) return fb;
  const base = "https://www.gstatic.com/firebasejs/" + V + "/";
  const [app, auth, fs] = await Promise.all([import(base + "firebase-app.js"), import(base + "firebase-auth.js"), import(base + "firebase-firestore.js")]);
  const a = app.initializeApp(C);
  fb = { auth: auth.getAuth(a), A: auth, db: fs.getFirestore(a), F: fs };
  return fb;
}

// calls back with {uid, email, name} or null whenever the login changes
// the job page only needs to know someone is logged in here, and their first name
function hint(u) {
  try { if (u) localStorage.setItem("fr_signed", (u.name || "").split(" ")[0]); else localStorage.removeItem("fr_signed"); } catch (e) {}
}
export async function start(cb0, onErr) {
  const cb = (u) => { hint(u); cb0(u); };
  if (mode === "firebase") {
    const f = await sdk();
    f.A.onAuthStateChanged(f.auth, (u) => { user = u ? { uid: u.uid, email: u.email, name: u.displayName || "", verified: u.emailVerified } : null; cb(user); });
    authCb = cb;
    // a Google sign-in that fell back to a full-page redirect lands here
    f.A.getRedirectResult(f.auth).catch((e) => { if (onErr) onErr(nice(e)); });
  } else if (mode === "mock") {
    user = JSON.parse(localStorage.getItem("fr_mock_user") || "null");
    mockCb = cb; cb(user);
  } else cb(null);
}
let mockCb = null;
function mockSet(u) { user = u; localStorage.setItem("fr_mock_user", JSON.stringify(u)); if (mockCb) mockCb(u); }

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
  if (/FBAN|FBAV|Instagram|LinkedInApp|Line\/|Twitter|; wv\)/.test(navigator.userAgent)) throw new Error("Google login doesn't work inside this app's browser. Open the page in Chrome or Safari (menu → Open in browser), or sign up with email.");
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

// ---------- the user's data: paths are relative to users/{uid} ----------
function mockDb() { return JSON.parse(localStorage.getItem("fr_mock_db") || "{}"); }
function mockSave(db) { localStorage.setItem("fr_mock_db", JSON.stringify(db)); }
function full(path) { if (!user) throw new Error("Log in first."); return "users/" + user.uid + "/" + path; }

export async function get(path) {
  const p = full(path);
  if (mode === "mock") return mockDb()[p] || null;
  const f = await sdk();
  const s = await f.F.getDoc(f.F.doc(f.db, p));
  return s.exists() ? s.data() : null;
}
export async function put(path, data) {
  const p = full(path), d = Object.assign({}, data, { updatedAt: Date.now() });
  if (mode === "mock") { const db = mockDb(); db[p] = d; mockSave(db); return; }
  const f = await sdk();
  await f.F.setDoc(f.F.doc(f.db, p), d);
}
export async function del(path) {
  const p = full(path);
  if (mode === "mock") { const db = mockDb(); delete db[p]; mockSave(db); return; }
  const f = await sdk();
  await f.F.deleteDoc(f.F.doc(f.db, p));
}
// documents directly inside a collection, as [{id, ...data}]
export async function list(coll) {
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
// removes everything the user stored, then the account
export async function deleteAll() {
  if (mode === "firebase") {
    // Firebase only deletes an account soon after a login; check before deleting any data
    // both times come from the server, so a wrong device clock doesn't matter
    const f = await sdk(), tok = f.auth.currentUser && await f.auth.currentUser.getIdTokenResult(true);
    if (!tok || Date.parse(tok.issuedAtTime) - Date.parse(tok.authTime) > 4 * 60 * 1000) throw new Error("For your safety, log out and log in again, then delete. Nothing was deleted.");
  }
  for (const c of ["versions", "feedback", "data"]) for (const d of await list(c)) await del(c + "/" + d.id);
  if (mode === "mock") return mockSet(null);
  const f = await sdk();
  try { await f.auth.currentUser.delete(); } catch (e) {
    if (e && e.code === "auth/requires-recent-login") throw new Error("Your data is deleted. To delete the account too, log out, log in again and repeat.");
    throw nice(e);
  }
}
