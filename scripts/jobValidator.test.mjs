import { describe, it, expect } from "vitest";
import { classifyJob, classifyRoleTrack, validateJob } from "./jobValidator.mjs";

const valid = (overrides = {}) => ({
  url: "https://www.karriere.at/jobs/7758914",
  title: "Senior SDET Engineer (m/w/d)",
  company: "Dynatrace Austria GmbH",
  ...overrides,
});

describe("validateJob", () => {
  // ---- Basic checks (URL, title length, company) ----

  it("non-HTTPS URL rejected", () => {
    expect(validateJob(valid({ url: "http://www.karriere.at/jobs/7758914" })))
      .toEqual({ valid: false, reason: "invalid-url" });
  });

  it("direct employer and ATS URLs are accepted", () => {
    expect(validateJob(valid({ url: "https://www.stepstone.at/jobs/12345" })))
      .toEqual({ valid: true, reason: null });
  });

  it("kununu URL accepted", () => {
    expect(validateJob(valid({ url: "https://www.kununu.com/job-postings/at/6d9269ec" })))
      .toEqual({ valid: true, reason: null });
  });

  it("LinkedIn URL accepted", () => {
    expect(validateJob(valid({ url: "https://www.linkedin.com/jobs/view/4399047134" })))
      .toEqual({ valid: true, reason: null });
  });

  it("indeed.at URL accepted", () => {
    expect(validateJob(valid({ url: "https://at.indeed.com/viewjob?jk=60a4e80276772c49" })))
      .toEqual({ valid: true, reason: null });
  });

  it("devjobs.at URL accepted", () => {
    expect(validateJob(valid({ url: "https://devjobs.at/job/39b2109397c4c84bc9837a26b56f411e" })))
      .toEqual({ valid: true, reason: null });
  });

  it("title too short rejected", () => {
    expect(validateJob(valid({ title: "QA" })))
      .toEqual({ valid: false, reason: "short-title" });
  });

  it("empty company rejected", () => {
    expect(validateJob(valid({ company: "" })))
      .toEqual({ valid: false, reason: "empty-company" });
  });

  it("blocklisted company rejected", () => {
    expect(validateJob(valid({ company: "Jetzt bewerben" })))
      .toEqual({ valid: false, reason: "blocklisted-company" });
  });

  // ---- Acceptance: valid SDET titles that pass all gates (8+) ----

  it("Senior SDET Engineer accepted", () => {
    expect(validateJob(valid())).toEqual({ valid: true, reason: null });
  });

  it("Test Automation Engineer accepted (Qnit)", () => {
    expect(validateJob(valid({ title: "Test Automation Engineer (m/w/d)" })))
      .toEqual({ valid: true, reason: null });
  });

  it("Senior Software Engineer in Test accepted (Raiffeisen)", () => {
    expect(validateJob(valid({ title: "Senior Software Engineer in Test (f/m/x)" })))
      .toEqual({ valid: true, reason: null });
  });

  it("QA Engineer accepted (RINGANA)", () => {
    expect(validateJob(valid({ title: "QA Engineer (m/w/d)" })))
      .toEqual({ valid: true, reason: null });
  });

  it("Quality Assurance Engineer accepted (ENPULSION)", () => {
    expect(validateJob(valid({ title: "Quality Assurance Engineer" })))
      .toEqual({ valid: true, reason: null });
  });

  it("Testingenieur:in accepted (EVVA)", () => {
    expect(validateJob(valid({ title: "Testingenieur:in (m/w/d)" })))
      .toEqual({ valid: true, reason: null });
  });

  it("Software Test Engineer accepted (MELECS)", () => {
    expect(validateJob(valid({ title: "Software Test Engineer (all genders)" })))
      .toEqual({ valid: true, reason: null });
  });

  it("Softwaretester accepted (ITSV)", () => {
    expect(validateJob(valid({ title: "Softwaretester" })))
      .toEqual({ valid: true, reason: null });
  });

  it("QA Automation Engineer accepted (MAVOCO)", () => {
    expect(validateJob(valid({ title: "QA Automation Engineer" })))
      .toEqual({ valid: true, reason: null });
  });

  it("Technical QA Lead accepted when explicitly QA-focused", () => {
    expect(validateJob(valid({ title: "Technical QA Lead" })))
      .toEqual({ valid: true, reason: null });
  });

  it("Testarchitekt accepted (IBM)", () => {
    expect(validateJob(valid({ title: "Testarchitekt (f/m/x)" })))
      .toEqual({ valid: true, reason: null });
  });

  it("System Test Engineer accepted (FREQUENTIS)", () => {
    expect(validateJob(valid({ title: "System Test Engineer (all genders)" })))
      .toEqual({ valid: true, reason: null });
  });

  it("Senior Test Automation Engineer accepted (PKE)", () => {
    expect(validateJob(valid({ title: "Senior Test Automation Engineer (m/w/d) – Gefahrenmanagementsysteme" })))
      .toEqual({ valid: true, reason: null });
  });

  it("Software Quality Engineer accepted (Ketryx)", () => {
    expect(validateJob(valid({ title: "Software Quality Engineer" })))
      .toEqual({ valid: true, reason: null });
  });

  it("Agile Senior Software Testautomation Engineer accepted (ÖBB)", () => {
    expect(validateJob(valid({ title: "Agile Senior Software Testautomation Engineer (m/w/x)" })))
      .toEqual({ valid: true, reason: null });
  });

  // ---- Gate 1: Non-software domain exclusion (6+) ----

  it("pharma QA rejected (Merck)", () => {
    expect(validateJob(valid({ title: "Praktikum im Bereich Pharma Quality Assurance (d/m/w)" })))
      .toEqual({ valid: false, reason: "non-software-domain" });
  });

  it("clinical quality rejected", () => {
    expect(validateJob(valid({ title: "Clinical Quality Assurance Manager (m/w/d)" })))
      .toEqual({ valid: false, reason: "non-software-domain" });
  });

  it("electrical QA/QC rejected (Designer Group)", () => {
    expect(validateJob(valid({ title: "Electrical QA/QC Engineer" })))
      .toEqual({ valid: false, reason: "non-software-domain" });
  });

  it("quality officer operations rejected (Kwizda)", () => {
    expect(validateJob(valid({ title: "Quality Assurance Officer (m/w/d) - Operations" })))
      .toEqual({ valid: false, reason: "non-software-domain" });
  });

  it("customer care quality rejected (Coca-Cola)", () => {
    expect(validateJob(valid({ title: "Customer Care Agent – Quality Excellence (m/w/d)" })))
      .toEqual({ valid: false, reason: "non-software-domain" });
  });

  it("payroll quality rejected (WienIT)", () => {
    expect(validateJob(valid({ title: "Gruppenleitung Quality Management Payroll (w/m/d)" })))
      .toEqual({ valid: false, reason: "non-software-domain" });
  });

  it("GMP quality rejected", () => {
    expect(validateJob(valid({ title: "GMP Quality Control Specialist (m/w/d)" })))
      .toEqual({ valid: false, reason: "non-software-domain" });
  });

  it("food safety QA rejected", () => {
    expect(validateJob(valid({ title: "Food Safety Quality Assurance Lead (m/w/d)" })))
      .toEqual({ valid: false, reason: "non-software-domain" });
  });

  // ---- Gate 2: Not-SDET-role rejection (3+) ----

  it("QA Specialist rejected — not an SDET role (Journi)", () => {
    expect(validateJob(valid({ title: "QA Specialist (all genders)" })))
      .toEqual({ valid: false, reason: "not-sdet-role" });
  });

  it("QA-Tester:in rejected — not an SDET role (allaboutapps)", () => {
    expect(validateJob(valid({ title: "QA-Tester:in Software" })))
      .toEqual({ valid: false, reason: "not-sdet-role" });
  });

  it("C# Softwareentwickler Testsysteme rejected (Kapsch)", () => {
    expect(validateJob(valid({ title: "C# Softwareentwickler Testsysteme (m/w/d)" })))
      .toEqual({ valid: false, reason: "not-sdet-role" });
  });

  it("SAP Test Coordinator rejected (RHI Magnesita)", () => {
    expect(validateJob(valid({ title: "SAP S4 HANA Test Coordinator (all genders)" })))
      .toEqual({ valid: false, reason: "not-sdet-role" });
  });

  it("Senior Frontend Developer rejected", () => {
    expect(validateJob(valid({ title: "Senior Frontend Developer (m/w/d)" })))
      .toEqual({ valid: false, reason: "not-sdet-role" });
  });

  // ---- Gate 3: Management filter — rejected (5+) ----

  it("Head of Software Testing rejected (Ketryx)", () => {
    expect(validateJob(valid({ title: "Head of Software Testing" })))
      .toEqual({ valid: false, reason: "management-role" });
  });

  it("Testmanager Testautomatisierung rejected (BEKO)", () => {
    expect(validateJob(valid({ title: "Testmanager Testautomatisierung (m/w/x)" })))
      .toEqual({ valid: false, reason: "management-role" });
  });

  it("Junior Projektmanager – Testautomatisierung rejected (Automators)", () => {
    expect(validateJob(valid({ title: "Junior Projektmanager – Testautomatisierung" })))
      .toEqual({ valid: false, reason: "management-role" });
  });

  it("Leiter:in Testautomatisierung rejected", () => {
    expect(validateJob(valid({ title: "Leiter:in Testautomatisierung (m/w/d)" })))
      .toEqual({ valid: false, reason: "management-role" });
  });

  it("Leitung Software Testautomatisierung rejected", () => {
    expect(validateJob(valid({ title: "Leitung Software Testautomatisierung (m/w/d)" })))
      .toEqual({ valid: false, reason: "management-role" });
  });

  // ---- Gate 3: Management override — hands-on signal present (3+) ----

  it("Director Test Automation Engineer accepted (hands-on signal)", () => {
    expect(validateJob(valid({ title: "Director Test Automation Engineer (m/w/d)" })))
      .toEqual({ valid: true, reason: null });
  });

  it("Koordinator:in QA Engineer accepted (hands-on signal)", () => {
    expect(validateJob(valid({ title: "Koordinator:in QA Engineer (m/w/d)" })))
      .toEqual({ valid: true, reason: null });
  });

  it("Leiter Software Test Entwickler accepted (hands-on signal)", () => {
    expect(validateJob(valid({ title: "Leiter Software Test Entwickler (m/w/d)" })))
      .toEqual({ valid: true, reason: null });
  });

  // ---- Multi-track transition roles (AI / Python & Tooling SWE / Platform) ----

  it("classifies AI / LLM / Eval / MLOps engineering roles into ai-eng", () => {
    expect(classifyJob(valid({ title: "Applied AI Engineer (m/w/d)" })))
      .toEqual({ valid: true, reason: null, track: "ai-eng" });
    expect(classifyJob(valid({ title: "LLM Evaluation Engineer" })))
      .toEqual({ valid: true, reason: null, track: "ai-eng" });
    expect(classifyJob(valid({ title: "MLOps Engineer - Vienna" })))
      .toEqual({ valid: true, reason: null, track: "ai-eng" });
  });

  it("classifies Python, Django, Backend, and V&V SWE roles into swe-python", () => {
    expect(classifyJob(valid({ title: "Python Software Engineer (m/w/d)" })))
      .toEqual({ valid: true, reason: null, track: "swe-python" });
    expect(classifyJob(valid({ title: "Backend Engineer - Python / Django" })))
      .toEqual({ valid: true, reason: null, track: "swe-python" });
    expect(classifyJob(valid({ title: "Verification and Validation Engineer (Rail)" })))
      .toEqual({ valid: true, reason: null, track: "swe-python" });
  });

  it("classifies Platform, DevEx, Tooling, and SRE roles into swe-platform", () => {
    expect(classifyJob(valid({ title: "Platform Engineer (Kubernetes)" })))
      .toEqual({ valid: true, reason: null, track: "swe-platform" });
    expect(classifyJob(valid({ title: "Site Reliability Engineer (m/w/d)" })))
      .toEqual({ valid: true, reason: null, track: "swe-platform" });
    expect(classifyJob(valid({ title: "Developer Productivity Engineer" })))
      .toEqual({ valid: true, reason: null, track: "swe-platform" });
  });

  it("rejects unrelated tech noise (PHP, SAP, WordPress, Helpdesk, AI Consultant)", () => {
    for (const title of [
      "Senior PHP Backend Developer (m/w/d)",
      "SAP ABAP Software Engineer",
      "WordPress Developer (w/m/d)",
      "IT Helpdesk Platform Engineer",
      "AI Consultant & Strategy Advisor",
      "Computer Vision Research Scientist",
    ]) {
      expect(classifyRoleTrack(title)).toBeNull();
      expect(validateJob(valid({ title }))).toEqual({ valid: false, reason: "not-sdet-role" });
    }
  });

  it("rejects hardware, EMC/EMV, MES, Odoo, and freelance traps at Gate 1", () => {
    for (const title of [
      "Hardware Test Engineer (w/m/d)",
      "EMC/EMV Test Engineer (all genders)",
      "Quality Engineer - EMEA MES Deployment",
      "Software Developer - Odoo / Python (m/w/d)",
      "QA Mobile Automation Engineer - Freelancer (m/f/d)",
    ]) {
      expect(validateJob(valid({ title }))).toEqual({ valid: false, reason: "non-software-domain" });
    }
  });
});
