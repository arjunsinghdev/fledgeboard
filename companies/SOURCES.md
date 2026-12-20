# Where the company list comes from

`companies.json` is the list the daily crawl reads. Every job on the site is
read from the company's own public board; these sources only say which boards
exist.

| Source | What it gives | Licence |
| --- | --- | --- |
| `candidates.txt` | companies picked by hand | this repository |
| `yc.txt` | every Y Combinator company still running, from [yc-oss/api](https://github.com/yc-oss/api); written by `fledgeboard yc` | public directory |
| `remote.txt` | companies that hire remotely, from [remoteintech/remote-jobs](https://github.com/remoteintech/remote-jobs) | ISC |
| `india.txt` | Indian startups and product companies, picked by hand | this repository |
| `smartrecruiters.txt` | large employers on SmartRecruiters, each checked by hand | this repository |
| [kalil0321/ats-scrapers](https://github.com/kalil0321/ats-scrapers) `ats-companies/*.csv` | board names for Greenhouse, Ashby, Lever and Pinpoint | code MIT, data CC0 1.0 |

Rules applied to the last one before a board was added:

- the name is the one the board gives itself; a name already on the list is not added twice;
- boards that are not a company's own hiring page are left out (staffing and
  recruiting agencies, internal or referral boards, talent pools, test boards);
- a board had to have between 1 and 100 open roles when it was added, so the
  list leans to small and mid-sized companies, and a name that reads like a job
  site or recruiter ("jobs", "hire", "careers", "staffing") was left out;
- Workable, Recruitee, Personio and SmartRecruiters boards from that list were
  not added in bulk: Workable throttles a shared host, and the other three
  lists hold many agencies. Boards on them are added one by one.

`yc` and `small` marks are only ever set by `fledgeboard discover`, which
checks that a board's postings name the company (see `cmd/fledgeboard/discover.go`).
