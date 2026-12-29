const test = require("node:test");
const assert = require("node:assert/strict");
const { eleventyComputed: { hireWorkModes } } = require("../engineers/engineers.11tydata");
const { createHireSearch } = require("../site/assets/js/search");
const { returnPosition } = require("../site/assets/js/directory-search");

function candidate(name, role, where, details = {}) {
  const workModes = hireWorkModes({ hire_now: { role, where } });
  return { name, hireRole: role, hireLocation: where, workModes, ...details };
}

const people = [
  candidate("Adèle Hughes", "Senior GRC engineer", "London or remote", {
    github: "adele-grc", title: "Risk Analyst", company: "Blue Labs", location: "Paris",
    specializations: ["Audit & Assurance"], frameworks: ["SOC 2"], languages: ["Python"]
  }),
  candidate("Ben Lee", "Risk analyst", "Houston area", {
    location: "Remote", available: ["hiring"], frameworks: ["NIST CSF"], languages: ["Python"]
  }),
  candidate("Claire Li", "AI governance lead", "Remote, US", {
    frameworks: ["ISO 27001", "SOC 2"], certifications: ["Security+"]
  })
];

test("Hire now ranks target roles ahead of current titles and finds mixed name and skill searches", () => {
  const search = createHireSearch(people);
  assert.deepEqual(search({ query: "risk analyst" }), [1, 0]);
  assert.deepEqual(search({ query: "adele python" }), [0]);
  assert.deepEqual(search({ query: "blue soc2" }), [0]);
  assert.deepEqual(search({ query: "adele-grc" }), [0]);
  assert.deepEqual(search({ query: "governance ISO/IEC 27001" }), [2]);
  assert.deepEqual(search({ query: "is hiring" }), []);
});

test("Hire now searches preferred work locations independently of the current profile location", () => {
  const search = createHireSearch(people);
  assert.deepEqual(search({ location: "Paris" }), []);
  assert.deepEqual(search({ location: "Houston" }), [1]);
  assert.deepEqual(search({ location: "remote" }), [0, 2]);
  assert.deepEqual(search({ query: "remote" }), [0, 2]);
  assert.deepEqual(search({ query: "risk analyst", location: "remote" }), [0]);
  assert.deepEqual(search({ location: "United States" }), [2]);
  assert.deepEqual(search({ location: "Python" }), []);
});

test("the Remote choice requires an explicit positive work preference", () => {
  assert.deepEqual(hireWorkModes({ location: "Remote" }), []);
  assert.deepEqual(hireWorkModes({ hire_now: { where: "Remote" } }), []);
  const locations = [
    "Austin or REMOTE", "Remote, Canada", "Remote", "Working remotely", "London or remotely",
    undefined, "Raleigh, NC", "No remote", "Non-remote", "Remote not available",
    "Not open to remote", "Remote is not an option", "Not remotely", "Not open to working remotely",
    "Cannot work remotely", "Working remotely is not an option"
  ];
  const search = createHireSearch(locations.map(where => candidate("Alex", "Analyst", where)));
  const expected = [0, 1, 2, 3, 4];
  assert.deepEqual(search({ filters: { workModes: ["remote"] } }), expected);
  assert.deepEqual(search({ location: "Remote" }), expected);
  assert.deepEqual(search({ query: "Remote" }), expected);
});

test("returning from a shared profile only restores the originating listing and search", () => {
  const profile = "https://example.com/engineers/adele-grc/";
  const saved = { from: "/hire/?q=risk", to: profile, y: 460 };
  assert.equal(returnPosition(saved, saved.from, profile), 460);
  assert.equal(returnPosition(saved, "/", profile), null);
  assert.equal(returnPosition(saved, "/hire/", profile), null);
  assert.equal(returnPosition(saved, saved.from, profile + "other/"), null);
  assert.equal(returnPosition(null, saved.from, profile), null);
  const engineers = { from: "/", to: profile, y: 0 };
  assert.equal(returnPosition(engineers, "/hire/", profile), null);
  assert.equal(returnPosition(engineers, "/", profile), 0);
});

test("Hire now combines preferences with skill alternatives and keeps role sorting stable", () => {
  const search = createHireSearch(people);
  const filters = { workModes: ["remote"], frameworks: ["soc 2", "nist csf"] };
  assert.deepEqual(search({ filters }), [0, 2]);
  assert.deepEqual(search({ filters: { ...filters, languages: ["python"] } }), [0]);
  assert.deepEqual(search({ filters: { ...filters, certifications: ["security+"] } }), [2]);
  assert.deepEqual(search({ filters: { ...filters, specializations: ["audit & assurance"] } }), [0]);
  assert.deepEqual(search({ sort: "role", filters }), [2, 0]);
  assert.deepEqual(search({ sort: "role" }), [2, 1, 0]);
  assert.deepEqual(search({ query: "risk analyst", sort: "name" }), [0, 1]);
  assert.deepEqual(search({}), [0, 1, 2]);
});
