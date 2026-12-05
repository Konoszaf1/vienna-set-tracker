/**
 * Semantic role-signal extractor over full job descriptions.
 * Identifies engineering ownership, real AI depth, coding/platform scope,
 * and agency/freelance/hardware red flags beyond simple title keywords.
 */

function stripHtml(raw) {
  if (!raw) return "";
  return String(raw)
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const OWNERSHIP_PATTERNS = [
  { id: "architecture", re: /\b(?:architect(?:ure)?|system\s+design|technical\s+design)\b/i },
  { id: "greenfield", re: /\b(?:greenfield|from\s+scratch|von\s+grund\s+auf|neuaufbau)\b/i },
  { id: "e2e-ownership", re: /\b(?:end[- ]to[- ]end\s+ownership|full\s+ownership|eigenverantwortlich)\b/i },
  { id: "internal-tooling", re: /\b(?:internal\s+tools?|developer\s+tools?|platform\s+tooling|test\s+infrastructure)\b/i },
  { id: "production-systems", re: /\b(?:production\s+(?:systems?|services?|code)|distributed\s+systems?)\b/i },
];

const AI_DEPTH_PATTERNS = [
  { id: "rag", re: /\b(?:rag|retrieval[- ]augmented)\b/i },
  { id: "llm-eval", re: /\b(?:llm\s+eval|ragas|deepeval|model\s+evaluation|faithfulness|hallucination|red\s*team)\b/i },
  { id: "agentic", re: /\b(?:ai\s+agents?|agentic|langgraph|mcp\b|model\s+context\s+protocol|tool\s+calling)\b/i },
  { id: "mlops", re: /\b(?:mlops|model\s+serving|inference\s+pipeline|fine[- ]tuning|embeddings?|vector\s+(?:db|database|store))\b/i },
];

const CODING_DEPTH_PATTERNS = [
  { id: "python-backend", re: /\b(?:python|django|fastapi|flask|asyncio)\b/i },
  { id: "java-services", re: /\b(?:java|spring\s*boot|microservices?|hexagonal)\b/i },
  { id: "k8s-infra", re: /\b(?:kubernetes|k8s|helm|terraform|infrastructure\s+as\s+code|iac)\b/i },
  { id: "observability", re: /\b(?:grafana|prometheus|opentelemetry|datadog|k6|performance\s+engineering)\b/i },
  { id: "api-systems", re: /\b(?:rest\s+api|graphql|grpc|kafka|postgresql)\b/i },
];

const RED_FLAG_PATTERNS = [
  { id: "client-agency", re: /\b(?:im\s+auftrag\s+unseres\s+kunden|für\s+unseren\s+kunden|beim\s+kunden\s+vor\s+ort|arbeitskräfteüberlassung|body[- ]?leasing)\b/i },
  { id: "freelance", re: /\b(?:freelance(?:r)?|freiberufler|werkvertrag|contractor\s+only)\b/i },
  { id: "manual-only", re: /\b(?:ohne\s+programmierkenntnisse|rein\s+manuelles?\s+testen|manual\s+testing\s+only)\b/i },
  { id: "hardware-lab", re: /\b(?:emc\/emv|oszilloskop|oscilloscope|pcb\s+test|hardware\s+in\s+the\s+loop|hil\s+teststand)\b/i },
  { id: "erp-legacy", re: /\b(?:odoo|sap\s+abap|sharepoint\s+admin|cobol)\b/i },
];

function collectMatches(text, patterns) {
  const hits = [];
  for (const { id, re } of patterns) {
    if (re.test(text)) hits.push(id);
  }
  return hits;
}

function detectWorkMode(text) {
  if (/\b(?:100%\s*remote|fully\s+remote|remote[- ]only|full\s+remote)\b/i.test(text)) return "remote";
  if (/\b(?:hybrid|home\s*office|remote\s+days?|flexible\s+work)\b/i.test(text)) return "hybrid";
  if (/\b(?:on[- ]?site\s+only|100%\s+vor\s+ort)\b/i.test(text)) return "onsite";
  return "unknown";
}

export function extractRoleSignals(htmlOrText) {
  const text = stripHtml(htmlOrText);
  if (!text) {
    return { ownership: [], aiDepth: [], codingDepth: [], redFlags: [], workMode: "unknown" };
  }
  return {
    ownership: collectMatches(text, OWNERSHIP_PATTERNS),
    aiDepth: collectMatches(text, AI_DEPTH_PATTERNS),
    codingDepth: collectMatches(text, CODING_DEPTH_PATTERNS),
    redFlags: collectMatches(text, RED_FLAG_PATTERNS),
    workMode: detectWorkMode(text),
  };
}
