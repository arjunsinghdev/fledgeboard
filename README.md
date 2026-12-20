# Fledgeboard

**Jobs straight from the company. Nothing in between.** Fledgeboard reads the careers pages of more than a thousand companies every day and puts every open role in one fast, free search. No reposts, no recruiters, no account.

**→ [arjunsinghdev.github.io/fledgeboard](https://arjunsinghdev.github.io/fledgeboard/)**

![Fledgeboard](site/assets/og.png)

Fledgeboard was called Freshroles until December 2026. It was renamed because an unrelated job site already uses that name.

## Why

Job boards are full of reposts, expired listings and recruiter spam, and most hide the two things people filter on first: **pay** and **visa sponsorship**. But most companies hire through software such as Greenhouse, Lever, Ashby, Teamtailor or Keka, which publishes each company's openings as public data. Fledgeboard reads that data directly, every day.

- **Straight from the company.** Every listing opens the company's own application page.
- **What the jobs ask for.** For any search, the page shows the skills those jobs name most, so you know what to learn and what to put on your resume.
- **Salary.** Read from the job board's salary field or from the posting text (`$150,000 – $190,000`, `$45/hr`, `£70k–£90k`), and shown as written.
- **Visa sponsorship.** Marked when the posting says the company sponsors, and also when it says it *can't*.
- **Fresh by default.** Sorted by posting date. Roles open for more than 60 days are hidden unless you ask for them.
- **Freshers, remote, YC startups, small teams.** One tap each.
- **Plain-words search.** "remote python intern india" is read as a search for python with remote, internship and India as filters.
- **Shareable searches.** Every filter is in the URL.
- **Alerts without an account.** Save a search and the site shows what's new in it on your next visit. For email, there is an RSS feed for every country, every kind of job and both together (`site/feeds/index.json` lists them); a free service such as Blogtrottr turns one into a daily email.
- **Pip, the helper.** Ask "how many startups are hiring?" and then just "in India": it counts today's jobs and remembers what the conversation is about. It is rules and counting, not an AI, and nothing leaves the browser.

## How it works

```
companies/companies.json ──► crawl (Go, 12 boards at a time) ──► extract ──► site/data ──► GitHub Pages
        ▲                    Greenhouse · Lever · Ashby           level, role, region,     site/feeds/*.xml
   discover (finds each       SmartRecruiters · Pinpoint           remote, visa, salary, tech
   company's job board)       Workable · Recruitee · Personio
                              Teamtailor · Keka · Kula · Gem
                              Breezy · Rippling · Recruiterbox
                              BambooHR
```

- **Go, no dependencies.** One command crawls every board, extracts the fields with tested rules, and writes a compact dataset and RSS feeds.
- **Static site.** The browser downloads the dataset and filters it locally, so searches are instant and hosting is free. The data comes in pieces, newest first: `meta.json` describes the dataset, `jobs-0.json` holds the newest 2,000 jobs and each later file 10,000 more, so results show before everything has arrived. Pieces that hold only jobs open for more than 60 days are fetched when someone asks for those jobs. `jobs.json` is the whole dataset in one file.
- **GitHub Actions** runs the tests, the crawl and the deploy every day. Yesterday's published `jobs.json` is the only state. It keeps the first-seen date of jobs whose board gives none, so no database is needed.
- **SmartRecruiters, Kula, Breezy, Rippling and BambooHR** list jobs without their text, so each posting is read once (up to 6,000 a run for each system) and remembered; until then a job shows without salary or skills, marked "Details not read yet".
- A board that fails for a day keeps yesterday's jobs on the site. If more than 20% of boards fail, or the job count drops below 70% of yesterday's, nothing is published and the old data stays up.

## Interview practice

[Fledgeboard Interview](https://fledgeboard-interview.web.app) is a separate, free site where Pip interviews you out loud, from your resume and a job, and then shows what to fix. Each Greenhouse, Lever and Ashby job here links to it with "Practise the interview". It is not part of this repository.

## Resume tools

`site/resume/` is a free resume tool that needs no account. The resume is read in the browser and kept in the browser.

- **Can software read your resume?** A checklist of what every applicant tracking system needs: real text, contact details, sections and dates it can find. There is no universal "ATS score", because every company's system works differently and most don't score resumes at all, so Fledgeboard doesn't show one.
- **Skills a job asks for.** It reads a job's skills from the job's own board and shows which of them your resume mentions. A count, not a score.
- **Honest tailoring.** It suggests only changes that reword or reorder what the resume already says. It never adds a skill unless you say you have it.
- **Reading files:** PDF (pdf.js, loaded on demand), Word (`.docx`) and text.
- **Your own format:** a Word file can be downloaded with the accepted changes written into your own document, keeping its fonts and layout. There are also 15 one-column templates; a PDF comes from the browser's print dialog, so it is real text.
- **Optional account:** signing in (Firebase Auth, email or Google) only saves the resume to Firestore so it can be used on another device. `firebase/firestore.rules` lets each user read and write only `users/{their id}`.

"Save to account" stays hidden until `firebase` in `site/config.js` holds a web app config. To turn it on:

1. In the [Firebase console](https://console.firebase.google.com), create a project. Keep it on the Spark plan.
2. In **Authentication**, enable **Email/Password** and **Google**. Under **Settings → Authorized domains**, add your Pages domain.
3. In **Firestore Database**, create a database and paste `firebase/firestore.rules` into **Rules**.
4. In **Project settings → Your apps**, add a web app and copy its config object into `site/config.js`.

## Deploy your own

Fork it, then in **Settings → Pages** set **Source: GitHub Actions**. The workflow in `.github/workflows/daily.yml` tests, crawls and deploys every day. Change the URLs in the workflow and in `cmd/fledgeboard` to your own, and replace `site/config.js` with your own settings.

## Run it

```sh
go run ./cmd/fledgeboard crawl        # read every board, write site/data and site/feeds
go run ./cmd/fledgeboard serve        # http://127.0.0.1:8000
go test ./...
go run ./cmd/fledgeboard crawl -offline   # rebuild site/data from jobs.json for the companies still listed, without reading any board
```

Where the company list comes from, and the rules for adding a board, are in [`companies/SOURCES.md`](companies/SOURCES.md). To add companies, append names to `companies/candidates.txt` and run `go run ./cmd/fledgeboard discover -merge`. It asks Greenhouse, Lever and Ashby for each company, keeps the board with the most jobs, and skips a board if its postings never name the company. A board on Workable or Recruitee has to be named, as `Name | workable:slug` or `Name | recruitee:slug`. `go run ./cmd/fledgeboard yc` writes the hiring Y Combinator companies to `companies/yc.txt` as candidates.

## Support

Fledgeboard is free and stays free. If it helped you, you can tip me with [PayPal](https://paypal.me/ArjunSingh437), or with UPI from India (`arjunonline17@okhdfcbank`). It's completely optional; sharing the link helps just as much.

## License

All rights reserved: this code is private and may not be copied, changed or redistributed without permission. Job data belongs to the companies that posted it; Fledgeboard links back to every original posting. Fledgeboard is not affiliated with any company listed, and the extracted details (salary, visa, level) can be wrong, so check the original posting. Companies can ask for removal at https://github.com/arjunsinghdev/fledgeboard-feedback/issues.
