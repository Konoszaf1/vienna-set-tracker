import { BASELINE, estimateAustrianNet, estimateSalary, estimateSalaryRange, evaluateSalaryFit } from "./salaryEstimate";

describe("Vienna salary range model (2026 calibrated)", () => {
  it("uses the 2026 regular target as its compatibility point estimate", () => {
    expect(BASELINE).toBe(60);
    expect(estimateSalary("QA Engineer")).toBe(60);
  });

  it.each([
    ["Junior QA Engineer", "junior", 50],
    ["Senior QA Engineer", "senior", 73],
    ["Lead Test Engineer", "lead", 85],
    ["Working Student QA", "intern", 35],
  ])("classifies %s as %s", (title, level, target) => {
    expect(estimateSalaryRange(title)).toMatchObject({ level, target });
  });

  it("adds bounded premiums for automation, code, platform, and specialist scope without spread bloat", () => {
    const range = estimateSalaryRange({
      title: "Test Automation Engineer API",
      techStack: ["Java", "Playwright", "Docker", "CI/CD"],
    });
    expect(range).toMatchObject({ evidence: "market-model", target: 66 });
    expect(range.max - range.min).toBeLessThanOrEqual(16);
    expect(range.reasons).toEqual(expect.arrayContaining([
      "test automation scope", "code-intensive stack", "cloud/CI ownership", "specialist testing domain",
    ]));
  });

  it("does not use employer rating or language as salary predictors", () => {
    const base = estimateSalaryRange({ title: "QA Engineer", techStack: [] });
    const noisy = estimateSalaryRange({
      title: "QA Engineer",
      techStack: [],
      langReq: "en",
      kununuScore: 4.9,
    });
    expect(noisy).toEqual(base);
  });

  it("treats a complete advertised range as high-confidence evidence", () => {
    expect(estimateSalaryRange({
      title: "Software Tester",
      advertisedSalaryMin: 54_439,
      advertisedSalaryMax: 69_905,
    })).toMatchObject({
      min: 54,
      target: 62,
      max: 70,
      statedFloor: 54,
      evidence: "advertised-range",
      confidence: "high",
      label: "Advertised range",
    });
  });

  it("handles all 3 Austrian advertised-minimum regimes cleanly (low-band, statutory KV, above-KV)", () => {
    // Regime A: Low / gaming QA floor -> anchored downward (no 2x spread!)
    const rabcat = estimateSalaryRange({
      title: "Spiele-Software-Tester",
      advertisedSalaryMin: 34_000,
    });
    expect(rabcat.floorRegime).toBe("low-band");
    expect(rabcat.statedFloor).toBe(34);
    expect(rabcat.min).toBe(34);
    expect(rabcat.max).toBeLessThanOrEqual(45);

    // Regime B: Statutory KV floor -> realistic Austrian Überzahlung
    const oebb = estimateSalaryRange(
      {
        title: "Senior Software Testautomation Engineer",
        techStack: ["Java", "Playwright"],
        advertisedSalaryMin: 56_854,
      },
      { archetype: "critical-infra" }
    );
    expect(oebb.floorRegime).toBe("kv-statutory");
    expect(oebb.statedFloor).toBe(57);
    expect(oebb.target).toBeGreaterThanOrEqual(66);
    expect(oebb.max).toBeLessThanOrEqual(80);
    expect(oebb.max - oebb.min).toBeLessThanOrEqual(16);

    // Regime C: Already-above-KV floor (BRZ €69k, APG €73k) -> tight negotiated upside (never €106k/€122k!)
    const brz = estimateSalaryRange(
      {
        title: "Senior Python & Java Developer",
        track: "swe-python",
        techStack: ["Python", "Java", "FastAPI", "Docker", "CI/CD"],
        advertisedSalaryMin: 69_012,
      },
      { archetype: "critical-infra" }
    );
    expect(brz.floorRegime).toBe("above-kv");
    expect(brz.statedFloor).toBe(69);
    expect(brz.min).toBe(69);
    expect(brz.max).toBeLessThanOrEqual(83);

    const apgLead = estimateSalaryRange(
      {
        title: "Lead Software Developer Python/Java",
        track: "swe-python",
        techStack: ["Python", "Java", "Django", "Docker", "CI/CD"],
        advertisedSalaryMin: 72_983,
      },
      { archetype: "critical-infra" }
    );
    expect(apgLead.floorRegime).toBe("above-kv");
    expect(apgLead.statedFloor).toBe(73);
    expect(apgLead.max).toBeLessThanOrEqual(89);
  });

  it("differentiates pay bands by employer archetype (product tech > infra > bank > QA agency)", () => {
    const role = { title: "Senior SDET", techStack: ["Python", "Playwright", "Kubernetes"] };
    const topTech = estimateSalaryRange(role, { archetype: "product-tech", compTier: 4.8 });
    const infra = estimateSalaryRange(role, { archetype: "critical-infra" });
    const bank = estimateSalaryRange(role, { archetype: "bank-insurance" });
    const qaAgency = estimateSalaryRange(role, { archetype: "qa-agency" });

    expect(topTech.target).toBeGreaterThan(infra.target);
    expect(infra.target).toBeGreaterThan(bank.target);
    expect(bank.target).toBeGreaterThan(qaAgency.target);
    expect(topTech.max - topTech.min).toBeLessThanOrEqual(18);
    expect(bank.max - bank.min).toBeLessThanOrEqual(14);
  });

  it("is strictly monotonic across employer archetypes for the same advertised floor (no step-cliff inversions)", () => {
    const role = {
      title: "Senior Software Engineer: Engineering Applications (Python)",
      track: "swe-python",
      techStack: ["Python", "REST APIs", "Docker", "CI/CD", "pytest"],
      advertisedSalaryMin: 58_000,
    };
    const topTech = estimateSalaryRange(role, { archetype: "product-tech", compTier: 4.8 });
    const smeTech = estimateSalaryRange(role, { archetype: "product-tech", compTier: 3.8 });
    const unknown = estimateSalaryRange(role, null);
    const infra = estimateSalaryRange(role, { archetype: "critical-infra" });
    const hw = estimateSalaryRange(role, { archetype: "industrial-hw" });
    const qaAgency = estimateSalaryRange(role, { archetype: "qa-agency" });

    expect(topTech.target).toBeGreaterThanOrEqual(smeTech.target);
    expect(smeTech.target).toBe(unknown.target);
    expect(unknown.target).toBeGreaterThanOrEqual(infra.target);
    expect(infra.target).toBeGreaterThanOrEqual(hw.target);
    expect(hw.target).toBeGreaterThanOrEqual(qaAgency.target);
    expect(hw.target).toBeGreaterThanOrEqual(64);
    expect(hw.target).toBeLessThanOrEqual(70);
  });

  it("skips Austrian income tax deduction for UN tax-exempt organizations", () => {
    const iaea = estimateSalaryRange(
      { title: "Senior Software Engineer", track: "swe-python" },
      { archetype: "intl-org-rd", taxExempt: true }
    );
    expect(iaea.taxExempt).toBe(true);
    expect(iaea.netEstimate).toBeNull();
  });

  it("uses company-wide reported salary only as a partial anchor", () => {
    const base = estimateSalaryRange({ title: "QA Engineer", techStack: [] });
    const anchored = estimateSalaryRange({ title: "QA Engineer", techStack: [], reportedSalary: 75 });
    expect(anchored.target).toBeGreaterThan(base.target);
    expect(anchored.target).toBeLessThan(75);
    expect(anchored.evidence).toBe("company-market-model");
  });

  it("computes 2026 Austrian 14-payment gross-to-net breakdown", () => {
    const net = estimateAustrianNet(70);
    expect(net.annualGross).toBe(70000);
    expect(net.monthlyGross14).toBe(5000);
    expect(net.regularMonthNet).toBeGreaterThan(2800);
    expect(net.regularMonthNet).toBeLessThan(3600);
    expect(net.sonderzahlungNet).toBeGreaterThan(net.regularMonthNet);
    expect(net.annualNet).toBeGreaterThan(42000);
    expect(estimateAustrianNet(0)).toBeNull();
  });

  it("evaluates salary fit against user floor and target", () => {
    const profile = { salaryFloor: 55, salaryTarget: 70, salaryStretch: 85 };
    expect(evaluateSalaryFit({ min: 80, target: 88, max: 96 }, profile).status).toBe("stretch");
    expect(evaluateSalaryFit({ min: 65, target: 74, max: 82 }, profile).status).toBe("on-target");
    expect(evaluateSalaryFit({ min: 56, target: 62, max: 68 }, profile).status).toBe("above-floor");
    expect(evaluateSalaryFit({ min: 48, target: 52, max: 56 }, profile).status).toBe("borderline");
    expect(evaluateSalaryFit({ min: 40, target: 45, max: 50 }, profile).status).toBe("below-floor");
  });

  it("applies transparent Vienna track bands for AI, Platform, and Python SWE roles", () => {
    const base = estimateSalaryRange({ title: "Senior Engineer", techStack: ["Python"], track: "sdet" });
    const ai = estimateSalaryRange({ title: "Senior Engineer", techStack: ["Python"], track: "ai-eng" });
    const platform = estimateSalaryRange({ title: "Senior Engineer", techStack: ["Python"], track: "swe-platform" });
    const py = estimateSalaryRange({ title: "Senior Engineer", techStack: ["Python"], track: "swe-python" });

    expect(ai.target).toBeGreaterThan(base.target);
    expect(platform.target).toBeGreaterThan(base.target);
    expect(py.target).toBeGreaterThanOrEqual(base.target);
  });
});
