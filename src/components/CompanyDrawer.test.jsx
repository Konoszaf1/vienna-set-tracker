import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import CompanyDrawer from "./CompanyDrawer";

const sampleCompany = {
  id: "co-dynatrace",
  normalizedKey: "dynatrace",
  name: "Dynatrace Austria GmbH",
  district: "2. Bezirk",
  address: "Am Europlatz 2, 1120 Wien",
  openRoles: [
    {
      title: "Senior SDET",
      url: "https://example.com/sdet",
      source: "karriere.at",
      publishedAt: "2026-12-01T00:00:00Z",
    },
  ],
};

const sampleSalary = {
  best: 76,
  bestRange: {
    min: 68,
    target: 76,
    max: 86,
    label: "Vienna market range",
    confidence: "medium",
    benchmarkFloor: 64.6,
    factors: [
      { label: "2026 Vienna senior benchmark", category: "baseline", deltaTarget: 74 },
      { label: "test automation scope", category: "skill", deltaTarget: 3 },
    ],
    netEstimate: {
      monthlyGross14: 5429,
      regularMonthNet: 3320,
      sonderzahlungNet: 4180,
      annualNet: 48200,
      effectiveDeductionPct: 37,
    },
  },
  roles: [{ min: 68, target: 76, max: 86, label: "Vienna market range" }],
};

const sampleReviews = {
  kununu: 4.2,
  glassdoor: 4.5,
  composite: 4.3,
  tier: "strong",
  tierLabel: "Strong reputation",
  confidence: "Multi-source",
  links: {
    kununuSearch: "https://www.kununu.com/at/search?q=Dynatrace",
    glassdoorSearch: "https://www.glassdoor.at/",
    levelsSearch: "https://www.levels.fyi/",
  },
};

const sampleMatch = {
  score: 88,
  grade: "A",
  verdict: "Top brand · strong internal SWE/AI path",
  companyValue: {
    score: 94,
    tier: "S",
    archetype: "product-tech",
    archetypeLabel: "Product Tech",
    confidence: "curated",
    relationship: "none",
    summary: "Flagship observability org",
    dimensions: { engineeringBar: 5, brandSignal: 5, mobilityIntoSweAi: 5, compTier: 5 },
  },
  capsApplied: [],
  breakdown: [
    { key: "salary", label: "Salary fit", earned: 30, max: 30, detail: "Meets goal" },
    { key: "language", label: "Language fit", earned: 25, max: 25, detail: "English-only" },
  ],
};

describe("CompanyDrawer", () => {
  it("renders salary breakdown and Austrian 14-payment net estimates", () => {
    render(
      <CompanyDrawer
        company={sampleCompany}
        salary={sampleSalary}
        reviews={sampleReviews}
        match={sampleMatch}
        salaryFit={{ status: "on-target", label: "Meets target" }}
        profile={{ salaryTarget: 70 }}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("Dynatrace Austria GmbH")).toBeInTheDocument();
    expect(screen.getByText(/Austrian 14-payment estimate/i)).toBeInTheDocument();
    expect(screen.getByText("€5,429")).toBeInTheDocument();
    expect(screen.getByText("test automation scope")).toBeInTheDocument();
  });

  it("switches to Reviews tab and saves personal research overlay", async () => {
    const onSaveUserReview = vi.fn();
    render(
      <CompanyDrawer
        company={sampleCompany}
        salary={sampleSalary}
        reviews={sampleReviews}
        match={sampleMatch}
        onClose={vi.fn()}
        onSaveUserReview={onSaveUserReview}
      />
    );

    await userEvent.click(screen.getByRole("tab", { name: /Reviews & Research/i }));
    expect(screen.getByText("4.3 / 5.0")).toBeInTheDocument();

    const kununuInput = screen.getByLabelText(/Kununu/i);
    await userEvent.type(kununuInput, "4.4");
    await userEvent.click(screen.getByRole("button", { name: /Save research/i }));

    expect(onSaveUserReview).toHaveBeenCalledWith(
      "Dynatrace Austria GmbH",
      expect.objectContaining({ kununu: 4.4 })
    );
  });

  it("switches to Match & Pipeline tab and updates application status", async () => {
    const onUpdatePipeline = vi.fn();
    render(
      <CompanyDrawer
        company={sampleCompany}
        salary={sampleSalary}
        reviews={sampleReviews}
        match={sampleMatch}
        onClose={vi.fn()}
        onUpdatePipeline={onUpdatePipeline}
      />
    );

    await userEvent.click(screen.getByRole("tab", { name: /Match/i }));
    expect(screen.getByText("88 / 100")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Applied" }));
    expect(onUpdatePipeline).toHaveBeenCalledWith("co-dynatrace", "applied");
  });

  it("allows editing and saving company intel overrides inline", async () => {
    const onSaveCompanyIntel = vi.fn();
    render(
      <CompanyDrawer
        company={sampleCompany}
        initialTab="match"
        salary={sampleSalary}
        reviews={sampleReviews}
        match={sampleMatch}
        onClose={vi.fn()}
        onSaveCompanyIntel={onSaveCompanyIntel}
      />
    );

    expect(screen.getByText("Tier S")).toBeInTheDocument();
    await userEvent.click(screen.getByTestId("edit-intel-btn"));
    await userEvent.click(screen.getByRole("button", { name: /Save company intel/i }));
    expect(onSaveCompanyIntel).toHaveBeenCalledWith(
      "Dynatrace Austria GmbH",
      expect.objectContaining({ archetype: "product-tech", engineeringBar: 5 })
    );
  });

  it("closes on Escape key", async () => {
    const onClose = vi.fn();
    render(
      <CompanyDrawer
        company={sampleCompany}
        salary={sampleSalary}
        reviews={sampleReviews}
        match={sampleMatch}
        onClose={onClose}
      />
    );
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
