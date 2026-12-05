/**
 * Three-gate validator and 4-track classifier for Vienna engineering job listings.
 *
 * Gate 1: NON_SOFTWARE_DOMAIN — reject non-software "quality" roles
 * Gate 2: Track whitelist — title must positively match one of four CV-aligned tracks:
 *   - "sdet"         (SDET / QA Automation / Software Testing)
 *   - "ai-eng"       (AI / LLM / GenAI / MLOps / AI Eval & Safety Engineering)
 *   - "swe-platform" (Platform / DevEx / Tooling / Build & Release / SRE / K8s)
 *   - "swe-python"   (Python / Django / FastAPI / General Tooling & Backend / V&V SWE)
 * Gate 3: Management filter — reject management titles without hands-on signal
 */

const MIN_TITLE_LENGTH = 10;
const BLOCKLISTED_COMPANIES = new Set([
  "jetzt bewerben",
  "alle jobs",
  "karriere.at",
  "mehr erfahren",
]);

export const VALID_TRACKS = new Set(["sdet", "ai-eng", "swe-python", "swe-platform"]);

/** Set to false to include management-level roles in results. */
export const REJECT_MANAGEMENT = true;

// Gate 1: Non-software domain exclusion (single regex)
const NON_SOFTWARE_DOMAIN = new RegExp([
  "\\bpharma",
  "\\barzneimittel",
  "\\bmedikament",
  "\\bklinisch",
  "\\bclinical\\b",
  "\\bgmp\\b",
  "\\belectrical\\s+qa",
  "\\bqa\\s*\\/\\s*qc",
  "quality.*officer.*operations",
  "\\bcustomer\\s+care",
  "\\bcall\\s*cent(?:er|re)",
  "\\bquality\\s+excellence",
  "\\bpayroll",
  "\\bfood\\s+safety",
  "\\biso\\s*9001",
  "\\bmanufacturing\\s+quality",
  "\\blieferant",
  "\\bhardware\\s+test",
  "\\bemc\\b",
  "\\bemv\\b",
  "\\bmes\\s+deployment",
  "\\bodoo\\b",
  "\\bfreelance(?:r)?\\b",
  "\\bfreiberufler\\b",
  "\\bwerkvertrag\\b",
].join("|"), "i");

// Exclusions applied to transition tracks (keeps out unrelated stacks / IT support / non-eng)
const NON_TARGET_TRANSITION = new RegExp([
  "\\bsap\\b",
  "\\babap\\b",
  "\\bsalesforce\\b",
  "\\bwordpress\\b",
  "\\bphp\\b",
  "\\bc#",
  "\\.net\\b",
  "\\bfrontend\\b",
  "\\bfront-end\\b",
  "\\bios\\b",
  "\\bandroid\\b",
  "\\bflutter\\b",
  "\\bhelpdesk\\b",
  "\\bservice\\s*desk\\b",
  "\\b1st\\s*level\\b",
  "\\b2nd\\s*level\\b",
  "\\bsharepoint\\b",
  "\\bwindows\\s+admin",
  "\\bnetwork\\s+admin",
  "\\bresearch\\s+scientist\\b",
  "\\bcomputer\\s+vision\\b",
  "\\bai\\s+(?:sales|consultant|berater|strateg)",
  "\\bki[-\\s]?berater",
  "\\bsales\\s+engineer\\b",
  "\\baccount\\s+executive\\b",
  "\\brecruiter\\b",
].join("|"), "i");

// Gate 2a: SDET role whitelist
const SDET_ROLE = new RegExp([
  "\\bsdet\\b",
  "\\bsoftware\\s+engineer.*\\btest",
  "\\bengineer\\s+in\\s+test\\b",
  "\\btest\\s+(automation\\s+)?engineer\\b",
  "\\bautomation\\s+engineer\\b",
  "\\bqa\\s+automation\\s+engineer\\b",
  "\\bqa\\s+engineer\\b",
  "\\btechnical\\s+qa\\s+lead\\b",
  "\\bquality\\s+(?:assurance\\s+)?engineer\\b",
  "\\btest\\s*automatisier",
  "\\btestautomatisierung(?:sing|seng)",
  "\\bsoftware\\s+test",
  "\\bsoftware[-\\s]?tester\\b",
  "\\btestingenieur",
  "\\btest\\s+architect",
  "\\btestarchitekt",
].join("|"), "i");

// Gate 2b: AI / LLM / Eval / MLOps engineering whitelist
const AI_ENG_ROLE = new RegExp([
  "\\b(?:applied\\s+|gen(?:erative)?\\s+|agentic\\s+)?ai\\s+(?:software\\s+)?(?:engineer|developer|entwickler)\\b",
  "\\b(?:llm|rag|nlp|mlops|ai\\s+platform|ai\\s+infrastructure)\\s*(?:engineer|developer|entwickler|architect)\\b",
  "\\b(?:ai|llm)\\s+(?:evaluation|eval|quality|testing|safety|red\\s*team)\\s*(?:engineer|specialist|developer)\\b",
  "\\bki[-\\s]?(?:engineer|entwickler|developer)\\b",
  "\\bmachine\\s+learning\\s+(?:platform|ops|infrastructure)\\s+engineer\\b",
  "\\bmlops\\b",
].join("|"), "i");

// Gate 2c: Platform / DevEx / Tooling / SRE whitelist
const PLATFORM_ROLE = new RegExp([
  "\\bplatform\\s+(?:software\\s+)?(?:engineer|developer|entwickler)\\b",
  "\\bsite\\s+reliability\\s+engineer\\b",
  "\\bsre\\b",
  "\\bdeveloper\\s+(?:productivity|experience|tools?)\\s+(?:engineer|developer)\\b",
  "\\bdevex\\s+engineer\\b",
  "\\b(?:internal\\s+)?tooling\\s+(?:software\\s+)?(?:engineer|developer|entwickler)\\b",
  "\\b(?:build|release|ci\\/cd|quality\\s+infrastructure|test\\s+infrastructure)\\s+engineer\\b",
  "\\bkubernetes\\s+(?:platform\\s+)?engineer\\b",
  "\\bdevops\\s+engineer\\b",
].join("|"), "i");

// Gate 2d: Python / Backend / Generalist / V&V SWE whitelist
const PYTHON_SWE_ROLE = new RegExp([
  "\\bpython\\s+(?:software\\s+|backend\\s+|automation\\s+|data\\s+platform\\s+)?(?:engineer|developer|entwickler)\\b",
  "\\b(?:software|backend)\\s*(?:engineer|developer|entwickler)\\b.*\\b(?:python|django|fastapi)\\b",
  "\\bdjango\\s+(?:software\\s+|backend\\s+)?(?:engineer|developer|entwickler)\\b",
  "\\bfastapi\\s+(?:engineer|developer|entwickler)\\b",
  "\\bbackend\\s+(?:software\\s+)?(?:engineer|developer|entwickler)\\b",
  "\\bjava\\s+(?:backend\\s+|software\\s+)?(?:engineer|developer|entwickler)\\b",
  "\\b(?:generalist|product)\\s+software\\s+engineer\\b",
  "\\bverification\\s+(?:and\\s+validation\\s+)?engineer\\b",
  "\\bv&v\\s+(?:software\\s+)?engineer\\b",
  "\\bsafety[-\\s]critical\\s+software\\s+engineer\\b",
].join("|"), "i");

// Gate 3: Management filter
// "manager" uses suffix match (no leading \b) to catch German compounds
// like "Testmanager" and "Projektmanager".
const MANAGEMENT_PATTERN = /\b(?:head\s+of|leiter(?:in)?|leitung|gruppenleit|koordinator(?:in)?|coordinator|director)\b|manager(?:\*?:?in)?\b/i;
const HANDS_ON_SIGNAL = /engineer|entwickler|developer|architect|architekt/i;

export function classifyRoleTrack(title) {
  const clean = String(title || "").trim();
  if (!clean) return null;
  if (SDET_ROLE.test(clean)) return "sdet";
  if (NON_TARGET_TRANSITION.test(clean)) return null;
  if (AI_ENG_ROLE.test(clean)) return "ai-eng";
  if (PLATFORM_ROLE.test(clean)) return "swe-platform";
  if (PYTHON_SWE_ROLE.test(clean)) return "swe-python";
  return null;
}

export function classifyJob(job) {
  let validUrl = false;
  try {
    const url = new URL(job.url || "");
    validUrl = url.protocol === "https:" && Boolean(url.hostname);
  } catch {
    // The validation result below reports malformed URLs uniformly.
  }
  if (!validUrl) {
    return { valid: false, reason: "invalid-url", track: null };
  }

  const title = (job.title || "").trim();
  if (title.length < MIN_TITLE_LENGTH) {
    return { valid: false, reason: "short-title", track: null };
  }

  const company = (job.company || "").trim();
  if (!company) {
    return { valid: false, reason: "empty-company", track: null };
  }
  if (BLOCKLISTED_COMPANIES.has(company.toLowerCase())) {
    return { valid: false, reason: "blocklisted-company", track: null };
  }

  // Gate 1: Domain exclusion
  if (NON_SOFTWARE_DOMAIN.test(title)) {
    return { valid: false, reason: "non-software-domain", track: null };
  }

  // Gate 2: Multi-track role whitelist
  const track = classifyRoleTrack(title);
  if (!track) {
    return { valid: false, reason: "not-sdet-role", track: null };
  }

  // Gate 3: Management filter
  if (REJECT_MANAGEMENT && MANAGEMENT_PATTERN.test(title) && !HANDS_ON_SIGNAL.test(title)) {
    return { valid: false, reason: "management-role", track: null };
  }

  return { valid: true, reason: null, track };
}

export function validateJob(job) {
  const { valid, reason } = classifyJob(job);
  return { valid, reason };
}
