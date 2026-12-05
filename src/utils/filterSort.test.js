import { describe, it, expect } from 'vitest';
import { filterAndSort } from './filterSort';

const companies = [
  { id: "a", name: "Alpha Corp", langReq: "en" },
  { id: "b", name: "Beta GmbH", langReq: "de-fluent" },
  { id: "c", name: "Gamma Systems", langReq: "de-basic", firstSeen: "2026-04-10T00:00:00Z" },
];

const salaryMap = {
  a: { best: 71 },
  b: { best: 63 },
  c: { best: 48 },
};

const defaults = {
  companies,
  salaryMap,
  search: "",
  filterLang: "all",
  sortBy: "name",
  salaryMin: null,
  salaryMax: null,
};

describe("filterAndSort", () => {
  // ---- Search ----

  it("search matches company name case-insensitively", () => {
    const result = filterAndSort({ ...defaults, search: "alpha" });
    expect(result.map(c => c.id)).toEqual(["a"]);
  });

  it("search matches tech stack", () => {
    const withTech = [
      { ...companies[0], techStack: ["React", "TypeScript"] },
      { ...companies[1], techStack: ["Java", "Selenium"] },
      { ...companies[2], techStack: ["Python", "Playwright"] },
    ];
    const result = filterAndSort({ ...defaults, companies: withTech, search: "playwright" });
    expect(result.map(c => c.id)).toEqual(["c"]);
  });

  it("search with no match returns empty", () => {
    const result = filterAndSort({ ...defaults, search: "zzz" });
    expect(result).toEqual([]);
  });

  it("searches role titles and returns only matching vacancies", () => {
    const roleCompany = [{
      id: "roles",
      name: "Example",
      langReq: "de-fluent",
      openRoles: [
        { id: "qa", title: "QA Automation Engineer", langReq: "en", url: "https://example/qa" },
        { id: "dev", title: "Backend Developer", langReq: "de-fluent", url: "https://example/dev" },
      ],
    }];
    const result = filterAndSort({ ...defaults, companies: roleCompany, search: "automation" });
    expect(result[0].openRoles.map(role => role.id)).toEqual(["qa"]);
    expect(result[0].matchingRoleCount).toBe(1);
    expect(result[0].totalRoleCount).toBe(2);
  });

  // ---- Language filter ----

  it("'accessible' excludes de-fluent roles", () => {
    const result = filterAndSort({ ...defaults, filterLang: "accessible" });
    expect(result.every(c => c.langReq !== "de-fluent")).toBe(true);
    expect(result.length).toBe(2);
  });

  it("'de-fluent' includes only de-fluent roles", () => {
    const result = filterAndSort({ ...defaults, filterLang: "de-fluent" });
    expect(result.every(c => c.langReq === "de-fluent")).toBe(true);
    expect(result.length).toBe(1);
  });

  it("filters mixed-language companies at vacancy level", () => {
    const mixed = [{
      id: "mixed",
      name: "efinio",
      langReq: "de-fluent",
      openRoles: [
        { id: "english", title: "QA Engineer", langReq: "en", url: "https://example/en" },
        { id: "german", title: "Test Engineer", langReq: "de-fluent", url: "https://example/de" },
      ],
    }];
    const result = filterAndSort({ ...defaults, companies: mixed, filterLang: "accessible" });
    expect(result).toHaveLength(1);
    expect(result[0].openRoles.map(role => role.id)).toEqual(["english"]);
  });

  it("does not present unknown language as accessible", () => {
    const unknown = [{ ...companies[0], id: "unknown", langReq: "unknown" }];
    expect(filterAndSort({ ...defaults, companies: unknown, filterLang: "accessible" })).toEqual([]);
  });

  // ---- Sort ----

  it("sorts by name alphabetically", () => {
    const result = filterAndSort({ ...defaults, sortBy: "name" });
    expect(result.map(c => c.id)).toEqual(["a", "b", "c"]);
  });

  it("sorts by salary descending", () => {
    const result = filterAndSort({ ...defaults, sortBy: "salary" });
    expect(result.map(c => c.id)).toEqual(["a", "b", "c"]);
  });

  it("sorts by newest first", () => {
    const withDates = [
      { ...companies[0], firstSeen: "2026-04-08T00:00:00Z" },
      { ...companies[1], firstSeen: "2026-04-12T00:00:00Z" },
      { ...companies[2] },
    ];
    const result = filterAndSort({ ...defaults, companies: withDates, sortBy: "newest" });
    expect(result.map(c => c.id)).toEqual(["b", "c", "a"]);
  });

  it("sorts by rating descending (kununu only)", () => {
    const withRatings = [
      { ...companies[0], kununuRating: 4.2 },
      { ...companies[1], kununuRating: 3.0 },
      { ...companies[2], kununuRating: null },
    ];
    const result = filterAndSort({ ...defaults, companies: withRatings, sortBy: "rating" });
    expect(result.map(c => c.id)).toEqual(["a", "b", "c"]);
  });

  it("sort by rating puts unrated companies last", () => {
    const mixed = [
      { ...companies[0], kununuRating: null },
      { ...companies[1], kununuRating: 3.5 },
      { ...companies[2], kununuRating: 4.0 },
    ];
    const result = filterAndSort({ ...defaults, companies: mixed, sortBy: "rating" });
    expect(result.map(c => c.id)).toEqual(["c", "b", "a"]);
  });

  it("sort by salary puts companies without salary data last", () => {
    const partial = { a: salaryMap.a };
    const result = filterAndSort({ ...defaults, salaryMap: partial, sortBy: "salary" });
    expect(result[0].id).toBe("a");
  });

  // ---- Salary range filter ----

  it("salaryMin excludes companies below the minimum", () => {
    const result = filterAndSort({ ...defaults, salaryMin: 60 });
    expect(result.map(c => c.id)).toEqual(["a", "b"]);
  });

  it("salaryMax excludes companies above the maximum", () => {
    const result = filterAndSort({ ...defaults, salaryMax: 65 });
    expect(result.map(c => c.id)).toEqual(["b", "c"]);
  });

  it("salaryMin + salaryMax keeps only companies in the inclusive range", () => {
    const result = filterAndSort({ ...defaults, salaryMin: 50, salaryMax: 65 });
    expect(result.map(c => c.id)).toEqual(["b"]);
  });

  it("both null applies no salary filter", () => {
    const result = filterAndSort({ ...defaults, salaryMin: null, salaryMax: null });
    expect(result.map(c => c.id)).toEqual(["a", "b", "c"]);
  });

  it("filters recency at vacancy level using publication date before first-seen date", () => {
    const dated = [{
      id: "dated",
      name: "Dated GmbH",
      langReq: "en",
      openRoles: [
        {
          id: "old-post",
          title: "QA Engineer",
          langReq: "en",
          publishedAt: "2026-08-01T00:00:00Z",
          firstSeenAt: "2026-08-14T00:00:00Z",
        },
        {
          id: "new-post",
          title: "SDET",
          langReq: "en",
          publishedAt: "2026-08-13T00:00:00Z",
          firstSeenAt: "2026-08-14T00:00:00Z",
        },
      ],
    }];
    const result = filterAndSort({
      ...defaults,
      companies: dated,
      recency: "3",
      now: new Date("2026-08-15T00:00:00Z"),
    });
    expect(result[0].openRoles.map(role => role.id)).toEqual(["new-post"]);
  });

  it("filters by tech tag, max commute distance, and shortlist pipeline status", () => {
    const sample = [
      { id: "a", name: "Alpha", techStack: ["Playwright"], langReq: "en", openRoles: [{ id: "1", title: "SDET", techStack: ["Playwright"], langReq: "en" }] },
      { id: "b", name: "Beta", techStack: ["Selenium"], langReq: "en", remoteOnly: true, openRoles: [{ id: "2", title: "QA", techStack: ["Selenium"], langReq: "en" }] },
      { id: "c", name: "Gamma", techStack: ["Playwright"], langReq: "en", openRoles: [{ id: "3", title: "SDET", techStack: ["Playwright"], langReq: "en" }] },
    ];
    const commuteMap = {
      a: { distanceKm: 3.0, tier: "mid" },
      b: { distanceKm: null, tier: "remote" },
      c: { distanceKm: 12.5, tier: "outer" },
    };
    const pipelineMap = {
      a: { status: "saved" },
      b: { status: "applied" },
      c: { status: "dismissed" },
    };

    expect(filterAndSort({ ...defaults, companies: sample, techFilter: "Playwright" }).map(c => c.id)).toEqual(["a", "c"]);
    expect(filterAndSort({ ...defaults, companies: sample, maxCommuteKm: 5, commuteMap }).map(c => c.id)).toEqual(["a", "b"]);
    expect(filterAndSort({ ...defaults, companies: sample, pipelineFilter: "shortlisted", pipelineMap }).map(c => c.id)).toEqual(["a", "b"]);
    expect(filterAndSort({ ...defaults, companies: sample, pipelineFilter: "active", pipelineMap }).map(c => c.id)).toEqual(["a", "b"]);
    expect(filterAndSort({ ...defaults, companies: sample, pipelineFilter: "saved", pipelineMap }).map(c => c.id)).toEqual(["a"]);
  });

  it("sorts by match score, commute distance, and composite reviews rating", () => {
    const sample = [
      { id: "a", name: "Alpha", langReq: "en" },
      { id: "b", name: "Beta", langReq: "en", remoteOnly: true },
      { id: "c", name: "Gamma", langReq: "en" },
    ];
    const matchMap = { a: { score: 72 }, b: { score: 91 }, c: { score: 84 } };
    const commuteMap = { a: { distanceKm: 6.2 }, b: { distanceKm: null, tier: "remote" }, c: { distanceKm: 1.8 } };
    const reviewsMap = { a: { composite: 4.6 }, b: { composite: 3.9 }, c: { composite: 4.2 } };

    expect(filterAndSort({ ...defaults, companies: sample, sortBy: "match", matchMap }).map(c => c.id)).toEqual(["b", "c", "a"]);
    expect(filterAndSort({ ...defaults, companies: sample, sortBy: "commute", commuteMap }).map(c => c.id)).toEqual(["b", "c", "a"]);
    expect(filterAndSort({ ...defaults, companies: sample, sortBy: "rating", reviewsMap }).map(c => c.id)).toEqual(["a", "c", "b"]);
  });

  it("filters roles and companies by career track", () => {
    const multi = [
      {
        id: "co-mix",
        name: "Mix GmbH",
        langReq: "en",
        openRoles: [
          { id: "r1", title: "Senior SDET", track: "sdet", langReq: "en" },
          { id: "r2", title: "Applied AI Engineer", track: "ai-eng", langReq: "en" },
        ],
      },
      {
        id: "co-plat",
        name: "Plat GmbH",
        langReq: "en",
        openRoles: [
          { id: "r3", title: "Platform Engineer", track: "swe-platform", langReq: "en" },
        ],
      },
    ];
    const aiOnly = filterAndSort({ ...defaults, companies: multi, trackFilter: "ai-eng" });
    expect(aiOnly).toHaveLength(1);
    expect(aiOnly[0].openRoles.map(r => r.id)).toEqual(["r2"]);
    expect(filterAndSort({ ...defaults, companies: multi, trackFilter: "swe-platform" }).map(c => c.id)).toEqual(["co-plat"]);
  });
});
