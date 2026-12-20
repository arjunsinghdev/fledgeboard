/* Resume tools: how to learn a skill you don't have yet, and what it's worth.
   Time estimates are for job-ready basics at 1-2 hours a day, not mastery.
   Every link here is free. Job counts come from the site's own job data. */
(function () {
  "use strict";
  var S = window.FRS = window.FRS || {};

  var FCC_YT = "https://www.youtube.com/@freecodecamp/search?query=";
  // [days, [[title, url], ...], project idea]
  var L = {
    "sql": [21, [["SQLBolt: interactive lessons", "https://sqlbolt.com/"], ["Kaggle: Intro to SQL", "https://www.kaggle.com/learn/intro-to-sql"], ["Mode SQL tutorial", "https://mode.com/sql-tutorial/"]], "Load a public dataset (say, a city's bike trips) into SQLite or Postgres and answer 10 business questions with queries: busiest hours, top routes, month-on-month growth. Put the queries and answers in a GitHub README."],
    "python": [30, [["Kaggle: Python", "https://www.kaggle.com/learn/python"], ["The official Python tutorial", "https://docs.python.org/3/tutorial/"], ["freeCodeCamp: Scientific Computing with Python", "https://www.freecodecamp.org/learn"]], "Write a script that pulls data from a free API (weather, cricket scores, GitHub), cleans it and saves a CSV plus a chart. Add tests and a README."],
    "excel": [10, [["Microsoft: Excel training", "https://support.microsoft.com/en-us/excel"], ["Chandoo: Excel basics", "https://chandoo.org/wp/excel-basics/"]], "Build a monthly expense tracker with tables, SUMIFS, XLOOKUP, a pivot table and a chart, then a one-page summary sheet."],
    "google sheets": [7, [["Google Sheets training", "https://support.google.com/a/users/answer/9282959"]], "Build a shared budget or job-application tracker with QUERY, filters and a chart."],
    "power bi": [14, [["Microsoft Learn: Power BI", "https://learn.microsoft.com/en-us/training/powerplatform/power-bi"]], "Turn a public sales dataset into a 2-page Power BI report with slicers and 3 DAX measures. Publish screenshots and the .pbix on GitHub."],
    "tableau": [14, [["Tableau Public (free) and its how-to videos", "https://public.tableau.com/"]], "Make a dashboard on Tableau Public from an open dataset and link it from your resume."],
    "looker": [14, [["Google Cloud Skills Boost", "https://www.cloudskillsboost.google/"]], "Model a small dataset in LookML and build one dashboard."],
    "statistics": [30, [["Khan Academy: Statistics and probability", "https://www.khanacademy.org/math/statistics-probability"], ["Seeing Theory (visual)", "https://seeing-theory.brown.edu/"]], "Analyse an A/B test dataset: compare the groups, compute a confidence interval and write up what you'd decide."],
    "a/b testing": [14, [["Khan Academy: Significance tests", "https://www.khanacademy.org/math/statistics-probability/significance-tests-one-sample"], ["Evan Miller's A/B tools", "https://www.evanmiller.org/ab-testing/"]], "Take a public experiment dataset, check sample size, run the test and write a one-page decision memo."],
    "r": [30, [["R for Data Science (free book)", "https://r4ds.hadley.nz/"]], "Clean and chart a public dataset with the tidyverse and publish the report with Quarto."],
    "sas": [30, [["SAS free training", "https://www.sas.com/en_us/learn/academic-programs/resources/free-sas-e-learning.html"]], "Repeat a small analysis you did in Excel or Python in SAS."],
    "pandas": [14, [["Kaggle: Pandas", "https://www.kaggle.com/learn/pandas"], ["pandas: 10 minutes to pandas", "https://pandas.pydata.org/docs/user_guide/10min.html"]], "Clean a messy CSV (dates, missing values, duplicates) and produce 5 charts that answer a question."],
    "machine learning": [60, [["Google: Machine Learning Crash Course", "https://developers.google.com/machine-learning/crash-course"], ["Kaggle: Intro to Machine Learning", "https://www.kaggle.com/learn/intro-to-machine-learning"]], "Enter a beginner Kaggle competition (Titanic, House Prices), and write up what features helped and why."],
    "pytorch": [30, [["PyTorch tutorials", "https://pytorch.org/tutorials/"], ["Learn PyTorch for Deep Learning (free book)", "https://www.learnpytorch.io/"]], "Train an image classifier on a small dataset and deploy it as a tiny web demo."],
    "tensorflow": [30, [["TensorFlow tutorials", "https://www.tensorflow.org/tutorials"]], "Train a text or image classifier and export it for the browser with TensorFlow.js."],
    "llms": [21, [["Hugging Face: LLM course", "https://huggingface.co/learn/llm-course"]], "Build a small app that answers questions over your own notes (retrieval + a free open model) and write up where it fails."],
    "git": [5, [["Learn Git Branching (interactive)", "https://learngitbranching.js.org/"], ["Pro Git (free book)", "https://git-scm.com/book/en/v2"]], "Put every project on GitHub with clear commits, a branch, a pull request and a README."],
    "docker": [7, [["Docker: Get started", "https://docs.docker.com/get-started/"]], "Containerise one of your apps with a Dockerfile and docker compose (app + database)."],
    "kubernetes": [30, [["Kubernetes basics (interactive)", "https://kubernetes.io/docs/tutorials/kubernetes-basics/"]], "Run your Docker app on a local cluster (kind or minikube) with a Deployment, Service and ConfigMap."],
    "terraform": [14, [["HashiCorp Terraform tutorials", "https://developer.hashicorp.com/terraform/tutorials"]], "Describe a small cloud setup (a bucket and a VM) in Terraform, apply it on a free tier, then destroy it."],
    "aws": [30, [["AWS Skill Builder (free courses)", "https://skillbuilder.aws/"], ["AWS Free Tier", "https://aws.amazon.com/free/"]], "Host a static site on S3 + CloudFront and a small API on Lambda, all within the free tier."],
    "gcp": [30, [["Google Cloud Skills Boost", "https://www.cloudskillsboost.google/"]], "Deploy a small app on Cloud Run with a Cloud SQL or Firestore backend."],
    "azure": [30, [["Microsoft Learn: Azure", "https://learn.microsoft.com/en-us/training/azure/"]], "Deploy a web app on Azure App Service with a free-tier database."],
    "javascript": [30, [["javascript.info", "https://javascript.info/"], ["MDN: JavaScript guide", "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide"]], "Build a to-do or expense app with local storage, no framework, and host it on GitHub Pages."],
    "typescript": [10, [["TypeScript handbook", "https://www.typescriptlang.org/docs/handbook/intro.html"]], "Convert one of your JavaScript projects to TypeScript with strict mode on."],
    "react": [30, [["react.dev: Learn React", "https://react.dev/learn"]], "Build a job tracker in React with search, filters and saved items, and deploy it."],
    "next.js": [14, [["Next.js Learn course", "https://nextjs.org/learn"]], "Build a small blog or dashboard with Next.js and deploy it on a free host."],
    "vue": [21, [["Vue tutorial", "https://vuejs.org/tutorial/"]], "Build a small dashboard in Vue that reads a public API."],
    "angular": [30, [["Angular tutorials", "https://angular.dev/tutorials"]], "Build a CRUD app with routing and forms in Angular."],
    "node.js": [21, [["Node.js: Learn", "https://nodejs.org/en/learn"]], "Build a REST API with Express and a database, with tests and a README."],
    "go": [21, [["A Tour of Go", "https://go.dev/tour/"], ["Go by Example", "https://gobyexample.com/"]], "Write a CLI tool or a small REST service in Go with tests."],
    "java": [45, [["dev.java: Learn", "https://dev.java/learn/"], ["MOOC.fi: Java Programming", "https://java-programming.mooc.fi/"]], "Build a REST API with Spring Boot and a database."],
    "spring": [21, [["Spring guides", "https://spring.io/guides"]], "Build a REST API with Spring Boot, JPA and tests."],
    "kotlin": [21, [["Kotlin: Getting started", "https://kotlinlang.org/docs/getting-started.html"]], "Build a small Android app or a Ktor service."],
    "swift": [30, [["Hacking with Swift: 100 Days of SwiftUI", "https://www.hackingwithswift.com/100/swiftui"]], "Ship a small SwiftUI app to TestFlight or show it in a screen recording."],
    "rust": [45, [["The Rust Book", "https://doc.rust-lang.org/book/"], ["Rustlings exercises", "https://github.com/rust-lang/rustlings"]], "Write a CLI tool in Rust and publish it on GitHub."],
    "c++": [45, [["learncpp.com", "https://www.learncpp.com/"]], "Implement a data structure library or a small game with tests."],
    "c#": [30, [["Microsoft Learn: C#", "https://learn.microsoft.com/en-us/dotnet/csharp/"]], "Build a small ASP.NET Core API."],
    "ruby": [21, [["Ruby in Twenty Minutes", "https://www.ruby-lang.org/en/documentation/quickstart/"]], "Write a small script or gem in Ruby."],
    "rails": [30, [["Rails guides: Getting started", "https://guides.rubyonrails.org/getting_started.html"]], "Build a small CRUD app with Rails and deploy it."],
    "php": [21, [["PHP: The Right Way", "https://phptherightway.com/"]], "Build a small Laravel or plain-PHP app with a database."],
    "django": [21, [["Django tutorial", "https://docs.djangoproject.com/en/stable/intro/tutorial01/"]], "Build a small Django app with auth and an admin page."],
    "fastapi": [10, [["FastAPI tutorial", "https://fastapi.tiangolo.com/tutorial/"]], "Build a REST API with FastAPI, a database and tests."],
    "graphql": [10, [["graphql.org: Learn", "https://graphql.org/learn/"]], "Add a GraphQL API on top of a small database."],
    "postgresql": [14, [["PostgreSQL tutorial", "https://www.postgresqltutorial.com/"]], "Design a schema for a small app, add indexes and explain a slow query."],
    "mysql": [14, [["MySQL tutorial", "https://www.mysqltutorial.org/"]], "Design a schema for a small app and write its reporting queries."],
    "mongodb": [10, [["MongoDB University (free)", "https://learn.mongodb.com/"]], "Build a small API that stores data in MongoDB Atlas free tier."],
    "redis": [7, [["Redis University (free)", "https://university.redis.io/"]], "Add a Redis cache to an API and measure the speed-up."],
    "kafka": [14, [["Confluent Developer courses", "https://developer.confluent.io/courses/"]], "Build a producer and consumer pipeline that processes a stream of events."],
    "spark": [21, [["Spark quick start", "https://spark.apache.org/docs/latest/quick-start.html"]], "Process a large public dataset with PySpark and write the results to Parquet."],
    "snowflake": [14, [["Snowflake: free trial and quickstarts", "https://quickstarts.snowflake.com/"]], "Load a dataset into a Snowflake trial and build a few reporting views."],
    "dbt": [14, [["dbt Learn (free courses)", "https://learn.getdbt.com/"]], "Build a small dbt project on DuckDB or Postgres with tests and docs."],
    "airflow": [14, [["Airflow tutorial", "https://airflow.apache.org/docs/apache-airflow/stable/tutorial/index.html"]], "Schedule a daily pipeline that fetches data from an API and loads it into a database."],
    "figma": [14, [["Figma: Learn design", "https://help.figma.com/hc/en-us/sections/30880632542743-Figma-Design-for-beginners"]], "Redesign one screen of an app you use, with components and a short case study."],
    "salesforce": [21, [["Trailhead (free)", "https://trailhead.salesforce.com/"]], "Earn a few Trailhead badges and build a small custom object with a report."],
    "hubspot": [10, [["HubSpot Academy (free)", "https://academy.hubspot.com/"]], "Get a free HubSpot Academy certificate and set up a small pipeline in a free account."],
    "jira": [3, [["Atlassian: Agile coach", "https://www.atlassian.com/agile"]], "Run your next project with a Jira board: epics, stories and a sprint."],
    "powerpoint": [5, [["Microsoft: PowerPoint training", "https://support.microsoft.com/en-us/powerpoint"]], "Turn one of your projects into a 5-slide story: problem, approach, result."],
    "alteryx": [14, [], "Rebuild an Excel cleanup process as an Alteryx workflow."],
    "linux": [10, [["Linux Journey", "https://linuxjourney.com/"]], "Set up a small server (a VM or a free cloud box), add a user, a firewall and a cron job."],
    "html": [7, [["MDN: Learn web development", "https://developer.mozilla.org/en-US/docs/Learn"]], "Build your own portfolio page and host it on GitHub Pages."],
    "css": [14, [["MDN: Learn web development", "https://developer.mozilla.org/en-US/docs/Learn"]], "Rebuild a page you like, responsive on phones, without a framework."]
  };
  var ALIAS = { "golang": "go", "postgres": "postgresql", "spring boot": "spring", "llm": "llms", "large language models": "llms", "pyspark": "spark", "apache spark": "spark", "k8s": "kubernetes", "amazon web services": "aws", "google cloud": "gcp", "nodejs": "node.js", "node": "node.js", "js": "javascript", "ms excel": "excel", "microsoft excel": "excel", "ml": "machine learning", "statistical analysis": "statistics", "experimentation": "a/b testing" };
  function keyOf(label) { var k = String(label).toLowerCase(); return ALIAS[k] || k; }

  S.learnInfo = function (label) {
    var x = L[keyOf(label)];
    var res = (x ? x[1] : []).slice();
    res.push(["YouTube: " + label + " full course for beginners", "https://www.youtube.com/results?search_query=" + encodeURIComponent(label + " full course for beginners")]);
    if (!x) res.push(["freeCodeCamp on YouTube: " + label, FCC_YT + encodeURIComponent(label)]);
    return {
      known: !!x,
      days: x ? x[0] : null,
      res: res,
      project: x ? x[2] : "Build one small project that uses " + label + " end to end, put it on GitHub with a short README, and add it to your resume's Projects section."
    };
  };
  S.weeks = function (days) { return days <= 10 ? "about " + days + " days" : days < 60 ? "about " + Math.round(days / 7) + " weeks" : "about " + Math.round(days / 30) + " months"; };

  // ---------- demand, from the site's own job list ----------
  var jobsP = null;
  S.loadJobs = function () {
    // the same pieces the job search loads: jobs posted in the last 60 days
    var get = function (u) { return fetch(u, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }); };
    if (!jobsP) jobsP = get("../data/meta.json").then(function (m) {
      var n = (m.chunks || []).length, nw = m.chunk_newest, first = n, today = Math.floor(Date.now() / 864e5);
      if (nw && nw.length === n) for (first = 1; first < n && nw[first] >= today - 60; first++);
      var asks = []; for (var i = 0; i < first; i++) asks.push(get("../data/jobs-" + i + ".json"));
      return Promise.all(asks).then(function (cs) {
        m.jobs = [];
        cs.forEach(function (c) { if (c.generated && c.generated !== m.generated) throw new Error("the job list changed while loading"); m.jobs = m.jobs.concat(c.jobs); });
        return m;
      });
    }).then(function (d) {
      var F = {}; d.fields.forEach(function (f, i) { F[f] = i; });
      var tags = d.tags.map(function (t) { return t.toLowerCase(); });
      return {
        tags: tags, countries: d.countries || [], regs: d.country_regions || [],
        jobs: d.jobs.map(function (r) { return { t: (r[F.tags] || []).map(function (i) { return tags[i]; }), c: F.countries != null ? r[F.countries] || [] : [], g: r[F.regions], f: r[F.flags] }; })
      };
    }).catch(function (e) { jobsP = null; throw e; });
    return jobsP;
  };
  // the site's tags this resume shows
  S.haveTags = function (R, tags) {
    var text = S.text(R), have = {};
    tags.forEach(function (t) {
      var d = S.DICT.filter(function (x) { return keyOf(x.label) === t || x.names.some(function (n) { return keyOf(n) === t; }); })[0];
      if (d && d.re.test(text)) have[t] = 1;
    });
    return have;
  };
  // how many jobs ask for a skill, and how many more you'd fully match by learning it
  S.demand = function (D, label, have, country) {
    var t = keyOf(label); if (D.tags.indexOf(t) < 0) return null;
    var ci = country ? D.countries.indexOf(country) : -1;
    var need = 0, here = 0, now = 0, unlock = 0;
    D.jobs.forEach(function (j) {
      if (!j.t.length) return;
      var miss = 0, asks = false;
      for (var i = 0; i < j.t.length; i++) { if (j.t[i] === t) asks = true; else if (!have[j.t[i]]) miss++; }
      // the same rule as the job search's country filter
      var inHere = ci >= 0 && (j.c.indexOf(ci) >= 0 || ((j.f & 1) && ((j.g & 128) || (!j.c.length && (j.g & (D.regs[ci] || 0))))));
      if (asks) { need++; if (inHere) here++; if (!miss) { if (have[t]) now++; else unlock++; } }
      else if (!miss) now++;
    });
    return { need: need, here: here, now: now, unlock: unlock, has: !!have[t], total: D.jobs.length, country: ci >= 0 ? country : "" };
  };
  S.myCountry = function () { try { var c = localStorage.getItem("fr_country"); return c && c !== "none" ? c : ""; } catch (e) { return ""; } };
})();
