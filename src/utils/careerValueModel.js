import { normalizeCompanyName } from "./normalizeCompany";
import { ageInDays, listingDate } from "./listingRecency";
import { buildTransitionBridge, resolveCompanyTracks } from "./roleTrack";

export const ARCHETYPES = {
  "product-tech": { id: "product-tech", label: "Product Tech", multiplier: 1.0 },
  "intl-org-rd": { id: "intl-org-rd", label: "Int'l Org & R&D", multiplier: 0.95 },
  "critical-infra": { id: "critical-infra", label: "Critical Infra", multiplier: 0.88 },
  "bank-insurance": { id: "bank-insurance", label: "Bank / Insurance", multiplier: 0.72 },
  consultancy: { id: "consultancy", label: "IT Consultancy", multiplier: 0.5 },
  "qa-agency": { id: "qa-agency", label: "QA Agency", multiplier: 0.3 },
  recruiter: { id: "recruiter", label: "Recruiter", multiplier: 0.15 },
  "industrial-hw": { id: "industrial-hw", label: "Hardware / Industrial", multiplier: 0.38 },
  unknown: { id: "unknown", label: "Uncurated Org", multiplier: 0.72 },
};

export const ARCHETYPE_LIST = Object.values(ARCHETYPES);

export const EVAL_PRESETS = {
  balanced: {
    id: "balanced",
    label: "Brand-led (Default)",
    description: "Slight edge to top engineering brands with internal SWE/AI mobility",
    weights: {
      companyValue: 28,
      trajectory: 24,
      cvSynergy: 18,
      compensation: 15,
      commute: 10,
      hygiene: 5,
    },
  },
  pivot: {
    id: "pivot",
    label: "Fast AI / SWE Pivot",
    description: "Prioritizes AI/Python/Platform title & engineering ownership over brand",
    weights: {
      companyValue: 20,
      trajectory: 34,
      cvSynergy: 22,
      compensation: 12,
      commute: 7,
      hygiene: 5,
    },
  },
  "comp-wlb": {
    id: "comp-wlb",
    label: "Max Comp & WLB",
    description: "Prioritizes total compensation, tax-exempt orgs, and short commute",
    weights: {
      companyValue: 24,
      trajectory: 13,
      cvSynergy: 10,
      compensation: 30,
      commute: 18,
      hygiene: 5,
    },
  },
};

export const WEIGHT_LABELS = {
  companyValue: "Company value & brand",
  trajectory: "AI / SWE trajectory",
  cvSynergy: "CV skill & domain synergy",
  compensation: "Compensation upside",
  commute: "Commute & work setup",
  hygiene: "Role freshness & clarity",
};

const RECRUITER_NAME_RE = /\b(?:recruiting|recruitment|personalberatung|staffing|headhunt|zeitarbeit|überlassung|jobplattform|talent\s+search)\b/i;
const CONSULTANCY_NAME_RE = /\b(?:consult(?:ing|ants?)|advisory|solutions?\s+&\s+support)\b/i;
const FREELANCE_TITLE_RE = /\b(?:freelance(?:r)?|freiberufler|werkvertrag|contractor)\b/i;
const HARDWARE_TITLE_RE = /\b(?:hardware\s+test|emc\/emv|\bemc\b|\bemv\b|mes\s+deployment|\bodoo\b)\b/i;
const MANUAL_REGRESSION_RE = /\b(?:manual\s+tester|manuell(?:e|er)?\s+tester|documentation\s+writer|junior|praktikum|intern|trainee)\b/i;
const SENIOR_PLUS_RE = /\b(?:senior|lead|staff|principal|architect)\b/i;

// Weighted CV clusters grounded in KonstantinosZafeirisCV.pdf
const CV_CLUSTERS = [
  { id: "core-lang", weight: 3.0, terms: ["python", "java", "c++", "groovy"] },
  { id: "ai-eval", weight: 3.5, terms: ["rag", "ragas", "mcp", "deepeval", "llm", "ai agents", "langchain", "langgraph", "pytorch"] },
  { id: "platform", weight: 3.0, terms: ["kubernetes", "helm", "docker", "ci/cd", "jenkins", "github actions", "grafana", "k6", "jmeter", "prometheus", "opentelemetry"] },
  { id: "web-data", weight: 2.5, terms: ["django", "fastapi", "postgresql", "rest apis", "microservices", "playwright", "pytest", "junit", "selenium", "cucumber", "bdd"] },
  { id: "regulated", weight: 2.5, terms: ["en 50128", "iso 26262", "istqb", "v&v", "embedded testing"] },
];

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function findIntelEntry(registry, normalizedKey) {
  if (!registry || typeof registry !== "object" || !normalizedKey) return null;
  if (registry[normalizedKey]) return registry[normalizedKey];
  for (const [k, v] of Object.entries(registry)) {
    if (k.startsWith("_")) continue;
    if (normalizeCompanyName(k) === normalizedKey) return v;
  }
  return null;
}

/**
 * Merges machine-generated company-intel-auto.json with minimal personal
 * overrides (company-intel-manual.json) keyed by normalized company name.
 */
export function mergeCompanyIntelRegistries(autoRegistry = {}, manualRegistry = {}) {
  const merged = {};
  if (autoRegistry && typeof autoRegistry === "object") {
    for (const [key, entry] of Object.entries(autoRegistry)) {
      if (key.startsWith("_") || !entry || typeof entry !== "object") continue;
      merged[normalizeCompanyName(key)] = { ...entry };
    }
  }
  if (manualRegistry && typeof manualRegistry === "object") {
    for (const [key, entry] of Object.entries(manualRegistry)) {
      if (key.startsWith("_") || !entry || typeof entry !== "object") continue;
      const norm = normalizeCompanyName(key);
      const base = merged[norm] || {};
      merged[norm] = { ...base, ...entry };
    }
  }
  return merged;
}

function sanitizeHttpsOrigin(raw) {
  if (!raw || typeof raw !== "string") return null;
  const match = raw.trim().match(/^(https:\/\/[a-z0-9.-]+(?::443)?)(?:\/|$)/i);
  return match ? match[1] : null;
}

export function normalizeEvalWeights(rawWeights) {
  const base = EVAL_PRESETS.balanced.weights;
  const merged = {};
  let sum = 0;
  for (const key of Object.keys(base)) {
    const val = Number(rawWeights?.[key]);
    const clean = Number.isFinite(val) && val >= 0 ? val : base[key];
    merged[key] = clean;
    sum += clean;
  }
  if (sum <= 0) return { ...base };
  const normalized = {};
  let running = 0;
  const keys = Object.keys(base);
  keys.forEach((k, idx) => {
    if (idx === keys.length - 1) {
      normalized[k] = Math.max(0, 100 - running);
    } else {
      normalized[k] = Math.round((merged[k] / sum) * 100);
      running += normalized[k];
    }
  });
  return normalized;
}

function aggregateRoleSignals(roles = []) {
  const ownership = new Set();
  const aiDepth = new Set();
  const codingDepth = new Set();
  const redFlags = new Set();
  let workMode = "unknown";

  for (const r of roles) {
    const sig = r.roleSignals;
    if (sig) {
      for (const x of sig.ownership || []) ownership.add(x);
      for (const x of sig.aiDepth || []) aiDepth.add(x);
      for (const x of sig.codingDepth || []) codingDepth.add(x);
      for (const x of sig.redFlags || []) redFlags.add(x);
      if (sig.workMode && sig.workMode !== "unknown" && workMode === "unknown") {
        workMode = sig.workMode;
      }
    }
    const title = String(r.title || "");
    if (FREELANCE_TITLE_RE.test(title)) redFlags.add("freelance");
    if (HARDWARE_TITLE_RE.test(title)) redFlags.add("hardware-lab");
  }

  return {
    ownership: [...ownership],
    aiDepth: [...aiDepth],
    codingDepth: [...codingDepth],
    redFlags: [...redFlags],
    workMode,
  };
}

/**
 * Axis 1: Evaluate Company Strategic Value (Tier S / A / B / C / Avoid, 0–100).
 */
export function evaluateCompanyValue({
  company,
  reviews = null,
  companyIntel = null,
  userIntelOverlay = null,
}) {
  const key = company?.normalizedKey || normalizeCompanyName(company?.name || "");
  const curated = findIntelEntry(companyIntel, key);
  const hasUser = Boolean(userIntelOverlay && typeof userIntelOverlay === "object" && Object.keys(userIntelOverlay).length > 0);
  const signals = aggregateRoleSignals(company?.openRoles || []);

  let confidence = "uncurated";
  let sourceEntry = null;

  if (curated && hasUser) {
    sourceEntry = { ...curated, ...userIntelOverlay };
    confidence = "personal";
  } else if (hasUser) {
    sourceEntry = { ...userIntelOverlay };
    confidence = "personal";
  } else if (curated) {
    sourceEntry = { ...curated };
    confidence = curated.confidence || (curated.archetype ? "curated" : "uncurated");
  }

  const roles = company?.openRoles || [];
  const roleTracks = resolveCompanyTracks(roles);
  const maxAdvertisedAnnual = roles.reduce(
    (best, r) => Math.max(best, Number(r.advertisedSalaryMax) || 0, Number(r.advertisedSalaryMin) || 0),
    0
  );

  // Structural & live behavioral fallback when company has no archetype yet
  let archetype = sourceEntry?.archetype || "unknown";
  let inferredBehavioral = false;
  if (!sourceEntry?.archetype) {
    const name = String(company?.name || "");
    if (RECRUITER_NAME_RE.test(name)) {
      archetype = "recruiter";
    } else if (signals.redFlags.includes("client-agency")) {
      archetype = "consultancy";
    } else if (CONSULTANCY_NAME_RE.test(name)) {
      archetype = "consultancy";
    } else if (signals.redFlags.includes("hardware-lab")) {
      archetype = "industrial-hw";
    } else if (
      signals.aiDepth.length >= 2 ||
      (signals.ownership.length >= 1 && signals.codingDepth.length >= 2)
    ) {
      archetype = "product-tech";
      inferredBehavioral = true;
    }
  }

  const archMeta = ARCHETYPES[archetype] || ARCHETYPES.unknown;
  const defaultDims = archetype === "recruiter"
    ? { engineeringBar: 1, brandSignal: 1, mobilityIntoSweAi: 1, compTier: 2 }
    : archetype === "qa-agency"
      ? { engineeringBar: 2.5, brandSignal: 2, mobilityIntoSweAi: 1.5, compTier: 2.5 }
      : archetype === "consultancy"
        ? { engineeringBar: 3, brandSignal: 2.5, mobilityIntoSweAi: 2.5, compTier: 3 }
        : archetype === "industrial-hw"
          ? { engineeringBar: 2.5, brandSignal: 2.5, mobilityIntoSweAi: 2, compTier: 3 }
          : { engineeringBar: 3.3, brandSignal: 3.0, mobilityIntoSweAi: 3.3, compTier: 3.2 };

  // Live behavioral adjustments for day-0 unseen orgs (before CI enrichment runs)
  const hasExplicitDims = sourceEntry && (
    sourceEntry.engineeringBar != null ||
    sourceEntry.brandSignal != null ||
    sourceEntry.mobilityIntoSweAi != null ||
    sourceEntry.compTier != null
  );
  if (!hasExplicitDims && archetype !== "recruiter" && archetype !== "qa-agency" && archetype !== "industrial-hw") {
    const trackList = roleTracks.all || [];
    const trackCount = trackList.length;
    const hasNonSdet = trackList.some(t => t !== "sdet");
    if (trackCount >= 2 && hasNonSdet) {
      defaultDims.mobilityIntoSweAi += 0.6;
      defaultDims.engineeringBar += 0.3;
      inferredBehavioral = true;
    }
    if (signals.aiDepth.length >= 2) {
      defaultDims.engineeringBar += 0.5;
      defaultDims.mobilityIntoSweAi += 0.5;
      inferredBehavioral = true;
    }
    if (signals.ownership.length >= 1 && signals.codingDepth.length >= 1) {
      defaultDims.engineeringBar += 0.3;
      inferredBehavioral = true;
    }
    if (maxAdvertisedAnnual >= 78000) {
      defaultDims.compTier = Math.max(defaultDims.compTier, 4.3);
      inferredBehavioral = true;
    }
    if (inferredBehavioral && confidence === "uncurated") {
      confidence = "inferred";
    }
  }

  const engineeringBar = clamp(Number(sourceEntry?.engineeringBar ?? defaultDims.engineeringBar), 1, 5);
  const brandSignal = clamp(Number(sourceEntry?.brandSignal ?? defaultDims.brandSignal), 1, 5);
  const mobilityIntoSweAi = clamp(Number(sourceEntry?.mobilityIntoSweAi ?? defaultDims.mobilityIntoSweAi), 1, 5);
  const compTier = clamp(Number(sourceEntry?.compTier ?? defaultDims.compTier), 1, 5);
  const relationship = sourceEntry?.relationship || "none"; // "none" | "current" | "alumni"
  const taxExempt = Boolean(sourceEntry?.taxExempt);

  const dimScore = (
    engineeringBar * 0.32 +
    brandSignal * 0.3 +
    mobilityIntoSweAi * 0.24 +
    compTier * 0.14
  ) * 20;

  let rawScore = dimScore * (0.45 + 0.55 * archMeta.multiplier);

  const reviewScore = reviews?.composite ?? company?.kununuRating ?? null;
  if (reviewScore != null) {
    rawScore += clamp((reviewScore - 3.6) * 4, -8, 6);
  }

  const isNegativeArchetype = archetype === "recruiter" || archetype === "qa-agency" || archetype === "industrial-hw";

  // Bayesian shrinkage scaled by evidence confidence (uncurated shrinks most; auto-high & personal trust evidence)
  let score = Math.round(clamp(rawScore, 5, 100));
  if (!isNegativeArchetype) {
    if (confidence === "uncurated") {
      score = Math.round(clamp(rawScore * 0.45 + 58 * 0.55, 25, 67));
    } else if (confidence === "auto-low" || confidence === "inferred") {
      score = Math.round(clamp(rawScore * 0.72 + 58 * 0.28, 25, 76));
    }
  }

  const canReachS = confidence === "personal" || confidence === "curated" || confidence === "auto-high";
  const canReachA = canReachS || confidence === "auto-medium" || confidence === "inferred";

  let tier = "B";
  if (isNegativeArchetype || score < 36) {
    tier = "Avoid";
  } else if (score >= 82 && canReachS) {
    tier = "S";
  } else if (score >= 68 && canReachA) {
    tier = "A";
  } else if (score >= 52) {
    tier = "B";
  } else {
    tier = "C";
  }

  const sources = Array.isArray(sourceEntry?.sources)
    ? sourceEntry.sources
    : inferredBehavioral
      ? ["jd-signals"]
      : [];
  const website = sanitizeHttpsOrigin(sourceEntry?.website || roles.find(r => r.companyWebsite)?.companyWebsite);
  const sitelinks = typeof sourceEntry?.sitelinks === "number" ? sourceEntry.sitelinks : null;

  const summary = sourceEntry?.summary || (
    archetype === "recruiter"
      ? "Detected staffing/recruiting agency — actual end employer undisclosed"
      : archetype === "consultancy"
        ? "Detected consulting/client-project model — verify product ownership"
        : archetype === "industrial-hw"
          ? "Hardware/lab-oriented listing — verify software engineering scope"
          : confidence === "inferred"
            ? "Live-inferred from job description & salary signals — auto-enrichment pending"
            : "Uncurated Vienna organization — click Edit Intel to classify after a quick check"
  );

  return {
    score,
    tier,
    archetype,
    archetypeLabel: archMeta.label,
    confidence,
    sources,
    website,
    sitelinks,
    relationship,
    taxExempt,
    summary,
    dimensions: {
      engineeringBar,
      brandSignal,
      mobilityIntoSweAi,
      compTier,
    },
  };
}

/**
 * Axis 2: Evaluate Personal Career Move (0–100) combining Company Value,
 * Trajectory/Transition Leverage, CV Synergy, Compensation, Commute, Hygiene,
 * and hard red-flag caps.
 */
export function evaluateCareerMove({
  company,
  salary = null,
  reviews = null,
  profile = null,
  commute = null,
  companyIntel = null,
  userIntelOverlay = null,
  now = new Date(),
}) {
  const weights = normalizeEvalWeights(profile?.evalWeights);
  const companyVal = evaluateCompanyValue({ company, reviews, companyIntel, userIntelOverlay });
  const roles = company?.openRoles || [];
  const tracks = resolveCompanyTracks(roles);
  const primaryTrack = company?.primaryTrack || tracks.primary;
  const signals = aggregateRoleSignals(roles);
  const titleText = roles.map(r => r.title || "").join(" ");
  const stack = (company?.techStack || []).map(t => String(t).toLowerCase());

  // 1. Company Strategic Value (0–100)
  const companyPct = companyVal.score;
  const companyDetail = `${companyVal.archetypeLabel} · Tier ${companyVal.tier} (${companyVal.confidence})`;

  // 2. Trajectory & Transition Leverage (0–100)
  let trajPct = 62; // lateral SDET baseline
  if (primaryTrack === "ai-eng") trajPct = 86;
  else if (primaryTrack === "swe-platform") trajPct = 82;
  else if (primaryTrack === "swe-python") trajPct = 80;

  // High internal SWE/AI mobility boosts SDET roles at top brands (e.g., Dynatrace/Bitpanda/Ketryx)
  if (primaryTrack === "sdet" && companyVal.dimensions.mobilityIntoSweAi >= 4.5) {
    trajPct += 16;
  } else if (primaryTrack === "sdet" && companyVal.dimensions.mobilityIntoSweAi >= 4.0) {
    trajPct += 10;
  }

  // Deep JD signals reward real engineering ownership & real AI depth (even at smaller startups)
  if (signals.aiDepth.length >= 2) trajPct += 12;
  else if (signals.aiDepth.length === 1) trajPct += 6;
  if (signals.ownership.length >= 2) trajPct += 8;
  else if (signals.ownership.length === 1) trajPct += 4;
  if (SENIOR_PLUS_RE.test(titleText)) trajPct += 4;
  if (MANUAL_REGRESSION_RE.test(titleText) && primaryTrack === "sdet") trajPct -= 24;
  if (signals.redFlags.includes("manual-only")) trajPct -= 30;
  trajPct = clamp(Math.round(trajPct), 10, 100);

  const trajDetail = primaryTrack === "ai-eng"
    ? `AI/LLM transition track${signals.aiDepth.length ? ` · deep AI signals (${signals.aiDepth.join(", ")})` : ""}`
    : primaryTrack === "swe-platform"
      ? "Platform / DevEx / SRE transition track"
      : primaryTrack === "swe-python"
        ? "Python / Tooling / Backend SWE transition track"
        : companyVal.dimensions.mobilityIntoSweAi >= 4
          ? "SDET entry with strong internal SWE/AI mobility"
          : "Lateral SDET scope";

  // 3. CV Skill & Domain Synergy (0–100)
  const searchable = `${titleText.toLowerCase()} ${stack.join(" ")} ${signals.codingDepth.join(" ")} ${signals.aiDepth.join(" ")}`;
  let matchedWeight = 0;
  const matchedTerms = [];
  for (const cluster of CV_CLUSTERS) {
    const clusterHits = cluster.terms.filter(term => searchable.includes(term));
    if (clusterHits.length > 0) {
      matchedWeight += cluster.weight * Math.min(2, 1 + (clusterHits.length - 1) * 0.45);
      matchedTerms.push(...clusterHits);
    }
  }
  // Domain synergy bonus for safety-critical / rail / grid / payments / compliance
  const domainSynergy = companyVal.archetype === "critical-infra" ||
    /\b(?:payment|fintech|rail|grid|energy|traceability|compliance|en\s*50128|iso\s*26262|v&v)\b/i.test(`${company?.name || ""} ${companyVal.summary} ${titleText}`);
  if (domainSynergy) matchedWeight += 2.5;

  // Also honor any user-configured targetSkills in profile
  const customSkills = Array.isArray(profile?.targetSkills) ? profile.targetSkills.map(s => String(s).toLowerCase()) : [];
  const customMatches = stack.filter(s => customSkills.includes(s));

  let cvPct = Math.round(clamp(32 + matchedWeight * 6.5, 25, 100));
  const cvDetail = matchedTerms.length > 0
    ? `Matches ${[...new Set(matchedTerms)].slice(0, 4).join(", ")}${domainSynergy ? " + domain synergy" : ""}`
    : domainSynergy
      ? "Strong regulated / domain overlap with your CV"
      : "Limited stack metadata listed";

  // 4. Compensation & Financial Upside (0–100)
  const floor = Number(profile?.salaryFloor) || 60;
  const target = Number(profile?.salaryTarget) || 75;
  const stretch = Number(profile?.salaryStretch) || 90;
  const salTarget = salary?.bestRange?.target ?? salary?.best ?? null;
  let compPct = 55;
  let compDetail = "No salary range available";
  if (companyVal.taxExempt) {
    compPct = 98;
    compDetail = "UN tax-exempt P-grade package (high net equivalent)";
  } else if (salTarget != null) {
    if (salTarget >= stretch) {
      compPct = 100;
      compDetail = `€${salTarget}k target meets stretch goal (€${stretch}k+)`;
    } else if (salTarget >= target) {
      compPct = Math.round(82 + ((salTarget - target) / Math.max(1, stretch - target)) * 16);
      compDetail = `€${salTarget}k target meets your €${target}k goal`;
    } else if (salTarget >= floor) {
      compPct = Math.round(58 + ((salTarget - floor) / Math.max(1, target - floor)) * 22);
      compDetail = `€${salTarget}k target is above €${floor}k floor`;
    } else if ((salary?.bestRange?.max ?? salTarget) >= floor) {
      compPct = 42;
      compDetail = `Upper band reaches €${floor}k floor`;
    } else {
      compPct = 22;
      compDetail = `€${salTarget}k target sits below €${floor}k floor`;
    }
  }

  // 5. Commute & Work Mode (0–100)
  const maxKm = Number(profile?.maxCommuteKm) || 15;
  let commutePct = 60;
  let commuteDetail = "Office coordinates not resolved";
  if (company?.remoteOnly || commute?.tier === "remote" || signals.workMode === "remote") {
    commutePct = 100;
    commuteDetail = "Remote-friendly position";
  } else if (commute?.distanceKm != null) {
    const km = commute.distanceKm;
    if (km <= 3) {
      commutePct = 96;
      commuteDetail = `${km.toFixed(1)} km from home (walk / bike)`;
    } else if (km <= 6) {
      commutePct = 82;
      commuteDetail = `${km.toFixed(1)} km from home (quick transit)`;
    } else if (km <= maxKm) {
      commutePct = Math.round(50 + (1 - (km - 6) / Math.max(1, maxKm - 6)) * 30);
      commuteDetail = `${km.toFixed(1)} km (within ${maxKm} km max)`;
    } else {
      commutePct = 25;
      commuteDetail = `${km.toFixed(1)} km (beyond ${maxKm} km max)`;
    }
  }

  // 6. Role Hygiene & Freshness (0–100)
  const ages = roles.map(r => ageInDays(listingDate(r).timestamp, now)).filter(d => d != null);
  const freshestDays = ages.length > 0 ? Math.min(...ages) : null;
  const allAlive = roles.length > 0 && roles.every(r => r.verificationStatus === "alive");
  const hasAdvertisedSalary = salary?.bestRange?.evidence === "advertised-range" || salary?.bestRange?.evidence === "advertised-minimum";
  let hygienePct = allAlive ? 50 : 30;
  if (freshestDays != null && freshestDays <= 7) hygienePct += 35;
  else if (freshestDays != null && freshestDays <= 14) hygienePct += 22;
  else if (freshestDays != null && freshestDays <= 30) hygienePct += 10;
  if (hasAdvertisedSalary) hygienePct += 15;
  hygienePct = clamp(hygienePct, 15, 100);
  const hygieneDetail = [
    allAlive ? "verified live" : "unverified",
    freshestDays != null ? (freshestDays <= 1 ? "new today" : `${freshestDays}d old`) : null,
    hasAdvertisedSalary ? "salary stated" : null,
  ].filter(Boolean).join(" · ");

  // Weighted total before hard caps
  const pillars = [
    { key: "companyValue", label: WEIGHT_LABELS.companyValue, pct: companyPct, max: weights.companyValue, detail: companyDetail },
    { key: "trajectory", label: WEIGHT_LABELS.trajectory, pct: trajPct, max: weights.trajectory, detail: trajDetail },
    { key: "cvSynergy", label: WEIGHT_LABELS.cvSynergy, pct: cvPct, max: weights.cvSynergy, detail: cvDetail },
    { key: "compensation", label: WEIGHT_LABELS.compensation, pct: compPct, max: weights.compensation, detail: compDetail },
    { key: "commute", label: WEIGHT_LABELS.commute, pct: commutePct, max: weights.commute, detail: commuteDetail },
    { key: "hygiene", label: WEIGHT_LABELS.hygiene, pct: hygienePct, max: weights.hygiene, detail: hygieneDetail },
  ].map(p => ({
    ...p,
    earned: Math.round((p.pct / 100) * p.max),
  }));

  const rawTotal = clamp(pillars.reduce((acc, p) => acc + p.earned, 0), 0, 100);

  // Hard Red-Flag Penalty Caps (prevents recruiters/body-shops/hardware traps from scoring high)
  const capsApplied = [];
  let score = rawTotal;

  if (companyVal.archetype === "recruiter") {
    score = Math.min(score, 35);
    capsApplied.push("Recruiting agency — capped at 35 (opaque end employer)");
  }
  if (companyVal.archetype === "qa-agency") {
    score = Math.min(score, 48);
    capsApplied.push("QA consultancy / body-leasing — capped at 48 (lateral trap)");
  }
  if (companyVal.archetype === "industrial-hw" || signals.redFlags.includes("hardware-lab") || signals.redFlags.includes("erp-legacy")) {
    score = Math.min(score, 30);
    capsApplied.push("Hardware / EMC / ERP trap — capped at 30");
  }
  if (signals.redFlags.includes("freelance")) {
    score = Math.min(score, 30);
    capsApplied.push("Freelance / contractor-only — capped at 30");
  }
  if (signals.redFlags.includes("client-agency") && companyVal.archetype !== "recruiter" && companyVal.archetype !== "qa-agency") {
    score = Math.min(score, 52);
    capsApplied.push("Client-site / Überlassung wording in JD — capped at 52");
  }

  // Language check only penalizes if user explicitly set German < conversational
  const userGerman = profile?.germanLevel || "fluent";
  if (company?.langReq === "de-fluent" && (userGerman === "none" || userGerman === "basic")) {
    score = Math.min(score, 55);
    capsApplied.push("Fluent German required vs. current profile setting");
  }

  const grade = score >= 82 ? "A" : score >= 68 ? "B" : score >= 52 ? "C" : "D";

  // Concise, honest 1-line Move Verdict
  let verdict = "Solid Vienna opportunity";
  if (companyVal.relationship === "current") {
    verdict = "Current employer";
  } else if (companyVal.relationship === "alumni") {
    verdict = "Alumni employer";
  } else if (companyVal.archetype === "recruiter") {
    verdict = "Recruiter · opaque end client";
  } else if (companyVal.archetype === "qa-agency") {
    verdict = "QA agency · lateral consulting trap";
  } else if (signals.redFlags.includes("freelance")) {
    verdict = "Freelance contract · not permanent";
  } else if (companyVal.archetype === "industrial-hw" || signals.redFlags.includes("hardware-lab")) {
    verdict = "Hardware / lab trap · low SWE leverage";
  } else if (companyVal.tier === "S" && primaryTrack !== "sdet") {
    verdict = `Top-tier ${primaryTrack === "ai-eng" ? "AI" : primaryTrack === "swe-platform" ? "Platform" : "SWE"} move · elite brand`;
  } else if (companyVal.tier === "S") {
    verdict = companyVal.taxExempt
      ? "Elite UN brand · tax-exempt comp"
      : "Top brand · strong internal SWE/AI path";
  } else if (companyVal.tier === "A" && primaryTrack !== "sdet") {
    verdict = companyVal.archetype === "critical-infra"
      ? "High-value infra pivot · EN 50128 synergy"
      : `High-leverage ${primaryTrack === "ai-eng" ? "AI" : primaryTrack === "swe-platform" ? "Platform" : "Python"} move`;
  } else if (companyVal.tier === "A") {
    verdict = "Strong org · solid engineering step";
  } else if (companyVal.archetype === "bank-insurance" && primaryTrack !== "sdet") {
    verdict = `Target ${primaryTrack === "ai-eng" ? "AI" : "SWE"} title · traditional enterprise`;
  } else if (companyVal.archetype === "consultancy") {
    verdict = "Consultancy · verify product ownership";
  } else if (companyVal.confidence === "uncurated" && (primaryTrack === "ai-eng" || signals.aiDepth.length > 0)) {
    verdict = "Uncurated org · promising AI/SWE scope";
  } else if (companyVal.confidence === "uncurated") {
    verdict = "Uncurated org · verify engineering bar";
  } else if (score < 55) {
    verdict = "Low leverage · likely lateral";
  }

  // Sort key that keeps fresh, non-Avoid opportunities ahead of alumni/current/Avoid
  const sortPriority = (companyVal.relationship === "current" || companyVal.relationship === "alumni")
    ? score - 40
    : companyVal.tier === "Avoid"
      ? score - 30
      : score;

  const transitionBridge = buildTransitionBridge(company, primaryTrack);

  return {
    score,
    rawTotal,
    sortPriority,
    grade,
    verdict,
    companyValue: companyVal,
    capsApplied,
    signals,
    matchedSkills: [...new Set([...matchedTerms, ...customMatches])],
    transitionBridge,
    breakdown: pillars,
  };
}
