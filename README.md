# Vienna SET/SDET Tracker

A daily-scraped job board for Vienna SDET/QA positions, served as a static single-page app with an interactive map.

[![CI](https://github.com/Konoszaf1/vienna-set-tracker/actions/workflows/ci.yml/badge.svg)](https://github.com/Konoszaf1/vienna-set-tracker/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Live Demo](https://img.shields.io/badge/demo-live-brightgreen)](https://konoszaf1.github.io/vienna-set-tracker/)

## What it does

A GitHub Actions pipeline scrapes Vienna QA/SDET listings daily from karriere.at, kununu, devjobs.at, and JobSpy (LinkedIn, Indeed, Google Jobs), geocodes office addresses, and publishes a validated `jobs.json`. The frontend searches individual vacancies before grouping them by company, shows data freshness and source status, and provides filterable cards, source-aware posting-age filters, clustered map pins, analytics, and evidence-labelled salary ranges.

Feed updates are reconciled instead of replaced wholesale. Listings receive stable IDs and server-owned `firstSeenAt` / `lastSeenAt` timestamps. Source publication dates are retained separately as `publishedAt` with provenance and confidence; the UI says “Discovered” when only tracker time is known. Partial source failures retain the last known good rows, and missing or dead jobs require two successful checks before they close. Writes are atomic and the workflow validates lifecycle, publication-date, advertised-salary, uniqueness, coordinate, freshness, and deterministic-hash contracts before deployment.

## Quick start

Use Node.js 20.19+ on the 20.x line, 22.13+ on the 22.x line, or 24+. CI uses Node 20.

```bash
git clone https://github.com/Konoszaf1/vienna-set-tracker.git
cd vienna-set-tracker
npm install
npm run dev
```

Run tests with `npm test` (unit) and `npm run e2e` (Playwright against a production build).

## Map tiles

The map uses OpenStreetMap tiles when no CARTO key is configured. To use the
original CARTO Voyager style, request a free key for `konoszaf1.github.io` at
[CARTO](https://carto.com/basemaps/apikey/). For local development, add
`VITE_CARTO_API_KEY=your-key` to `.env.local`. For GitHub Pages, set the repository
Actions secret `CARTO_API_KEY` and rebuild. The shared Pages workflow passes it to
Vite. This is a browser tile key and will be visible in the built app and tile
requests. CARTO now watermarks tiles requested without a valid key.

OpenStreetMap attribution stays visible and browser caching is used, following
the [tile usage policy](https://operations.osmfoundation.org/policies/tiles/).
Leaflet styles are bundled with the app so map layout does not depend on a CSS CDN.

## Discovery failures

After the daily refresh commits the validated feed, the Pages workflow builds that
commit and uploads the site. If Pages fails, the deployment retries the same
artifact once after 30 seconds. A failed deployment job can be rerun independently
of discovery while the artifact is retained.

JobSpy boards are queried separately so a Google rate limit cannot discard
LinkedIn or Indeed results. After two consecutive exceptions, the remaining
queries for that board are skipped for the run. Failed boards retain their prior
listings and record per-board query health in `sourceHealth.jobspy.boards`.
Even when all JobSpy boards fail, the workflow can finish other sources and
liveness verification; the existing feed validation and freshness gate still
decide whether the result can be published.

## Project structure

```
scripts/
  search-jobs.mjs       # karriere.at + kununu + devjobs.at scraper
  jobMetadata.mjs       # structured posting dates + advertised salary parser
  discoverJobs.py       # JobSpy pipeline (LinkedIn, Indeed, Google Jobs)
  jobLifecycle.mjs      # stable identity, canonicalization, merge + close rules
  atomicJson.mjs        # crash-safe JSON publication helper
  validateFeed.mjs      # final feed contract and freshness gate
  geocodeCompanies.mjs  # Nominatim geocoding for office addresses
  verify-jobs.mjs       # liveness checks, probation, and closed-job archive
  updateJobHistory.mjs  # appends daily active-job counts after verification
  jobValidator.mjs      # URL + title validation
src/
  App.jsx               # fetch, group by company, filter/sort, view toggle
  constants.js          # profile storage key
  utils/
    salaryEstimate.js   # evidence-ranked 2026 Vienna annual salary ranges
    listingRecency.js   # published/discovered age semantics and filtering
    filterSort.js       # role-level search, language/salary/recency filters
    feedHealth.js       # fresh/warning/partial/stale feed state
    normalizeTech.js    # canonical tech-tag vocabulary
    escape.js           # HTML escape + URL validation for map popups
  components/
    CompanyCard.jsx     # company card with salary, tech stack, open roles
    MapView.jsx         # Leaflet map with clustered markers, commute rings
    SettingsModal.jsx   # home address + profile settings
    StarRating.jsx      # star rating display
    Badge.jsx           # tag badges
    Modal.jsx           # reusable modal
  data/
    defaultProfile.json # seed profile (home address, commute prefs)
public/
  jobs.json             # scraped job feed (updated daily by CI)
  job-archive.json      # closed listings retained for lifecycle history
  job-history.json      # daily active listing snapshots for analytics
```

## Job validator

`scripts/jobValidator.mjs` runs a three-stage title filter on every scraped listing:

1. **Domain exclusion** — hard-rejects pharma, electrical, customer service, payroll, food safety, and manufacturing "quality" roles that share keywords but aren't software testing positions.
2. **Role-type whitelist** — title must positively match an SDET/QA engineer pattern (`test automation engineer`, `qa engineer`, `software test`, `testingenieur`, etc.). Generic titles like "QA Specialist" or "Test Coordinator" are dropped.
3. **Management filter** — rejects `Head of`, `Testmanager`, `Projektmanager`, `Coordinator`, etc. unless the title also contains a hands-on signal (`engineer`, `developer`, `architect`). Controlled by the `REJECT_MANAGEMENT` flag at the top of the file (default: `true`).

The same filter logic is ported to `scripts/discoverJobs.py` for JobSpy discoveries.

## Posting dates and salary ranges

The discovery pipeline prefers each board's own publication date: JobSpy's `date_posted` for LinkedIn/Indeed/Google and `JobPosting.datePosted` structured data on detail pages. `firstSeenAt` remains a durable tracker lifecycle timestamp, but is only presented as “Discovered” when a board date is unavailable. Recency filters and newest-first sorting use `publishedAt` first and the labelled discovery fallback second.

Salary evidence is ranked rather than collapsed into an unexplained point estimate:

1. A complete advertised range is shown directly with high confidence.
2. A legally advertised minimum is treated as a floor and combined with market upside—not mistaken for the final offer.
3. Company-reported salary data can partially anchor the market model.
4. Otherwise the model returns a range calibrated by seniority, automation/coding depth, platform ownership, and specialist scope.

The 2026 calibration uses the [Austrian IT collective agreement](https://www.wko.at/kollektivvertrag/kollektivvertrags-abschluss-informationstechnologie-2026) (14 annual payments) and current [karriere.at Software Tester market data](https://www.karriere.at/gehalt/software-tester). Employer ratings and language requirements are intentionally not used as salary predictors.

## Company ratings

`scripts/fetchCompanyRatings.mjs` runs after the job scraper in CI and queries kununu.com for each company's overall score. Results are cached in `public/company-ratings.json` with a 14-day TTL.

Glassdoor ratings can't be scraped from CI (Cloudflare). Instead, `public/company-ratings-manual.json` is a user-maintained overlay file — add entries like `{ "Company Name": { "glassdoor": 3.8 } }` and they'll merge into the ratings cache on the next pipeline run.

## Testing

The project has a comprehensive test suite spanning unit, integration, and end-to-end layers. See [TESTING.md](TESTING.md) for full details.

```bash
npm test              # unit + integration (vitest, ~6s)
npm run test:coverage # unit + coverage report
npm run e2e           # Playwright across 5 browser targets
```

**JavaScript and Python unit tests** cover utilities, components, posting-date and salary extraction, lifecycle/reconciliation logic, source failure isolation, map provider configuration, feed validation, and the JSON schema contract. They use deterministic fixtures.

**E2E tests** (28 scenarios across 5 browser targets = 140 tests) run against a production build with fixture data, covering search/language/salary/recency filters, settings and URL persistence, network recovery, external link safety, WCAG AA contrast/accessibility, and keyboard navigation.

**Coverage thresholds** are enforced in CI: >=80% for `src/utils/`, >=80% statements / >=60% branches for `src/components/` (MapView excluded — covered by e2e + extracted helpers).

## Tech stack

React 18, Vite 7, Leaflet 1.9 with MarkerCluster, CSS Modules, Vitest + React Testing Library, Playwright, ESLint.

## License

MIT
