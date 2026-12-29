const test = require("node:test");
const assert = require("node:assert/strict");
const { createSearch } = require("../site/assets/js/chapters-search");

// Eleventy supplies official chapters first, then city order within a status.
const chapters = [
  {
    city: "London, UK", slug: "london", status: "official", region: "Europe", country: "United Kingdom",
    leads: [
      { name: "Sam Ellis", role: "President" },
      { name: "Morgan Price", role: "Vice President" },
      { name: "Lee Quinn", role: "Director of Events" }
    ]
  },
  {
    city: "New York City, NY", slug: "nyc", status: "official", region: "North America", country: "United States",
    leads: [{ name: "Dana King-Marshall", role: "President" }, { name: "Lee Smith", role: "Secretary" }]
  },
  {
    city: "León, Spain", slug: "leon", status: "provisional", region: "Europe", country: "Spain",
    leads: [{ name: "María Gómez", role: "President" }]
  },
  {
    city: "Singapore", slug: "singapore", status: "provisional", region: "Asia", country: "Singapore",
    leads: [{ name: "Jo Smith", role: "Secretary" }]
  }
];

test("chapter and lead keywords combine in any order, with punctuation and accents folded", () => {
  const search = createSearch(chapters);
  for (const query of ["London director", "events LONDON", "Quinn lee uk", "UK official events"]) {
    assert.deepEqual(search({ query }), [0], query);
  }
  for (const query of ["NYC secretary", "king marshall", "York New", "Dana U.S."]) {
    assert.deepEqual(search({ query }), [1], query);
  }
  assert.deepEqual(search({ query: "María" }), [2]);
  assert.deepEqual(search({ query: "gomez leon" }), [2]);
  assert.deepEqual(search({ query: "Singapore secretary" }), [3]);
  assert.deepEqual(search({ query: "secretary in Singapore" }), [3]);
  assert.deepEqual(search({ query: "president singapore" }), []);
});

test("a name and role must belong to the same person even if the chapter has both words", () => {
  const search = createSearch(chapters);
  assert.deepEqual(search({ query: "Sam Price" }), []);
  assert.deepEqual(search({ query: "Morgan president" }), []);
  assert.deepEqual(search({ query: "president vice Morgan" }), [0]);
  assert.deepEqual(search({ query: "vp london" }), [0]);
  assert.deepEqual(search({ query: "Sam vice president" }), []);
  assert.deepEqual(search({ query: "Lee", filters: { role: ["president"] } }), []);
  assert.deepEqual(search({ query: "Lee", filters: { role: ["secretary"] } }), [1]);
  assert.deepEqual(search({ query: "Lee", filters: { role: ["director of events", "secretary"] } }), [0, 1]);
  assert.deepEqual(search({ query: "Lee" }), [0, 1]);
});

test("location only searches chapter geography, including alternate names and postal codes", () => {
  const search = createSearch([
    { city: "Raleigh, NC", region: "North America", country: "United States" },
    { city: "Columbia, SC", region: "North America", country: "United States" },
    { city: "Washington, DC", country: "United States" },
    { city: "SF Bay Area, CA", slug: "bay-area", country: "United States" },
    { city: "Bengaluru", slug: "bangalore", country: "India" },
    { city: "Toronto", country: "Canada", leads: [{ name: "Raleigh Smith", role: "President" }] }
  ]);
  assert.deepEqual(search({ location: "Raleigh" }), [0]);
  assert.deepEqual(search({ location: "Smith" }), []);
  assert.deepEqual(search({ location: "North Carolina" }), [0]);
  assert.deepEqual(search({ query: "Carolina north" }), [0]);
  assert.deepEqual(search({ location: "SC" }), [1]);
  assert.deepEqual(search({ location: "D.C." }), [2]);
  assert.deepEqual(search({ location: "San Francisco" }), [3]);
  assert.deepEqual(search({ location: "CA" }), [3]);
  assert.deepEqual(search({ location: "Bangalore" }), [4]);
  assert.deepEqual(search({ location: "USA" }), [0, 1, 2, 3]);
  for (const phrase of ["South Carolina North America", "North America South Carolina"]) {
    assert.deepEqual(search({ query: phrase }), [1]);
    assert.deepEqual(search({ location: phrase }), [1]);
  }
});

test("postal codes also find spelled-out states and allow lead name prefixes in keywords", () => {
  const search = createSearch([
    { city: "Central Florida", country: "United States", leads: [{ name: "Kyle", role: "President" }] },
    { city: "South Florida", country: "United States", leads: [{ name: "Matt", role: "Secretary" }] },
    { city: "Boston, MA", country: "United States", leads: [{ name: "Alin", role: "President" }] }
  ]);
  for (const term of ["FL", "Florida"]) {
    assert.deepEqual(search({ location: term }), [0, 1]);
    assert.deepEqual(search({ query: term }), [0, 1]);
  }
  assert.deepEqual(search({ query: "Ky" }), [0]);
  assert.deepEqual(search({ query: "Ma secretary" }), [1]);
  assert.deepEqual(search({ query: "Al" }), [2]);
  assert.deepEqual(search({ location: "MA" }), [2]);
  assert.deepEqual(search({ location: "Ky" }), []);
});

test("status, region, country and role filters work together and preserve the keyword search", () => {
  const search = createSearch(chapters);
  const filters = { region: ["europe", "asia"], status: ["provisional"] };
  assert.deepEqual(search({ filters }), [2, 3]);
  assert.deepEqual(search({ filters, location: "europe" }), [2]);
  assert.deepEqual(search({ filters, query: "smith" }), [3]);
  assert.deepEqual(search({ filters: { ...filters, country: ["spain"] } }), [2]);
  assert.deepEqual(search({ filters: { ...filters, role: ["vice president"] } }), []);
  assert.deepEqual(search({ filters: { role: ["president"] } }), [0, 1, 2]);
  assert.deepEqual(search({}), [0, 1, 2, 3]);
});

test("the initial chapter order is stable, and city and country sorts survive refinement", () => {
  const search = createSearch(chapters);
  assert.deepEqual(search({ sort: "status" }), [0, 1, 2, 3]);
  assert.deepEqual(search({ sort: "city" }), [2, 0, 1, 3]);
  assert.deepEqual(search({ sort: "country" }), [3, 2, 0, 1]);
  assert.deepEqual(search({ sort: "country", query: "secretary" }), [3, 1]);
  assert.deepEqual(search({ query: "secretary" }), [1, 3]);
  assert.deepEqual(search({}), [0, 1, 2, 3]);
});
