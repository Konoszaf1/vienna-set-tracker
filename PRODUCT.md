# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary user: a Vienna-based SET/SDET (Software Engineer in Test / QA Automation Engineer) using the dashboard daily to track new job openings, evaluate compensation and commute feasibility, check employer reputation, and manage applications. Secondary audience: other Vienna QA/SDET engineers visiting the public GitHub Pages deployment.

## Product Purpose

Surface daily-scraped Vienna QA/SDET job listings from multiple Austrian and international boards (karriere.at, kununu, devjobs.at, LinkedIn, Indeed, Google Jobs) grouped by company, with transparent salary modeling, employer review aggregation, commute mapping, and market analytics—so the user can decide which roles are worth applying to in minutes instead of manually checking six boards.

## Positioning

Unlike generic job aggregators that show raw postings with opaque or missing salaries, Vienna SET/SDET Tracker reconciles daily verified listings with Vienna-specific 2026 Austrian IT collective-agreement (IT-KV) 14-payment salary evidence, geocoded district commute rings from a user-controlled home base, German-language accessibility filtering, and transparent match scoring.

## Operating Context

- Static single-page web app (React 18, Vite 7, Leaflet + MarkerCluster, CSS Modules) deployed on GitHub Pages.
- Fed by a GitHub Actions daily pipeline publishing `jobs.json`, `job-history.json`, `company-locations.json`, `company-locations-manual.json`, `company-ratings.json`, and `company-ratings-manual.json`.
- Personal profile, home coordinates, shortlist/application statuses, and personal company notes/rating overrides persist locally in browser `localStorage`; filter/view state syncs to URL query parameters.

## Capabilities and Constraints

- **Must preserve:** Current dark-zinc + indigo/cyan/emerald/amber visual identity, interactive Leaflet commute map with draggable `🏠 Home` pin, evidence-labelled 2026 salary model accuracy, URL query-parameter persistence, external link safety (`rel="noopener noreferrer"`), and all Vitest + Playwright E2E/accessibility contracts.
- **Core views:** Cards (company-grouped vacancy finder), Map (Vienna office map with commute rings), Analytics (market trends and distributions), and Profile Settings.
- **Data honesty:** Distinguish board publication dates (`Published`) from tracker discovery dates (`Discovered`), distinguish advertised salary ranges/floors from modeled Vienna benchmarks, and never fabricate employer review scores.

## Brand Commitments

- Name: **Vienna SET/SDET Tracker**.
- Visual world: Preserve the existing dark zinc/obsidian surface palette with indigo/cyan primary accents and emerald/amber/orange/red salary-tier semantics, elevated through cleaner tokens, typography, iconography, and layout craft.

## Evidence on Hand

- Live daily feed (`public/jobs.json`, ~79 active roles), historical snapshots (`public/job-history.json`), geocoded office cache (`public/company-locations.json`), and ratings caches (`public/company-ratings.json`, `public/company-ratings-manual.json`).
- Deterministic unit/E2E fixtures in `src/test/fixtures/`.
- 2026 Austrian IT-KV and karriere.at benchmark calibration in `src/data/salaryMarketVienna2026.js`.

## Product Principles

1. **Evidence over black boxes:** Every salary range, match score, and review composite shows its underlying inputs and confidence level.
2. **Vienna-native utility:** 14 annual salary payments, Austrian net estimates, district/commute distances, and German-language requirements are first-class signals.
3. **Speed for daily scanning:** High-signal cards, one-click presets, keyboard shortcuts, and local shortlist tracking minimize daily triage time.
4. **Honest data boundaries:** Partial feeds, unrated employers, and unmapped/remote offices are surfaced clearly rather than hidden or fabricated.

## Accessibility & Inclusion

- Strict WCAG 2.1 AA compliance including verified color contrast across dark surfaces, visible keyboard focus indicators, modal/drawer focus trapping, Escape dismissal, and `@axe-core/playwright` regression checks.
