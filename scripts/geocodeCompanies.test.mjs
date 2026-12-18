import { describe, it, expect } from "vitest";
import {
  companyQueryVariants,
  decodeDuckDuckGoHref,
  extractViennaAddressFromText,
  isDistrictOnlyAddress,
  matchesNominatimResult,
  scoreCandidateUrl,
} from "./geocodeCompanies.mjs";

describe("geocodeCompanies helpers", () => {
  it("builds normalized company query variants", () => {
    expect(companyQueryVariants(["Greentube GmbH"])).toEqual([
      "Greentube GmbH",
      "greentube",
    ]);
  });

  it("decodes DuckDuckGo redirect links", () => {
    const href = "/l/?kh=-1&uddg=https%3A%2F%2Fexample.com%2Fimpressum";
    expect(decodeDuckDuckGoHref(href)).toBe("https://example.com/impressum");
  });

  it("extracts common Vienna address formats from text", () => {
    expect(extractViennaAddressFromText("Geschäftsanschrift\nMarc-Aurel-Strasse 10-12/1. OG, 1010 Wien"))
      .toBe("Marc-Aurel-Strasse 10-12/1. OG, 1010 Wien");

    expect(extractViennaAddressFromText("Kontakt\nJohann-Boehm-Platz 1\nA-1020 Wien"))
      .toBe("Johann-Boehm-Platz 1, 1020 Wien");
  });

  it("prioritizes contact and impressum pages over generic URLs", () => {
    expect(scoreCandidateUrl("https://acme.at/impressum/", ["Acme GmbH"]))
      .toBeGreaterThan(scoreCandidateUrl("https://jobs.example.com/acme", ["Acme GmbH"]));
  });

  it("never emits generic single-word geographic or industry terms as Nominatim queries", () => {
    expect(companyQueryVariants(["Austrian Federal Computing Centre"])).not.toContain("austrian");
    expect(companyQueryVariants(["Österreichische Lotterien"])).not.toContain("österreichische");
    expect(companyQueryVariants(["Software Daten Service GmbH"])).not.toContain("software");
  });

  it("rejects Nominatim results that do not match distinctive company tokens", () => {
    expect(matchesNominatimResult(
      { name: "Universitätsring 2", display_name: "Universitätsring 2, Innere Stadt, Wien" },
      ["Austrian Federal Computing Centre"]
    )).toBe(false);
    expect(matchesNominatimResult(
      { name: "Dynatrace", display_name: "Dynatrace, Am Europlatz 2, 1120 Wien" },
      ["Dynatrace Austria GmbH"]
    )).toBe(true);
  });

  it("identifies district-only Vienna addresses vs street addresses", () => {
    expect(isDistrictOnlyAddress("Leopoldstadt, 1020 Wien")).toBe(true);
    expect(isDistrictOnlyAddress("Innere Stadt, Vienna")).toBe(true);
    expect(isDistrictOnlyAddress("Wien")).toBe(true);
    expect(isDistrictOnlyAddress("Am Hauptbahnhof 2, 1100 Wien")).toBe(false);
    expect(isDistrictOnlyAddress("Rennweg 97-99, 1030 Wien")).toBe(false);
  });
});
