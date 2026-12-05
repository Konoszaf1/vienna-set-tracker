#!/usr/bin/env node
/**
 * Automated, zero-API-key Company Intelligence Enrichment Pipeline.
 *
 * Reads unique companies from public/jobs.json, enriches unseen or stale (>30d)
 * employers using:
 *   1. Wikidata / Wikipedia public API (brand sitelinks, industry, scale, website)
 *   2. SSRF-safe employer homepage metadata classifier (EN + DE)
 *   3. Multi-posting behavioral & market signals (roleSignals, tracks, salary vs IT-KV, Kununu)
 *
 * Writes machine-generated cache to public/company-intel-auto.json atomically.
 * Run after fetchCompanyRatings.mjs in daily CI.
 */

import { Buffer } from "buffer";
import { existsSync, readFileSync } from "fs";
import dns from "dns";
import net from "net";
import { pathToFileURL } from "url";
import { parse } from "node-html-parser";
import { writeJsonAtomic } from "./atomicJson.mjs";
import { normalizeCompanyName } from "../src/utils/normalizeCompany.js";

const USER_AGENT =
  "vienna-engineering-radar/1.0 (+https://github.com/Konoszaf1/vienna-set-tracker)";

const JOBS_PATH = "public/jobs.json";
const RATINGS_PATH = "public/company-ratings.json";
const AUTO_INTEL_PATH = "public/company-intel-auto.json";
const CACHE_TTL_DAYS = 30;
const FETCH_TIMEOUT_MS = 8000;
const MAX_HTML_BYTES = 128 * 1024;
const MAX_REDIRECTS = 3;

// Wikidata P31 instance-of IDs that indicate a non-organization collision
const REJECTED_P31 = new Set([
  "Q5",       // human
  "Q515",     // city
  "Q486972",  // human settlement
  "Q15284",   // municipality
  "Q4167410", // Wikimedia disambiguation page
  "Q11424",   // film
  "Q482994",  // album
  "Q7725634", // literary work
  "Q7366",    // song
  "Q5398426", // television series
  "Q7889",    // video game
  "Q16521",   // taxon
  "Q8502",    // mountain
  "Q4022",    // river
]);

// Wikidata P31 instance-of IDs strongly indicating a real employer/organization
const ORG_P31 = new Set([
  "Q4830453",  // business
  "Q6881511",  // enterprise
  "Q783794",   // company
  "Q891723",   // public company
  "Q163740",   // nonprofit organization
  "Q43229",    // organization
  "Q1058914",  // software company
  "Q18388277", // technology company
  "Q129238",   // startup company
  "Q22687",    // bank
  "Q11315",    // insurance company
  "Q1589009",  // consulting company
  "Q245065",   // intergovernmental organization
  "Q15925165", // UN specialized agency
  "Q484652",   // international organization
  "Q31855",    // research institute
  "Q3918",     // university
  "Q249556",   // railway company
  "Q270791",   // state-owned enterprise
  "Q327333",   // government agency
  "Q2401749",  // telecommunications company
  "Q134161",   // joint-stock company
  "Q460178",   // GmbH
  "Q1616075",  // television station / media company
  "Q1345691",  // financial institution
  "Q207991",   // electric utility
  "Q79913",    // NGO
]);

const INTL_ORG_P31 = new Set(["Q245065", "Q15925165", "Q484652", "Q31855", "Q3918"]);
const BANK_P31 = new Set(["Q22687", "Q11315", "Q1345691"]);
const INFRA_P31 = new Set(["Q249556", "Q270791", "Q327333", "Q207991"]);
const PRODUCT_TECH_P31 = new Set(["Q1058914", "Q18388277", "Q129238"]);

const AGGREGATOR_HOST_RE = /(?:^|\.)(?:karriere\.at|kununu\.com|devjobs\.at|linkedin\.com|indeed\.com|stepstone\.at|xing\.com|glassdoor\.|wikipedia\.org|wikidata\.org)$/i;

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

export function isFresh(entry, nowMs = Date.now()) {
  if (!entry?.fetchedAt) return false;
  const ts = new Date(entry.fetchedAt).getTime();
  if (Number.isNaN(ts)) return false;
  return nowMs - ts < CACHE_TTL_DAYS * 24 * 60 * 60 * 1000;
}

/**
 * Checks whether an IPv4 or IPv6 literal is loopback, private, link-local,
 * carrier-grade NAT, unspecified, multicast, or ULA.
 */
export function isPrivateOrReservedIp(ip) {
  if (!ip || typeof ip !== "string") return true;
  const clean = ip.trim().toLowerCase().replace(/^\[|\]$/g, "");
  const version = net.isIP(clean);
  if (version === 4) {
    const parts = clean.split(".").map(Number);
    if (parts.length !== 4 || parts.some(p => Number.isNaN(p) || p < 0 || p > 255)) return true;
    const [a, b] = parts;
    if (a === 0) return true;                          // 0.0.0.0/8
    if (a === 10) return true;                         // 10.0.0.0/8 RFC1918
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 127) return true;                        // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true;           // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;  // 172.16.0.0/12 RFC1918
    if (a === 192 && b === 168) return true;           // 192.168.0.0/16 RFC1918
    if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a >= 224) return true;                         // multicast & reserved
    return false;
  }
  if (version === 6) {
    if (clean === "::" || clean === "::1") return true;
    if (clean.startsWith("::ffff:")) {
      return isPrivateOrReservedIp(clean.slice(7));
    }
    if (/^(?:fc|fd)[0-9a-f]{2}:/.test(clean)) return true; // fc00::/7 ULA
    if (/^fe[89ab][0-9a-f]:/.test(clean)) return true;     // fe80::/10 link-local
    if (clean.startsWith("ff")) return true;               // multicast
    return false;
  }
  return true;
}

/**
 * SSRF-safe public HTTPS URL validation with DNS pre-resolution.
 */
export async function validatePublicHttpsUrl(rawUrl, lookupFn = dns.promises.lookup) {
  if (!rawUrl || typeof rawUrl !== "string") return { ok: false, reason: "empty-url" };
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, reason: "invalid-url" };
  }
  if (parsed.protocol !== "https:") return { ok: false, reason: "non-https" };
  if (parsed.username || parsed.password) return { ok: false, reason: "credentials-disallowed" };
  if (parsed.port && parsed.port !== "443") return { ok: false, reason: "non-standard-port" };

  const host = parsed.hostname.toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    return { ok: false, reason: "local-host" };
  }
  if (net.isIP(host) !== 0) {
    return { ok: false, reason: "raw-ip-disallowed" };
  }
  if (AGGREGATOR_HOST_RE.test(host)) {
    return { ok: false, reason: "aggregator-host" };
  }

  try {
    const records = await lookupFn(host, { all: true });
    if (!Array.isArray(records) || records.length === 0) {
      return { ok: false, reason: "dns-empty" };
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        return { ok: false, reason: "private-ip" };
      }
    }
    return { ok: true, url: parsed.toString(), origin: parsed.origin };
  } catch {
    return { ok: false, reason: "dns-failed" };
  }
}

async function readBoundedText(response, maxBytes = MAX_HTML_BYTES) {
  if (!response.body || typeof response.body.getReader !== "function") {
    const txt = await response.text();
    return txt.slice(0, maxBytes);
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      const slice = total + value.byteLength > maxBytes
        ? value.subarray(0, maxBytes - total)
        : value;
      chunks.push(slice);
      total += slice.byteLength;
      if (total >= maxBytes) break;
    }
  } finally {
    try { await reader.cancel(); } catch { /* ignore */ }
  }
  return Buffer.concat(chunks.map(c => Buffer.from(c))).toString("utf-8");
}

export async function safeFetchPublicHttps(rawUrl, { fetchFn = fetch, lookupFn = dns.promises.lookup } = {}) {
  let currentUrl = rawUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const check = await validatePublicHttpsUrl(currentUrl, lookupFn);
    if (!check.ok) return { ok: false, reason: check.reason };

    try {
      const res = await fetchFn(check.url, {
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
          "Accept-Language": "en,de;q=0.8",
        },
        redirect: "manual",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc || hop === MAX_REDIRECTS) return { ok: false, reason: "redirect-limit" };
        currentUrl = new URL(loc, check.url).toString();
        continue;
      }

      if (!res.ok) return { ok: false, reason: `http-${res.status}` };
      const ctype = (res.headers.get("content-type") || "").toLowerCase();
      if (ctype && !ctype.includes("text/html") && !ctype.includes("application/xhtml")) {
        return { ok: false, reason: "non-html" };
      }

      const html = await readBoundedText(res, MAX_HTML_BYTES);
      return { ok: true, html, finalOrigin: check.origin };
    } catch (e) {
      return { ok: false, reason: e?.name === "TimeoutError" ? "timeout" : "network-error" };
    }
  }
  return { ok: false, reason: "redirect-limit" };
}

// ---------------------------------------------------------------------------
// Text extraction & multilingual (EN + DE) archetype classifier
// ---------------------------------------------------------------------------

export function extractHomepageSummaryAndText(html) {
  const root = parse(String(html || ""));
  for (const tag of root.querySelectorAll("script, style, noscript, svg")) {
    tag.remove();
  }
  const title = (root.querySelector("title")?.textContent || "").replace(/\s+/g, " ").trim();
  const metaDesc = (
    root.querySelector('meta[name="description"]')?.getAttribute("content")
    || root.querySelector('meta[property="og:description"]')?.getAttribute("content")
    || ""
  ).replace(/\s+/g, " ").trim();
  const headings = root.querySelectorAll("h1, h2")
    .slice(0, 8)
    .map(el => el.textContent.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join(" · ");
  const bodyText = (root.querySelector("main")?.textContent || root.textContent || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 2500);

  return {
    title: title.slice(0, 140),
    metaDescription: metaDesc.slice(0, 220),
    combinedText: `${title} ${metaDesc} ${headings} ${bodyText}`.trim(),
  };
}

const ARCHETYPE_PATTERNS = {
  recruiter: [
    { re: /\b(?:personalberatung|personalvermittlung|personal-?dienstleister|arbeitskräfteüberlassung|zeitarbeit|recruiting\s+partner|hr-?spezialist|hr\s+specialist)\b/i, w: 4 },
    { re: /\b(?:staffing\s+(?:agency|firm|solutions)|recruitment\s+(?:agency|consultancy|specialist)|headhunt(?:ing|er)|talent\s+search|executive\s+search|tech\s*search|tech\s*people)\b/i, w: 4 },
    { re: /\b(?:im\s+auftrag\s+unserer\s+kunden|für\s+unsere\s+kunden\s+suchen|jobplattform|recruiting-spezialist|recruiting\s+agency)\b/i, w: 3 },
  ],
  "qa-agency": [
    { re: /\b(?:software\s+testing\s+(?:services|specialist|company)|testdienstleistungen|qa\s+outsourcing|testing\s+as\s+a\s+service)\b/i, w: 4 },
    { re: /\b(?:quality\s+assurance\s+consulting|testmanagement\s+beratung|softwarequalität\s+dienstleister|testautomatisierung\s+beratung)\b/i, w: 4 },
  ],
  consultancy: [
    { re: /\b(?:it[- ]beratung|it\s+consulting|it[- ]dienstleister|management\s+consulting|digital\s+transformation\s+partner|systemhaus)\b/i, w: 3 },
    { re: /\b(?:sap\s+consulting|managed\s+it\s+services|kundenprojekte|consulting\s+firm|advisory\s+services|software\s+consultancy|technical\s+consultants?)\b/i, w: 2.5 },
  ],
  "intl-org-rd": [
    { re: /\b(?:united\s+nations|intergovernmental\s+organi[sz]ation|international\s+organi[sz]ation|un\s+agency|atomic\s+energy)\b/i, w: 4 },
    { re: /\b(?:research\s+institute|forschungsinstitut|applied\s+research|university\s+of\s+technology|technische\s+universität|non-profit\s+research)\b/i, w: 3.5 },
  ],
  "critical-infra": [
    { re: /(?:^|[^a-zäöüß])(?:übertragungsnetz|stromnetz|transmission\s+system\s+operator|power\s+grid|energy\s+utility|energieversorger|glasfaser|energieinfrastruktur|verkehrsinfrastruktur|critical\s+infrastructure)/i, w: 4 },
    { re: /(?:^|[^a-zäöüß])(?:bundesrechenzentrum|e-government|public\s+sector\s+it|railway|rail\s+(?:operator|systems|transport)|train\s+manufacturing|personenverkehr|eisenbahn|mobility\s+infrastructure|public\s+transport|air\s+traffic|safety-critical|sozialversicherung)/i, w: 3.5 },
    { re: /(?:^|[^a-zäöüß])(?:österreichische\s+lotterien|austrian\s+lotteries|stadtwerke|autobahn|asfinag|telecommunications\s+company|telecom\s+operator|solar\s+energy|photovoltaik|inverters?)/i, w: 3.5 },
  ],
  "bank-insurance": [
    { re: /\b(?:bank|credit\s+institution|kreditinstitut|banking\s+group|retail\s+bank|investment\s+bank|sparkasse|raiffeisen|bankengruppe|corporate\s+finance)\b/i, w: 3.5 },
    { re: /(?:^|[^a-zäöüß])(?:insurance|versicherung(?:sgruppe|skonzern)?|beamtenversicherung|rückversicherung|reinsurance|asset\s+management|vorsorgekasse)/i, w: 3.5 },
  ],
  "product-tech": [
    { re: /\b(?:saas|cloud[- ]native|observability\s+platform|developer\s+platform|api\s+platform|software\s+platform|software\s+intelligence)\b/i, w: 3 },
    { re: /\b(?:fintech|cryptocurrency|crypto\s+exchange|payment\s+(?:platform|orchestration)|cybersecurity\s+platform|enterprise\s+software|ai[- ]powered|computer\s+vision|autonomous\s+driving|real-time\s+systems)\b/i, w: 3 },
    { re: /\b(?:software\s+company|technology\s+company|headless\s+cms|marketplace\s+platform|open[- ]source\s+software|compliance\s+platform|social\s+media\s+company|healthcare\s+company|pharmaceutical\s+company|biotech|gaming\s+software|video\s+game\s+developer)\b/i, w: 2.5 },
  ],
  "industrial-hw": [
    { re: /\b(?:electronics\s+manufacturing|ems\s+provider|emc\/emv|switchgear|power\s+electronics|mechatronics|semiconductor\s+manufacturing|defense\s+company|automotive\s+and\s+defense)\b/i, w: 3.5 },
    { re: /\b(?:industrial\s+automation\s+hardware|unmanned\s+helicopter|hardware\s+manufacturer|automotive\s+supplier|3d\s+printing\s+hardware|laser\s+systems)\b/i, w: 2.5 },
  ],
};

export function classifyCompanyText(text, companyName = "") {
  const haystack = `${companyName} ${text || ""}`;
  const scores = {};
  for (const [arch, patterns] of Object.entries(ARCHETYPE_PATTERNS)) {
    let total = 0;
    for (const { re, w } of patterns) {
      if (re.test(haystack)) total += w;
    }
    if (total > 0) scores[arch] = total;
  }

  // Name-level strong overrides for obvious recruiters / QA body-shops
  if (/\b(?:recruiting|recruitment|personalberatung|staffing|headhunt|zeitarbeit|überlassung|talent\s+search|epunkt|hays|michael\s+page|coolpeople)\b/i.test(companyName)) {
    scores.recruiter = (scores.recruiter || 0) + 6;
  }
  if (/\b(?:qestit|qualysoft|dolpheen|automators|testingtime)\b/i.test(companyName)) {
    scores["qa-agency"] = (scores["qa-agency"] || 0) + 6;
  }

  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  if (ranked.length === 0) return { archetype: null, score: 0, scores };
  const [bestArch, bestScore] = ranked[0];
  return { archetype: bestArch, score: bestScore, scores };
}

// ---------------------------------------------------------------------------
// Wikidata Public API lookup with strict organization disambiguation
// ---------------------------------------------------------------------------

function tokenSimilarity(a, b) {
  const normA = normalizeCompanyName(a);
  const normB = normalizeCompanyName(b);
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;
  if (normA.includes(normB) || normB.includes(normA)) return 0.85;
  const setA = new Set(normA.split(" ").filter(t => t.length >= 2));
  const setB = new Set(normB.split(" ").filter(t => t.length >= 2));
  if (setA.size === 0 || setB.size === 0) return 0;
  let overlap = 0;
  for (const t of setA) if (setB.has(t)) overlap++;
  return overlap / Math.min(setA.size, setB.size);
}

function getClaimEntityIds(entity, prop) {
  const claims = entity?.claims?.[prop] || [];
  return claims
    .map(c => c?.mainsnak?.datavalue?.value?.id)
    .filter(Boolean);
}

function getClaimString(entity, prop) {
  const claims = entity?.claims?.[prop] || [];
  for (const c of claims) {
    const val = c?.mainsnak?.datavalue?.value;
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return null;
}

function getClaimNumber(entity, prop) {
  const claims = entity?.claims?.[prop] || [];
  let best = null;
  for (const c of claims) {
    const raw = c?.mainsnak?.datavalue?.value?.amount;
    const num = Number(raw);
    if (Number.isFinite(num) && num > 0) {
      if (best == null || num > best) best = Math.round(num);
    }
  }
  return best;
}

export function scoreWikidataCandidate(companyName, entity) {
  if (!entity || typeof entity !== "object") return null;
  const p31 = getClaimEntityIds(entity, "P31");
  if (p31.some(id => REJECTED_P31.has(id))) return null;

  const enLabel = entity.labels?.en?.value || "";
  const deLabel = entity.labels?.de?.value || "";
  const aliases = [
    ...(entity.aliases?.en || []).map(a => a.value),
    ...(entity.aliases?.de || []).map(a => a.value),
  ];
  const sim = Math.max(
    tokenSimilarity(companyName, enLabel),
    tokenSimilarity(companyName, deLabel),
    ...aliases.slice(0, 6).map(a => tokenSimilarity(companyName, a)),
  );
  if (sim < 0.6) return null;

  const description = entity.descriptions?.en?.value || entity.descriptions?.de?.value || "";
  const hasOrgP31 = p31.some(id => ORG_P31.has(id));
  const descLooksOrg = /\b(?:company|corporation|enterprise|bank|insurer|insurance|organi[sz]ation|agency|institute|university|provider|operator|manufacturer|firm|group|platform|exchange|software|startup|gmbh|unternehmen|konzern|behörde|versicherer)\b/i.test(description);
  if (!hasOrgP31 && !descLooksOrg) return null;

  const sitelinks = Object.keys(entity.sitelinks || {}).length;
  const websiteRaw = getClaimString(entity, "P856");
  let website = null;
  if (websiteRaw) {
    try {
      const u = new URL(websiteRaw.replace(/^http:\/\//i, "https://"));
      if (u.protocol === "https:" && !AGGREGATOR_HOST_RE.test(u.hostname)) {
        website = u.origin;
      }
    } catch { /* ignore malformed P856 */ }
  }

  const employees = getClaimNumber(entity, "P1128");
  const publiclyTraded = (entity?.claims?.P414 || []).length > 0;

  // Infer archetype from Wikidata structured P31 + description
  let archetype = null;
  const textMatch = classifyCompanyText(description, companyName);
  if (p31.some(id => INTL_ORG_P31.has(id))) archetype = "intl-org-rd";
  else if (textMatch.archetype === "recruiter" || textMatch.archetype === "qa-agency") archetype = textMatch.archetype;
  else if (p31.some(id => BANK_P31.has(id))) archetype = "bank-insurance";
  else if (p31.some(id => INFRA_P31.has(id))) archetype = "critical-infra";
  else if (p31.some(id => PRODUCT_TECH_P31.has(id))) archetype = "product-tech";
  else if (textMatch.archetype) archetype = textMatch.archetype;

  return {
    wikidataId: entity.id,
    label: enLabel || deLabel,
    description: description.slice(0, 180),
    sitelinks,
    website,
    employees,
    publiclyTraded,
    archetype,
    matchScore: sim + (hasOrgP31 ? 0.3 : 0) + Math.min(0.4, sitelinks / 100),
  };
}

export async function lookupWikidataCompany(companyName, { fetchFn = fetch } = {}) {
  const rawName = String(companyName || "").replace(/\s+/g, " ").trim();
  const cleanName = rawName
    .replace(/\b(?:gmbh|ag|se|kg|co\.?\s*kg|ltd\.?|inc\.?|llc|e\.u\.|eu)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  if (cleanName.length < 2) return { status: "definitive-miss" };

  const queries = rawName !== cleanName ? [rawName, cleanName] : [cleanName];
  const candidateIds = [];
  let sawTransientError = false;

  for (const queryTerm of queries) {
    for (const lang of ["en", "de"]) {
      const searchUrl = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(queryTerm)}&language=${lang}&limit=5&format=json`;
      try {
        const res = await fetchFn(searchUrl, {
          headers: { "User-Agent": USER_AGENT },
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (!res.ok) {
          sawTransientError = true;
          continue;
        }
        const data = await res.json();
        for (const item of data?.search || []) {
          if (item?.id && !candidateIds.includes(item.id)) candidateIds.push(item.id);
        }
        if (candidateIds.length >= 6) break;
      } catch {
        sawTransientError = true;
      }
    }
    if (candidateIds.length >= 6) break;
  }

  if (candidateIds.length === 0) {
    return sawTransientError ? { status: "transient-error" } : { status: "definitive-miss" };
  }

  const idsParam = candidateIds.slice(0, 6).join("|");
  const getUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(idsParam)}&props=labels|aliases|descriptions|claims|sitelinks&languages=en|de&format=json`;
  try {
    const res = await fetchFn(getUrl, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return { status: "transient-error" };
    const data = await res.json();
    const entities = Object.values(data?.entities || {});
    const scored = entities
      .map(e => scoreWikidataCandidate(companyName, e))
      .filter(Boolean)
      .sort((a, b) => b.matchScore - a.matchScore);
    if (scored.length === 0) return { status: "definitive-miss" };
    return { status: "found", value: scored[0] };
  } catch {
    return { status: "transient-error" };
  }
}

// ---------------------------------------------------------------------------
// Behavioral & Multi-Source Synthesizer
// ---------------------------------------------------------------------------

export function synthesizeCompanyIntel({
  companyName,
  jobs = [],
  ratingEntry = null,
  wikidata = null,
  websiteMeta = null,
  now = new Date().toISOString(),
}) {
  const sources = [];
  const tracks = new Set();
  const ownership = new Set();
  const aiDepth = new Set();
  const codingDepth = new Set();
  const redFlags = new Set();
  const industries = [];
  let maxAdvertisedAnnual = 0;

  for (const job of jobs) {
    if (job.track) tracks.add(job.track);
    if (job.companyIndustry) industries.push(job.companyIndustry);
    const sig = job.roleSignals;
    if (sig) {
      for (const x of sig.ownership || []) ownership.add(x);
      for (const x of sig.aiDepth || []) aiDepth.add(x);
      for (const x of sig.codingDepth || []) codingDepth.add(x);
      for (const x of sig.redFlags || []) redFlags.add(x);
    }
    const adv = Math.max(Number(job.advertisedSalaryMax) || 0, Number(job.advertisedSalaryMin) || 0);
    if (adv > maxAdvertisedAnnual) maxAdvertisedAnnual = adv;
  }

  const industryText = industries.join(" ");
  const siteClass = websiteMeta?.combinedText
    ? classifyCompanyText(`${industryText} ${websiteMeta.combinedText}`, companyName)
    : classifyCompanyText(industryText, companyName);

  if (wikidata) sources.push("wikidata");
  if (websiteMeta?.combinedText) sources.push("website");
  if (jobs.length > 0 && (ownership.size + aiDepth.size + codingDepth.size + redFlags.size > 0 || tracks.size > 1 || maxAdvertisedAnnual > 0)) {
    sources.push("jd-signals");
  }
  const kununuScore = ratingEntry?.kununu?.score ?? null;
  const kununuReviews = ratingEntry?.kununu?.reviews ?? 0;
  if (kununuScore != null) sources.push("kununu");

  // Resolve archetype with strict precedence:
  // 1. Explicit recruiter / qa-agency from site, name, or Wikidata
  // 2. Wikidata structured archetype (very reliable for banks, UN orgs, infra, global tech)
  // 3. Homepage classifier (if strong evidence >= 3)
  // 4. Behavioral JD signals (hidden client-agency, hardware-lab, or deep SWE/AI product signals)
  let archetype = "unknown";
  if (siteClass.archetype === "recruiter" && siteClass.score >= 4) {
    archetype = "recruiter";
  } else if (siteClass.archetype === "qa-agency" && siteClass.score >= 4) {
    archetype = "qa-agency";
  } else if (wikidata?.archetype) {
    archetype = wikidata.archetype;
  } else if (siteClass.archetype && siteClass.score >= 3) {
    archetype = siteClass.archetype;
  } else if (redFlags.has("client-agency")) {
    archetype = "consultancy";
  } else if (redFlags.has("hardware-lab")) {
    archetype = "industrial-hw";
  } else if (siteClass.archetype && siteClass.score >= 2) {
    archetype = siteClass.archetype;
  } else if (aiDepth.size >= 2 || (ownership.size >= 1 && codingDepth.size >= 2)) {
    archetype = "product-tech";
  }

  // Baseline dimensions by archetype
  const baselines = {
    "product-tech":   { eng: 3.8, brand: 3.3, mob: 4.0, comp: 3.6 },
    "intl-org-rd":    { eng: 3.8, brand: 4.2, mob: 3.5, comp: 4.0 },
    "critical-infra": { eng: 3.7, brand: 3.8, mob: 3.6, comp: 3.6 },
    "bank-insurance": { eng: 3.1, brand: 3.3, mob: 3.0, comp: 3.5 },
    consultancy:      { eng: 3.0, brand: 2.7, mob: 2.6, comp: 3.1 },
    "qa-agency":      { eng: 2.4, brand: 2.0, mob: 1.5, comp: 2.5 },
    recruiter:        { eng: 1.0, brand: 1.0, mob: 1.0, comp: 2.0 },
    "industrial-hw":  { eng: 2.6, brand: 2.8, mob: 2.1, comp: 3.1 },
    unknown:          { eng: 3.3, brand: 3.0, mob: 3.2, comp: 3.2 },
  };
  const base = baselines[archetype] || baselines.unknown;

  let engineeringBar = base.eng;
  let brandSignal = base.brand;
  let mobilityIntoSweAi = base.mob;
  let compTier = base.comp;

  const isNegative = archetype === "recruiter" || archetype === "qa-agency" || archetype === "industrial-hw";

  // Brand signal from objective Wikidata sitelinks & Kununu review footprint
  if (wikidata && !isNegative) {
    const sl = wikidata.sitelinks || 0;
    if (sl >= 40) brandSignal = Math.max(brandSignal, 5.0);
    else if (sl >= 18) brandSignal = Math.max(brandSignal, 4.5);
    else if (sl >= 8) brandSignal = Math.max(brandSignal, 4.1);
    else if (sl >= 3) brandSignal = Math.max(brandSignal, 3.6);
    if (wikidata.publiclyTraded) {
      brandSignal = Math.max(brandSignal, 4.2);
      compTier += 0.3;
    }
    if ((wikidata.employees || 0) >= 1000 && archetype === "product-tech") {
      engineeringBar += 0.4;
      mobilityIntoSweAi += 0.4;
      compTier += 0.4;
    }
  } else if (!isNegative && kununuReviews >= 200) {
    brandSignal = Math.max(brandSignal, 3.7);
  }

  // Behavioral engineering depth & cross-track mobility from JDs
  if (!isNegative) {
    const hasNonSdetTrack = [...tracks].some(t => t !== "sdet");
    if (tracks.size >= 2 && hasNonSdetTrack) {
      mobilityIntoSweAi += 0.6;
      engineeringBar += 0.3;
    } else if (hasNonSdetTrack) {
      mobilityIntoSweAi += 0.3;
    }

    if (aiDepth.size >= 2) {
      engineeringBar += 0.5;
      mobilityIntoSweAi += 0.5;
    } else if (aiDepth.size === 1) {
      engineeringBar += 0.25;
      mobilityIntoSweAi += 0.25;
    }

    if (ownership.size >= 2) engineeringBar += 0.4;
    else if (ownership.size === 1) engineeringBar += 0.2;

    if (codingDepth.size >= 2) engineeringBar += 0.3;

    // Advertised salary generosity vs. 2026 Austrian IT-KV floor
    if (maxAdvertisedAnnual >= 82000) compTier = Math.max(compTier, 4.5);
    else if (maxAdvertisedAnnual >= 72000) compTier = Math.max(compTier, 4.0);
    else if (maxAdvertisedAnnual >= 64000) compTier = Math.max(compTier, 3.5);

    if (kununuScore != null && kununuReviews >= 15) {
      if (kununuScore >= 4.2) engineeringBar += 0.2;
      else if (kununuScore < 3.2) engineeringBar -= 0.3;
    }
  }

  // Confidence level based on evidence diversity
  let confidence = "auto-low";
  if (isNegative && (siteClass.score >= 4 || wikidata?.archetype === archetype)) {
    confidence = "auto-high";
  } else if (wikidata && (websiteMeta?.combinedText || sources.includes("jd-signals") || sources.includes("kununu"))) {
    confidence = "auto-high";
  } else if (wikidata || (websiteMeta?.combinedText && siteClass.score >= 3)) {
    confidence = "auto-medium";
  } else if (sources.includes("jd-signals") && (aiDepth.size + ownership.size + codingDepth.size >= 2 || tracks.size >= 2)) {
    confidence = "auto-medium";
  }

  // Clean 1-line factual summary (prefer rich metaDescription over generic Wikidata stubs like "company")
  const genericWikidataDesc = !wikidata?.description
    || wikidata.description.length < 18
    || /^(?:company|enterprise|business|company in [^,]+(?:,\s*[^,]+)?)$/i.test(wikidata.description.trim());
  let summary = "";
  if (!genericWikidataDesc) {
    summary = wikidata.description;
  } else if (websiteMeta?.metaDescription && websiteMeta.metaDescription.length >= 20) {
    summary = websiteMeta.metaDescription.slice(0, 140);
  } else if (archetype === "recruiter") {
    summary = "Auto-detected staffing / recruiting agency — end employer undisclosed";
  } else if (archetype === "qa-agency") {
    summary = "Auto-detected QA testing consultancy / body-leasing model";
  } else if (archetype === "consultancy") {
    summary = "Auto-detected IT consultancy / client-project model";
  } else if (archetype === "critical-infra") {
    summary = "Auto-classified critical infrastructure / public tech organization";
  } else if (archetype === "intl-org-rd") {
    summary = "Auto-classified international organization / R&D institution";
  } else if (archetype === "bank-insurance") {
    summary = "Auto-classified banking / insurance enterprise";
  } else if (archetype === "product-tech") {
    summary = "Auto-classified software / product engineering organization";
  } else {
    summary = "Auto-profiled from job postings & public market signals";
  }

  return {
    archetype,
    engineeringBar: round1(clamp(engineeringBar, 1, 5)),
    brandSignal: round1(clamp(brandSignal, 1, 5)),
    mobilityIntoSweAi: round1(clamp(mobilityIntoSweAi, 1, 5)),
    compTier: round1(clamp(compTier, 1, 5)),
    summary,
    confidence,
    sources,
    ...(websiteMeta?.finalOrigin || wikidata?.website ? { website: websiteMeta?.finalOrigin || wikidata?.website } : {}),
    ...(wikidata?.wikidataId ? { wikidataId: wikidata.wikidataId, sitelinks: wikidata.sitelinks } : {}),
    fetchedAt: now,
  };
}

async function main() {
  if (!existsSync(JOBS_PATH)) {
    console.error(`Missing ${JOBS_PATH} — run search-jobs.mjs first`);
    process.exit(1);
  }

  const jobsData = JSON.parse(readFileSync(JOBS_PATH, "utf-8"));
  const jobs = jobsData.jobs || [];

  let ratings = {};
  if (existsSync(RATINGS_PATH)) {
    try { ratings = JSON.parse(readFileSync(RATINGS_PATH, "utf-8")); } catch { /* ignore */ }
  }

  let cache = {};
  if (existsSync(AUTO_INTEL_PATH)) {
    try { cache = JSON.parse(readFileSync(AUTO_INTEL_PATH, "utf-8")); } catch { /* start fresh */ }
  }

  // Group jobs by normalized company key
  const byCompany = new Map();
  for (const job of jobs) {
    const key = normalizeCompanyName(job.company);
    if (!key) continue;
    if (!byCompany.has(key)) {
      byCompany.set(key, { name: job.company, jobs: [], website: null });
    }
    const bucket = byCompany.get(key);
    bucket.jobs.push(job);
    if (!bucket.website && job.companyWebsite) bucket.website = job.companyWebsite;
  }

  const forceRefresh = process.argv.includes("--force");
  console.log(`Enriching company intelligence for ${byCompany.size} unique companies...`);

  let enriched = 0;
  let cached = 0;
  let errors = 0;

  for (const [key, bucket] of byCompany) {
    const existing = cache[key];
    if (!forceRefresh && existing && isFresh(existing)) {
      cached++;
      continue;
    }

    const wdRes = await lookupWikidataCompany(bucket.name);
    const wikidata = wdRes.status === "found" ? wdRes.value : null;

    const targetSite = bucket.website || wikidata?.website || null;
    let websiteMeta = null;
    if (targetSite) {
      const pageRes = await safeFetchPublicHttps(targetSite);
      if (pageRes.ok) {
        websiteMeta = {
          ...extractHomepageSummaryAndText(pageRes.html),
          finalOrigin: pageRes.finalOrigin,
        };
      }
    }

    // Preserve previous cached record if everything failed transiently
    if (wdRes.status === "transient-error" && !websiteMeta && existing) {
      errors++;
      continue;
    }

    const ratingEntry = ratings[key] || null;
    const entry = synthesizeCompanyIntel({
      companyName: bucket.name,
      jobs: bucket.jobs,
      ratingEntry,
      wikidata,
      websiteMeta,
    });

    cache[key] = entry;
    enriched++;
    console.log(
      `  [${entry.archetype.padEnd(14)}] ${bucket.name} (${entry.confidence}, sources: ${entry.sources.join(",") || "name"})`
    );

    // Polite rate-limiting against Wikidata/public websites
    await new Promise(r => setTimeout(r, 350));
  }

  writeJsonAtomic(AUTO_INTEL_PATH, cache);
  console.log(`Company intel enrichment complete: ${enriched} updated, ${cached} cached, ${errors} preserved on transient error (${Object.keys(cache).length} total)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
