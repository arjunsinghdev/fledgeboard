<div align="center">

<img src="site/assets/favicon.svg" width="72" alt="">

# Fledgeboard

**Jobs straight from the company. Nothing in between.**

Fledgeboard reads the careers pages of thousands of companies twice a day and puts every open role in one fast, free search. No reposts, no recruiters, no account.

[![Open jobs](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Farjunsinghdev.github.io%2Ffledgeboard%2Fdata%2Fstats.json&query=%24.jobs&label=open%20jobs&color=2f7d5b)](https://arjunsinghdev.github.io/fledgeboard/)
[![Companies](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Farjunsinghdev.github.io%2Ffledgeboard%2Fdata%2Fstats.json&query=%24.companies&label=companies&color=2f7d5b)](https://arjunsinghdev.github.io/fledgeboard/)
[![New since yesterday](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Farjunsinghdev.github.io%2Ffledgeboard%2Fdata%2Fstats.json&query=%24.new_24h&label=new%20since%20yesterday&color=c2410c)](https://arjunsinghdev.github.io/fledgeboard/)
![Updated twice a day](https://img.shields.io/badge/updated-twice%20a%20day-555)
![Go, no dependencies](https://img.shields.io/badge/Go-no%20dependencies-00ADD8?logo=go&logoColor=white)

### [→ arjunsinghdev.github.io/fledgeboard](https://arjunsinghdev.github.io/fledgeboard/)

</div>

<p align="center"><img src="docs/screenshot.png" alt="The Fledgeboard job search: a search box, one-tap filters and a list of jobs with pay and visa details" width="860"></p>

Fledgeboard was called Freshroles until December 2026. It was renamed because an unrelated job site already uses that name.

## Why

Job boards are full of reposts, expired listings and recruiter spam, and most hide the two things people filter on first: **pay** and **visa sponsorship**. But most companies hire through software such as Greenhouse, Lever, Ashby, Teamtailor or Keka, which publishes each company's openings as public data. Fledgeboard reads that data directly, so every listing is real, current and one click from the company's own application page.

## Features

| | |
|---|---|
| **Straight from the company** | Every listing opens the company's own application page. No agencies, no aggregators. |
| **Salary, as written** | Read from the job board's salary field or the posting text (`$150,000 – $190,000`, `$45/hr`, `£70k–£90k`). |
| **Visa sponsorship** | Marked when the posting says the company sponsors, and also when it says it *can't*. |
| **Fresh by default** | Sorted by posting date. Roles open for more than 60 days are hidden unless you ask. |
| **One-tap filters** | Freshers, remote, YC startups, small teams, pay, level, role, job type, country. |
| **Who is hiring** | The companies with the most open jobs in the country you pick, one tap from their list. |
| **Plain-words search** | "remote python intern india" becomes a search for python with remote, internship and India as filters. |
| **What the jobs ask for** | For any search, the skills those jobs name most, so you know what to learn and what to put on your resume. |
| **Alerts without an account** | Save a search and the site shows what's new in it on your next visit. Every country and kind of job also has an RSS feed for daily email. |
| **Pip, the helper** | Ask "who's hiring freshers in Bangalore?", then "what do they pay?" or "not senior". Pip understands "not", "or", levels, years of experience, LPA and typos, shows the newest matches in the chat, compares roles and places, and says so when it can't use part of a question. It counts today's jobs in the browser and remembers the conversation. |
| **Resume tools** | Check that hiring software can read your resume, see which skills a job asks for that it doesn't mention, and group jobs into buckets with a resume version each. |
| **Interview practice** | Every Greenhouse, Lever and Ashby job links to a free mock interview built from that job. |
| **Browse pages** | A plain page for every country and kind of job, plus a sitemap, so search engines can find the jobs. |
| **Shareable** | Every filter is in the URL. |

## How it works

```mermaid
flowchart TB
    cron(["GitHub Actions: 06:17 and 18:17 UTC, and every push to main"])
    boards[["Company job boards<br/>Greenhouse · Lever · Ashby · Workable · Recruitee · SmartRecruiters<br/>Personio · Pinpoint · Keka · Kula · Teamtailor · Gem<br/>Recruiterbox · Breezy · Rippling · BambooHR"]]

    subgraph crawler ["Go crawler: cmd/fledgeboard"]
        direction LR
        companylist[("companies.json")] --> readers["16 hiring-system readers<br/>internal/ats"]
        readers --> build["extract and build<br/>internal/build"]
        prev[("yesterday's jobs.json")] --> build
    end

    subgraph out ["Published files"]
        direction LR
        chunks["data/meta.json<br/>data/jobs-0..n.json<br/>data/stats.json<br/>data/now.json"]
        feeds["feeds/*.xml<br/>RSS per country and kind"]
        pages["jobs/ browse pages<br/>sitemap.xml"]
        chunks ~~~ feeds ~~~ pages
    end

    subgraph app ["Browser app: site/"]
        direction LR
        search["Search and filters"]
        alerts["Alerts and NEW badges"]
        pip["Pip, the helper"]
        resume["Resume tools<br/>and job buckets"]
        search ~~~ alerts ~~~ pip ~~~ resume
    end

    cron --> crawler
    boards -.-> readers
    build --> out
    out --> gh{{"GitHub Pages"}}
    gh --> app
    app -- "handoff.js, postMessage" --> iv(["Fledgeboard Interview<br/>fledgeboard-interview.web.app"])
```

- **Go, no dependencies.** One command reads every board, extracts level, role, region, remote, visa, salary and skills with tested rules, and writes a compact dataset, RSS feeds and browse pages.
- **Static site.** The browser downloads the dataset and filters it locally, so searches are instant and hosting is free. The data comes in pieces, newest first: `meta.json` describes the dataset, `jobs-0.json` holds the newest 2,000 jobs and each later file 10,000 more, so results show before everything has arrived. Pieces that hold only jobs open for more than 60 days are fetched when someone asks for those jobs. `jobs.json` is the whole dataset in one file.
- **No database.** Yesterday's published `jobs.json` is the only state. It keeps the first-seen date of jobs whose board gives none.
- **Details read once.** SmartRecruiters, Kula, Breezy, Rippling and BambooHR list jobs without their text, so each posting is read once (up to 6,000 a run for each system) and remembered; until then a job shows without salary or skills, marked "Details not read yet".

### The daily run and its publish guards

A bad crawl never replaces good data. A board that fails keeps yesterday's jobs, and three guards decide whether anything is published at all.

```mermaid
sequenceDiagram
    autonumber
    participant A as GitHub Actions
    participant C as Go crawler
    participant B as Company job boards
    participant P as GitHub Pages

    A->>A: gofmt, go vet, go test -race, node --test
    A->>P: fetch yesterday's jobs.json
    P-->>A: jobs.json
    A->>C: crawl -workers 12
    loop every company, 12 at a time
        C->>B: read the board
        B-->>C: jobs, or an error
    end
    Note over C: A board that failed keeps yesterday's jobs.<br/>One provider down is set aside.
    alt more than 20% of the other boards failed
        C-->>A: error: keep the old data
    else total jobs below 70% of yesterday's
        C-->>A: error: keep the old data
    else a provider with 1,000+ jobs lost more than half
        C-->>A: error: keep the old data
    else all guards pass
        C->>C: write data chunks, feeds, browse pages, sitemap
        A->>P: upload and deploy site/
    end
```

### Handing off to interview practice

The interview site is another origin, so it can't read what this browser keeps for Fledgeboard. Nothing goes through a server: the resume and buckets pass tab to tab, only to a window opened from here, and only when the person asks for them there.

```mermaid
sequenceDiagram
    participant U as You
    participant F as Fledgeboard tab
    participant I as Interview tab

    U->>F: click "Practise interview"
    F->>I: window.open with from=fb, cv=1 if a resume is saved, bk=1 if buckets exist
    U->>I: choose "use my Fledgeboard resume"
    I->>F: postMessage fbi:want-resume
    F->>F: check the origin and that this tab opened it
    F-->>I: postMessage fbi:resume as plain text
    I->>F: postMessage fbi:want-buckets
    F-->>I: postMessage fbi:buckets, up to 50 jobs each
```

## Interview practice

[Fledgeboard Interview](https://fledgeboard-interview.web.app) is a separate, free site where you practise an interview out loud, from your resume and a job, and then see what to fix. Each Greenhouse, Lever and Ashby job here links to it with "Practise interview". It is not part of this repository.

## Resume tools in detail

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
node --test tests/*.test.js   # Pip's questions
go run ./cmd/fledgeboard crawl -offline   # rebuild site/data from jobs.json for the companies still listed, without reading any board
```

Where the company list comes from, and the rules for adding a board, are in [`companies/SOURCES.md`](companies/SOURCES.md). To add companies, append names to `companies/candidates.txt` and run `go run ./cmd/fledgeboard discover -merge`. It asks Greenhouse, Lever and Ashby for each company, keeps the board with the most jobs, and skips a board if its postings never name the company. A board on Workable or Recruitee has to be named, as `Name | workable:slug` or `Name | recruitee:slug`. `go run ./cmd/fledgeboard yc` writes the hiring Y Combinator companies to `companies/yc.txt` as candidates.

## Support

Fledgeboard is free and stays free. If it helped you, you can tip me with [PayPal](https://paypal.me/ArjunSingh437), or with UPI from India (`arjunonline17@okhdfcbank`). It's completely optional; sharing the link helps just as much.

## License

Copyright (c) 2026 Arjun Singh. The code is open source under the [GNU AGPL v3.0](LICENSE): you can use, change and share it, and if you run a changed version as a website you must offer its source to the people who use it. The Bricolage Grotesque font has its own licence, in [`site/assets/fonts/OFL.txt`](site/assets/fonts/OFL.txt). Company names and logos belong to their owners and are not covered by it.

Job data belongs to the companies that posted it; Fledgeboard links back to every original posting. Fledgeboard is not affiliated with any company listed, and the extracted details (salary, visa, level) can be wrong, so check the original posting.

Feedback, bug reports and removal requests: [github.com/arjunsinghdev/fledgeboard-feedback](https://github.com/arjunsinghdev/fledgeboard-feedback/issues).
