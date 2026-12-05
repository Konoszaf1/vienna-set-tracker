import { describe, it, expect } from "vitest";
import {
  classifyCompanyText,
  extractHomepageSummaryAndText,
  isFresh,
  isPrivateOrReservedIp,
  scoreWikidataCandidate,
  synthesizeCompanyIntel,
  validatePublicHttpsUrl,
} from "./enrichCompanyIntel.mjs";

describe("enrichCompanyIntel SSRF guards", () => {
  it("blocks private, loopback, link-local, CGNAT, and ULA IP addresses", () => {
    for (const bad of [
      "127.0.0.1",
      "10.0.0.5",
      "172.16.0.1",
      "172.31.255.254",
      "192.168.1.10",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "224.0.0.1",
      "::1",
      "::ffff:127.0.0.1",
      "fc00::1",
      "fd12::1",
      "fe80::1",
    ]) {
      expect(isPrivateOrReservedIp(bad), `expected ${bad} to be blocked`).toBe(true);
    }
    expect(isPrivateOrReservedIp("93.184.216.34")).toBe(false);
    expect(isPrivateOrReservedIp("2606:2800:220:1:248:1893:25c8:1946")).toBe(false);
  });

  it("rejects non-HTTPS, credentials, custom ports, raw IPs, local hosts, and private DNS targets", async () => {
    const publicDns = async () => [{ address: "93.184.216.34", family: 4 }];
    const privateDns = async () => [{ address: "169.254.169.254", family: 4 }];

    expect((await validatePublicHttpsUrl("http://example.com", publicDns)).ok).toBe(false);
    expect((await validatePublicHttpsUrl("file:///etc/passwd", publicDns)).ok).toBe(false);
    expect((await validatePublicHttpsUrl("https://user:pass@example.com", publicDns)).ok).toBe(false);
    expect((await validatePublicHttpsUrl("https://example.com:8443", publicDns)).ok).toBe(false);
    expect((await validatePublicHttpsUrl("https://localhost", publicDns)).ok).toBe(false);
    expect((await validatePublicHttpsUrl("https://127.0.0.1", publicDns)).ok).toBe(false);
    expect((await validatePublicHttpsUrl("https://www.karriere.at/jobs/123", publicDns)).ok).toBe(false);
    expect((await validatePublicHttpsUrl("https://metadata.example.com", privateDns)).ok).toBe(false);

    const ok = await validatePublicHttpsUrl("https://www.dynatrace.com/careers", publicDns);
    expect(ok.ok).toBe(true);
    expect(ok.origin).toBe("https://www.dynatrace.com");
  });
});

describe("enrichCompanyIntel multilingual classification & Wikidata disambiguation", () => {
  it("extracts title, meta description, and strips scripts cleanly", () => {
    const html = `
      <html><head>
        <title>Acme AI — Autonomous Evaluation Platform</title>
        <meta name="description" content="Cloud-native SaaS AI platform for LLM evaluation and RAG pipelines." />
        <script>alert('xss')</script>
      </head><body><main><h1>Build better AI agents</h1></main></body></html>
    `;
    const out = extractHomepageSummaryAndText(html);
    expect(out.title).toContain("Acme AI");
    expect(out.metaDescription).toContain("Cloud-native SaaS");
    expect(out.combinedText).not.toContain("alert");
  });

  it("distinguishes recruiters, QA agencies, product tech, and critical infra in EN & DE", () => {
    expect(
      classifyCompanyText("Ihre IT Personalberatung und Personalvermittlung in Wien", "TalentMatch GmbH").archetype
    ).toBe("recruiter");

    expect(
      classifyCompanyText("Software Testing Services und Testdienstleistungen für Enterprise Kunden", "TestCraft GmbH").archetype
    ).toBe("qa-agency");

    expect(
      classifyCompanyText("Cloud-native observability platform and enterprise SaaS for DevOps teams", "Dynatrace").archetype
    ).toBe("product-tech");

    expect(
      classifyCompanyText("Austrian Transmission System Operator für das österreichische Stromnetz und Übertragungsnetz", "APG").archetype
    ).toBe("critical-infra");
  });

  it("accepts real Wikidata organizations and rejects homonym humans/places", () => {
    const humanCollision = {
      id: "Q999",
      labels: { en: { value: "Dynatrace" } },
      descriptions: { en: { value: "Austrian composer" } },
      claims: { P31: [{ mainsnak: { datavalue: { value: { id: "Q5" } } } }] },
      sitelinks: { enwiki: {} },
    };
    expect(scoreWikidataCandidate("Dynatrace", humanCollision)).toBeNull();

    const realOrg = {
      id: "Q5319037",
      labels: { en: { value: "Dynatrace" } },
      descriptions: { en: { value: "American-Austrian software intelligence technology company" } },
      claims: {
        P31: [{ mainsnak: { datavalue: { value: { id: "Q1058914" } } } }],
        P856: [{ mainsnak: { datavalue: { value: "https://www.dynatrace.com" } } }],
        P1128: [{ mainsnak: { datavalue: { value: { amount: "+4700" } } } }],
        P414: [{ mainsnak: { datavalue: { value: { id: "Q13677" } } } }],
      },
      sitelinks: Object.fromEntries(Array.from({ length: 18 }, (_, i) => [`w${i}`, {}])),
    };
    const match = scoreWikidataCandidate("Dynatrace Austria GmbH", realOrg);
    expect(match).not.toBeNull();
    expect(match.archetype).toBe("product-tech");
    expect(match.sitelinks).toBe(18);
    expect(match.publiclyTraded).toBe(true);
    expect(match.website).toBe("https://www.dynatrace.com");
  });

  it("profiles a stealth AI startup accurately from behavioral JD & salary signals alone", () => {
    const result = synthesizeCompanyIntel({
      companyName: "NovaEval Labs GmbH",
      jobs: [
        {
          track: "ai-eng",
          advertisedSalaryMin: 82000,
          roleSignals: {
            ownership: ["greenfield", "architecture"],
            aiDepth: ["rag", "llm-eval", "mcp"],
            codingDepth: ["production-code", "kubernetes"],
            redFlags: [],
          },
        },
        {
          track: "swe-platform",
          advertisedSalaryMin: 80000,
          roleSignals: { ownership: ["platform"], aiDepth: [], codingDepth: ["ci-cd"], redFlags: [] },
        },
      ],
      wikidata: null,
      websiteMeta: null,
    });

    expect(result.archetype).toBe("product-tech");
    expect(result.confidence).toBe("auto-medium");
    expect(result.engineeringBar).toBeGreaterThanOrEqual(4.5);
    expect(result.compTier).toBeGreaterThanOrEqual(4.4);
    expect(result.sources).toContain("jd-signals");
  });

  it("validates 30-day cache TTL freshness", () => {
    const now = Date.parse("2026-12-05T12:00:00Z");
    expect(isFresh({ fetchedAt: "2026-11-20T12:00:00Z" }, now)).toBe(true);
    expect(isFresh({ fetchedAt: "2026-10-01T12:00:00Z" }, now)).toBe(false);
    expect(isFresh({}, now)).toBe(false);
  });
});
