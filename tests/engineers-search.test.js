const test = require("node:test");
const assert = require("node:assert/strict");
const { createSearch } = require("../site/assets/js/search");
const { readGroup, writeGroup } = require("../site/assets/js/directory-search");

const credential = "Qualys Certified Specialist – Vulnerability Management, Detection, and Response (VMDR)";
const records = [
  {
    name: "Ana García", github: "ana-grc", title: "Security Engineer", company: "Northstar",
    location: "São Paulo, Brazil", hireRole: "Risk Manager", hireLocation: "Remote, US",
    tags: JSON.stringify({
      available: ["consulting", "open-source"], specializations: ["Cloud Security"],
      frameworks: ["FedRAMP", "ISO 27001", "SOC 2"], languages: ["Python", "C++"],
      certifications: ["Security+", credential]
    })
  },
  {
    name: "Ben Lee", github: "blee", title: "Security Governance Lead", company: "Northstar",
    location: "London, United Kingdom", frameworks: ["HITRUST", "NIST 800-53"],
    certifications: ["CISSP"]
  },
  {
    name: "Chloe Davis", github: "cdavis", location: "New York, USA", available: ["hiring"],
    frameworks: ["FedRAMP"], languages: ["Go", "Rust", "C#"], certifications: ["CISSP"]
  }
];

test("engineer keywords span profile fields, tags and preferred roles in either order", () => {
  const search = createSearch(records);
  for (const query of ["Python FedRAMP", "fed ramp py", "garcia security Northstar", "@ana-grc",
    "cloud SOC2", "ISO/IEC 27001", "open source", "Risk Manager", "Qualys VMDR"]) {
    assert.deepEqual(search({ query }), [0], query);
  }
  assert.deepEqual(search({ query: "nist80053 cissp" }), [1]);
  assert.deepEqual(search({ query: "python cissp" }), []);
  assert.deepEqual(search({ location: "paulo sao" }), [0]);
  assert.deepEqual(search({ location: "remote USA", query: "fedramp" }), [0]);
  assert.deepEqual(search({ location: "United States" }), [0, 2]);
  assert.deepEqual(search({ location: "uk" }), [1]);
  assert.deepEqual(search({ location: "Northstar" }), []);
});

test("language and certification searches preserve boundaries and meaningful symbols", () => {
  const search = createSearch(records);
  for (const query of ["go", "golang", "rust", "C#"]) {
    assert.deepEqual(search({ query }), [2], query);
  }
  assert.deepEqual(search({ query: "C++" }), [0]);
  assert.deepEqual(search({ query: "Security" }), [0, 1]);
  assert.deepEqual(search({ query: "Security+" }), [0]);
  assert.deepEqual(search({ query: "hitrust governance" }), [1]);
});

test("single-value and numeric profile tags do not break search for the rest of the directory", () => {
  const search = createSearch([
    { tags: JSON.stringify({ frameworks: [27001], languages: "Python", certifications: [null] }) },
    records[1]
  ]);
  assert.deepEqual(search({ query: "python 27001" }), [0]);
  assert.deepEqual(search({ query: "cissp" }), [1]);
});

test("open to work uses the Hire now opt-in and is independent of hiring or consulting", () => {
  const search = createSearch(records);
  assert.deepEqual(search({ query: "open to work" }), [0]);
  assert.deepEqual(search({ query: "is hiring" }), [2]);
  assert.deepEqual(search({ filters: { hireNow: ["1"] } }), [0]);
  assert.deepEqual(search({ filters: { available: ["hiring"] } }), [2]);
  assert.deepEqual(search({ filters: { hireNow: ["1"], available: ["consulting"] } }), [0]);
  assert.deepEqual(search({ filters: { hireNow: ["1"], available: ["hiring"] } }), []);
});

test("filters allow alternatives within a group and narrow the current search across groups", () => {
  const search = createSearch(records);
  const filters = { frameworks: ["fedramp", "hitrust"], certifications: ["cissp"] };
  assert.deepEqual(search({ filters }), [1, 2]);
  assert.deepEqual(search({ filters, location: "UK" }), [1]);
  assert.deepEqual(search({ filters, query: "rust" }), [2]);
  assert.deepEqual(search({ filters: { ...filters, languages: ["python"] } }), []);
  assert.deepEqual(search({ filters: { certifications: [credential.toLowerCase()] } }), [0]);
  assert.deepEqual(search({ filters: { certifications: ["detection"] } }), []);
  assert.deepEqual(search({}), [0, 1, 2]);
});

test("exact identity matches come first and explicit sorts keep the original order for ties", () => {
  const search = createSearch([
    { name: "Alex", languages: ["Python"] },
    { name: "Ben", company: "Python" },
    { name: "Chris", title: "Python" },
    { name: "Dean", github: "python" },
    { name: "Python" }
  ]);
  assert.deepEqual(search({ query: "python" }), [4, 3, 2, 1, 0]);
  assert.deepEqual(search({ query: "python", sort: "name" }), [0, 1, 2, 3, 4]);
  const profiles = createSearch(records);
  assert.deepEqual(profiles({ sort: "available" }), [0, 2, 1]);
  assert.deepEqual(profiles({ sort: "profileDepth" }), [0, 2, 1]);
  assert.deepEqual(profiles({ query: "cissp", sort: "profileDepth" }), [2, 1]);
  assert.deepEqual(profiles({ query: "cissp" }), [1, 2]);
  assert.deepEqual(profiles({}), [0, 1, 2]);
});

test("filter links preserve legacy lists and whole certification names with embedded commas", () => {
  const key = "certifications";
  const values = [credential.toLowerCase(), "cissp"];
  const known = new Set([...values, "security+", "detection"]);
  const params = new URLSearchParams("q=remote&certifications=CISSP,unknown,Security%2B");
  assert.deepEqual(readGroup(params, key, known), ["cissp", "security+"]);
  writeGroup(params, key, values);
  assert.deepEqual(params.getAll(key), values);
  assert.deepEqual(readGroup(new URLSearchParams(params.toString()), key, known), values);
  writeGroup(params, key, ["cissp", "security+"]);
  assert.deepEqual(params.getAll(key), ["cissp,security+"]);
  writeGroup(params, key, []);
  assert.equal(params.toString(), "q=remote");
});
