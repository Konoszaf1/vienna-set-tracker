import { http, HttpResponse } from "msw";
import fixture from "./fixtures/jobs.sample.json";
import historyFixture from "./fixtures/job-history.sample.json";

/**
 * Default MSW handlers for vitest.
 * Intercepts fetch("...jobs.json...") and optional data overlays.
 */
export const handlers = [
  http.get("*/jobs.json", () => {
    return HttpResponse.json(fixture);
  }),
  http.get("*/job-history.json", () => {
    return HttpResponse.json(historyFixture);
  }),
  http.get("*/company-locations.json", () => {
    return HttpResponse.json({});
  }),
  http.get("*/company-locations-manual.json", () => {
    return HttpResponse.json({});
  }),
  http.get("*/company-ratings.json", () => {
    return HttpResponse.json({});
  }),
  http.get("*/company-ratings-manual.json", () => {
    return HttpResponse.json({});
  }),
  http.get("*/company-intel-auto.json", () => {
    return HttpResponse.json({});
  }),
  http.get("*/company-intel-manual.json", () => {
    return HttpResponse.json({});
  }),
];
