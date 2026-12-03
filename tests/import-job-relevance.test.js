const test = require("node:test");
const assert = require("node:assert/strict");

const { looksRelevant, collectReedJobDetails, normalizeReedJob } = require("../scripts/import-jobs");
const {
  greenhouseBoards,
  ashbyBoards,
  workableBoards,
  leverBoards
} = require("../scripts/job-board-sources");

test("looksRelevant accepts FedRAMP authorization specialist titles", () => {
  const title = "Security Authorization Specialist";
  const body = [
    "Lead FedRAMP and DoD authorization packages,",
    "maintain NIST 800-53 controls, collect audit evidence,",
    "and automate compliance workflows with Python, Bash, and SQL."
  ].join(" ");

  assert.equal(looksRelevant(title, body), true);
});

test("looksRelevant still accepts core GRC engineer titles", () => {
  assert.equal(
    looksRelevant(
      "GRC Engineer",
      "Build compliance automation for SOC 2 and ISO 27001 with Python and Terraform."
    ),
    true
  );
});

test("catalog includes high-signal boards from sheet triage gaps", () => {
  assert.ok(greenhouseBoards.includes("charliehealth"));
  assert.ok(greenhouseBoards.includes("ninjatrader"));
  assert.ok(ashbyBoards.includes("Zania"));
  assert.ok(ashbyBoards.includes("antithesis"));
  assert.ok(ashbyBoards.includes("Second-Front-Systems"));
});

test("catalog includes live-verified UK ATS boards", () => {
  assert.ok(ashbyBoards.includes("transficc"));
  assert.ok(ashbyBoards.includes("lemfi"));
  assert.ok(ashbyBoards.includes("Sierra"));
  assert.ok(workableBoards.includes("bridewell"));
  assert.ok(workableBoards.includes("control-risks-6"));
  assert.ok(workableBoards.includes("indra-uk"));
  assert.ok(leverBoards.includes("zopa"));
  assert.ok(leverBoards.includes("farfetch"));
});

test("Reed discovery reads SSR results and preserves board attribution", () => {
  const payload = {
    props: { pageProps: { searchResults: { jobs: [{ jobDetail: {
      jobId: 57394311,
      jobTitle: "GRC Lead",
      jobDescriptionSnippet: "Lead a cyber security GRC function covering ISO 27001, audit evidence, risk, and control automation.",
      ouName: "Example Recruitment",
      displayLocationName: "Preston",
      countyLocation: "Lancashire",
      dateCreated: "2026-09-25T15:20:12.037",
      expiryDate: "2026-11-06T23:55:00",
      salaryFrom: 70000,
      salaryTo: 75000,
      isFullTime: true,
      workingOption: "hybrid"
    }}] } } }
  };
  const html = '<script id="__NEXT_DATA__" type="application/json">' + JSON.stringify(payload) + '</script>';
  const details = collectReedJobDetails(html);
  const job = normalizeReedJob(details[0]);

  assert.equal(details.length, 1);
  assert.equal(job.source, "Reed");
  assert.equal(job.apply_url, "https://www.reed.co.uk/jobs/grc-lead/57394311");
  assert.equal(job.compensation, "£70,000 - £75,000");
  assert.deepEqual(job.work_modes, ["Hybrid / On-site"]);
  assert.ok(job.frameworks.includes("ISO 27001"));
});

test("looksRelevant accepts ISSO and ISSM titles", () => {
  const body = "Information System Security Officer in Herndon, VA. Maintain RMF packages, NIST 800-53 controls, and authorization evidence.";
  assert.equal(looksRelevant("Senior ISSO", body), true);
  assert.equal(looksRelevant("Senior Information Systems Security Officer - ISSO", body), true);
  assert.equal(looksRelevant("Information System Security Manager (ISSM)", body), true);
});

test("looksRelevant rejects titles that only resemble ISSO", () => {
  assert.equal(
    looksRelevant(
      "Software Engineer",
      "Partner with the ISSO on the RMF package, NIST 800-53 controls, and audit evidence."
    ),
    false
  );
  assert.equal(looksRelevant("Sales ISSO", "Sell RMF and FedRAMP advisory services."), false);
});

test("looksRelevant accepts AI governance titles and rejects nearby false positives", () => {
  const body = "Advise customers on AI governance programs, risk assessments, and compliance with the NIST AI RMF.";
  assert.equal(looksRelevant("AI Governance Advisor", body), true);
  assert.equal(looksRelevant("Responsible AI Lead", "Own the responsible AI program, governance reviews, and compliance policy."), true);
  assert.equal(looksRelevant("Data Governance Analyst", body), false);
  assert.equal(looksRelevant("AI Governance Sales Lead", body), false);
});

test("looksRelevant keeps GRC pre-sales and still blocks generic sales", () => {
  const body = "Run security questionnaires for SOC 2 and ISO 27001, collect audit evidence, and explain the control program.";
  assert.equal(looksRelevant("GRC Pre-Sales Consultant / Solutions Engineer", body), true);
  assert.equal(looksRelevant("Pre-Sales, Security Compliance", body), true);
  assert.equal(looksRelevant("GRC Sales Manager", body), false);
  assert.equal(looksRelevant("Enterprise Sales Executive", body), false);
  assert.equal(looksRelevant("Solutions Engineer (Upmarket, Pre-Sales)", body), false);
});

test("looksRelevant accepts forward deployed titles only with an assurance term", () => {
  const body = "Embed with customers to automate GRC evidence, SOC 2 controls, ISO 27001 audits, and Python compliance workflows.";
  assert.equal(looksRelevant("Forward Deployed Engineer", body), false);
  assert.equal(looksRelevant("Senior Forward Deployed Software Engineer", body), false);
  assert.equal(looksRelevant("Forward Deployed Compliance Engineer", body), true);
  assert.equal(looksRelevant("Forward Deployed Engineer, Security Assurance", body), true);
});

test("looksRelevant treats RMF, FedRAMP, and series 2210 as federal signals", () => {
  assert.equal(
    looksRelevant(
      "RMF Cybersecurity Analyst",
      "Prepare NIST 800-53 control assessments, authorization packages, and audit evidence."
    ),
    true
  );
  assert.equal(
    looksRelevant(
      "FedRAMP Program Manager",
      "Lead the FedRAMP authorization program, NIST 800-53 controls, and audit evidence."
    ),
    true
  );
  assert.equal(
    looksRelevant(
      "IT Specialist (INFOSEC)",
      "Series 2210. Implement the NIST RMF and FedRAMP baselines, maintain 800-53 assessments, and collect authorization evidence."
    ),
    true
  );
  assert.equal(
    looksRelevant(
      "IT Specialist (SYSADMIN)",
      "Series 2210. Patch servers, manage Active Directory, and rotate credentials."
    ),
    false
  );
  assert.equal(
    looksRelevant(
      "Logistics Specialist GS-2210",
      "Warehouse inventory, shipping, and property records."
    ),
    false
  );
});

test("looksRelevant does not treat international as an internship", () => {
  const body = "Lead FedRAMP authorization for the GRC platform, including NIST 800-53 controls, audit evidence, and risk assessments.";
  assert.equal(
    looksRelevant("Sr. Strategic Initiatives Manager, International Expansion & FedRAMP", body),
    true
  );
  assert.equal(looksRelevant("GRC Engineering Intern", body), false);
});

test("looksRelevant rejects non-security compliance titles", () => {
  const body = "Own the compliance program, control testing, audit evidence, and policy reviews.";
  assert.equal(looksRelevant("Trade Compliance Manager", body), false);
  assert.equal(looksRelevant("GxP Compliance Specialist", body), false);
  assert.equal(looksRelevant("Export Compliance Specialist", body), false);
  assert.equal(looksRelevant("Compliance Specialist", body), true);
});

test("catalog includes employer ATS boards and skips forward-deployed-heavy boards", () => {
  ["gitlab", "onetrust", "securityscorecard", "okta", "twosixtechnologies", "hyperproof", "thoropass", "logicgate", "diligent", "appomni"].forEach(function(token) {
    assert.equal(greenhouseBoards.includes(token), true, token);
  });
  ["Vanta", "drata", "secureframe", "regscale", "optro", "Credo.AI"].forEach(function(token) {
    assert.equal(ashbyBoards.includes(token), true, token);
  });
  assert.equal(ashbyBoards.includes("vanta"), false);
  assert.equal(ashbyBoards.includes("credo.ai"), false);
  ["databricks", "scaleai", "datadog"].forEach(function(token) {
    assert.equal(greenhouseBoards.includes(token), false, token);
    assert.equal(ashbyBoards.includes(token), false, token);
    assert.equal(leverBoards.includes(token), false, token);
  });
});

test("catalog no longer includes stale 404 ATS boards", () => {
  const { ripplingBoards } = require("../scripts/job-board-sources");
  const stale = [
    "appliedintuition",
    "cerebrassystems",
    "insightassurance",
    "xai",
    "zerofox",
    "gearset",
    "mistral",
    "secureframe",
    "agencycyber",
    "brevian-careers"
  ];
  stale.forEach(function(token) {
    assert.equal(greenhouseBoards.includes(token), false, "greenhouse " + token);
    assert.equal(workableBoards.includes(token), false, "workable " + token);
    assert.equal(leverBoards.includes(token), false, "lever " + token);
    assert.equal(ripplingBoards.includes(token), false, "rippling " + token);
  });
});
