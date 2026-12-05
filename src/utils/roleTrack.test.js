import { describe, it, expect } from "vitest";
import {
  TRACKS,
  buildTransitionBridge,
  resolveCompanyTracks,
  resolveRoleTrack,
} from "./roleTrack";

describe("roleTrack", () => {
  it("resolves explicit track field when valid", () => {
    expect(resolveRoleTrack({ title: "Anything", track: "ai-eng" })).toBe("ai-eng");
    expect(resolveRoleTrack({ title: "Anything", track: "swe-platform" })).toBe("swe-platform");
  });

  it("infers tracks from job titles accurately", () => {
    expect(resolveRoleTrack({ title: "Senior SDET (m/w/d)" })).toBe("sdet");
    expect(resolveRoleTrack({ title: "Applied AI Engineer - LLM & RAG" })).toBe("ai-eng");
    expect(resolveRoleTrack({ title: "MLOps Engineer (f/m/x)" })).toBe("ai-eng");
    expect(resolveRoleTrack({ title: "Python Backend Engineer (Django)" })).toBe("swe-python");
    expect(resolveRoleTrack({ title: "Verification and Validation Engineer" })).toBe("swe-python");
    expect(resolveRoleTrack({ title: "Platform Engineer (Kubernetes)" })).toBe("swe-platform");
    expect(resolveRoleTrack({ title: "Site Reliability Engineer (SRE)" })).toBe("swe-platform");
  });

  it("summarizes primary and all tracks across multiple company roles", () => {
    const summary = resolveCompanyTracks([
      { title: "AI Engineer", track: "ai-eng" },
      { title: "Senior SDET", track: "sdet" },
    ]);
    expect(summary.all).toEqual(expect.arrayContaining(["ai-eng", "sdet"]));
    expect(summary.primary).toBe("ai-eng");
    expect(TRACKS).toHaveLength(4);
  });

  it("builds CV-grounded transition bridges for AI, Platform, Python SWE, and SDET tracks", () => {
    const ai = buildTransitionBridge(
      { techStack: ["Python", "Kubernetes", "LangGraph"], openRoles: [{ title: "AI Engineer Python" }] },
      "ai-eng"
    );
    expect(ai.transfers.join(" ")).toMatch(/RAGAS|MCP/i);
    expect(ai.prepFocus).toContain("LangGraph");

    const platform = buildTransitionBridge(
      { techStack: ["Kubernetes", "Terraform"], openRoles: [{ title: "Platform Engineer" }] },
      "swe-platform"
    );
    expect(platform.transfers.join(" ")).toMatch(/Kubernetes/i);
    expect(platform.prepFocus).toContain("Terraform");

    const py = buildTransitionBridge(
      { techStack: ["Python", "Django", "Java", "Kafka"], openRoles: [{ title: "Python Backend Engineer Rail V&V" }] },
      "swe-python"
    );
    expect(py.transfers.join(" ")).toMatch(/Django/i);
    expect(py.transfers.join(" ")).toMatch(/EN 50128/i);
    expect(py.prepFocus).toContain("Kafka");

    const sdet = buildTransitionBridge({ techStack: ["Playwright"], openRoles: [] }, "sdet");
    expect(sdet.headline).toMatch(/SDET/i);
  });
});
