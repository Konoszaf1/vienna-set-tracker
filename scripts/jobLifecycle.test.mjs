import { describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { archiveClosedJobs } from "./jobArchive.mjs";
import {
  canonicalizeFeed,
  canonicalizeTechStack,
  canonicalizeUrl,
  datasetHash,
  hydrateJob,
  reconcileJobs,
  stableJobId,
} from "./jobLifecycle.mjs";
import { validateFeed } from "./validateFeed.mjs";

const NOW = "2026-08-14T10:00:00.000Z";
const job = (overrides = {}) => ({
  url: "https://www.linkedin.com/jobs/view/123?utm_source=x",
  title: "QA Engineer (m/w/d)",
  company: "Example GmbH",
  source: "jobspy-linkedin",
  ...overrides,
});

describe("job lifecycle", () => {
  it("canonicalizes only tracking URL parameters", () => {
    expect(canonicalizeUrl("https://at.indeed.com/viewjob?utm_source=x&jk=abc#top"))
      .toBe("https://at.indeed.com/viewjob?jk=abc");
  });

  it("creates stable source-native IDs", () => {
    expect(stableJobId(job())).toBe("job-linkedin-123");
    expect(stableJobId(job({ url: "https://at.indeed.com/viewjob?jk=abc" })))
      .toBe("job-indeed-abc");
  });

  it("canonicalizes tech labels", () => {
    expect(canonicalizeTechStack(["JIRA", "Jira", "github actions"]))
      .toEqual(["GitHub Actions", "Jira"]);
  });

  it("preserves firstSeenAt when a listing is observed again", () => {
    const previous = hydrateJob(job({ firstSeenAt: "2026-05-01T00:00:00.000Z" }), {
      now: "2026-05-01T00:00:00.000Z",
    });
    const result = reconcileJobs({ previous: [previous], current: [job()], now: NOW });
    expect(result.jobs).toHaveLength(1);
    expect(result.jobs[0].firstSeenAt).toBe("2026-05-01T00:00:00.000Z");
    expect(result.jobs[0].lastSeenAt).toBe(NOW);
  });

  it("preserves source publication and advertised salary evidence across refreshes", () => {
    const previous = hydrateJob(job({
      publishedAt: "2026-04-28T00:00:00.000Z",
      publishedAtSource: "jobspy-linkedin-date-posted",
      publishedAtConfidence: "high",
      advertisedSalaryMin: 55_000,
      advertisedSalaryMax: 70_000,
      advertisedSalaryCurrency: "EUR",
      advertisedSalaryPeriod: "year",
      advertisedSalaryKind: "range",
    }), { now: "2026-05-01T00:00:00.000Z" });
    const result = reconcileJobs({ previous: [previous], current: [job()], now: NOW });
    expect(result.jobs[0]).toMatchObject({
      publishedAt: "2026-04-28T00:00:00.000Z",
      advertisedSalaryMin: 55_000,
      advertisedSalaryMax: 70_000,
    });
  });

  it("clears stale advertisedSalaryMax when refreshed listing switches from range to higher minimum", () => {
    const previous = hydrateJob(job({
      advertisedSalaryMin: 55_000,
      advertisedSalaryMax: 70_000,
      advertisedSalaryCurrency: "EUR",
      advertisedSalaryPeriod: "year",
      advertisedSalaryKind: "range",
    }), { now: "2026-05-01T00:00:00.000Z" });
    const current = job({
      advertisedSalaryMin: 75_000,
      advertisedSalaryMax: null,
      advertisedSalaryCurrency: "EUR",
      advertisedSalaryPeriod: "year",
      advertisedSalaryKind: "minimum",
    });
    const result = reconcileJobs({ previous: [previous], current: [current], now: NOW });
    expect(result.jobs[0].advertisedSalaryMin).toBe(75_000);
    expect(result.jobs[0].advertisedSalaryMax).toBeNull();
    expect(result.jobs[0].advertisedSalaryKind).toBe("minimum");
  });

  it("retains jobs from a failed source without advancing misses", () => {
    const previous = hydrateJob(job(), { now: "2026-05-01T00:00:00.000Z" });
    const result = reconcileJobs({ previous: [previous], current: [], completedSources: [], now: NOW });
    expect(result.jobs[0].sourceStatus).toBe("retained-after-partial-run");
    expect(result.jobs[0].consecutiveMisses).toBe(0);
  });

  it("does not age a merged listing while any contributing source is incomplete", () => {
    const previous = hydrateJob(job({ source: "board-a", sources: ["board-a", "board-b"] }), {
      now: "2026-05-01T00:00:00.000Z",
    });
    const result = reconcileJobs({
      previous: [previous],
      current: [],
      completedSources: ["board-a"],
      now: NOW,
    });
    expect(result.jobs[0]).toMatchObject({
      sourceStatus: "retained-after-partial-run",
      consecutiveMisses: 0,
    });
  });

  it("requires two complete-source misses before closing", () => {
    const previous = hydrateJob(job(), { now: "2026-05-01T00:00:00.000Z" });
    const first = reconcileJobs({
      previous: [previous], current: [], completedSources: [previous.source], now: NOW,
    });
    expect(first.jobs[0].sourceStatus).toBe("missing-probation");
    const second = reconcileJobs({
      previous: first.jobs,
      current: [],
      completedSources: [previous.source],
      now: "2026-08-15T10:00:00.000Z",
    });
    expect(second.jobs).toHaveLength(0);
    expect(second.closed[0].status).toBe("closed");
  });

  it("merges exact company/title duplicates across source URLs", () => {
    const result = reconcileJobs({
      current: [
        job({ source: "board-a" }),
        job({ source: "board-b", url: "https://jobs.example.test/456", techStack: ["JIRA"] }),
      ],
      now: NOW,
    });
    expect(result.jobs).toHaveLength(1);
    expect(result.jobs[0].sources).toEqual(["board-a", "board-b"]);
    expect(result.jobs[0].urlAliases).toContain("https://jobs.example.test/456");
  });

  it("produces the same hash for repeated stable input", () => {
    const hydrated = [hydrateJob(job(), { now: NOW })];
    expect(datasetHash(hydrated)).toBe(datasetHash(hydrated));
  });

  it("preserves earlier closures on retry and fails before replacing a malformed archive", () => {
    const directory = mkdtempSync(join(tmpdir(), "job-archive-"));
    const path = join(directory, "archive.json");
    const first = { id: "one", closedAt: NOW };
    const second = { id: "two", closedAt: "2026-08-15T10:00:00.000Z" };
    try {
      archiveClosedJobs([first], NOW, path);
      archiveClosedJobs([second], second.closedAt, path);
      archiveClosedJobs([second], second.closedAt, path);
      expect(JSON.parse(readFileSync(path, "utf8")).jobs).toEqual([second, first]);

      writeFileSync(path, "{");
      expect(() => archiveClosedJobs([second], second.closedAt, path)).toThrow();
      expect(readFileSync(path, "utf8")).toBe("{");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("canonicalizeFeed deduplicates IDs/URLs and sanitizes malformed external metadata so validateFeed passes", () => {
    const dirty = {
      lastUpdated: NOW,
      lastFullySuccessfulAt: NOW,
      count: 99,
      datasetHash: "stale-hash",
      jobs: [
        // Duplicate ID across two URLs (the REWE/Indeed cross-board pattern)
        job({
          id: "job-indeed-dup1",
          url: "https://at.indeed.com/viewjob?jk=other",
          publishedAt: "2026-08-10T00:00:00.000Z",
          publishedAtConfidence: "invalid-confidence",
          advertisedSalaryMin: 70_000,
          advertisedSalaryMax: 50_000,
          advertisedSalaryCurrency: "EUR",
          advertisedSalaryPeriod: "year",
          advertisedSalaryKind: "minimum",
          lat: 48.2,
          lng: null,
          langReq: "invalid-lang",
          track: "bogus-track",
        }),
        job({
          id: "job-indeed-dup1",
          url: "https://at.indeed.com/viewjob?jk=dup1",
          source: "jobspy-indeed",
          techStack: ["Python"],
        }),
        // Future publication date + non-EUR salary + out-of-range coords
        job({
          id: "job-future-1",
          url: "https://www.karriere.at/jobs/999",
          company: "Future GmbH",
          title: "SDET",
          publishedAt: "2027-01-01T00:00:00.000Z",
          publishedAtConfidence: "high",
          advertisedSalaryMin: 80_000,
          advertisedSalaryCurrency: "USD",
          advertisedSalaryPeriod: "year",
          advertisedSalaryKind: "minimum",
          lat: 120,
          lng: 16.3,
        }),
        // Malformed rows that must be dropped rather than failing the whole feed
        { id: "job-http", url: "http://insecure.example/1", title: "SDET", company: "Bad", source: "x" },
        { id: "job-no-company", url: "https://ok.example/2", title: "SDET", company: "", source: "x" },
      ],
    };

    const { data, dropped, deduplicated } = canonicalizeFeed(dirty, { now: new Date(NOW) });
    expect(dropped).toBe(2);
    expect(deduplicated).toBe(1);
    expect(data.count).toBe(2);
    expect(validateFeed(data, { now: new Date(NOW) })).toEqual([]);

    const merged = data.jobs.find(j => j.id === "job-indeed-dup1");
    expect(merged.urlAliases).toEqual(expect.arrayContaining([
      "https://at.indeed.com/viewjob?jk=other",
      "https://at.indeed.com/viewjob?jk=dup1",
    ]));
    expect(merged.advertisedSalaryMax).toBeNull();
    expect(merged.lat).toBeNull();
    expect(merged.lng).toBeNull();
    expect(merged.publishedAtConfidence).toBe("medium");

    const future = data.jobs.find(j => j.id === "job-future-1");
    expect(future.publishedAt).toBeUndefined();
    expect(future.advertisedSalaryMin).toBeUndefined();
  });
});
