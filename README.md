# Vienna Engineering Radar

Daily-scraped Vienna job board for SDET/QA, AI/LLM, Python/tooling SWE, and Platform/SRE roles, served as a static React app with an interactive commute map.

[![CI](https://github.com/Konoszaf1/vienna-set-tracker/actions/workflows/ci.yml/badge.svg)](https://github.com/Konoszaf1/vienna-set-tracker/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Live Demo](https://img.shields.io/badge/demo-live-brightgreen)](https://konoszaf1.github.io/vienna-set-tracker/)

## Features

- **Multi-track feed**: Scrapes `karriere.at`, `kununu`, `devjobs.at`, and JobSpy (LinkedIn, Indeed, Google Jobs) daily via GitHub Actions, reconciles listings with stable IDs, and prunes dead postings after two failed checks.
- **Dense list & inspector**: Filter by career track, German requirement, salary band, posting age, or shortlist status; inspect any company for a 2026 Austrian 14-payment gross/net breakdown, employer reviews, and CV transfer notes.
- **Vienna commute map**: Clustered office pins colored by salary tier, draggable home pin, 2/5/10 km commute rings, distance filters, and Dark / Vienna Gray (`basemap.at`) / Light basemaps.
- **Market analytics**: Daily active openings, weekly inflow, career-track mix, top employers, tech stack, language requirements, and Vienna district breakdown.

## Career Tracks

`scripts/jobValidator.mjs` and `scripts/discoverJobs.py` classify every scraped title into one of four tracks and drop non-software quality roles, management-only titles without hands-on signals, and unrelated tech stacks:

| Track | Included roles | Excluded |
|---|---|---|
| `sdet` | SDET, Test Automation Engineer, QA Engineer, Software Tester, Test Architect, Testautomatisierung | Pharma/GMP/food/manufacturing QA, manual test coordinators |
| `ai-eng` | AI / GenAI / LLM / Applied AI / Agentic Engineer, AI Evaluation & Safety, MLOps | Pure PhD research, computer vision research, AI sales/consulting |
| `swe-python` | Python / Django / FastAPI / Backend / Java Backend Engineer, Product/Generalist SWE, V&V & Safety-Critical SWE | PHP, WordPress, SAP/ABAP, Salesforce, C#/.NET, frontend-only, mobile-only |
| `swe-platform` | Platform Engineer, SRE, DevEx / Developer Productivity / Tooling, Kubernetes / DevOps Engineer | IT helpdesk, 1st/2nd-level support, Windows/network admins |

## Quick Start

Requires Node.js 20.19+ (or 22.13+ / 24+).

```bash
git clone https://github.com/Konoszaf1/vienna-set-tracker.git
cd vienna-set-tracker
npm install
npm run dev
```

## Data & Configuration

- **Salary model**: Ranks evidence in order — advertised range, advertised legal minimum (treated as a floor), company-reported anchor, then a 2026 Vienna benchmark calibrated from the [Austrian IT collective agreement](https://www.wko.at/kollektivvertrag/kollektivvertrags-abschluss-informationstechnologie-2026) (14 payments) and [karriere.at](https://www.karriere.at/gehalt/software-tester), plus an approximate 2026 Austrian gross-to-net estimate.
- **Company ratings**: `scripts/fetchCompanyRatings.mjs` caches kununu scores in `public/company-ratings.json` (14-day TTL). Add manual Glassdoor or salary entries in `public/company-ratings-manual.json`, or log personal research directly in the UI (`localStorage`).
- **Map tiles**: Uses dark-styled OpenStreetMap tiles by default and offers Austria's free `basemap.at` Vienna Gray layer. To use CARTO Dark Matter / Voyager tiles instead, set `VITE_CARTO_API_KEY` in `.env.local` (or repository secret `CARTO_API_KEY` for GitHub Pages).

## Layout

- `scripts/` — Scrapers (`search-jobs.mjs`, `discoverJobs.py`), validator, geocoding, ratings, lifecycle merge, liveness verifier, and feed validator.
- `src/` — React 18 + Vite 7 frontend (`components/`, `utils/`, `data/`, `styles/`).
- `public/` — Daily generated JSON feeds (`jobs.json`, `job-history.json`, `company-locations*.json`, `company-ratings*.json`).
- `e2e/` — Playwright end-to-end and WCAG 2.1 AA accessibility specs.

## Testing

```bash
npm run lint          # ESLint
npm test              # Vitest unit + integration tests
npm run test:coverage # Enforces >=80% utils and >=80% stmts / >=60% branches components
npm run e2e           # Playwright E2E + axe-core a11y against a production build
python3 -m unittest scripts/discoverJobs_test.py
```

See [TESTING.md](TESTING.md) for fixture and Playwright setup details.

## License

MIT
