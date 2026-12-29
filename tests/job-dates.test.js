const test = require("node:test");
const assert = require("node:assert/strict");
const configure = require("../.eleventy.js");
const { eleventyComputed } = require("../jobs/jobs.11tydata.js");
const { normalizeGreenhouseJob } = require("../scripts/import-jobs");

test("job dates keep their calendar day across time zones and daylight saving time", () => {
  const filters = {};
  configure({
    ignores: { add() {} },
    addCollection() {},
    addFilter(name, filter) { filters[name] = filter; },
    addPassthroughCopy() {},
    addShortcode() {}
  });

  const previous = process.env.TZ;
  try {
    for (const zone of ["America/New_York", "UTC", "Asia/Tokyo"]) {
      process.env.TZ = zone;
      const job = normalizeGreenhouseJob("example", {
        id: 123,
        title: "GRC Engineer",
        content: "Own SOC 2 controls and collect audit evidence.",
        updated_at: "2026-03-01T00:15:00"
      });
      assert.equal(job.posted_date, "2026-03-01", zone);
      assert.equal(job.expires_date, "2026-03-31", zone);
      assert.equal(eleventyComputed.expires_date({ posted_date: job.posted_date }), "2026-03-31", zone);
      assert.equal(filters.readableDate(job.posted_date), "Mar 1, 2026", zone);
    }
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});
