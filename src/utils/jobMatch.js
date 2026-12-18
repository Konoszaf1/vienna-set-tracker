import { haversine } from "./mapHelpers";
import { isGenericViennaCoord } from "./companyLocation";
import { ageInDays, listingDate } from "./listingRecency";
import { buildTransitionBridge, resolveCompanyTracks } from "./roleTrack";

const DEFAULT_CV_SKILLS = [
  "python", "java", "playwright", "kubernetes", "docker", "helm",
  "django", "postgresql", "ci/cd", "rag", "llm", "mcp", "grafana", "k6", "rest apis",
];

/**
 * Estimate Vienna commute distance (km) and rough travel time from user's home.
 */
export function computeCommuteInfo(company, home) {
  if (company?.remoteOnly) {
    return {
      distanceKm: null,
      estMinutes: 0,
      modeLabel: "Remote",
      shortLabel: "Remote",
      tier: "remote",
    };
  }
  if (!home || company?.lat == null || company?.lng == null || isGenericViennaCoord(company.lat, company.lng)) {
    return null;
  }
  const distanceKm = haversine(home[0], home[1], company.lat, company.lng);
  const roundedKm = Math.round(distanceKm * 10) / 10;

  if (distanceKm < 2) {
    return {
      distanceKm: roundedKm,
      estMinutes: Math.max(5, Math.round(distanceKm * 12)),
      modeLabel: "Walk / short bike",
      shortLabel: `${roundedKm.toFixed(1)} km · ~${Math.max(5, Math.round(distanceKm * 5))}m bike`,
      tier: "near",
    };
  }
  if (distanceKm < 5) {
    return {
      distanceKm: roundedKm,
      estMinutes: Math.round(distanceKm * 4 + 4),
      modeLabel: "Bike / quick U-Bahn",
      shortLabel: `${roundedKm.toFixed(1)} km · ~${Math.round(distanceKm * 4 + 4)}m`,
      tier: "mid",
    };
  }
  if (distanceKm < 10) {
    return {
      distanceKm: roundedKm,
      estMinutes: Math.round(distanceKm * 3.5 + 8),
      modeLabel: "Transit (U-Bahn / S-Bahn)",
      shortLabel: `${roundedKm.toFixed(1)} km · ~${Math.round(distanceKm * 3.5 + 8)}m`,
      tier: "far",
    };
  }
  return {
    distanceKm: roundedKm,
    estMinutes: Math.round(distanceKm * 3.2 + 12),
    modeLabel: "Longer commute",
    shortLabel: `${roundedKm.toFixed(1)} km · ~${Math.round(distanceKm * 3.2 + 12)}m`,
    tier: "outer",
  };
}

/**
 * Transparent 5-pillar job-finding match score (0–100) tailored to user profile.
 */
export function scoreCompanyMatch({ company, salary, reviews, profile, commute, now = new Date() }) {
  const floor = Number(profile?.salaryFloor) || 55;
  const target = Number(profile?.salaryTarget) || Math.max(floor + 15, 70);
  const maxCommuteKm = Number(profile?.maxCommuteKm) || 15;
  const germanLevel = profile?.germanLevel || "none";
  const targetSkills = Array.isArray(profile?.targetSkills) && profile.targetSkills.length > 0
    ? profile.targetSkills.map(s => String(s).trim().toLowerCase()).filter(Boolean)
    : DEFAULT_CV_SKILLS;

  // 1. Salary fit (30 pts)
  const salTarget = salary?.bestRange?.target ?? salary?.best ?? null;
  let salaryPts = 15;
  let salaryDetail = "No salary estimate available";
  if (salTarget != null) {
    if (salTarget >= target) {
      salaryPts = 30;
      salaryDetail = `€${salTarget}k target meets your €${target}k goal`;
    } else if (salTarget >= floor) {
      const ratio = (salTarget - floor) / Math.max(1, target - floor);
      salaryPts = Math.round(18 + ratio * 11);
      salaryDetail = `€${salTarget}k target is above €${floor}k floor`;
    } else if ((salary?.bestRange?.max ?? salTarget) >= floor) {
      salaryPts = 12;
      salaryDetail = `Upper range reaches €${floor}k floor`;
    } else {
      salaryPts = 5;
      salaryDetail = `€${salTarget}k target sits below €${floor}k floor`;
    }
  }

  // 2. Language fit (25 pts)
  const lang = company?.langReq || "unknown";
  let langPts = 15;
  let langDetail = "Language not specified in listing";
  if (germanLevel === "fluent") {
    langPts = 25;
    langDetail = "Matches your fluent German profile";
  } else if (lang === "en") {
    langPts = 25;
    langDetail = "English-only role";
  } else if (lang === "de-basic") {
    langPts = germanLevel === "none" ? 19 : 23;
    langDetail = "No fluent German required";
  } else if (lang === "de-fluent") {
    langPts = germanLevel === "conversational" ? 12 : 4;
    langDetail = "Fluent German required";
  }

  // 3. Commute & work mode (20 pts)
  let commutePts = 12;
  let commuteDetail = "Office coordinates not resolved";
  if (company?.remoteOnly || commute?.tier === "remote") {
    commutePts = 20;
    commuteDetail = "Remote-only position";
  } else if (commute?.distanceKm != null) {
    const km = commute.distanceKm;
    if (km <= 3) {
      commutePts = 20;
      commuteDetail = `${km.toFixed(1)} km from home (walk/bike)`;
    } else if (km <= 6) {
      commutePts = 17;
      commuteDetail = `${km.toFixed(1)} km from home (quick transit)`;
    } else if (km <= maxCommuteKm) {
      const ratio = 1 - (km - 6) / Math.max(1, maxCommuteKm - 6);
      commutePts = Math.round(10 + ratio * 6);
      commuteDetail = `${km.toFixed(1)} km (within ${maxCommuteKm} km max)`;
    } else {
      commutePts = 5;
      commuteDetail = `${km.toFixed(1)} km (beyond ${maxCommuteKm} km max)`;
    }
  }

  // 4. Tech & SDET depth (15 pts)
  const stack = (company?.techStack || []).map(t => String(t).toLowerCase());
  const matchedSkills = stack.filter(t => targetSkills.some(s => t === s || t.includes(s)));
  const titleText = (company?.openRoles || []).map(r => r.title || "").join(" ");
  const hasSdetSignal = /\b(sdet|automation|automatisier|engineer in test|playwright|cypress)\b/i.test(titleText);
  let techPts = 7;
  let techDetail = "General QA listing";
  if (matchedSkills.length >= 3) {
    techPts = 15;
    techDetail = `${matchedSkills.length} target stack matches`;
  } else if (matchedSkills.length === 2) {
    techPts = 13;
    techDetail = `2 target stack matches`;
  } else if (matchedSkills.length === 1) {
    techPts = hasSdetSignal ? 12 : 10;
    techDetail = `1 target stack match${hasSdetSignal ? " + automation title" : ""}`;
  } else if (hasSdetSignal) {
    techPts = 10;
    techDetail = "Strong SDET / automation role signal";
  }

  // 5. Freshness, Verification & Reputation (10 pts)
  const roles = company?.openRoles || [];
  const ages = roles.map(r => ageInDays(listingDate(r).timestamp, now)).filter(d => d != null);
  const freshestDays = ages.length > 0 ? Math.min(...ages) : null;
  const allAlive = roles.length > 0 && roles.every(r => r.verificationStatus === "alive");
  let qualityPts = allAlive ? 4 : 2;
  if (freshestDays != null && freshestDays <= 7) qualityPts += 4;
  else if (freshestDays != null && freshestDays <= 14) qualityPts += 2;
  else if (freshestDays != null && freshestDays <= 30) qualityPts += 1;

  const rating = reviews?.composite ?? company?.kununuRating ?? null;
  if (rating != null && rating >= 4.0) qualityPts += 2;
  else if (rating != null && rating >= 3.5) qualityPts += 1;
  qualityPts = Math.min(10, qualityPts);

  const qualityBits = [];
  if (allAlive) qualityBits.push("verified live");
  if (freshestDays != null) qualityBits.push(freshestDays <= 1 ? "posted today" : `${Math.round(freshestDays)}d old`);
  if (rating != null) qualityBits.push(`${rating.toFixed(1)}★ rated`);
  const qualityDetail = qualityBits.length > 0 ? qualityBits.join(" · ") : "Listing metadata limited";

  const score = Math.max(0, Math.min(100, salaryPts + langPts + commutePts + techPts + qualityPts));
  const grade = score >= 82 ? "A" : score >= 68 ? "B" : score >= 52 ? "C" : "D";
  const primaryTrack = company?.primaryTrack || resolveCompanyTracks(company?.openRoles).primary;
  const transitionBridge = buildTransitionBridge(company, primaryTrack);

  return {
    score,
    grade,
    matchedSkills,
    transitionBridge,
    breakdown: [
      { key: "salary", label: "Salary fit", earned: salaryPts, max: 30, detail: salaryDetail },
      { key: "language", label: "Language fit", earned: langPts, max: 25, detail: langDetail },
      { key: "commute", label: "Commute", earned: commutePts, max: 20, detail: commuteDetail },
      { key: "tech", label: "Stack & domain", earned: techPts, max: 15, detail: techDetail },
      { key: "quality", label: "Freshness & reviews", earned: qualityPts, max: 10, detail: qualityDetail },
    ],
  };
}
