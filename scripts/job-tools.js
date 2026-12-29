// "Go" needs programming context or a neighboring language in a list.
const language = "(?:python|rust|java|ruby|javascript|typescript|bash|powershell|sql|c\\+\\+)";
const separator = "(?:[,/]\\s*|\\s+)(?:(?:and|or)\\s+)?";
const goPattern = new RegExp([
  "\\bgolang\\b",
  "\\bgo (?:programming|developer|engineer|language|code)\\b",
  "\\b(?:written|coding|programming|proficient) in go\\b",
  "\\b" + language + separator + "go\\b",
  "\\bgo" + separator + language + "\\b"
].join("|"), "i");

// Treat tool names as words. Substrings such as "trust" and "jeopardize"
// otherwise appear as Rust and OPA in the job index.
const TOOL_RULES = [
  ["Python", /\bpython\b/i],
  ["Terraform", /\bterraform\b/i],
  ["OPA/Rego", /\b(?:rego|open policy agent|opa)\b/i],
  ["SQL", /\b(?:sql|postgresql|mysql|sqlite)\b/i],
  ["Bash", /\b(?:bash|shell scripting)\b/i],
  ["JavaScript", /\b(?:javascript|node\.?js)\b/i],
  ["Go", goPattern],
  ["PowerShell", /\bpowershell\b/i],
  ["OSCAL", /\boscal\b/i],
  ["Rust", /\brust\b/i]
];

function extractJobTools({ title, summary, body }) {
  // Saved descriptions use Markdown. Keep adjacent language names together
  // when the source emphasized each item (e.g. **Python**, **Go**).
  const text = [title, summary, body].join(" ").replace(/[*_`]+/g, "");
  return TOOL_RULES.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
}

module.exports = { extractJobTools };
