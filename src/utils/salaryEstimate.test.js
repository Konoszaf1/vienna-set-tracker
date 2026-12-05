import { BASELINE, estimateAustrianNet, estimateSalary, estimateSalaryRange, evaluateSalaryFit } from "./salaryEstimate";

describe("Vienna salary range model", () => {
  it("uses the 2026 regular target as its compatibility point estimate", () => {
    expect(BASELINE).toBe(61);
    expect(estimateSalary("QA Engineer")).toBe(61);
  });

  it.each([
    ["Junior QA Engineer", "junior", 51],
    ["Senior QA Engineer", "senior", 74],
    ["Lead Test Engineer", "lead", 88],
    ["Working Student QA", "intern", 36],
  ])("classifies %s as %s", (title, level, target) => {
    expect(estimateSalaryRange(title)).toMatchObject({ level, target });
  });

  it("adds bounded premiums for automation, code, platform, and specialist scope", () => {
    const range = estimateSalaryRange({
      title: "Test Automation Engineer API",
      techStack: ["Java", "Playwright", "Docker", "CI/CD"],
    });
    expect(range).toMatchObject({ evidence: "market-model", min: 54, target: 71, max: 88 });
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
      evidence: "advertised-range",
      confidence: "high",
      label: "Advertised range",
    });
  });

  it("treats a legal advertised minimum as a floor, not the whole offer", () => {
    const range = estimateSalaryRange({
      title: "Senior Test Automation Engineer",
      techStack: ["Java", "Selenium"],
      advertisedSalaryMin: 60_000,
      advertisedSalaryKind: "minimum",
    });
    expect(range.min).toBe(60);
    expect(range.target).toBeGreaterThan(range.min);
    expect(range.max).toBeGreaterThan(range.target);
    expect(range).toMatchObject({ evidence: "advertised-minimum", confidence: "medium-high" });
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
    const base = estimateSalaryRange({ title: "Senior Engineer", techStack: ["Python"] });
    const ai = estimateSalaryRange({ title: "Senior Engineer", techStack: ["Python"], track: "ai-eng" });
    const platform = estimateSalaryRange({ title: "Senior Engineer", techStack: ["Python"], track: "swe-platform" });
    const py = estimateSalaryRange({ title: "Senior Engineer", techStack: ["Python"], track: "swe-python" });

    expect(ai.target).toBeGreaterThan(base.target);
    expect(platform.target).toBeGreaterThan(base.target);
    expect(py.target).toBeGreaterThan(base.target);
  });
});
