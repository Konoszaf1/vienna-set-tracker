export const TRACKS = [
  {
    id: "sdet",
    label: "SDET / QA",
    shortLabel: "SDET",
    description: "Test automation, quality engineering, and SDET roles",
    color: "#67e8f9",
  },
  {
    id: "ai-eng",
    label: "AI / LLM",
    shortLabel: "AI",
    description: "Applied AI, LLM/RAG tooling, AI evaluation, and MLOps engineering",
    color: "#c4b5fd",
  },
  {
    id: "swe-python",
    label: "Python & SWE",
    shortLabel: "Python SWE",
    description: "Python, Django/FastAPI, general tooling, backend, and V&V software engineering",
    color: "#34d399",
  },
  {
    id: "swe-platform",
    label: "Platform / SRE",
    shortLabel: "Platform",
    description: "Platform engineering, DevEx, internal tooling, Kubernetes, and SRE",
    color: "#fbbf24",
  },
];

export const TRACK_BY_ID = Object.fromEntries(TRACKS.map(t => [t.id, t]));
export const VALID_TRACK_IDS = new Set(TRACKS.map(t => t.id));

const SDET_RE = /\b(?:sdet|engineer\s+in\s+test|test\s+(?:automation\s+)?engineer|automation\s+engineer|qa\s+(?:automation\s+)?engineer|quality\s+(?:assurance\s+)?engineer|test\s*automatisier|software\s+test|software[-\s]?tester|testingenieur|test\s+architect|testarchitekt|technical\s+qa\s+lead)\b/i;
const AI_RE = /\b(?:(?:applied\s+|gen(?:erative)?\s+|agentic\s+)?ai\s+(?:software\s+)?(?:engineer|developer|entwickler)|(?:llm|rag|nlp|mlops|ai\s+platform|ai\s+infrastructure)\s*(?:engineer|developer|entwickler|architect)|(?:ai|llm)\s+(?:evaluation|eval|quality|testing|safety|red\s*team)|ki[-\s]?(?:engineer|entwickler|developer)|mlops)\b/i;
const PLATFORM_RE = /\b(?:platform\s+(?:software\s+)?(?:engineer|developer|entwickler)|site\s+reliability\s+engineer|sre|developer\s+(?:productivity|experience|tools?)|devex|(?:internal\s+)?tooling\s+(?:software\s+)?(?:engineer|developer|entwickler)|(?:build|release|ci\/cd|quality\s+infrastructure|test\s+infrastructure)\s+engineer|kubernetes\s+(?:platform\s+)?engineer|devops\s+engineer)\b/i;
const PYTHON_SWE_RE = /\b(?:python\s+(?:software\s+|backend\s+|automation\s+|data\s+platform\s+)?(?:engineer|developer|entwickler)|django|fastapi|backend\s+(?:software\s+)?(?:engineer|developer|entwickler)|java\s+(?:backend\s+|software\s+)?(?:engineer|developer|entwickler)|(?:generalist|product)\s+software\s+engineer|verification\s+(?:and\s+validation\s+)?engineer|v&v\s+(?:software\s+)?engineer|safety[-\s]critical\s+software)\b/i;

/**
 * Determine a single role's career track. Prefers explicit scraper-assigned `role.track`.
 */
export function resolveRoleTrack(role) {
  if (role?.track && VALID_TRACK_IDS.has(role.track)) return role.track;
  const title = String(role?.title || "");
  if (SDET_RE.test(title)) return "sdet";
  if (AI_RE.test(title)) return "ai-eng";
  if (PLATFORM_RE.test(title)) return "swe-platform";
  if (PYTHON_SWE_RE.test(title)) return "swe-python";
  return "sdet";
}

/**
 * Summarize tracks across all open roles in a company group.
 * Non-SDET transition tracks take display precedence when present only if there are no SDET roles;
 * otherwise primary track is the most frequent track across the company's roles.
 */
export function resolveCompanyTracks(roles = []) {
  if (!Array.isArray(roles) || roles.length === 0) {
    return { primary: "sdet", all: ["sdet"] };
  }
  const counts = {};
  for (const role of roles) {
    const t = resolveRoleTrack(role);
    counts[t] = (counts[t] || 0) + 1;
  }
  const all = Object.keys(counts);
  const priority = ["ai-eng", "swe-python", "swe-platform", "sdet"];
  const primary = all.reduce((best, t) => {
    if (counts[t] > counts[best]) return t;
    if (counts[t] === counts[best] && priority.indexOf(t) < priority.indexOf(best)) return t;
    return best;
  }, all[0]);
  return { primary, all };
}

const CV_KNOWN_SKILLS = new Set([
  "python", "java", "playwright", "selenium", "junit", "pytest", "cucumber", "bdd",
  "kubernetes", "helm", "docker", "ci/cd", "jenkins", "github actions", "django",
  "postgresql", "rest apis", "microservices", "grafana", "k6", "jmeter", "rag",
  "ragas", "mcp", "deepeval", "llm", "ai agents", "c++", "groovy", "git", "jira",
  "confluence", "maven", "testrail", "iso 26262", "en 50128", "istqb",
]);

/**
 * Build a concrete, CV-grounded transition bridge explaining how Konstantinos's
 * experience transfers to a given track/company and what to prep.
 */
export function buildTransitionBridge(company, track) {
  const stack = (company?.techStack || []).map(t => String(t));
  const lowerStack = new Set(stack.map(t => t.toLowerCase()));
  const titleText = (company?.openRoles || []).map(r => r.title || "").join(" ").toLowerCase();
  const transfers = [];
  const prepFocus = [];

  if (track === "ai-eng") {
    transfers.push("Production RAG QA tooling evaluated with RAGAS & exposed via MCP server (DINAPE)");
    transfers.push("ISTQB CT-AI certification + DeepEval / metamorphic & adversarial AI evaluation");
    if (lowerStack.has("python") || /\bpython\b/.test(titleText)) {
      transfers.push("Python engineering across DINAPE (Django/RAG) and Bosch (automation tooling)");
    }
    if (lowerStack.has("kubernetes") || lowerStack.has("docker") || /\bmlops\b/.test(titleText)) {
      transfers.push("Kubernetes + Helm + Docker containerized orchestration & CI/CD");
    }
    for (const s of stack) {
      if (!CV_KNOWN_SKILLS.has(s.toLowerCase())) prepFocus.push(s);
    }
    if (prepFocus.length === 0) prepFocus.push("Production LLM latency/cost telemetry & serving patterns");
    return {
      headline: "Direct AI tooling & evaluation bridge",
      transfers,
      prepFocus: prepFocus.slice(0, 4),
    };
  }

  if (track === "swe-platform") {
    transfers.push("In-cluster Kubernetes test & service-mocking orchestration + Helm + CI/CD (DINAPE)");
    transfers.push("Observability & load/security testing with Grafana, k6, JMeter (4 API zero-days found)");
    transfers.push("Python + Java internal developer tooling (Django traceability app, Atlassian pipelines)");
    for (const s of stack) {
      if (!CV_KNOWN_SKILLS.has(s.toLowerCase())) prepFocus.push(s);
    }
    if (prepFocus.length === 0) prepFocus.push("IaC (Terraform) & multi-cluster production incident runbooks");
    return {
      headline: "Strong SDET → Platform / DevEx bridge",
      transfers,
      prepFocus: prepFocus.slice(0, 4),
    };
  }

  if (track === "swe-python") {
    transfers.push("Built Django + PostgreSQL traceability web app end-to-end (DINAPE)");
    transfers.push("Python automation, REST APIs, and data pipelines (Bosch & DINAPE)");
    if (lowerStack.has("java") || /\bjava\b/.test(titleText)) {
      transfers.push("4+ years Java microservices / TDD / JUnit 5 across DINAPE & Hitachi Rail");
    }
    if (/\b(?:verif|v&v|safety|rail|auto|embedded)\b/.test(titleText) || lowerStack.has("en 50128") || lowerStack.has("iso 26262")) {
      transfers.push("Safety-critical V&V under CENELEC EN 50128 (Hitachi Rail) & ISO 26262 (Bosch)");
    }
    for (const s of stack) {
      if (!CV_KNOWN_SKILLS.has(s.toLowerCase())) prepFocus.push(s);
    }
    if (prepFocus.length === 0) prepFocus.push("Backend system design & production database scaling");
    return {
      headline: "High-overlap Python / Tooling SWE transition",
      transfers,
      prepFocus: prepFocus.slice(0, 4),
    };
  }

  return {
    headline: "Core SDET / Quality Engineering match",
    transfers: [
      "4+ yrs full-pyramid SDET ownership (Java, Python, Playwright, Kubernetes, CI/CD)",
      "ISTQB CTFLv4 + CT-AI, API security testing, and regulated-domain delivery",
    ],
    prepFocus: stack.filter(s => !CV_KNOWN_SKILLS.has(s.toLowerCase())).slice(0, 3),
  };
}
