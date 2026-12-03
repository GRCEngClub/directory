const test = require("node:test");
const assert = require("node:assert/strict");

const {
  collectUsaJobs,
  importUsaJobs,
  normalizeUsaJob
} = require("../scripts/import-jobs");

function withEnv(values, fn) {
  const previous = {};
  Object.keys(values).forEach(function(key) {
    previous[key] = process.env[key];
    if (values[key] === undefined) delete process.env[key];
    else process.env[key] = values[key];
  });
  return Promise.resolve()
    .then(fn)
    .finally(function() {
      Object.keys(previous).forEach(function(key) {
        if (previous[key] === undefined) delete process.env[key];
        else process.env[key] = previous[key];
      });
    });
}

function announcement(overrides) {
  const descriptor = Object.assign({
    PositionTitle: "IT SPECIALIST (INFOSEC)",
    PositionURI: "https://www.usajobs.gov/job/800000100",
    ApplyURI: ["https://www.usajobs.gov/job/800000100/apply"],
    PositionLocationDisplay: "Herndon, Virginia",
    OrganizationName: "Department of the Army",
    DepartmentName: "Department of Defense",
    JobCategory: [{ Name: "Information Technology Management", Code: "2210" }],
    JobGrade: [{ Code: "GS" }],
    PositionSchedule: [{ Name: "Full-time", Code: "1" }],
    PositionRemuneration: [{
      MinimumRange: "110000",
      MaximumRange: "143000",
      RateIntervalCode: "PA",
      Description: "Per Year"
    }],
    PositionStartDate: "2026-11-01T00:00:00",
    ApplicationCloseDate: "2026-12-15T23:59:59",
    QualificationSummary: "Serve as ISSO. Implement the NIST RMF and FedRAMP baselines and maintain 800-53 authorization packages.",
    UserArea: { Details: { LowGrade: "12", HighGrade: "13", MajorDuties: "Assess NIST 800-53 controls and collect audit evidence." } }
  }, overrides || {});
  return {
    MatchedObjectId: overrides && overrides.MatchedObjectId || "800000100",
    MatchedObjectDescriptor: descriptor
  };
}

test("importUsaJobs skips cleanly when the API key or email is absent", async () => {
  const logs = [];
  const originalLog = console.log;
  console.log = function() {
    logs.push(Array.from(arguments).join(" "));
  };
  try {
    await withEnv({ USAJOBS_API_KEY: undefined, USAJOBS_USER_AGENT_EMAIL: undefined }, async function() {
      const jobs = await importUsaJobs();
      assert.deepEqual(jobs, []);
    });
    await withEnv({ USAJOBS_API_KEY: "test-key", USAJOBS_USER_AGENT_EMAIL: undefined }, async function() {
      const jobs = await importUsaJobs();
      assert.deepEqual(jobs, []);
    });
  } finally {
    console.log = originalLog;
  }
  assert.ok(logs.filter(function(line) {
    return line.includes("[usajobs] skipped") && line.includes("USAJOBS_API_KEY");
  }).length >= 2, JSON.stringify(logs));
});

test("normalizeUsaJob maps grade, pay, dates, location, and apply URL", () => {
  const job = normalizeUsaJob(announcement(), { series2210: true });
  assert.ok(job);
  assert.equal(job.title, "IT SPECIALIST (INFOSEC)");
  assert.equal(job.company, "Department of the Army");
  assert.equal(job.location, "Herndon, Virginia");
  assert.equal(job.apply_url, "https://www.usajobs.gov/job/800000100/apply");
  assert.equal(job.role_url, "https://www.usajobs.gov/job/800000100");
  assert.equal(job.source, "USAJOBS");
  assert.equal(job.posted_date, "2026-11-01");
  assert.equal(job.expires_date, "2026-12-15");
  assert.equal(job.compensation, "GS-12/13 · $110,000 - $143,000");
  assert.equal(job.work_modes[0], "Hybrid / On-site");
});

test("collectUsaJobs searches series 2210, sends auth headers, and dedupes", async () => {
  const calls = [];
  const item = announcement();
  const fetcher = async function(url, headers) {
    calls.push({ url: url, headers: headers });
    const parsed = new URL(url);
    const page = parsed.searchParams.get("Page");
    const keyword = parsed.searchParams.get("Keyword");
    if (keyword === "FedRAMP" && page === "1") {
      return { SearchResult: { SearchResultItems: [item] } };
    }
    if (keyword === "ISSO" && page === "1") {
      return { SearchResult: { SearchResultItems: [item, announcement({
        MatchedObjectId: "800000200",
        PositionTitle: "SUPERVISORY IT SPECIALIST (INFOSEC)",
        PositionURI: "https://www.usajobs.gov/job/800000200",
        ApplyURI: ["https://www.usajobs.gov/job/800000200/apply"]
      })] } };
    }
    return { SearchResult: { SearchResultItems: [] } };
  };

  const jobs = await collectUsaJobs(fetcher, {
    apiKey: "test-key",
    email: "jobs@grcengclub.com",
    keywords: ["FedRAMP", "ISSO"],
    maxPages: 2,
    delayMs: 0
  });

  assert.equal(jobs.length, 2);
  assert.equal(calls[0].headers["Authorization-Key"], "test-key");
  assert.equal(calls[0].headers["User-Agent"], "jobs@grcengclub.com");
  assert.equal(calls[0].headers.Host, "data.usajobs.gov");
  assert.equal(new URL(calls[0].url).searchParams.get("JobCategoryCode"), "2210");
  assert.equal(new URL(calls[0].url).host, "data.usajobs.gov");
});

test("importUsaJobs warns and returns no jobs on HTTP 4xx and 5xx", async (t) => {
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

  async function run(status) {
    warnings.length = 0;
    globalThis.fetch = async function() {
      return {
        ok: false,
        status: status,
        statusText: "nope",
        json: async function() { return {}; }
      };
    };
    const jobs = await importUsaJobs();
    assert.deepEqual(jobs, []);
    assert.ok(warnings.some(function(line) {
      return line.includes("[usajobs]") && line.includes(String(status)) && line.includes("skipping");
    }), JSON.stringify(warnings));
  }

  await withEnv({
    USAJOBS_API_KEY: "test-key",
    USAJOBS_USER_AGENT_EMAIL: "jobs@grcengclub.com"
  }, async function() {
    await run(401);
    await run(503);
  });
});

test("importUsaJobs warns and returns no jobs on network errors", async (t) => {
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

  await withEnv({
    USAJOBS_API_KEY: "test-key",
    USAJOBS_USER_AGENT_EMAIL: "jobs@grcengclub.com"
  }, async function() {
    const jobs = await importUsaJobs();
    assert.deepEqual(jobs, []);
  });
  assert.ok(warnings.some(function(line) {
    return line.includes("[usajobs]") && line.includes("ECONNRESET") && line.includes("skipping");
  }), JSON.stringify(warnings));
});
