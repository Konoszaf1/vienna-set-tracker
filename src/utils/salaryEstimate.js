import { VIENNA_SALARY_MARKET_2026 } from "../data/salaryMarketVienna2026";

export const BASELINE = VIENNA_SALARY_MARKET_2026.levels.regular.target;

const LEAD = /\b(lead|architect|principal|head(?:\s+of)?|staff|manager)\b/i;
const SENIOR = /\b(senior|sr\.?|specialist|expert)\b/i;
const JUNIOR = /\b(junior|jr\.?|graduate|entry[- ]level)\b/i;
const INTERN = /\b(intern|trainee|praktikum|student|working\s+student)\b/i;

const AUTOMATION = /\b(sdet|automation|automatisier|engineer\s+in\s+test|test\s+developer)\b/i;
const MANUAL = /\b(manual|functional\s+tester|test\s+analyst)\b/i;
const SPECIALIST = /\b(performance|load|security|embedded|mobile|api|integration)\b/i;

const CODE_TECH = new Set([
  "java", "python", "c#", ".net", "c++", "go", "rust", "kotlin", "scala",
  "typescript", "javascript", "playwright", "cypress", "selenium", "appium",
  "junit", "pytest", "nunit", "rest assured",
]);
const PLATFORM_TECH = new Set([
  "aws", "azure", "gcp", "docker", "kubernetes", "terraform", "ci/cd",
  "jenkins", "github actions", "gitlab ci/cd", "azure devops",
]);

// Employer archetype calibration: realistic Vienna pay multipliers, spreads, and smooth Überzahlung caps.
const ARCHETYPE_SALARY_BANDS = {
  "product-tech-top": { mult: 1.07, halfWidth: 0.10,  maxSpread: 16, maxOverpayKv: 0.25, maxOverpayHigh: 0.13, label: "Top global product tech band (+7%)" },
  "product-tech":     { mult: 1.00, halfWidth: 0.09,  maxSpread: 14, maxOverpayKv: 0.20, maxOverpayHigh: 0.10, label: "Vienna product tech band" },
  "intl-org-rd":      { mult: 1.02, halfWidth: 0.085, maxSpread: 14, maxOverpayKv: 0.20, maxOverpayHigh: 0.09, label: "Int'l org / R&D pay band (+2%)" },
  "critical-infra":   { mult: 0.98, halfWidth: 0.08,  maxSpread: 13, maxOverpayKv: 0.19, maxOverpayHigh: 0.08, label: "Critical infra / public KV band (-2%, tighter spread)" },
  "bank-insurance":   { mult: 0.96, halfWidth: 0.08,  maxSpread: 12, maxOverpayKv: 0.18, maxOverpayHigh: 0.08, label: "Bank / insurance KV band (-4%, tighter spread)" },
  consultancy:        { mult: 0.95, halfWidth: 0.085, maxSpread: 12, maxOverpayKv: 0.18, maxOverpayHigh: 0.08, label: "IT consultancy pay band (-5%)" },
  "qa-agency":        { mult: 0.93, halfWidth: 0.075, maxSpread: 11, maxOverpayKv: 0.15, maxOverpayHigh: 0.07, label: "QA agency pay band (-7%)" },
  recruiter:          { mult: 0.95, halfWidth: 0.085, maxSpread: 12, maxOverpayKv: 0.18, maxOverpayHigh: 0.08, label: "Agency listing band (-5%)" },
  "industrial-hw":    { mult: 0.96, halfWidth: 0.08,  maxSpread: 12, maxOverpayKv: 0.17, maxOverpayHigh: 0.08, label: "Industrial / hardware KV band (-4%)" },
  default:            { mult: 1.00, halfWidth: 0.09,  maxSpread: 14, maxOverpayKv: 0.20, maxOverpayHigh: 0.10, label: null },
};

// 2026 Austrian progressive income tax brackets (annual taxable base, EUR).
const AT_TAX_BRACKETS_2026 = [
  { upTo: 13_308, rate: 0.0 },
  { upTo: 21_617, rate: 0.2 },
  { upTo: 35_836, rate: 0.3 },
  { upTo: 69_166, rate: 0.4 },
  { upTo: 103_072, rate: 0.48 },
  { upTo: Infinity, rate: 0.5 },
];
const AT_SV_RATE_REGULAR = 0.1807;
const AT_SV_RATE_SONDER = 0.1707;
const AT_SV_MONTHLY_CAP_2026 = 6_450; // Höchstbeitragsgrundlage approx. 2026
const AT_SONDER_TAX_EXEMPT = 620;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function rounded(value) {
  return Math.round(Number(value));
}

function finiteSalary(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 20 && number <= 250 ? number : null;
}

function annualThousands(value) {
  const number = finiteSalary(value);
  if (number != null) return number;
  const raw = Number(value);
  return Number.isFinite(raw) && raw >= 20_000 && raw <= 250_000 ? raw / 1000 : null;
}

function seniority(title) {
  if (LEAD.test(title)) return "lead";
  if (SENIOR.test(title)) return "senior";
  if (JUNIOR.test(title)) return "junior";
  if (INTERN.test(title)) return "intern";
  return "regular";
}

function resolveEmployerBand(companyContext) {
  if (!companyContext || typeof companyContext !== "object") {
    return ARCHETYPE_SALARY_BANDS.default;
  }
  const arch = companyContext.archetype;
  if (arch === "product-tech" && Number(companyContext.compTier) >= 4.4) {
    return ARCHETYPE_SALARY_BANDS["product-tech-top"];
  }
  return ARCHETYPE_SALARY_BANDS[arch] || ARCHETYPE_SALARY_BANDS.default;
}

function boundedSpread(target, band) {
  const half = Math.min(band.maxSpread / 2, Math.max(4, target * band.halfWidth));
  return {
    min: target - half,
    target,
    max: target + half,
  };
}

function modelRange(role, companyContext = null) {
  const title = String(role.title || "");
  const level = seniority(title);
  const benchmark = VIENNA_SALARY_MARKET_2026.levels[level];
  const employerBand = resolveEmployerBand(companyContext);
  const reasons = [`2026 Vienna ${level} benchmark`];
  const factors = [{
    label: `2026 Vienna ${level} benchmark`,
    category: "baseline",
    deltaMin: benchmark.min,
    deltaTarget: benchmark.target,
    deltaMax: benchmark.max,
  }];

  const tech = new Set((role.techStack || []).map(value => String(value).toLowerCase()));
  const searchable = `${title} ${[...tech].join(" ")}`;
  const codeSignals = [...tech].filter(value => CODE_TECH.has(value)).length;
  const platformSignals = [...tech].filter(value => PLATFORM_TECH.has(value)).length;
  const isSdetTrack = !role.track || role.track === "sdet";
  const hasAutomation = isSdetTrack && (AUTOMATION.test(searchable) || codeSignals > 0);

  // Bounded skill adjustments on target (prevents unbounded +20k stacking)
  let rawSkillDelta = 0;
  const skillItems = [];
  if (hasAutomation) {
    rawSkillDelta += 2;
    skillItems.push({ label: "test automation scope", category: "skill", delta: 2 });
  }
  if (codeSignals >= 2) {
    rawSkillDelta += 2;
    skillItems.push({ label: "code-intensive stack", category: "skill", delta: 2 });
  } else if (codeSignals === 1) {
    rawSkillDelta += 1;
    skillItems.push({ label: "coding stack", category: "skill", delta: 1 });
  }
  if (platformSignals > 0) {
    rawSkillDelta += 1.5;
    skillItems.push({ label: "cloud/CI ownership", category: "platform", delta: 1.5 });
  }
  if (SPECIALIST.test(searchable)) {
    rawSkillDelta += 1.5;
    skillItems.push({ label: "specialist testing domain", category: "domain", delta: 1.5 });
  }
  if (MANUAL.test(searchable) && !hasAutomation) {
    rawSkillDelta -= 5;
    skillItems.push({ label: "manual-testing weighting", category: "skill", delta: -5 });
  }

  const cappedSkillDelta = clamp(rawSkillDelta, -5, 6);
  const scaleFactor = rawSkillDelta !== 0 ? cappedSkillDelta / rawSkillDelta : 1;
  for (const item of skillItems) {
    const applied = Math.round(item.delta * scaleFactor * 10) / 10;
    reasons.push(item.label);
    factors.push({
      label: item.label,
      category: item.category,
      deltaMin: applied,
      deltaTarget: applied,
      deltaMax: applied,
    });
  }

  // Track market delta over SDET baseline
  let trackDelta = 0;
  if (role.track === "ai-eng") {
    trackDelta = 5;
    reasons.push("Vienna AI / LLM market band");
    factors.push({ label: "Vienna AI / LLM market band", category: "track", deltaMin: 4, deltaTarget: 5, deltaMax: 6 });
  } else if (role.track === "swe-platform") {
    trackDelta = 3;
    reasons.push("Vienna Platform / SRE market band");
    factors.push({ label: "Vienna Platform / SRE market band", category: "track", deltaMin: 2, deltaTarget: 3, deltaMax: 4 });
  } else if (role.track === "swe-python") {
    trackDelta = 2;
    reasons.push("Vienna Backend / Python SWE band");
    factors.push({ label: "Vienna Backend / Python SWE band", category: "track", deltaMin: 1, deltaTarget: 2, deltaMax: 3 });
  }

  let target = benchmark.target + cappedSkillDelta + trackDelta;

  // Employer archetype pay-tier calibration
  if (employerBand.label && employerBand.mult !== 1) {
    const before = target;
    target = target * employerBand.mult;
    const archDelta = Math.round((target - before) * 10) / 10;
    reasons.push(employerBand.label);
    factors.push({
      label: employerBand.label,
      category: "employer",
      deltaMin: archDelta,
      deltaTarget: archDelta,
      deltaMax: archDelta,
    });
  }

  // Company-wide reported salary anchor (partial 30% pull)
  const companySalary = annualThousands(role.reportedSalary);
  if (companySalary != null) {
    const delta = (companySalary - target) * 0.3;
    const roundedDelta = Math.round(delta * 10) / 10;
    target += delta;
    reasons.push("company-reported salary anchor");
    factors.push({
      label: `company-reported salary anchor (€${Math.round(companySalary)}k)`,
      category: "anchor",
      deltaMin: roundedDelta,
      deltaTarget: roundedDelta,
      deltaMax: roundedDelta,
    });
  }

  const range = boundedSpread(target, employerBand);

  return {
    ...range,
    level,
    benchmarkMin: benchmark.min,
    benchmarkTarget: benchmark.target,
    benchmarkFloor: benchmark.benchmarkFloor,
    employerBand,
    reasons,
    factors,
    companySalary,
  };
}

function normalizeRange(range) {
  let min = Math.max(24, rounded(range.min));
  let target = Math.max(min, rounded(range.target));
  let max = Math.max(target, rounded(range.max));
  if (max > 135) max = 135;
  if (target > max) target = max;
  if (min > target) min = target;
  return { min, target, max };
}

function progressiveAustrianIncomeTax(annualTaxableBase) {
  if (annualTaxableBase <= 0) return 0;
  let tax = 0;
  let prev = 0;
  for (const bracket of AT_TAX_BRACKETS_2026) {
    if (annualTaxableBase <= prev) break;
    const taxableInBand = Math.min(annualTaxableBase, bracket.upTo) - prev;
    tax += taxableInBand * bracket.rate;
    prev = bracket.upTo;
  }
  // Standard Arbeitnehmerabsetzbetrag + Verkehrsabsetzbetrag (~€463 in AT)
  return Math.max(0, tax - 463);
}

/**
 * Estimate 2026 Austrian 14-payment gross-to-net breakdown from annual gross EUR thousands.
 * Intended as a transparent Vienna planning approximation, not tax advice.
 */
export function estimateAustrianNet(annualGrossK) {
  const grossK = Number(annualGrossK);
  if (!Number.isFinite(grossK) || grossK <= 0) return null;

  const annualGross = grossK * 1000;
  const monthlyGross14 = annualGross / 14;

  // Regular 12 monthly salaries
  const regularGrossAnnual = monthlyGross14 * 12;
  const regularSvMonthly = Math.min(monthlyGross14, AT_SV_MONTHLY_CAP_2026) * AT_SV_RATE_REGULAR;
  const regularSvAnnual = regularSvMonthly * 12;
  const regularTaxable = Math.max(0, regularGrossAnnual - regularSvAnnual);
  const regularIncomeTax = progressiveAustrianIncomeTax(regularTaxable);
  const regularAnnualNet = regularGrossAnnual - regularSvAnnual - regularIncomeTax;
  const regularMonthNet = regularAnnualNet / 12;

  // 13th + 14th Sonderzahlungen (preferential 6% tax after €620 exemption)
  const sonderGrossAnnual = monthlyGross14 * 2;
  const sonderSvAnnual = Math.min(monthlyGross14, AT_SV_MONTHLY_CAP_2026) * AT_SV_RATE_SONDER * 2;
  const sonderTaxable = Math.max(0, sonderGrossAnnual - sonderSvAnnual - AT_SONDER_TAX_EXEMPT);
  const sonderTax = sonderTaxable * 0.06;
  const sonderAnnualNet = sonderGrossAnnual - sonderSvAnnual - sonderTax;
  const sonderzahlungNet = sonderAnnualNet / 2;

  const annualNet = regularAnnualNet + sonderAnnualNet;
  const avgMonthlyNet14 = annualNet / 14;
  const effectiveDeductionPct = Math.round((1 - annualNet / annualGross) * 100);

  return {
    annualGross: Math.round(annualGross),
    monthlyGross14: Math.round(monthlyGross14),
    regularMonthNet: Math.round(regularMonthNet),
    sonderzahlungNet: Math.round(sonderzahlungNet),
    avgMonthlyNet14: Math.round(avgMonthlyNet14),
    annualNet: Math.round(annualNet),
    effectiveDeductionPct,
  };
}

/**
 * Evaluate how a salary range aligns with the user's personal salary targets.
 */
export function evaluateSalaryFit(range, profile) {
  if (!range || range.target == null) return null;
  const floor = Number(profile?.salaryFloor) || 0;
  const target = Number(profile?.salaryTarget) || (floor > 0 ? floor + 15 : 70);
  const stretch = Number(profile?.salaryStretch) || target + 15;

  const deltaToTarget = Math.round(range.target - target);
  const deltaToFloor = floor > 0 ? Math.round(range.target - floor) : null;

  if (range.target >= stretch) {
    return { status: "stretch", label: "Above stretch goal", deltaToTarget, deltaToFloor };
  }
  if (range.target >= target) {
    return { status: "on-target", label: "Meets target", deltaToTarget, deltaToFloor };
  }
  if (floor > 0 && range.target >= floor) {
    return { status: "above-floor", label: "Above floor", deltaToTarget, deltaToFloor };
  }
  if (floor > 0 && range.max >= floor) {
    return { status: "borderline", label: "Upper band meets floor", deltaToTarget, deltaToFloor };
  }
  if (floor > 0) {
    return { status: "below-floor", label: "Below floor", deltaToTarget, deltaToFloor };
  }
  return { status: "neutral", label: "Market benchmark", deltaToTarget, deltaToFloor };
}

function attachEnrichment(result, { taxExempt = false } = {}) {
  const itKvDeltaPct = result.benchmarkFloor > 0
    ? Math.round(((result.target - result.benchmarkFloor) / result.benchmarkFloor) * 100)
    : null;
  return {
    ...result,
    taxExempt,
    itKvDeltaPct,
    netEstimate: taxExempt ? null : estimateAustrianNet(result.target),
  };
}

/**
 * Estimate a role's Vienna gross annual salary range in EUR thousands.
 * Evidence priority: advertised range > 3-regime Austrian advertised minimum >
 * company salary anchor > 2026 Vienna employer-calibrated benchmark.
 *
 * Optional companyContext: { archetype, compTier, taxExempt }
 */
export function estimateSalaryRange(roleOrTitle, companyContext = null) {
  const role = roleOrTitle && typeof roleOrTitle === "object"
    ? roleOrTitle
    : { title: String(roleOrTitle || ""), techStack: [] };
  const taxExempt = Boolean(companyContext?.taxExempt);
  const model = modelRange(role, companyContext);
  const advertisedMin = annualThousands(role.advertisedSalaryMin);
  const advertisedMax = annualThousands(role.advertisedSalaryMax);

  // Tier 1: Both min & max literally stated in the job listing
  if (advertisedMin != null && advertisedMax != null && advertisedMax > advertisedMin) {
    const min = Math.min(advertisedMin, advertisedMax);
    const max = Math.max(advertisedMin, advertisedMax);
    return attachEnrichment({
      ...normalizeRange({ min, target: (min + max) / 2, max }),
      statedFloor: rounded(min),
      evidence: "advertised-range",
      evidenceTier: 1,
      confidence: "high",
      label: "Advertised range",
      level: model.level,
      benchmarkFloor: model.benchmarkFloor,
      reasons: ["salary range stated in listing"],
      factors: [{
        label: `Salary range stated in listing (€${Math.round(min)}–${Math.round(max)}k)`,
        category: "advertised",
        deltaMin: Math.round(min),
        deltaTarget: Math.round((min + max) / 2),
        deltaMax: Math.round(max),
      }],
    }, { taxExempt });
  }

  // Tier 2: Austrian legal minimum stated (no upper bound) -> smooth monotonic Überzahlung curve
  if (advertisedMin != null) {
    const floor = advertisedMin;
    const statedFloor = rounded(floor);
    const band = model.employerBand;
    const halfSpreadCap = band.maxSpread / 2;

    // Smoothly tapers max typical Überzahlung from statutory KV floors (≤€55k) to above-KV floors (≥€70k)
    const floorProgress = clamp((floor - 55) / 15, 0, 1);
    const maxOverpay = band.maxOverpayKv * (1 - floorProgress) + band.maxOverpayHigh * floorProgress;

    // Archetype-independent gap ratio guarantees strict monotonicity across employer tiers (no step cliffs!)
    const gapRatio = model.benchmarkTarget > 0
      ? clamp((model.benchmarkTarget - floor) / model.benchmarkTarget, 0, 1)
      : 0;
    const floorWeight = clamp(0.45 + Math.pow(gapRatio, 1.3) * 0.55, 0.45, 0.90);
    const blended = floor * floorWeight + model.target * (1 - floorWeight);
    const target = clamp(blended, floor * 1.05, floor * (1 + maxOverpay));
    const min = Math.max(floor, target - halfSpreadCap);
    const max = Math.min(target + halfSpreadCap, floor * (1 + maxOverpay + 0.10));

    let floorRegime;
    let floorExplanation;
    if (floor < model.benchmarkMin * 0.80) {
      floorRegime = "low-band";
      floorExplanation = `Low stated floor (€${statedFloor}k) — anchored toward employer band`;
    } else if (floor <= Math.min(model.benchmarkFloor * 1.04, 65.5)) {
      floorRegime = "kv-statutory";
      floorExplanation = `Statutory KV floor stated (€${statedFloor}k) + realistic Vienna Überzahlung`;
    } else {
      floorRegime = "above-kv";
      floorExplanation = `Above-KV floor stated (€${statedFloor}k) — tight negotiated band`;
    }

    return attachEnrichment({
      ...normalizeRange({ min, target, max }),
      statedFloor,
      floorRegime,
      evidence: "advertised-minimum",
      evidenceTier: 2,
      confidence: "medium-high",
      label: `Floor €${statedFloor}k · est. Vienna band`,
      level: model.level,
      benchmarkFloor: model.benchmarkFloor,
      reasons: [floorExplanation, ...model.reasons],
      factors: [
        {
          label: floorExplanation,
          category: "advertised",
          deltaMin: statedFloor,
          deltaTarget: rounded(target),
          deltaMax: rounded(max),
        },
        ...model.factors,
      ],
    }, { taxExempt });
  }

  // Tier 3/4: No salary stated -> calibrated Vienna employer + market benchmark
  return attachEnrichment({
    ...normalizeRange(model),
    statedFloor: null,
    evidence: model.companySalary != null ? "company-market-model" : "market-model",
    evidenceTier: model.companySalary != null ? 3 : 4,
    confidence: model.companySalary != null ? "medium" : "medium-low",
    label: model.companySalary != null ? "Company anchor + market band" : "Vienna market band",
    level: model.level,
    benchmarkFloor: model.benchmarkFloor,
    reasons: model.reasons,
    factors: model.factors,
  }, { taxExempt });
}

export function estimateSalary(roleOrTitle, companyContext = null) {
  return estimateSalaryRange(roleOrTitle, companyContext).target;
}
