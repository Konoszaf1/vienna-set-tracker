import { describe, it, expect } from "vitest";
import { computeCommuteInfo, scoreCompanyMatch } from "./jobMatch";

const home = [48.2082, 16.3738]; // Stephansplatz

describe("computeCommuteInfo", () => {
  it("labels remote-only companies as Remote with 0 travel time", () => {
    const info = computeCommuteInfo({ remoteOnly: true }, home);
    expect(info).toMatchObject({ tier: "remote", shortLabel: "Remote", estMinutes: 0 });
  });

  it("classifies near, mid, far, and outer distances accurately", () => {
    const near = computeCommuteInfo({ lat: 48.212, lng: 16.38 }, home);
    expect(near.tier).toBe("near");
    expect(near.distanceKm).toBeLessThan(2);

    const mid = computeCommuteInfo({ lat: 48.184, lng: 16.41 }, home);
    expect(mid.tier).toBe("mid");

    const far = computeCommuteInfo({ lat: 48.26, lng: 16.45 }, home);
    expect(far.tier).toBe("far");

    const outer = computeCommuteInfo({ lat: 48.35, lng: 16.5 }, home);
    expect(outer.tier).toBe("outer");
  });

  it("returns null when coordinates are missing or generic Vienna centroids", () => {
    expect(computeCommuteInfo({ lat: null, lng: null }, home)).toBeNull();
    expect(computeCommuteInfo({ lat: 48.1857192, lng: 16.4221587 }, home)).toBeNull();
  });
});

describe("scoreCompanyMatch", () => {
  const profile = {
    germanLevel: "none",
    salaryFloor: 55,
    salaryTarget: 70,
    maxCommuteKm: 15,
    targetSkills: ["Playwright", "TypeScript", "Docker"],
  };

  it("gives Grade A to a strong English, high-salary, near-home SDET role", () => {
    const now = new Date("2026-12-05T12:00:00Z");
    const result = scoreCompanyMatch({
      company: {
        langReq: "en",
        techStack: ["Playwright", "TypeScript", "Docker"],
        openRoles: [{ title: "Senior SDET", verificationStatus: "alive", publishedAt: "2026-12-03T00:00:00Z" }],
      },
      salary: { best: 76, bestRange: { min: 68, target: 76, max: 85 } },
      reviews: { composite: 4.4 },
      profile,
      commute: { distanceKm: 1.8, tier: "near" },
      now,
    });

    expect(result.score).toBeGreaterThanOrEqual(90);
    expect(result.grade).toBe("A");
    expect(result.breakdown).toHaveLength(5);
  });

  it("penalizes fluent German requirement and low salary for an English-only profile", () => {
    const result = scoreCompanyMatch({
      company: {
        langReq: "de-fluent",
        techStack: [],
        openRoles: [{ title: "Manual Tester", verificationStatus: "probation" }],
      },
      salary: { best: 48, bestRange: { min: 44, target: 48, max: 52 } },
      reviews: { composite: null },
      profile,
      commute: { distanceKm: 20, tier: "outer" },
    });

    expect(result.score).toBeLessThan(45);
    expect(result.grade).toBe("D");
  });
});
