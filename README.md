# Freshroles

**Every tech job, straight from the source.** Freshroles reads the careers pages of hundreds of tech companies every day and puts every open role in one fast, free search.

**→ [arjunsinghdev.github.io/freshroles](https://arjunsinghdev.github.io/freshroles/)**

![Freshroles](site/assets/og.png)

## Why

Job boards are full of reposts, expired listings and recruiter spam, and most hide the two things people filter on first: **pay** and **visa sponsorship**. But most tech companies hire through Greenhouse, Lever or Ashby, and all three publish each company's openings as public data. Freshroles reads that data directly, every day.

- **Straight from the company.** Every listing links to the company's own application page.
- **Salary.** US pay-transparency laws mean many postings now state a range. Freshroles reads it from the job board's salary field or from the posting text (`$150,000 – $190,000`, `$45/hr`, `£70k–£90k`, multi-zone ranges).
- **Visa sponsorship.** Marked when the posting says the company sponsors, and also when it says it *can't*.
- **Fresh first.** Sorted by posting date. Roles open for 60+ days are flagged.
- **Remote, level, role.** Intern and new-grad roles, remote, region, and kind of role.
- **Shareable searches.** Every filter is in the URL.
- **Alerts without an account.** RSS feeds for new jobs (all, remote, entry level, visa sponsorship, software engineering, AI/ML).

## How it works

```
companies/companies.json ──► crawl (Go, 12 boards at a time) ──► extract ──► site/data/jobs.json ──► GitHub Pages
        ▲                       Greenhouse · Lever · Ashby         level, role, region,     site/feeds/*.xml
   discover (finds each company's ATS)                             remote, visa, salary, tech
```

- **Go, no dependencies.** One command crawls every board, extracts the fields with tested rules, and writes a compact JSON dataset and RSS feeds.
- **Static site.** The browser downloads the dataset once and filters it locally, so searches are instant and hosting is free.
- **GitHub Actions** runs the tests, the crawl and the deploy every day. Yesterday's published data is the only state. It keeps the first-seen date of jobs whose board gives none, so no database is needed.
- A board that fails for a day keeps yesterday's jobs on the site. If more than 20% of boards fail, or the job count drops below 70% of yesterday's, nothing is published and the old data stays up.

## Resume Studio

`site/resume/` is an optional resume tool for signed-in users. It reads a resume and checks it the way an ATS would. It gets each job's skills from the job's own board API, and suggests only changes that reword or reorder what the resume already says. It never adds a skill unless the user says they have it.

- **Reading files:** PDF (pdf.js, loaded on demand), Word (`.docx`) and text are read in the browser.
- **Your own format:** a Word file can be downloaded with the accepted changes written into the user's own document, keeping its fonts and layout.
- **Templates:** 15 optional one-column templates. A PDF comes from the browser's print dialog, so it is real text.
- **Accounts:** Firebase Auth (email or Google) and Firestore on the free Spark plan. `firebase/firestore.rules` lets each user read and write only `users/{their id}`.
- **Helper bot:** rule-based, with no AI and no API costs.

The Studio stays hidden until `firebase` in `site/config.js` holds a web app config. To turn it on:

1. In the [Firebase console](https://console.firebase.google.com), create a project. Keep it on the Spark plan.
2. In **Authentication**, enable **Email/Password** and **Google**. Under **Settings → Authorized domains**, add your Pages domain.
3. In **Firestore Database**, create a database and paste `firebase/firestore.rules` into **Rules**.
4. In **Project settings → Your apps**, add a web app and copy its config object into `site/config.js`.

On `localhost`, with no config, the Studio uses fake accounts stored in the browser so it can be developed offline.

## Deploy your own

Fork it, then in **Settings → Pages** set **Source: GitHub Actions**. The workflow in `.github/workflows/daily.yml` tests, crawls and deploys every day. Change the URLs in the workflow and in `cmd/freshroles` to your own.

## Run it

```sh
go run ./cmd/freshroles crawl        # read every board, write site/data and site/feeds
go run ./cmd/freshroles serve        # http://127.0.0.1:8000
go test ./...
```

To add companies, append names to `companies/candidates.txt` and run `go run ./cmd/freshroles discover`. It asks all three ATSs for each company, keeps the board with the most jobs, and skips a board if its postings never name the company.

## Support

Freshroles is free and stays free. If it helped you, you can tip me with [PayPal](https://paypal.me/ArjunSingh437), or with UPI from India (`arjunonline17@okhdfcbank`). It's completely optional; sharing the link helps just as much.

## License

MIT. Job data belongs to the companies that posted it; Freshroles links back to every original posting. Freshroles is not affiliated with any company listed, and the extracted details (salary, visa, level) can be wrong, so check the original posting. Companies can ask for removal by opening an issue.
