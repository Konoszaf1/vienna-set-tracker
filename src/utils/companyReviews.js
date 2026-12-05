import { normalizeCompanyName } from "./normalizeCompany";

function validScore(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1 || n > 5) return null;
  return Math.round(n * 10) / 10;
}

function validSalary(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 20 || n > 250) return null;
  return Math.round(n);
}

function findByNormalizedKey(map, normalizedKey) {
  if (!map || typeof map !== "object" || !normalizedKey) return null;
  if (map[normalizedKey]) return map[normalizedKey];
  for (const [rawKey, entry] of Object.entries(map)) {
    if (rawKey.startsWith("_")) continue;
    if (normalizeCompanyName(rawKey) === normalizedKey) return entry;
  }
  return null;
}

export function buildCompanyResearchLinks(companyName) {
  const encoded = encodeURIComponent(String(companyName || "").trim());
  return {
    kununuSearch: `https://www.kununu.com/at/search?q=${encoded}`,
    glassdoorSearch: `https://www.glassdoor.at/Bewertungen/company-reviews.htm?sc.keyword=${encoded}`,
    levelsSearch: `https://www.levels.fyi/companies/?search=${encoded}`,
  };
}

/**
 * Resolve multi-source employer reviews & salary anchor across:
 * 1) inline role metadata, 2) scraped company-ratings.json,
 * 3) manual overlay company-ratings-manual.json, 4) user's local research notes.
 */
export function resolveCompanyReviews({
  companyName,
  roles = [],
  ratingsCache = null,
  manualRatings = null,
  userOverlay = null,
}) {
  const key = normalizeCompanyName(companyName || "");
  const cached = findByNormalizedKey(ratingsCache, key);
  const manual = findByNormalizedKey(manualRatings, key);

  const inlineKununu = roles.map(r => validScore(r.kununuScore)).find(v => v != null) ?? null;
  const inlineGlassdoor = roles.map(r => validScore(r.glassdoorScore)).find(v => v != null) ?? null;
  const inlineSalary = roles.map(r => validSalary(r.reportedSalary)).find(v => v != null) ?? null;

  const cacheKununu = validScore(cached?.kununu?.score ?? cached?.kununu);
  const cacheKununuReviews = Number(cached?.kununu?.reviews) || 0;
  const cacheGlassdoor = validScore(cached?.glassdoor?.score ?? cached?.glassdoor);
  const cacheSalary = validSalary(cached?.reportedSalary);

  const manualKununu = validScore(manual?.kununu?.score ?? manual?.kununu);
  const manualGlassdoor = validScore(manual?.glassdoor?.score ?? manual?.glassdoor);
  const manualSalary = validSalary(manual?.reportedSalary);

  const userKununu = validScore(userOverlay?.kununu);
  const userGlassdoor = validScore(userOverlay?.glassdoor);
  const userSalary = validSalary(userOverlay?.reportedSalary);

  const kununu = userKununu ?? manualKununu ?? inlineKununu ?? cacheKununu ?? null;
  const glassdoor = userGlassdoor ?? manualGlassdoor ?? inlineGlassdoor ?? cacheGlassdoor ?? null;
  const reportedSalary = userSalary ?? manualSalary ?? inlineSalary ?? cacheSalary ?? null;

  const sources = [];
  if (kununu != null) {
    sources.push({
      id: "kununu",
      label: "Kununu",
      score: kununu,
      reviews: cacheKununuReviews || null,
      origin: userKununu != null ? "personal" : manualKununu != null ? "manual" : "feed",
    });
  }
  if (glassdoor != null) {
    sources.push({
      id: "glassdoor",
      label: "Glassdoor",
      score: glassdoor,
      reviews: null,
      origin: userGlassdoor != null ? "personal" : manualGlassdoor != null ? "manual" : "feed",
    });
  }

  // Weighted composite: Kununu has slight Vienna-market weight (0.55 vs 0.45) when both exist.
  let composite = null;
  if (kununu != null && glassdoor != null) {
    composite = Math.round((kununu * 0.55 + glassdoor * 0.45) * 10) / 10;
  } else if (kununu != null) {
    composite = kununu;
  } else if (glassdoor != null) {
    composite = glassdoor;
  }

  let tier = "unrated";
  let tierLabel = "Unrated";
  if (composite != null) {
    if (composite >= 4.0) {
      tier = "strong";
      tierLabel = "Strong reputation";
    } else if (composite >= 3.5) {
      tier = "solid";
      tierLabel = "Solid reputation";
    } else {
      tier = "mixed";
      tierLabel = "Mixed reviews";
    }
  }

  const confidence = sources.length >= 2
    ? "Multi-source"
    : sources.length === 1
      ? (sources[0].origin === "personal" ? "Personal log" : "Single-source")
      : "No public score yet";

  return {
    kununu,
    kununuReviews: cacheKununuReviews || null,
    glassdoor,
    reportedSalary,
    composite,
    sources,
    sourceCount: sources.length,
    tier,
    tierLabel,
    confidence,
    notes: String(userOverlay?.notes || "").trim(),
    hasUserOverride: Boolean(userKununu != null || userGlassdoor != null || userSalary != null || userOverlay?.notes),
    links: buildCompanyResearchLinks(companyName),
  };
}
