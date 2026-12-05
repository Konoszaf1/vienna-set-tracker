import { describe, it, expect } from "vitest";
import {
  EVAL_PRESETS,
  evaluateCareerMove,
  evaluateCompanyValue,
  mergeCompanyIntelRegistries,
  normalizeEvalWeights,
} from "./careerValueModel";

const INTEL = {
  dynatrace: {
    archetype: "product-tech",
    engineeringBar: 5,
    brandSignal: 5,
    mobilityIntoSweAi: 5,
    compTier: 5,
    summary: "Flagship observability product org",
  },
  "atomic energy agency": {
    archetype: "intl-org-rd",
    engineeringBar: 4,
    brandSignal: 5,
    mobilityIntoSweAi: 3.5,
    compTier: 5,
    taxExempt: true,
    summary: "UN agency with tax-exempt comp",
  },
  "helvetia versicherungen": {
    archetype: "bank-insurance",
    engineeringBar: 3,
    brandSignal: 3,
    mobilityIntoSweAi: 3,
    compTier: 3.5,
    summary: "Legacy insurer IT",
  },
  epunkt: {
    archetype: "recruiter",
    engineeringBar: 1,
    brandSignal: 1,
    mobilityIntoSweAi: 1,
    compTier: 2,
    summary: "Recruiting agency",
  },
  qestit: {
    archetype: "qa-agency",
    engineeringBar: 2.5,
    brandSignal: 2,
    mobilityIntoSweAi: 1.5,
    compTier: 2.5,
    summary: "QA body-leasing consultancy",
  },
  "hitachi rail": {
    archetype: "critical-infra",
    engineeringBar: 4,
    brandSignal: 4,
    mobilityIntoSweAi: 3.5,
    compTier: 3.5,
    relationship: "alumni",
    summary: "Previous employer",
  },
  "dinape solutions": {
    archetype: "product-tech",
    engineeringBar: 4,
    brandSignal: 3.5,
    mobilityIntoSweAi: 4,
    compTier: 3.5,
    relationship: "current",
    summary: "Current employer",
  },
};

const BASE_PROFILE = {
  germanLevel: "fluent",
  salaryFloor: 60,
  salaryTarget: 75,
  salaryStretch: 90,
  maxCommuteKm: 15,
};

describe("careerValueModel", () => {
  it("normalizes custom evaluation weights to sum to 100", () => {
    const w = normalizeEvalWeights({ companyValue: 10, trajectory: 10, cvSynergy: 10, compensation: 10, commute: 0, hygiene: 0 });
    expect(Object.values(w).reduce((a, b) => a + b, 0)).toBe(100);
    expect(w.companyValue).toBe(25);
  });

  it("ranks top brand engineering org (Dynatrace / IAEA) ahead of legacy insurer AI role under balanced weights", () => {
    const now = new Date("2026-12-05T12:00:00Z");
    const dynatrace = evaluateCareerMove({
      company: {
        name: "Dynatrace Austria GmbH",
        normalizedKey: "dynatrace",
        primaryTrack: "sdet",
        langReq: "en",
        techStack: ["Java", "Kubernetes", "Playwright"],
        openRoles: [{ title: "Senior SDET", verificationStatus: "alive", publishedAt: "2026-12-03T00:00:00Z" }],
      },
      salary: { best: 78, bestRange: { min: 70, target: 78, max: 88, evidence: "advertised-range" } },
      profile: BASE_PROFILE,
      commute: { distanceKm: 3.5, tier: "mid" },
      companyIntel: INTEL,
      now,
    });

    const helvetiaAi = evaluateCareerMove({
      company: {
        name: "Helvetia Versicherungen AG",
        normalizedKey: "helvetia versicherungen",
        primaryTrack: "ai-eng",
        langReq: "de-fluent",
        techStack: ["Python", "LLM"],
        openRoles: [{ title: "AI Engineer", verificationStatus: "alive", publishedAt: "2026-12-03T00:00:00Z" }],
      },
      salary: { best: 72, bestRange: { min: 64, target: 72, max: 82 } },
      profile: BASE_PROFILE,
      commute: { distanceKm: 3.5, tier: "mid" },
      companyIntel: INTEL,
      now,
    });

    expect(dynatrace.companyValue.tier).toBe("S");
    expect(helvetiaAi.companyValue.tier).toBe("B");
    expect(dynatrace.score).toBeGreaterThan(helvetiaAi.score);
  });

  it("hard-caps recruiters, QA agencies, and freelance/hardware traps regardless of salary", () => {
    const recruiter = evaluateCareerMove({
      company: {
        name: "epunkt GmbH",
        normalizedKey: "epunkt",
        primaryTrack: "swe-python",
        techStack: ["Python", "Django", "Kubernetes"],
        openRoles: [{ title: "Senior Python Engineer", verificationStatus: "alive" }],
      },
      salary: { best: 95, bestRange: { min: 85, target: 95, max: 105 } },
      profile: BASE_PROFILE,
      companyIntel: INTEL,
    });
    expect(recruiter.companyValue.tier).toBe("Avoid");
    expect(recruiter.score).toBeLessThanOrEqual(35);
    expect(recruiter.capsApplied.length).toBeGreaterThan(0);

    const qaAgency = evaluateCareerMove({
      company: {
        name: "QESTIT DACH",
        normalizedKey: "qestit",
        primaryTrack: "sdet",
        techStack: ["Playwright", "Python"],
        openRoles: [{ title: "Senior Test Automation Consultant" }],
      },
      salary: { best: 80, bestRange: { min: 72, target: 80, max: 90 } },
      profile: BASE_PROFILE,
      companyIntel: INTEL,
    });
    expect(qaAgency.companyValue.tier).toBe("Avoid");
    expect(qaAgency.score).toBeLessThanOrEqual(48);

    const freelance = evaluateCareerMove({
      company: {
        name: "Unknown Startup",
        normalizedKey: "unknown startup",
        primaryTrack: "ai-eng",
        openRoles: [{ title: "AI Engineer - Freelancer (m/w/d)" }],
      },
      salary: { best: 90, bestRange: { min: 80, target: 90, max: 100 } },
      profile: BASE_PROFILE,
      companyIntel: INTEL,
    });
    expect(freelance.score).toBeLessThanOrEqual(30);
  });

  it("flags current and alumni employers and demotes their sortPriority below fresh moves", () => {
    const alumni = evaluateCareerMove({
      company: {
        name: "Hitachi Rail",
        normalizedKey: "hitachi rail",
        primaryTrack: "sdet",
        openRoles: [{ title: "Senior Test Automation Engineer" }],
      },
      salary: { best: 76, bestRange: { min: 68, target: 76, max: 85 } },
      profile: BASE_PROFILE,
      companyIntel: INTEL,
    });
    expect(alumni.companyValue.relationship).toBe("alumni");
    expect(alumni.verdict).toBe("Alumni employer");
    expect(alumni.sortPriority).toBeLessThan(alumni.score);

    const current = evaluateCareerMove({
      company: {
        name: "DINAPE Solutions GmbH",
        normalizedKey: "dinape solutions",
        primaryTrack: "sdet",
        openRoles: [{ title: "Software Engineer in Test" }],
      },
      profile: BASE_PROFILE,
      companyIntel: INTEL,
    });
    expect(current.companyValue.relationship).toBe("current");
    expect(current.verdict).toBe("Current employer");
  });

  it("applies Bayesian shrinkage to uncurated orgs and lifts immediately when user overrides intel", () => {
    const uncurated = evaluateCompanyValue({
      company: { name: "Stealth Vienna AI GmbH", normalizedKey: "stealth vienna ai", openRoles: [] },
      companyIntel: INTEL,
    });
    expect(uncurated.confidence).toBe("uncurated");
    expect(["B", "C"]).toContain(uncurated.tier);

    const overridden = evaluateCompanyValue({
      company: { name: "Stealth Vienna AI GmbH", normalizedKey: "stealth vienna ai", openRoles: [] },
      companyIntel: INTEL,
      userIntelOverlay: {
        archetype: "product-tech",
        engineeringBar: 5,
        brandSignal: 4.5,
        mobilityIntoSweAi: 5,
        compTier: 4.5,
        summary: "Vetted founder-led AI team",
      },
    });
    expect(overridden.confidence).toBe("personal");
    expect(overridden.tier).toBe("S");
    expect(overridden.score).toBeGreaterThanOrEqual(82);
  });

  it("rewards deep AI ownership signals higher under pivot preset", () => {
    const role = {
      company: {
        name: "Vienna AI Lab",
        normalizedKey: "vienna ai lab",
        primaryTrack: "ai-eng",
        techStack: ["Python", "RAG", "MCP"],
        openRoles: [{
          title: "Applied AI Engineer",
          roleSignals: {
            ownership: ["architecture", "greenfield"],
            aiDepth: ["rag", "llm-eval", "agentic"],
            codingDepth: ["python-backend", "k8s-infra"],
            redFlags: [],
            workMode: "hybrid",
          },
        }],
      },
      salary: { best: 78, bestRange: { min: 70, target: 78, max: 88 } },
      companyIntel: INTEL,
    };
    const balanced = evaluateCareerMove({ ...role, profile: { ...BASE_PROFILE, evalWeights: EVAL_PRESETS.balanced.weights } });
    const pivot = evaluateCareerMove({ ...role, profile: { ...BASE_PROFILE, evalWeights: EVAL_PRESETS.pivot.weights } });
    expect(pivot.score).toBeGreaterThanOrEqual(balanced.score);
  });

  it("merges auto-enriched intel with minimal personal manual overrides cleanly", () => {
    const merged = mergeCompanyIntelRegistries(
      {
        "international atomic energy agency": {
          archetype: "intl-org-rd",
          engineeringBar: 4,
          brandSignal: 5,
          mobilityIntoSweAi: 3.8,
          compTier: 4.5,
          confidence: "auto-high",
          sources: ["wikidata", "website"],
          sitelinks: 145,
          website: "https://www.iaea.org",
        },
      },
      {
        _meta: "ignored",
        "International Atomic Energy Agency": { taxExempt: true },
        "DINAPE Solutions": { relationship: "current" },
      }
    );
    expect(merged["atomic energy agency"].taxExempt).toBe(true);
    expect(merged["atomic energy agency"].archetype).toBe("intl-org-rd");
    expect(merged["atomic energy agency"].sitelinks).toBe(145);
    expect(merged["dinape solutions"].relationship).toBe("current");
  });

  it("infers day-0 unseen stealth AI startups from JD, cross-track, and salary signals", () => {
    const inferred = evaluateCompanyValue({
      company: {
        name: "BrandNew Stealth AI GmbH",
        normalizedKey: "brandnew stealth ai",
        openRoles: [
          {
            title: "Senior AI Engineer",
            track: "ai-eng",
            advertisedSalaryMin: 82000,
            companyWebsite: "https://brandnew-ai.example.com",
            roleSignals: {
              ownership: ["greenfield", "architecture"],
              aiDepth: ["rag", "llm-eval", "mcp"],
              codingDepth: ["production-code", "k8s-infra"],
              redFlags: [],
            },
          },
          {
            title: "Platform Engineer",
            track: "swe-platform",
            advertisedSalaryMin: 80000,
          },
        ],
      },
      companyIntel: {},
    });
    expect(inferred.confidence).toBe("inferred");
    expect(inferred.archetype).toBe("product-tech");
    expect(inferred.tier).toBe("A");
    expect(inferred.sources).toContain("jd-signals");
    expect(inferred.website).toBe("https://brandnew-ai.example.com");
  });
});
