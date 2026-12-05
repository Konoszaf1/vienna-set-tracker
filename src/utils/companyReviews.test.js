import { describe, it, expect } from "vitest";
import { buildCompanyResearchLinks, resolveCompanyReviews } from "./companyReviews";

describe("companyReviews model", () => {
  it("builds safe encoded external research links", () => {
    const links = buildCompanyResearchLinks("ÖBB & Partner GmbH");
    expect(links.kununuSearch).toContain("https://www.kununu.com/at/search?q=");
    expect(links.glassdoorSearch).toContain("https://www.glassdoor.at/");
    expect(links.levelsSearch).toContain("https://www.levels.fyi/");
    expect(links.kununuSearch).not.toContain(" ");
  });

  it("merges inline, cache, manual, and user overlays with proper priority", () => {
    const result = resolveCompanyReviews({
      companyName: "Dynatrace Austria GmbH",
      roles: [{ kununuScore: 4.1 }],
      ratingsCache: {
        dynatrace: { kununu: { score: 4.0, reviews: 210 }, reportedSalary: 72 },
      },
      manualRatings: {
        Dynatrace: { glassdoor: 4.5, reportedSalary: 75 },
      },
    });

    expect(result.kununu).toBe(4.1);
    expect(result.glassdoor).toBe(4.5);
    expect(result.reportedSalary).toBe(75);
    expect(result.sourceCount).toBe(2);
    expect(result.confidence).toBe("Multi-source");
    expect(result.tier).toBe("strong");
    expect(result.composite).toBeCloseTo(4.3, 1);
  });

  it("lets user local research override scraped/manual ratings and salary", () => {
    const result = resolveCompanyReviews({
      companyName: "Bitpanda GmbH",
      roles: [],
      manualRatings: { Bitpanda: { glassdoor: 4.0, reportedSalary: 70 } },
      userOverlay: { kununu: 3.8, glassdoor: 4.2, reportedSalary: 78, notes: "Great QA team" },
    });

    expect(result.kununu).toBe(3.8);
    expect(result.glassdoor).toBe(4.2);
    expect(result.reportedSalary).toBe(78);
    expect(result.notes).toBe("Great QA team");
    expect(result.hasUserOverride).toBe(true);
  });

  it("returns honest unrated state when no sources exist", () => {
    const result = resolveCompanyReviews({
      companyName: "Stealth Startup",
      roles: [],
    });

    expect(result.composite).toBeNull();
    expect(result.sourceCount).toBe(0);
    expect(result.tier).toBe("unrated");
    expect(result.confidence).toBe("No public score yet");
  });

  it("classifies mixed and solid review tiers", () => {
    const solid = resolveCompanyReviews({
      companyName: "Solid Corp",
      roles: [{ kununuScore: 3.7 }],
    });
    expect(solid.tier).toBe("solid");

    const mixed = resolveCompanyReviews({
      companyName: "Mixed Corp",
      roles: [{ kununuScore: 3.1 }],
    });
    expect(mixed.tier).toBe("mixed");
  });
});
