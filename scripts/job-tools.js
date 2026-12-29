// "Go" needs programming context or a neighboring language in a list.
const language = "(?:python|rust|java|ruby|javascript|typescript|bash|powershell|sql|c\\+\\+)";
// Import summaries can flatten neighboring bullets to "Python Go deep...".
// Require list punctuation or a conjunction between language names.
const separator = "(?:[,/]\\s*(?:(?:and|or)\\s+)?|\\s+(?:and|or)\\s+)";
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
  // Strip emphasis next to text (e.g. **Python**, **Go**) but keep standalone
  // bullet markers and field boundaries between unrelated phrases.
  const text = [title, summary, body].join(" | ").replace(/(?<=\S)[*_`]+|[*_`]+(?=\S)/g, "");
  return TOOL_RULES.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
}

module.exports = { extractJobTools };
