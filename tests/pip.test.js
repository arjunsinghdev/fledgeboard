// Asks Pip questions and checks which jobs it counts. Run: node --test tests/*.test.js
const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), path = require("path"), vm = require("vm");
const read = (f) => fs.readFileSync(path.join(__dirname, "../site/assets", f), "utf8");

// the two rules Pip shares with the page, taken from the page itself
const app = read("app.js");
const rule = (name) => { const m = app.match(new RegExp("  function " + name + "\\([^]*?\\n  }")); assert.ok(m, name + " is in app.js"); return m[0]; };
const rules = vm.runInNewContext("(function(){" + rule("expOk") + rule("inCountry") + "return { expOk, inCountry }; })()");

const today = Math.floor(Date.now() / 864e5);
const D = {
  companies: ["Stripe", "OpenAI", "Acme", "Bolt Foods", "Zeta", "Summer", "Tester"],
  tags: ["Python", "Java", "JavaScript", "Go", "R", "SQL", "React", "Node.js"],
  countries: ["United States", "India", "Germany", "United Kingdom", "Mexico"],
  country_regions: [1, 16, 8, 4, 32],
  regions: ["United States", "Canada", "United Kingdom", "Europe", "India", "Latin America", "Asia-Pacific", "Anywhere"],
  company_yc: [1, 0, 0, 0, 0], stats: { jobs: 99, companies: 5, new_24h: 1, fresher: 1, remote: 1, visa_yes: 1, with_pay: 1, yc: 1 }
};
const REMOTE = 1, FRESHER = 8;
let n = 0;
function job(id, title, company, location, countries, o = {}) {
  const tags = o.tags || [];
  return { id, key: "x/" + company + "#" + ++n, ckey: "x/" + company, company, title, location, countries, flags: o.flags || 0, regions: o.regions || 0,
    level: o.level ?? 3, exp: o.exp ?? -1, payMin: o.pay || 0, payMax: o.pay || 0, pay: o.pay ? "$" + o.pay : "", day: today - (o.ago ?? 3), type: o.type || "full",
    tags, small: !!o.small, yc: company === "Stripe", url: "https://example.com/" + id, hay: (title + " " + company + " " + tags.join(" ") + " " + location).toLowerCase() };
}
const JOBS = [
  job("us-remote", "Data Analyst", "Stripe", "Remote, US", [0], { flags: REMOTE, regions: 1, pay: 120000, tags: ["SQL"] }),
  job("us-region", "Data Analyst", "Acme", "Remote", [], { flags: REMOTE, regions: 1 }),
  job("us-state", "Typist", "Acme", "Washington", [], { flags: REMOTE }),
  job("world", "Data Engineer", "OpenAI", "Remote, worldwide", [], { flags: REMOTE, regions: 128, pay: 150000, tags: ["Python"] }),
  job("de-remote", "Backend Developer", "Zeta", "Remote, Berlin", [2], { flags: REMOTE, regions: 8, tags: ["Go"] }),
  job("blr-senior", "Senior Backend Engineer", "Acme", "Bangalore, India", [1], { level: 4, exp: 6, tags: ["Java"], pay: 30000 }),
  job("blr-mid", "Backend Engineer", "Zeta", "Bengaluru, India", [1], { exp: 2, tags: ["Python"], pay: 12000 }),
  job("pune-low", "Python Developer", "Bolt Foods", "Pune, India", [1], { exp: 5, tags: ["Python"], pay: 6000 }),
  job("mum-intern", "Marketing Intern", "Bolt Foods", "Mumbai, India", [1], { level: 1, type: "intern", flags: FRESHER }),
  job("mum-sales", "Sales Manager", "Acme", "Mumbai, India", [1], { level: 6 }),
  job("del-fresher", "Support Associate", "Zeta", "Delhi, India", [1], { level: 2, flags: FRESHER }),
  job("ai", "AI Researcher", "OpenAI Retail", "Chennai, India", [1]),
  job("mech", "Mechanical Design Engineer", "Bolt Foods", "Chennai, India", [1]),
  job("old", "Data Analyst", "Stripe", "Pune, India", [1], { ago: 90 })
];
const FR = { ready: () => true, complete: () => true, data: () => D, jobs: () => JOBS, old: (j) => j.day < today - 60, ...rules };
const pips = {}; vm.runInNewContext(read("pip.js"), { window: pips, URLSearchParams });
const Pip = () => pips.PipBrain(FR);

// the ids of every job an answer covers, by paging through its cards
function ids(pip, a) {
  const out = []; let guard = 0;
  while (a.j && guard++ < 9) { out.push(...a.j.map((c) => c.u.split("/").pop())); if (!a.more) break; a = pip.answer("show more"); }
  return out.sort();
}
const ask = (...qs) => { const pip = Pip(); let a; qs.forEach((q) => { a = pip.answer(q); }); return { ids: ids(pip, a), a, t: a.t, hashes: (a.a || []).map((b) => b.hash) }; };
function finds(qs, want) { qs = [].concat(qs); test(qs.join(" > "), () => assert.deepEqual(ask(...qs).ids, want.sort())); }

// A search for India also finds "world": a remote job open worldwide, the page's own rule.
// "not"
finds("remote jobs not in the US", ["world", "de-remote"]);
finds("remote jobs outside the USA", ["world", "de-remote"]);
finds("backend jobs not in India or Germany", []);
finds("jobs in india, no internships", ["blr-senior", "blr-mid", "pune-low", "mum-sales", "del-fresher", "world", "ai", "mech"]);
finds("full time jobs in mumbai, no internships", ["mum-sales"]);
finds("not remote backend jobs", ["blr-senior", "blr-mid"]);
finds("not senior backend jobs in india", ["blr-mid"]);
finds("jobs in mumbai except sales", ["mum-intern"]);
finds("jobs in india except at Acme", ["blr-mid", "pune-low", "mum-intern", "del-fresher", "world", "ai", "mech"]);
finds("jobs in india with no experience", ["mum-intern", "del-fresher"]);
finds("python jobs not only remote", ["world", "blr-mid", "pune-low"]);
// "or"
finds("jobs in pune or mumbai", ["pune-low", "mum-intern", "mum-sales"]);
finds("jobs in pune, mumbai or delhi", ["pune-low", "mum-intern", "mum-sales", "del-fresher"]);
finds("jobs in pune, india", ["pune-low"]);
finds("backend jobs in bangalore or remote", ["blr-senior", "blr-mid", "de-remote"]);
finds("java or go jobs", ["blr-senior", "de-remote"]);
finds("jobs at Stripe or OpenAI", ["us-remote", "world"]);
finds("data analyst or data engineer jobs", ["us-remote", "us-region", "world"]);
// level, years, pay
finds("senior backend jobs in India", ["blr-senior"]);
finds("python jobs with 2 years experience in india", ["blr-mid"]);
finds("jobs in india above 10 lpa", ["blr-senior", "blr-mid", "world"]);
finds("jobs in india paying over 20 lakhs", ["blr-senior", "world"]);
finds("jobs paying over $100k", ["us-remote", "world"]);
finds("jobs in india paying ₹80,000 per month", ["blr-senior", "blr-mid", "world"]);
// spelling
finds("pyhton jobs in bangalor", ["blr-mid"]);
// follow-ups
finds(["backend jobs", "in india"], ["blr-senior", "blr-mid"]);
finds(["backend jobs in india", "not senior"], ["blr-mid"]);
finds(["backend jobs in india", "not senior", "senior"], ["blr-senior"]);
finds(["jobs in pune", "or mumbai"], ["pune-low", "mum-intern", "mum-sales"]);
finds(["remote jobs", "not in the us"], ["world", "de-remote"]);
finds(["jobs in pune", "jobs in delhi"], ["del-fresher"]);
finds(["remote jobs not in the US", "in germany"], ["world", "de-remote"]);
// wording that looks like something else
finds("can you help us find sales jobs", ["mum-sales"]);
finds("no internships and remote", ["us-state", "us-remote", "us-region", "world", "de-remote"]);
finds("jobs in mumbai, not internships or sales", []);
finds("javascript jobs", []);
finds("backend jobs in india that don't require experience", []);
finds("ai jobs", ["ai"]);
finds("mechanical engineer jobs in chennai", ["mech"]);
finds("jobs in chennai, not mechanical jobs", ["ai", "mech"]);
finds("jobs at Stripe, not in the us", []);
// Hinglish
finds("mujhe delhi me fresher job chahiye", ["del-fresher"]);

test("says how it read a misspelt word", () => assert.match(ask("pyhton jobs").t, /“pyhton” as Python/));
test("owns up to words it can't use", () => assert.match(ask("python jobs with night shift").t, /couldn't use “night”, “shift”/));
test("says so when it can't rule something out", () => assert.match(ask("jobs in chennai, not mechanical jobs").t, /couldn't use “mechanical”/));
test("owns up to a pay ceiling", () => assert.match(ask("jobs in india under 10 lpa").t, /minimum pay but not a maximum/));
test("adds no note to an ordinary question", () => {
  for (const q of ["remote data analyst jobs", "who's hiring freshers in Bangalore?", "Top skills right now", "Remote jobs paying over $100k", "show me python jobs in india please", "tell me about Stripe"])
    assert.doesNotMatch(ask(q).t, /couldn't use|Reading “/, q);
});
test("compares roles instead of answering for one", () => {
  const t = ask("compare pay for data analyst and data engineer").t;
  assert.match(t, /Data Analyst: 2 jobs/); assert.match(t, /Data Engineer: 1 job\b/);
});
test("a button opens the same search, or there is no button", () => {
  assert.deepEqual(ask("remote jobs not in the US").hashes, []);
  assert.deepEqual(ask("senior backend jobs in India").hashes, ["#q=backend&region=c%3AIndia&level=4"]);
  assert.deepEqual(ask("python jobs with 2 years experience").hashes, ["#tag=Python&exp=2"]);
  assert.deepEqual(ask("jobs in pune or mumbai").hashes, ["#q=pune", "#q=mumbai"]);
  assert.deepEqual(ask("full time jobs, no internships").hashes, ["#type=full"]);
});
test("the summary says what was left out", () => assert.match(ask("remote jobs not in the US").t, /remote jobs \(leaving out jobs in the United States\)/));
test("when nothing matches, offers the closest search that does", () => {
  const r = ask("senior python jobs in pune");
  assert.match(r.t, /^No senior Python jobs in Pune right now\. The closest: 1 Python job in Pune\./);
  assert.deepEqual(r.hashes, ["#q=pune&tag=Python"]);
});
test("questions about the site still get site answers", () => {
  assert.match(ask("how do I apply?").t, /Click a job/); assert.match(ask("do I need an account?").t, /never need an account/);
});
test("a saved conversation carries on", () => {
  const a = Pip(); a.answer("backend jobs in india");
  const b = Pip(); b.set(JSON.parse(JSON.stringify(a.get())));
  assert.deepEqual(ids(b, b.answer("not senior")), ["blr-mid"]);
});

// found in review
const US = [
  job("austin", "Customer Service Representative", "Acme", "Austin, Texas", [0]),
  job("dallas", "Service Technician", "Acme", "Dallas, Texas", [0]),
  job("nm", "Nurse", "Acme", "Santa Fe, New Mexico", [0]),
  job("mx", "Nurse", "Zeta", "Mexico City, Mexico", [4]),
  job("sponsor", "iOS Engineer", "Zeta", "Dallas, Texas", [0], { flags: 2, type: "contract" }),
  job("android", "Android Engineer", "Zeta", "Dallas, Texas", [0], { type: "part" }),
  job("haryana", "Network Engineer", "Bolt Foods", "Gurgaon, HR, India", [1], { pay: 15000 }),
  job("hr", "HR Manager", "Bolt Foods", "Gurgaon, HR, India", [1]),
  job("summer", "Software Engineer Intern", "Acme", "Dallas, Texas", [0], { type: "intern" })
];
function us(qs, want) {
  qs = [].concat(qs);
  test("review: " + qs.join(" > "), () => {
    const pip = pips.PipBrain({ ...FR, jobs: () => US }); let a; qs.forEach((q) => { a = pip.answer(q); });
    assert.deepEqual(ids(pip, a), want.sort(), a.t);
  });
}
us("ios jobs that don't sponsor visas", []);
us("engineer jobs in texas that don't sponsor visas", ["android", "summer"]);
us("no sponsorship needed android jobs in the US", ["android"]);
us("jobs in Austin, Texas", ["austin"]);
us("jobs in Dallas, Texas or Austin, Texas", ["austin", "dallas", "sponsor", "android", "summer"]);
us("customer service jobs", ["austin"]);
us("customer service in texas", ["austin"]);
us("hr jobs in india", ["hr"]);
us("android or ios developer jobs", ["android", "sponsor"]);
us("part-time or contract jobs", ["android", "sponsor"]);
us("internships or contract jobs", ["summer", "sponsor"]);
us("jobs in New Mexico", ["nm"]);
us("nurse jobs in mexico", ["mx"]);
us("salary above 12,00,000 in gurgaon", ["haryana"]);
us("software engineer intern summer 2027 in the US", ["summer"]);
us("remote or onsite jobs in austin", ["austin"]);
test("review: a looser job name is the closest", () => assert.match(ask("marketing associate jobs in delhi").t, /^No marketing associate jobs in Delhi right now\. The closest: 1 associate job in Delhi/));
test("review: where can I work remotely", () => assert.match(ask("which companies hire remotely in India?").t, /remote jobs? in India/));
test("review: compare splits skills joined by and", () => assert.match(ask("compare python and java").t, /Python: \d+ jobs.*\nJava: 1 job\b/));
test("review: compares India and the US", () => assert.match(ask("compare data analyst salary in India and US").t, /India: .*\nUnited States: /));
test("review: java goes in the skill filter, where it can't mean javascript", () => assert.deepEqual(ask("python and java jobs").a.a.concat(ask("sql and python jobs").a.a).map((b) => b.hash).filter((h) => /q=java/.test(h)), []));
