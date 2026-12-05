import { describe, it, expect } from "vitest";
import { extractRoleSignals } from "./roleSignals.mjs";

describe("extractRoleSignals", () => {
  it("extracts ownership, real AI depth, coding depth, and hybrid work mode from HTML", () => {
    const html = `
      <div>
        <p>Own the greenfield system design of our production RAG and LLM evaluation pipeline using RAGAS and MCP.</p>
        <p>Tech stack: Python, FastAPI, Kubernetes, Helm, Grafana, PostgreSQL. Hybrid flexible work.</p>
      </div>
    `;
    const signals = extractRoleSignals(html);
    expect(signals.ownership).toEqual(expect.arrayContaining(["architecture", "greenfield"]));
    expect(signals.aiDepth).toEqual(expect.arrayContaining(["rag", "llm-eval", "agentic"]));
    expect(signals.codingDepth).toEqual(expect.arrayContaining(["python-backend", "k8s-infra", "observability", "api-systems"]));
    expect(signals.redFlags).toEqual([]);
    expect(signals.workMode).toBe("hybrid");
  });

  it("detects hidden agency wording, freelance, hardware lab, and ERP traps", () => {
    const signals = extractRoleSignals(
      "Im Auftrag unseres Kunden suchen wir einen Freelancer für EMC/EMV Oszilloskop und Odoo Wartung."
    );
    expect(signals.redFlags).toEqual(expect.arrayContaining(["client-agency", "freelance", "hardware-lab", "erp-legacy"]));
  });

  it("handles empty input gracefully", () => {
    expect(extractRoleSignals("")).toEqual({
      ownership: [],
      aiDepth: [],
      codingDepth: [],
      redFlags: [],
      workMode: "unknown",
    });
  });
});
