const test = require("node:test");
const assert = require("node:assert/strict");
const { escapeText } = require("entities");
const { htmlToMarkdown, normalizeGreenhouseJob, serializeJob } = require("../scripts/import-jobs");

const description = [
  '<div class="content-intro"><h2><strong>About Anthropic</strong></h2>',
  "<p>Work with R&amp;D&nbsp;teams.</p></div>",
  "<div><div><h2>About the role</h2><p>Own the controls.</p>",
  "<p>Report to the GRC lead.</p></div>",
  "<h2>What you will do</h2><ul><li>Collect evidence.</li>",
  "<li>Review <strong>audit</strong> findings.</li></ul></div>"
].join("");

test("Greenhouse descriptions retain sections, paragraphs and bullets after import", () => {
  const job = normalizeGreenhouseJob("anthropic", {
    id: 123,
    title: "Security GRC Engineer",
    content: escapeText(description),
    updated_at: "2026-12-24",
    absolute_url: "https://example.com/jobs/123"
  });
  assert.ok(job);
  assert.equal(job.body, htmlToMarkdown(description));
  assert.match(job.body, /^## About Anthropic\n\nWork with R&D teams\./);
  assert.match(job.body, /## About the role\n\nOwn the controls\.\n\nReport to the GRC lead\./);
  assert.match(job.body, /## What you will do\n\n- +Collect evidence\.\n- +Review \*\*audit\*\* findings\./);
  assert.match(job.summary, /^About Anthropic Work with R&D teams\. About the role Own the controls\./);
  assert.doesNotMatch(serializeJob(job), /&lt;|&gt;|&amp;|&nbsp;|<\/?[a-z]/i);
});

test("nested lists, inline links and line breaks stay separate inside wrappers", () => {
  const body = htmlToMarkdown(
    '<div><section><h3>Requirements</h3><ol><li>Plan<ul><li>Scope</li><li>Review</li></ul></li>' +
    '<li>Deliver</li></ol><p>Remote<br>US only</p><p><a href="https://example.com/policy?x=1&amp;y=2">Read policy</a></p></section></div>'
  );
  assert.match(body, /^### Requirements\n\n1\. +Plan\n +- +Scope\n +- +Review\n2\. +Deliver/);
  assert.match(body, /Remote.*\nUS only/);
  assert.match(body, /\[Read policy\]\(https:\/\/example\.com\/policy\?x=1&y=2\)/);
});

test("encoded descriptions cannot inject active content or template syntax", () => {
  const html = '<div><p onclick="bad()">GRC audit controls {{ name }} and {% include "file" %}</p>' +
    '<style>hidden styles</style><script>hidden script</script><img src="https://example.com/pixel">' +
    '<a href="javascript:bad()">Contact us</a><p>Budget &lt; $500 &amp; team &gt; 3</p></div>';
  const job = normalizeGreenhouseJob("example", {
    id: 456, title: "GRC Engineer", content: escapeText(html)
  });
  const file = serializeJob(job);
  assert.doesNotMatch(file, /onclick|hidden styles|hidden script|pixel|javascript:|<|\{\{|\{%/i);
  assert.match(job.body, /Contact us/);
  assert.match(job.body, /Budget &lt; \$500 & team (?:&gt;|>) 3/);
});

test("plain text job descriptions keep their paragraphs, lists and literal comparisons", () => {
  const text = "About the role\n\n- Assess risk\n- Travel < 10% and experience > 3 years";
  assert.equal(htmlToMarkdown(text), text.replace("<", "&lt;").replace(">", "&gt;"));
});

test("rich-text editor wrappers keep labels and line breaks readable", () => {
  const html = "<div><h2><i><b>What</b></i><i>you</i><i>do</i></h2>" +
    "<p><strong>Our team<br><br></strong>Remote<br>US only<br><br></p>" +
    "<p><b><strong>Role:</strong></b>Engineer</p></div>";
  const expected = "## What you do\n\n**Our team**\n\nRemote\\\nUS only\n\n**Role:** Engineer";
  assert.equal(htmlToMarkdown(html), expected);
  assert.equal(htmlToMarkdown(escapeText(escapeText(html))), expected);
});

test("descriptions discard bad links and images while preserving valid link destinations", () => {
  const html = '<p><a href="/relative">Local</a> <a href="data:text/html,test">Data</a> ' +
    '<a href="https://example.com/a file(2)">Policy</a> <a href="mailto:jobs@example.com">Apply</a>' +
    '<img src="https://example.com/pixel"></p>';
  assert.equal(htmlToMarkdown(html),
    "Local Data [Policy](https://example.com/a%20file\\(2\\)) [Apply](mailto:jobs@example.com)");
});
