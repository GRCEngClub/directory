const test = require("node:test");
const assert = require("node:assert/strict");
const { createSearch } = require("../site/assets/js/jobs-search");

const records = [
  {
    title: "security analyst", company: "northstar", location: "remote, united states",
    frameworks: "fedramp,soc 2,iso 27001", workModes: "remote", jobTypes: "full-time",
    languages: "python,terraform", sources: "greenhouse", posted: "2026-03-10"
  },
  {
    title: "grc engineer", company: "blue lake", location: "london, uk",
    frameworks: "fedramp,nist 800-53", workModes: "hybrid / on-site", jobTypes: "part-time",
    languages: "go,rust", posted: "2026-03-04"
  },
  {
    title: "fedramp engineer", company: "northstar", location: "são paulo, brazil",
    frameworks: "fedramp,iso 27001,nist 800-171", workModes: "remote", languages: "python",
    posted: "2026-03-03"
  },
  {
    title: "governance lead", company: "trust & co", location: "canada",
    frameworks: "hitrust,pci-dss", workModes: "remote", specializations: "cloud security"
  }
];

test("keywords span different fields in any order, with all words required", () => {
  const search = createSearch(records);
  for (const query of ["remote fedramp", "FedRAMP REMOTE", "  remote   Fed-RAMP ", "rem fed"]) {
    assert.deepEqual(search({ query }), [2, 0]);
  }
  assert.deepEqual(search({ query: "northstar engineer python" }), [2]);
  assert.deepEqual(search({ query: "northstar engineer rust" }), []);
  assert.deepEqual(search({ query: "python terraform" }), [0]);
  assert.deepEqual(search({ query: "cloud security" }), [3]);
});

test("framework punctuation and spelling variants find the same jobs", () => {
  const search = createSearch(records);
  for (const query of ["SOC 2", "soc2", "SOC-2", "SOC II"]) {
    assert.deepEqual(search({ query }), [0]);
  }
  for (const query of ["ISO27001", "ISO 27001", "ISO/IEC 27001", "27001"]) {
    assert.deepEqual(search({ query }), [0, 2]);
  }
  for (const query of ["NIST 800-53", "NIST 800 53", "NIST SP 800-53", "nist80053"]) {
    assert.deepEqual(search({ query }), [1]);
  }
  assert.deepEqual(search({ query: "NIST800171" }), [2]);
  assert.deepEqual(search({ query: "PCI DSS" }), [3]);
});

test("tool names respect boundaries and location searches stay in the location field", () => {
  const search = createSearch(records);
  assert.deepEqual(search({ query: "rust" }), [1]);
  assert.deepEqual(search({ query: "Go" }), [1]);
  assert.deepEqual(search({ query: "golang" }), [1]);
  assert.deepEqual(search({ query: "remote", location: "São Paulo" }), [2]);
  assert.deepEqual(search({ location: "paulo sao" }), [2]);
  assert.deepEqual(search({ location: "United Kingdom" }), [1]);
  assert.deepEqual(search({ location: "U.S." }), [0]);
  assert.deepEqual(search({ location: "usa", query: "py" }), [0]);
  assert.deepEqual(search({ location: "northstar" }), []);
});

test("filters allow alternatives in a group and combine across groups without losing text", () => {
  const search = createSearch(records);
  const filters = { frameworks: ["soc 2", "nist 800-171"], workModes: ["remote"] };
  assert.deepEqual(search({ query: "northstar", filters }), [0, 2]);
  assert.deepEqual(search({ query: "northstar", filters: { ...filters, sources: ["greenhouse"] } }), [0]);
  assert.deepEqual(search({ filters: { ...filters, languages: ["rust"] } }), []);
  assert.deepEqual(search({ filters: { workModes: ["remote"], jobTypes: ["full-time"] } }), [0]);
  assert.deepEqual(search({ filters: { specializations: ["cloud security"] } }), [3]);
  assert.deepEqual(search({}), [0, 1, 2, 3]);
});

test("title and company hits rank above tags, and explicit sort orders survive filtering", () => {
  const search = createSearch(records.concat({ title: "director", company: "fedramp" }));
  assert.deepEqual(search({ query: "fedramp" }), [4, 2, 0, 1]);
  assert.deepEqual(search({ query: "fedramp", sort: "newest" }), [0, 1, 2, 4]);
  assert.deepEqual(search({ sort: "title" }), [4, 2, 3, 1, 0]);
  assert.deepEqual(search({ sort: "company" }), [1, 4, 2, 0, 3]);
  assert.deepEqual(search({ sort: "company", location: "remote" }), [2, 0, 3]);
  assert.deepEqual(search({}), [0, 1, 2, 3, 4]);
});

test("date filters include the current UTC day and exclude undated and older jobs", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-03-10T00:15:00Z") });
  const search = createSearch(records);
  assert.deepEqual(search({ days: "1" }), [0]);
  assert.deepEqual(search({ days: "7" }), [0, 1]);
  assert.deepEqual(search({ days: "30" }), [0, 1, 2]);
  assert.deepEqual(search({}), [0, 1, 2, 3]);
});
