const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeGreenhouseJob } = require("../scripts/import-jobs");
const { eleventyComputed } = require("../jobs/imported/imported.11tydata");

function importedTools(content) {
  return normalizeGreenhouseJob("example", {
    id: 123,
    title: "GRC Engineer",
    content,
    updated_at: "2026-03-01T00:15:00Z"
  }).languages;
}

test("ordinary prose and compliance acronyms don't create tool tags", () => {
  const text = "Go deep on HITRUST. Don't jeopardize trust or let ROPA assessments go live too early in Oregon.";
  assert.deepEqual(importedTools(text), []);
  assert.deepEqual(eleventyComputed.languages({
    title: "GRC Engineer",
    languages: ["Rust", "Go", "OPA/Rego"],
    page: { rawInput: text }
  }), []);
});

test("current snapshots and future imports use the same technical terms", () => {
  const text = "Use Python, Go, Bash, Rust, Rego/OPA, Terraform and PostgreSQL for compliance automation.";
  const expected = ["Python", "Terraform", "OPA/Rego", "SQL", "Bash", "Go", "Rust"];
  assert.deepEqual(importedTools(text), expected);
  assert.deepEqual(eleventyComputed.languages({ page: { rawInput: text } }), expected);
  assert.deepEqual(importedTools("Golang and Open Policy Agent. Node.js for security controls."), ["OPA/Rego", "JavaScript", "Go"]);
});
