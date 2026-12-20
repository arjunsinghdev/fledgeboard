# Where the company list comes from

`companies.json` is the list the daily crawl reads. Every job on the site is
read from the company's own public board; these sources only say which boards
exist.

| Source | What it gives | Licence |
| --- | --- | --- |
| `candidates.txt` | companies picked by hand | this repository |
| `yc.txt` | every Y Combinator company still running, from [yc-oss/api](https://github.com/yc-oss/api); written by `fledgeboard yc` | public directory |
| `remote.txt` | companies that hire remotely, from [remoteintech/remote-jobs](https://github.com/remoteintech/remote-jobs) | ISC |
| `india.txt` | Indian startups and product companies, picked by hand; a board named after a company was checked by hand | this repository |
| `world.txt` | startups and product companies outside the United States and India, by region, picked by hand | this repository |
| `smartrecruiters.txt` | large employers on SmartRecruiters, each checked by hand | this repository |
| [kalil0321/ats-scrapers](https://github.com/kalil0321/ats-scrapers) `ats-companies/*.csv` | board names for Greenhouse, Ashby, Lever, Pinpoint, Keka, Gem, Teamtailor, Recruitee, Personio, Breezy and Rippling | code MIT, data CC0 1.0 |

Rules applied to the last one before a board was added:

- the name is the one the board gives itself; a name already on the list is not added twice;
- boards that are not a company's own hiring page are left out (staffing and
  recruiting agencies, internal or referral boards, talent pools, test boards);
- a board had to have between 1 and 100 open roles when it was added, so the
  list leans to small and mid-sized companies, and a name that reads like a job
  site or recruiter ("jobs", "hire", "careers", "staffing") was left out;
- Keka, Gem, Teamtailor, Recruitee, Personio, Breezy and Rippling boards (added
  December 2026) met stricter rules, because those lists hold many local
  employers outside technology: at least one open role in software, data,
  product or design; a name without "group", "services", "solutions",
  "partners", "consulting" and the like; and, where the system dates its
  postings, a posting from the last year. Each board was read when it was
  added. In 40 random boards from each list, read by hand, the share that were
  staffing, recruiting or outsourcing firms was about: Personio 4%, Keka 5%,
  Gem 6%, Rippling 6%, Teamtailor 8%, Recruitee 10%, Breezy 14%; far more were
  local employers outside technology (shops, hotels, clinics, trades), which
  the role rule above leaves out.
- Not added in bulk, though the crawler reads them one by one: Workable (its
  shared host answered 21 of 500 requests with "too many requests" at under
  one a second), SmartRecruiters, BambooHR (14,000 boards, a request per
  description, mostly local employers outside technology) and Recruiterbox
  (its postings carry no date, and many boards are abandoned).

`yc` and `small` marks are only ever set by `fledgeboard discover`, which
checks that a board's postings name the company (see `cmd/fledgeboard/discover.go`).
