const { extractJobTools } = require("../../scripts/job-tools");

// Previously imported snapshots may still contain stale tags. Reuse the
// importer on their saved descriptions without changing direct submissions.
module.exports = {
  eleventyComputed: {
    languages: (data) => extractJobTools({
      title: data.title,
      summary: data.summary,
      body: data.page.rawInput
    })
  }
};
