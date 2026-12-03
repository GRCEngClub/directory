const test = require("node:test");
const assert = require("node:assert/strict");

const {
  collectHimalayasJobs,
  importHimalayas,
  normalizeHimalayasJob,
  serializeJob
} = require("../scripts/import-jobs");

function himalayasJob(overrides) {
  return Object.assign({
    title: "GRC Engineer",
    excerpt: "Build SOC 2 and ISO 27001 compliance automation, audit evidence, and control monitoring.",
    description: "<p>Build SOC 2 and ISO 27001 compliance automation, audit evidence, and control monitoring.</p>",
    companyName: "Acme Security",
    companySlug: "acme-security",
    employmentType: "Full Time",
    locationRestrictions: ["United States"],
    minSalary: 140000,
    maxSalary: 180000,
    salaryPeriod: "annual",
    currency: "USD",
    pubDate: 1764633600,
    expiryDate: 4102444800,
    applicationLink: "https://himalayas.app/companies/acme-security/jobs/grc-engineer?utm_source=api",
    guid: "https://himalayas.app/companies/acme-security/jobs/grc-engineer"
  }, overrides || {});
}

test("normalizeHimalayasJob uses applicationLink and attributes Himalayas", () => {
  const job = normalizeHimalayasJob(himalayasJob());
  assert.ok(job);
  assert.equal(job.apply_url, "https://himalayas.app/companies/acme-security/jobs/grc-engineer?utm_source=api");
  assert.equal(job.role_url, "https://himalayas.app/companies/acme-security/jobs/grc-engineer");
  assert.equal(job.source_url, job.role_url);
  assert.equal(job.source, "Himalayas");
  assert.deepEqual(job.sources, ["Himalayas"]);
  assert.equal(job.job_posting_schema, false);
  assert.equal(job.noindex, true);
  assert.equal(job.location, "Remote, United States");
  assert.equal(job.compensation, "$140,000 - $180,000");
  const serialized = serializeJob(job);
  assert.match(serialized, /job_posting_schema: false/);
  assert.match(serialized, /noindex: true/);
  assert.match(serialized, /utm_source=api/);
  assert.doesNotMatch(serialized, /"@type": "JobPosting"/);
});

test("normalizeHimalayasJob drops marketplace, non-security, expired, and link-less posts", () => {
  assert.equal(normalizeHimalayasJob(himalayasJob({
    companyName: "Mercor",
    companySlug: "mercor",
    title: "GRC Expert"
  })), null);
  assert.equal(normalizeHimalayasJob(himalayasJob({
    title: "GxP Compliance Specialist",
    guid: "https://himalayas.app/companies/acme-security/jobs/gxp"
  })), null);
  assert.equal(normalizeHimalayasJob(himalayasJob({
    title: "Trade Compliance Manager",
    guid: "https://himalayas.app/companies/acme-security/jobs/trade"
  })), null);
  assert.equal(normalizeHimalayasJob(himalayasJob({ expiryDate: 1000 })), null);
  assert.equal(normalizeHimalayasJob(himalayasJob({ applicationLink: "" })), null);
});

test("collectHimalayasJobs paginates keyword search and dedupes on guid", async () => {
  const calls = [];
  const first = himalayasJob();
  const second = himalayasJob({
    title: "AI Governance Advisor",
    excerpt: "Advise on AI governance, risk assessments, and NIST AI RMF compliance.",
    description: "<p>Advise on AI governance, risk assessments, and NIST AI RMF compliance.</p>",
    guid: "https://himalayas.app/companies/credo/jobs/ai-governance-advisor",
    applicationLink: "https://himalayas.app/companies/credo/jobs/ai-governance-advisor?utm_source=api"
  });
  const fetcher = async function(url) {
    calls.push(url);
    const parsed = new URL(url);
    assert.equal(parsed.searchParams.get("ai_training"), "hide");
    assert.equal(parsed.searchParams.get("sort"), "relevant");
    const page = parsed.searchParams.get("page");
    if (parsed.searchParams.get("q") !== "grc") return { jobs: [] };
    if (page === "1") return { jobs: [first] };
    if (page === "2") return { jobs: [first, second] };
    return { jobs: [] };
  };

  const jobs = await collectHimalayasJobs(fetcher, {
    searchTerms: ["grc", "isso"],
    maxPages: 3,
    delayMs: 0
  });

  assert.equal(jobs.length, 2);
  assert.deepEqual(jobs.map(function(job) { return job.title; }), ["GRC Engineer", "AI Governance Advisor"]);
  assert.ok(calls.length >= 3);
});

test("importHimalayas warns and returns no jobs on HTTP 500", async (t) => {
  const warnings = [];
  const originalWarn = console.warn;
  const originalFetch = globalThis.fetch;
  t.after(function() {
    console.warn = originalWarn;
    globalThis.fetch = originalFetch;
  });
  console.warn = function() {
    warnings.push(Array.from(arguments).join(" "));
  };
  globalThis.fetch = async function() {
    return {
      ok: false,
      status: 500,
      statusText: "Internal Server Error",
      json: async function() { return {}; }
    };
  };

  const jobs = await importHimalayas();
  assert.deepEqual(jobs, []);
  assert.ok(warnings.some(function(line) {
    return line.includes("[himalayas]") && line.includes("500") && line.includes("skipping");
  }), JSON.stringify(warnings));
});

test("importHimalayas warns and returns no jobs on network errors", async (t) => {
  const warnings = [];
  const originalWarn = console.warn;
  const originalFetch = globalThis.fetch;
  t.after(function() {
    console.warn = originalWarn;
    globalThis.fetch = originalFetch;
  });
  console.warn = function() {
    warnings.push(Array.from(arguments).join(" "));
  };
  globalThis.fetch = async function() {
    throw new Error("ECONNRESET");
  };

  const jobs = await importHimalayas();
  assert.deepEqual(jobs, []);
  assert.ok(warnings.some(function(line) {
    return line.includes("[himalayas]") && line.includes("ECONNRESET") && line.includes("skipping");
  }), JSON.stringify(warnings));
});
