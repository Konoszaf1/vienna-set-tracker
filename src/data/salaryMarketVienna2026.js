/**
 * Vienna software / QA / AI / Platform gross annual salary calibration, EUR thousands.
 *
 * Benchmark floors come directly from the official Austrian IT collective agreement
 * (IT-Kollektivvertrag, effective 2026-01-01, monthly base × 14 payments):
 *   ST1: Einstiegsstufe €45.7k (€3,267×14) · Regelstufe €55.4k (€3,954×14) · Erfahrungsstufe €62.7k (€4,476×14)
 *   ST2: Einstiegsstufe €56.9k (€4,061×14) · Regelstufe €64.6k (€4,611×14) · Erfahrungsstufe €76.2k (€5,444×14)
 *
 * Market targets and spreads are calibrated tightly (10–19k width) to realistic
 * Vienna 2026 negotiated bands, further adjusted by employer archetype & stated floors.
 */
export const VIENNA_SALARY_MARKET_2026 = Object.freeze({
  asOf: "2026-12-06",
  currency: "EUR",
  annualPayments: 14,
  sources: Object.freeze([
    "https://www.wko.at/kollektivvertrag/kollektivvertrags-abschluss-informationstechnologie-2026",
    "https://www.karriere.at/gehalt/software-tester",
  ]),
  itKv2026: Object.freeze({
    st1Entry: 45.7,
    st1Regular: 55.4,
    st1Experienced: 62.7,
    st2Entry: 56.9,
    st2Regular: 64.6,
    st2Experienced: 76.2,
  }),
  levels: Object.freeze({
    intern: Object.freeze({ min: 30, target: 35, max: 40, benchmarkFloor: 30 }),
    junior: Object.freeze({ min: 44, target: 50, max: 56, benchmarkFloor: 45.7 }),
    regular: Object.freeze({ min: 54, target: 60, max: 67, benchmarkFloor: 55.4 }),
    senior: Object.freeze({ min: 66, target: 73, max: 81, benchmarkFloor: 64.6 }),
    lead: Object.freeze({ min: 76, target: 85, max: 95, benchmarkFloor: 76.2 }),
  }),
});
