const fs = require("fs/promises");
const path = require("path");
const { decodeHTMLStrict } = require("entities");
const TurndownService = require("turndown");
const { greenhouseBoards: catalogGreenhouseBoards, ashbyBoards: catalogAshbyBoards, workableBoards: catalogWorkableBoards, leverBoards: catalogLeverBoards, ripplingBoards: catalogRipplingBoards, boardCompanyNames } = require("./job-board-sources");

const ROOT = process.cwd();
const IMPORT_ROOT = path.join(ROOT, "jobs", "imported");
const USER_AGENT = "GRC Engineer Directory Job Importer/1.0 (+https://directory.grcengclub.com)";

const FRAMEWORK_RULES = [
  ["FedRAMP", ["fedramp", "govramp", "state ramp", "state-ramp"]],
  ["SOC 2", ["soc 2", "soc2"]],
  ["ISO 27001", ["iso 27001", "iso27001"]],
  ["ISO 42001", ["iso 42001", "iso42001"]],
  ["NIST 800-53", ["nist 800-53", "800-53"]],
  ["NIST 800-171", ["nist 800-171", "800-171"]],
  ["NIST CSF", ["nist csf", "cybersecurity framework"]],
  ["NIST RMF", ["nist rmf", "risk management framework"]],
  ["NIST AI RMF", ["ai rmf", "nist ai rmf"]],
  ["PCI-DSS", ["pci", "pci-dss", "payment card industry"]],
  ["HIPAA", ["hipaa"]],
  ["GDPR", ["gdpr"]],
  ["CCPA", ["ccpa"]],
  ["CMMC", ["cmmc"]],
  ["CJIS", ["cjis"]],
  ["HITRUST", ["hitrust"]]
];

const LANGUAGE_RULES = [
  ["Python", ["python"]],
  ["Terraform", ["terraform"]],
  ["OPA/Rego", ["rego", "open policy agent", "opa"]],
  ["SQL", ["sql"]],
  ["Bash", ["bash", "shell scripting"]],
  ["JavaScript", ["javascript", "node.js", "nodejs"]],
  ["Go", ["golang", " go ", "go/"]],
  ["PowerShell", ["powershell"]],
  ["OSCAL", ["oscal"]],
  ["Rust", ["rust"]]
];

const SPECIALIZATION_RULES = [
  ["Compliance Automation", ["grc", "compliance", "controls", "control testing", "continuous controls", "audit readiness", "security compliance"]],
  ["Risk Management", ["risk", "risk register", "risk assessment", "third-party risk"]],
  ["Security Governance", ["policy", "governance", "governance risk", "governance, risk", "control framework"]],
  ["Audit & Assurance", ["audit", "assurance", "sox", "evidence collection"]],
  ["Cloud Security", ["aws", "azure", "gcp", "cloud security", "kubernetes", "container security"]],
  ["Identity & Access Management", ["iam", "identity", "access management", "okta", "entra", "sso", "privileged access"]],
  ["Privacy", ["privacy", "data protection", "gdpr", "ccpa"]],
  ["Security Architecture", ["security architecture", "secure design", "threat modeling"]],
  ["Security Operations", ["soc", "security operations", "siem", "detection", "monitoring"]],
  ["Incident Response", ["incident response", "forensics", "breach"]],
  ["Third-Party Risk", ["vendor risk", "third-party risk", "supplier risk"]],
  ["Vulnerability Management", ["vulnerability", "patch management", "exposure management"]],
  ["AI Governance", ["ai governance", "model governance", "responsible ai"]],
  ["Cloud Governance", ["cloud governance", "cloud controls"]],
  ["DevSecOps", ["devsecops", "cicd security", "pipeline security"]],
  ["Forward Deployed Engineering", ["forward deployed", "embedded engineer", "deployment engineer"]]
];

function envFlag(name, defaultValue) {
  const value = process.env[name];
  if (value === undefined) return defaultValue;
  return !["0", "false", "no"].includes(String(value).toLowerCase());
}

function splitEnv(name) {
  return String(process.env[name] || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function configuredBoards(envName, catalogBoards) {
  return [...new Set([...(catalogBoards || []), ...splitEnv(envName)])];
}

function toIsoDate(value) {
  if (!value) return new Date().toISOString().slice(0, 10);
  // USAJOBS supplies local deadlines without an offset. Keep the calendar
  // date on the posting regardless of the machine running the import.
  const unzoned = typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?$/.test(value);
  const date = new Date(unzoned ? value + "Z" : value);
  if (Number.isNaN(date.getTime())) return new Date().toISOString().slice(0, 10);
  return date.toISOString().slice(0, 10);
}

function addDays(value, days) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function slugify(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function titleCaseFromSlug(value) {
  return String(value || "")
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

// Greenhouse escapes the entire HTML fragment. Only unwrap encoded formatting
// tags, so literal comparisons and escaped examples in ordinary text stay text.
const HTML_TAG = /<[a-z][^>]*>/i;
const ENCODED_FORMATTING = /&(?:amp;)?(?:lt|#60|#x3c);(?:div|section|article|p|h[1-6]|ul|ol|li|br|blockquote|table|strong|b|span|a)\b/i;

function jobHtml(value) {
  let html = String(value || "").trim();
  for (let i = 0; i < 2 && !HTML_TAG.test(html) && ENCODED_FORMATTING.test(html); i++) {
    html = decodeHTMLStrict(html);
  }
  return html;
}

function stripHtml(value) {
  const text = jobHtml(value)
    .replace(/<(script|style|iframe|object|template)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->|<\/?[a-z][^>]*>/gi, " ");
  return decodeHTMLStrict(text).replace(/\s+/g, " ").trim();
}

const jobMarkdown = new TurndownService({
  headingStyle: "atx",
  bulletListMarker: "-"
});

// Never carry embeds, tracking images or executable links into the job page.
jobMarkdown.addRule("discard", {
  filter: ["script", "style", "iframe", "object", "embed", "template", "svg", "img", "noscript"],
  replacement: () => ""
});
jobMarkdown.addRule("link", {
  filter: "a",
  replacement(content, node) {
    const href = (node.getAttribute("href") || "").trim();
    if (!/^(?:https?:\/\/|mailto:)/i.test(href) || !URL.canParse(href)) return content;
    const url = new URL(href).href.replace(/[()]/g, "\\$&");
    return content ? "[" + content + "](" + url + ")" : url;
  }
});

// Rich-text editors often nest emphasis or split a label across adjacent
// spans. Keep breaks and heading markers outside the Markdown delimiters.
jobMarkdown.addRule("emphasis", {
  filter: ["strong", "b", "em", "i"],
  replacement(content, node) {
    const text = content.trim();
    const next = node.nextSibling;
    const adjacent = next?.matches?.("b,strong,i,em");
    const needsSpace = /^[\p{L}\p{N}]/u.test(next?.textContent || "") &&
      (/[.!?:●]$/.test(text) || (adjacent && /[\p{L}\p{N}]$/u.test(text)));
    const gap = needsSpace && !/\s$/.test(node.textContent) ? " " : "";
    if (!text || adjacent || content.includes("\n\n") || node.parentNode.closest("h1,h2,h3,h4,h5,h6,b,strong,i,em")) {
      return content + gap;
    }
    const marker = /^(B|STRONG)$/.test(node.nodeName) ? "**" : "_";
    return content.replace(text, () => marker + text + marker) + gap;
  }
});

function htmlToMarkdown(value) {
  const html = jobHtml(value);
  // Plain text feeds already have useful paragraph breaks and list markers.
  const markdown = HTML_TAG.test(html)
    ? jobMarkdown.turndown(html)
      // Preserve hard breaks without leaving trailing spaces in generated files.
      .replace(/^[ \t]+$/gm, "")
      .replace(/ {2}\n(?!\n)/g, "\\\n")
    : decodeHTMLStrict(html).replace(/>/g, "&gt;");
  return markdown
    .replace(/</g, "&lt;")
    .replace(/\u00a0/g, " ")
    .replace(/\r/g, "")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function normalizeJobType(value) {
  const normalized = String(value || "").trim();
  if (!normalized) return "Full-time";
  if (normalized === "FullTime") return "Full-time";
  if (normalized === "PartTime") return "Part-time";
  if (/salaried.*full|full.*time/i.test(normalized)) return "Full-time";
  if (/salaried.*part|part.*time/i.test(normalized)) return "Part-time";
  if (normalized === "SALARIED_FT") return "Full-time";
  if (normalized === "SALARIED_PT") return "Part-time";
  return normalized;
}

function excerpt(value, maxLength) {
  const cleaned = stripHtml(value);
  if (cleaned.length <= maxLength) return cleaned;
  return cleaned.slice(0, maxLength).replace(/\s+\S*$/, "") + "...";
}

function collectMatches(text, rules, maxItems) {
  const normalized = " " + String(text || "").toLowerCase() + " ";
  const matches = rules
    .filter((rule) => rule[1].some((keyword) => normalized.includes(String(keyword).toLowerCase())))
    .map((rule) => rule[0]);

  return [...new Set(matches)].slice(0, maxItems || matches.length);
}

function includesAny(text, terms) {
  const normalized = String(text || "").toLowerCase();
  return terms.some((term) => normalized.includes(term));
}

const BLOCKED_TITLE_TERMS = [
  "marketing", "social media", "payroll", "clinical",
  "biology", "nutrition", "civil", "commercial",
  "account executive", "customer success", "deal desk", "sales",
  "content", "psychologist", "scientist", "intern",
  "recruiter", "talent", "legal counsel"
];

const NON_SECURITY_COMPLIANCE_TITLE_TERMS = [
  "trade compliance",
  "export compliance",
  "import compliance",
  "customs compliance",
  "good manufacturing practice",
  "good clinical practice",
  "good laboratory practice",
  "gmp compliance",
  "glp compliance"
];

// "pre-sales" contains "sales", but a GRC pre-sales title is still a GRC role.
// Strip that token before the block list so generic sales titles stay blocked.
function titleWithoutPresales(title) {
  return String(title || "").toLowerCase().replace(/\bpre[\s-]?sales\b/g, " ");
}

function titleIsBlocked(title) {
  const titleText = titleWithoutPresales(title);
  return BLOCKED_TITLE_TERMS.some(function(term) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp("\\b" + escaped + "\\b", "i").test(titleText);
  });
}

function titleIsNonSecurityCompliance(title) {
  const titleText = String(title || "").toLowerCase();
  if (/\bgxp\b/.test(titleText)) return true;
  return includesAny(titleText, NON_SECURITY_COMPLIANCE_TITLE_TERMS);
}

// Forward-deployed titles match almost every defense and AI board. Keep one
// only when the title itself also names GRC, compliance, or security assurance.
function titleIsUnqualifiedForwardDeployed(title) {
  const titleText = String(title || "").toLowerCase();
  if (!/\bforward[\s-]+deployed\b/.test(titleText)) return false;
  return !(/\bgrc\b/.test(titleText)
    || /\bcompliance\b/.test(titleText)
    || /\bsecurity[\s-]assurance\b/.test(titleText));
}

function titleHasIssoOrIssm(titleText) {
  return /\b(?:isso|issm)\b/.test(titleText)
    || includesAny(titleText, [
      "information system security officer",
      "information system security manager",
      "information systems security officer",
      "information systems security manager"
    ]);
}

function titleHasStrongGrcSignal(titleText) {
  return titleHasIssoOrIssm(titleText)
    || includesAny(titleText, ["ai governance", "responsible ai", "model governance"]);
}

// Series 2210 is the federal IT family. Accept it only when the title is an
// IT or cyber role and the posting also carries an assurance term.
function relevantFederal2210(title, text) {
  const full = [title, text].join(" ").toLowerCase();
  if (!/\b2210\b/.test(full)) return false;
  const titleText = String(title || "").toLowerCase();
  if (!/\b(?:it specialist|information technology|cybersecurity|cyber security|infosec|information system)\b/.test(titleText)) {
    return false;
  }
  const hits = ["fedramp", "rmf", "isso", "issm", "grc", "800-53", "cmmc", "authorization", "nist"]
    .filter(function(term) { return full.includes(term); });
  return hits.length >= 2;
}

function boardCompanyName(token) {
  if (boardCompanyNames && boardCompanyNames[token]) return boardCompanyNames[token];
  return titleCaseFromSlug(token);
}

function countMatches(text, terms) {
  const normalized = String(text || "").toLowerCase();
  return terms.reduce((count, term) => count + (normalized.includes(term) ? 1 : 0), 0);
}

function looksRelevant(title, text) {
  const titleText = String(title || "").toLowerCase();
  const fullText = [titleText, String(text || "").toLowerCase()].join(" ");
  if (titleIsBlocked(titleText)) return false;
  if (titleIsNonSecurityCompliance(titleText)) return false;
  if (titleIsUnqualifiedForwardDeployed(titleText)) return false;
  if (relevantFederal2210(titleText, fullText)) return true;
  const directRolelessSignals = [
    "grc",
    "governance, risk & compliance",
    "governance, risk and compliance",
    "governance risk & compliance",
    "governance risk and compliance",
    "governance risk compliance",
    "security compliance",
    "security & compliance",
    "security and compliance",
    "security risk & compliance",
    "security risk and compliance",
    "risk & compliance automation",
    "risk and compliance automation",
    "compliance automation",
    "fedramp",
    "rmf",
    "it governance",
    "governance and trust",
    "trust and compliance",
    "it grc",
    "grc platform",
    "grc platforms",
    "grc system",
    "grc systems",
    "grc automation",
    "ai governance",
    "responsible ai",
    "model governance",
    "security assurance",
    "information system security officer",
    "information system security manager",
    "information systems security officer",
    "information systems security manager",
    "cmmc"
  ];
  const directTechnicalSignals = [
    "compliance engineer",
    "compliance analyst",
    "compliance specialist",
    "compliance lead",
    "compliance developer",
    "security compliance engineer",
    "security compliance analyst",
    "security compliance specialist",
    "security compliance lead",
    "security and compliance engineer",
    "security and compliance analyst",
    "security and compliance lead",
    "security & compliance engineer",
    "security & compliance analyst",
    "security & compliance lead",
    "risk and compliance engineer",
    "risk and compliance analyst",
    "risk & compliance engineer",
    "risk & compliance analyst",
    "technical risk and compliance engineer",
    "cloud security grc",
    "fedramp cloud security",
    "rmf cybersecurity analyst",
    "controls monitoring analyst",
    "it governance analyst"
  ];
  const adjacentSecuritySignals = [
    "security risk",
    "cyber risk",
    "security governance",
    "security trust",
    "governance and trust",
    "programs & controls",
    "programs and controls",
    "security controls",
    "controls monitoring",
    "controls assurance",
    "security authorization",
    "authorization specialist",
    "authorization engineer",
    "technology risk",
    "it risk",
    "privacy compliance",
    "privacy engineering",
    "fedramp program",
    "infosec"
  ];
  const grcContextTerms = [
    "grc", "governance", "risk", "compliance", "control",
    "controls", "control monitoring", "continuous controls",
    "control validation", "evidence", "evidence collection",
    "evidence automation", "audit", "audit readiness",
    "risk assessment", "risk register", "risk management",
    "policy", "policies", "procedures", "security assurance",
    "customer security assurance", "third-party risk",
    "vendor risk", "least privilege", "identity governance",
    "iam", "access review", "privacy", "fedramp", "soc 2",
    "soc2", "iso 27001", "iso27001", "hitrust", "tisax",
    "nist", "rmf", "800-53", "800-171", "cmmc", "pci",
    "hipaa", "gdpr", "ccpa", "continuous compliance",
    "automation", "control automation", "compliance as code",
    "drata", "vanta", "viso trust", "oscal", "python",
    "powershell", "snowflake", "databricks", "api",
    "isso", "issm", "infosec", "information system security",
    "ai governance", "responsible ai"
  ];
  const frameworkTerms = [
    "fedramp", "soc 2", "soc2", "iso 27001", "iso27001",
    "hitrust", "nist", "rmf", "800-53", "800-171",
    "cmmc", "pci", "hipaa", "gdpr", "ccpa", "tisax"
  ];
  const automationTerms = [
    "automation", "continuous compliance", "control automation",
    "evidence automation", "compliance as code", "api",
    "python", "powershell", "snowflake", "databricks", "oscal"
  ];

  const hasDirectRolelessSignal = includesAny(titleText, directRolelessSignals) || titleHasIssoOrIssm(titleText);
  const hasDirectTechnicalSignal = includesAny(titleText, directTechnicalSignals);
  const hasAdjacentSecuritySignal = includesAny(titleText, adjacentSecuritySignals) || /\b2210\b/.test(titleText);

  if (!hasDirectRolelessSignal && !hasDirectTechnicalSignal && !hasAdjacentSecuritySignal) return false;

  const grcSignals = countMatches(fullText, grcContextTerms);
  if (titleHasStrongGrcSignal(titleText)) return grcSignals >= 1;

  const frameworkSignals = countMatches(fullText, frameworkTerms);
  const automationSignals = countMatches(fullText, automationTerms);

  if (hasDirectTechnicalSignal) {
    return grcSignals >= 2;
  }

  if (hasAdjacentSecuritySignal) {
    return grcSignals >= 4 || (grcSignals >= 3 && (frameworkSignals >= 1 || automationSignals >= 1));
  }

  return grcSignals >= 3 || (grcSignals >= 2 && (frameworkSignals >= 1 || automationSignals >= 1));
}

function titleMayBeRelevant(title) {
  if (titleIsBlocked(title)) return false;
  if (titleIsNonSecurityCompliance(title)) return false;
  if (titleIsUnqualifiedForwardDeployed(title)) return false;
  const t = String(title || "").toLowerCase();
  if (titleHasIssoOrIssm(t) || /\b2210\b/.test(t) || /\binfosec\b/.test(t)) return true;
  const signals = [
    "grc", "governance", "compliance", "fedramp", "rmf",
    "risk management", "risk & compliance", "risk and compliance",
    "security compliance", "security & compliance", "security and compliance",
    "compliance automation", "it governance", "trust and compliance",
    "compliance engineer", "compliance analyst", "compliance specialist",
    "compliance lead", "compliance manager", "compliance developer",
    "controls monitoring", "controls assurance",
    "security authorization", "authorization specialist", "authorization engineer",
    "security risk", "cyber risk", "security governance",
    "security trust", "security controls", "technology risk",
    "it risk", "privacy compliance", "privacy engineering",
    "assessor", "cmmc", "audit", "vendor risk", "third-party risk",
    "security assurance", "nist", "soc 2", "soc2", "iso 27001", "hipaa",
    "ai governance", "responsible ai", "model governance",
    "information system security"
  ];
  return includesAny(t, signals);
}

// Imported descriptions are untrusted. Eleventy evaluates Nunjucks syntax in
// Markdown files, so neutralize opening delimiters before writing any field.
function escapeTemplateSyntax(value) {
  return String(value || "")
    .replace(/</g, "&lt;")
    .replace(/\{\{/g, "&#123;&#123;")
    .replace(/\{%/g, "&#123;%")
    .replace(/\{#/g, "&#123;#");
}

function yamlString(value) {
  return JSON.stringify(escapeTemplateSyntax(value));
}

function yamlList(key, values) {
  if (!values || !values.length) return key + ": []";
  return key + ":\n" + values.map((value) => "  - " + yamlString(value)).join("\n");
}

function formatCompensation(min, max, currency) {
  if (!min && !max) return "";
  const fmt = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency || "USD",
    maximumFractionDigits: 0
  });

  const minValue = min ? fmt.format(min) : "";
  const maxValue = max ? fmt.format(max) : "";
  if (minValue && maxValue) return minValue + " - " + maxValue;
  return minValue || maxValue;
}

function extractCompensation(text) {
  const plain = stripHtml(text);
  // Match: $NNN,NNN(.NN) or $NNNk, optional currency, separator, then same pattern
  const pattern = /\$\s*([\d,]+(?:\.\d{1,2})?)\s*([kK])?\s*(?:USD|CAD|EUR|GBP)?\s*(?:-|–|—|\bto\b|\band\b)\s*\$\s*([\d,]+(?:\.\d{1,2})?)\s*([kK])?\s*(?:USD|CAD|EUR|GBP)?/;
  const match = plain.match(pattern);
  if (!match) return "";

  let min = parseFloat(match[1].replace(/,/g, ""));
  let max = parseFloat(match[3].replace(/,/g, ""));
  if (match[2]) min *= 1000;
  if (match[4]) max *= 1000;

  if (min < 20000 || max < 20000 || max > 2000000) return "";
  if (max < min) return "";

  const currencyMatch = plain.slice(match.index, match.index + match[0].length + 20).match(/\b(CAD|EUR|GBP)\b/);
  const currency = currencyMatch ? currencyMatch[1] : "USD";

  return formatCompensation(min, max, currency);
}

function serializeJob(job) {
  const frontmatter = [
    "---",
    "title: " + yamlString(job.title),
    "company: " + yamlString(job.company),
    "slug: " + yamlString(job.slug),
    "status: " + yamlString(job.status || "published"),
    "source: " + yamlString(job.source),
    yamlList("sources", job.sources || [job.source]),
    "source_url: " + yamlString(job.source_url),
    "role_url: " + yamlString(job.role_url || job.apply_url),
    "apply_url: " + yamlString(job.apply_url),
    "posted_date: " + yamlString(job.posted_date),
    "expires_date: " + yamlString(job.expires_date),
    "location: " + yamlString(job.location),
    yamlList("work_modes", job.work_modes),
    yamlList("job_types", job.job_types),
    yamlList("specializations", job.specializations),
    yamlList("frameworks", job.frameworks),
    yamlList("languages", job.languages),
    "compensation: " + yamlString(job.compensation || ""),
    "summary: " + yamlString(job.summary || "")
  ];
  if (job.job_posting_schema === false) frontmatter.push("job_posting_schema: false");
  if (job.noindex) frontmatter.push("noindex: true");
  frontmatter.push(
    "---",
    "",
    escapeTemplateSyntax(job.body || "No description was provided by the upstream source.")
  );

  return frontmatter.join("\n") + "\n";
}

async function fetchJson(url, headers) {
  return fetchJsonStatus(url, headers);
}

// Throws on network errors and non-OK HTTP, after one 429 retry. Callers that
// must fail soft catch this and log a warning instead of aborting the import.
async function fetchJsonStatus(url, headers) {
  async function once() {
    let response;
    try {
      response = await fetch(url, {
        headers: Object.assign({
          "User-Agent": USER_AGENT,
          "Accept": "application/json"
        }, headers || {})
      });
    } catch (error) {
      throw new Error("Network error for " + url + ": " + (error.message || error));
    }
    return response;
  }

  let response = await once();
  if (response.status === 429) {
    const retryAfter = Number(response.headers && response.headers.get && response.headers.get("retry-after"));
    const delayMs = Number.isFinite(retryAfter) && retryAfter > 0
      ? Math.min(retryAfter * 1000, 20000)
      : 2000;
    console.warn("[retry] 429 for " + url + "; waiting " + delayMs + "ms");
    await sleep(delayMs);
    response = await once();
  }

  if (!response.ok) {
    throw new Error("Request failed: " + response.status + " " + (response.statusText || "") + " for " + url);
  }

  return response.json();
}

function sleep(ms) {
  return new Promise(function(resolve) { setTimeout(resolve, ms); });
}

// Like fetchJson, but retries 429/5xx responses with exponential backoff,
// honoring Retry-After when the upstream provides it. Use for APIs that
// rate-limit burst traffic (e.g. the a16z Speedrun detail endpoint).
async function fetchJsonWithRetry(url, headers, attempts) {
  const maxAttempts = attempts || 4;
  let lastError = null;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const response = await fetch(url, {
      headers: Object.assign({ "User-Agent": USER_AGENT }, headers || {})
    });
    if (response.ok) return response.json();
    lastError = new Error("Request failed: " + response.status + " " + response.statusText + " for " + url);
    const retryable = response.status === 429 || response.status >= 500;
    if (!retryable || attempt === maxAttempts - 1) throw lastError;
    const retryAfter = Number(response.headers.get("retry-after"));
    const delayMs = Number.isFinite(retryAfter) && retryAfter > 0
      ? Math.min(retryAfter * 1000, 60000)
      : Math.min(1000 * Math.pow(2, attempt) + Math.floor(Math.random() * 250), 15000);
    console.warn("[retry] " + response.status + " for " + url
      + "; waiting " + delayMs + "ms (attempt " + (attempt + 1) + "/" + maxAttempts + ")");
    await sleep(delayMs);
  }
  throw lastError;
}

async function fetchText(url, headers) {
  const response = await fetch(url, {
    headers: Object.assign({
      "User-Agent": USER_AGENT,
      "Accept": "text/html,application/xhtml+xml"
    }, headers || {})
  });

  if (!response.ok) {
    throw new Error("Request failed: " + response.status + " " + response.statusText + " for " + url);
  }

  return response.text();
}

async function resetDir(dir) {
  await fs.rm(dir, { recursive: true, force: true });
  await fs.mkdir(dir, { recursive: true });
}

async function writeImportedJobs(sourceKey, jobs) {
  const dir = path.join(IMPORT_ROOT, sourceKey);
  await resetDir(dir);

  for (const job of jobs) {
    const filePath = path.join(dir, job.slug + ".md");
    await fs.writeFile(filePath, serializeJob(job), "utf8");
  }
}

function buildNormalizedJob(job) {
  const content = [job.title, job.company, job.location, job.summary, job.body].join(" ");
  const specializations = job.specializations && job.specializations.length
    ? job.specializations
    : collectMatches(content, SPECIALIZATION_RULES, 4);
  const frameworks = collectMatches(content, FRAMEWORK_RULES, 5);
  const languages = collectMatches(content, LANGUAGE_RULES, 5);

  const compensation = job.compensation || extractCompensation(job.body || "");

  return Object.assign({}, job, {
    specializations,
    frameworks,
    languages,
    compensation,
    summary: excerpt(job.summary || job.body || "", 180)
  });
}

function normalizeRemoteOkJob(job) {
  const body = htmlToMarkdown(job.description || "");
  const summary = stripHtml(job.description || "");
  const text = [job.position, job.company, body, (job.tags || []).join(" ")].join(" ");
  if (!looksRelevant(job.position, text)) return null;

  const postedDate = toIsoDate(job.date || job.date_iso || Date.now());
  const slug = slugify(["remoteok", job.company, job.position].join("-"));
  if (!slug) return null;

  return buildNormalizedJob({
    title: job.position,
    company: job.company || "Unknown company",
    slug,
    source: "Remote OK",
    sources: ["Remote OK"],
    source_url: "https://remoteok.com/json",
    role_url: job.url || job.apply_url || "",
    apply_url: job.apply_url || job.url || "",
    posted_date: postedDate,
    expires_date: addDays(postedDate, 30),
    location: job.location || "Remote",
    work_modes: ["Remote"],
    job_types: [normalizeJobType(job.employment_type)],
    compensation: formatCompensation(job.salary_min, job.salary_max, "USD"),
    summary,
    body: body
  });
}

function normalizeGreenhouseJob(boardToken, job) {
  const summary = stripHtml(job.content || "");
  const text = [job.title, summary, job.location && job.location.name, boardToken].join(" ");
  if (!looksRelevant(job.title, text)) return null;

  const postedDate = toIsoDate(job.updated_at);
  const slug = slugify(["greenhouse", boardToken, job.id, job.title].join("-"));

  return buildNormalizedJob({
    title: job.title,
    company: boardCompanyName(boardToken),
    slug,
    source: "Greenhouse",
    sources: ["Greenhouse"],
    source_url: "https://boards-api.greenhouse.io/v1/boards/" + boardToken + "/jobs?content=true",
    role_url: job.absolute_url || "",
    apply_url: job.absolute_url || "",
    posted_date: postedDate,
    expires_date: addDays(postedDate, 30),
    location: (job.location && job.location.name) || "Remote",
    work_modes: /remote/i.test(summary + " " + ((job.location && job.location.name) || "")) ? ["Remote"] : ["Hybrid / On-site"],
    job_types: ["Full-time"],
    summary,
    body: htmlToMarkdown(job.content || "")
  });
}

function normalizeAshbyJob(boardName, job) {
  const rawDescription = job.descriptionHtml || job.descriptionPlain || "";
  const summary = stripHtml(rawDescription);
  const text = [job.title, job.jobTitle, job.location, summary, boardName].join(" ");
  if (!looksRelevant(job.title || job.jobTitle, text)) return null;

  // The Ashby posting API names this field `publishedAt`; reading only
  // `publishedDate` stamped every Ashby listing with the import date.
  const postedDate = toIsoDate(job.publishedAt || job.publishedDate || job.updatedAt || Date.now());
  const slug = slugify(["ashby", boardName, job.id || job.jobId || job.title].join("-"));
  const location = job.location || (job.primaryLocation && job.primaryLocation.label) || "Remote";

  return buildNormalizedJob({
    title: job.title || job.jobTitle,
    company: boardCompanyName(boardName),
    slug,
    source: "Ashby",
    sources: ["Ashby"],
    source_url: "https://api.ashbyhq.com/posting-api/job-board/" + boardName + "?includeCompensation=true",
    role_url: job.jobUrl || job.absoluteUrl || "",
    apply_url: job.applyUrl || job.jobUrl || job.absoluteUrl || "",
    posted_date: postedDate,
    expires_date: addDays(postedDate, 30),
    location,
    work_modes: /remote/i.test([location, summary].join(" ")) ? ["Remote"] : ["Hybrid / On-site"],
    job_types: [normalizeJobType(job.employmentType)],
    compensation: job.compensation && job.compensation.summary ? job.compensation.summary : "",
    summary,
    body: htmlToMarkdown(rawDescription)
  });
}

function safeHttpUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";

  try {
    const url = new URL(raw);
    return ["http:", "https:"].includes(url.protocol) ? url.toString() : "";
  } catch (_error) {
    return "";
  }
}

function canonicalizeApplyUrl(value) {
  const raw = safeHttpUrl(value);
  if (!raw) return "";

  try {
    const url = new URL(raw);
    const trackingParameters = /^(?:utm_.+|ref|referrer|source|src|gh_src|lever-source|tracking|trk)$/i;
    [...url.searchParams.keys()].forEach(function(key) {
      if (trackingParameters.test(key)) url.searchParams.delete(key);
    });
    url.searchParams.sort();
    url.hash = "";
    url.pathname = url.pathname.replace(/\/+$/, "") || "/";
    return url.toString().replace(/\/$/, "");
  } catch (_error) {
    return "";
  }
}

function extractApplyUrlFromJobFile(content) {
  const frontmatter = String(content || "").match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!frontmatter) return "";

  const match = frontmatter[1].match(/^apply_url:\s*(.+)$/m);
  if (!match) return "";

  let value = match[1].trim();
  try {
    value = JSON.parse(value);
  } catch (_error) {
    value = value.replace(/^['"]|['"]$/g, "");
  }
  return canonicalizeApplyUrl(value);
}

function mergeSpeedrunCandidates(payloads) {
  const candidates = [];
  const seen = new Set();

  (payloads || []).forEach(function(payload) {
    const jobs = payload && Array.isArray(payload.jobs) ? payload.jobs : [];
    jobs.forEach(function(job) {
      const id = String(job && job.id || "");
      if (!id || seen.has(id) || !titleMayBeRelevant(job.title)) return;
      seen.add(id);
      candidates.push(job);
    });
  });

  return candidates;
}

function speedrunLooksRelevant(title, text) {
  const titleText = String(title || "").toLowerCase();
  const fullText = String(text || "").toLowerCase();
  const nonGrcTitleTerms = [
    "cost accounting", "blockchain compliance", "import compliance",
    "export compliance", "trade compliance", "marine compliance",
    "aviation compliance", "product compliance", "quality compliance",
    "tax compliance", "environmental compliance", "safety compliance",
    "regulatory affairs", "kyc", "aml", "anti-money laundering"
  ];
  if (includesAny(titleText, nonGrcTitleTerms)) return false;
  if (titleIsNonSecurityCompliance(titleText)) return false;
  if (!looksRelevant(title, text)) return false;

  const technicalTitleSignals = [
    "grc", "security compliance", "security & compliance",
    "security and compliance", "security governance", "technology risk",
    "cyber risk", "privacy engineering", "privacy compliance",
    "controls assurance", "security assurance", "third-party risk",
    "vendor risk", "risk and compliance", "risk & compliance",
    "it compliance", "compliance automation", "fedramp", "cmmc"
  ];
  const technicalContentPhrases = [
    "governance, risk", "governance risk",
    "information security", "cybersecurity", "security program",
    "security compliance", "security controls", "third-party risk",
    "vendor risk", "customer trust", "trust center", "audit evidence",
    "evidence collection", "identity and access", "identity & access"
  ];
  const frameworkOrToolSignal = /\b(?:grc|nist|fedramp|cmmc|hipaa|gdpr|drata|vanta)\b|\bsoc\s*2\b|\biso\s*27001\b|\bpci(?:\s|-)?dss\b/i;

  return includesAny(titleText, technicalTitleSignals)
    || includesAny(fullText, technicalContentPhrases)
    || frameworkOrToolSignal.test(fullText);
}

function normalizeSpeedrunJob(listing, detail) {
  const data = detail || {};
  if (data.status && data.status !== "open") return null;

  const title = data.title || listing.title;
  const company = data.company || listing.company || "Unknown company";
  const location = data.location || listing.location || "Remote";
  const rawDescription = data.description_text || "";
  const body = htmlToMarkdown(rawDescription);
  const text = [title, company, location, body].join(" ");
  if (!speedrunLooksRelevant(title, text)) return null;

  const id = String(data.id || listing.id || "");
  const postedDate = toIsoDate(data.published_at || listing.published_at || Date.now());
  const roleUrl = safeHttpUrl(listing.url)
    || safeHttpUrl(data.url)
    || safeHttpUrl(data.apply && data.apply.url);
  if (!roleUrl) return null;
  const slug = slugify(["speedrun", company, id.slice(0, 8), title].join("-")).slice(0, 120);
  if (!slug) return null;

  return buildNormalizedJob({
    title,
    company,
    slug,
    source: "a16z Speedrun",
    sources: ["a16z Speedrun"],
    source_url: "https://speedrun-talent-network.com/api/v1/jobs",
    role_url: roleUrl,
    apply_url: roleUrl,
    posted_date: postedDate,
    expires_date: addDays(postedDate, 30),
    location,
    work_modes: (data.remote || listing.remote || /remote/i.test(String(data.workplace_type || listing.workplace_type || "")))
      ? ["Remote"]
      : ["Hybrid / On-site"],
    job_types: [normalizeJobType(data.employment_type || listing.employment_type)],
    compensation: data.comp_summary || formatCompensation(data.comp_min, data.comp_max, data.comp_currency || "USD"),
    summary: rawDescription,
    body
  });
}

const SPEEDRUN_API_BASE = "https://speedrun-talent-network.com/api/v1";
const SPEEDRUN_SEARCH_TERMS = [
  "compliance",
  "grc",
  "security governance",
  "technology risk",
  "third-party risk",
  "vendor risk",
  "security assurance",
  "privacy engineering",
  "fedramp",
  "cmmc",
  "controls assurance"
];

async function collectSpeedrunJobs(fetcher, options) {
  const settings = options || {};
  const searchTerms = settings.searchTerms || SPEEDRUN_SEARCH_TERMS;
  const pagesPerTerm = settings.pagesPerTerm || 2;
  const existingApplyUrls = settings.existingApplyUrls || new Set();
  const seenApplyUrls = new Set(existingApplyUrls);
  const searchRequests = [];
  searchTerms.forEach(function(term) {
    for (let page = 0; page < pagesPerTerm; page++) {
      const url = new URL(SPEEDRUN_API_BASE + "/jobs");
      url.searchParams.set("q", term);
      url.searchParams.set("sort", "rel");
      url.searchParams.set("page", String(page));
      url.searchParams.set("source", "grcengclub");
      searchRequests.push(url.toString());
    }
  });
  const payloads = (await Promise.all(searchRequests.map(function(url) {
    return fetcher(url).catch(function(error) {
      console.warn("[speedrun] failed search " + url + ": " + error.message);
      return null;
    });
  }))).filter(Boolean);
  if (searchRequests.length && payloads.length === 0) {
    throw new Error("All Speedrun search requests failed");
  }
  const candidates = mergeSpeedrunCandidates(payloads);
  const imported = [];
  // Small batches + a pause between them: the Speedrun detail endpoint
  // rate-limits bursts (429), which once silently zeroed out this source.
  const batchSize = settings.batchSize || 2;
  const batchDelayMs = settings.batchDelayMs === undefined ? 500 : settings.batchDelayMs;
  let detailFailures = 0;

  for (let i = 0; i < candidates.length; i += batchSize) {
    if (i > 0 && batchDelayMs > 0) await sleep(batchDelayMs);
    const batch = candidates.slice(i, i + batchSize);
    const details = await Promise.all(batch.map(function(listing) {
      const detailUrl = SPEEDRUN_API_BASE + "/jobs/" + encodeURIComponent(listing.id) + "?source=grcengclub";
      return fetcher(detailUrl).catch(function(error) {
        console.warn("[speedrun] failed to fetch detail for " + listing.id + ": " + error.message);
        detailFailures += 1;
        return null;
      });
    }));

    details.forEach(function(payload, index) {
      if (!payload || !payload.job) return;
      const detail = payload.job;
      const upstreamApplyUrl = canonicalizeApplyUrl(detail.apply && detail.apply.url);
      if (upstreamApplyUrl && seenApplyUrls.has(upstreamApplyUrl)) return;
      const normalized = normalizeSpeedrunJob(batch[index], detail);
      if (normalized) {
        imported.push(normalized);
        if (upstreamApplyUrl) seenApplyUrls.add(upstreamApplyUrl);
      }
    });
  }

  if (candidates.length > 0 && imported.length === 0 && detailFailures > 0) {
    throw new Error("Speedrun had " + candidates.length + " candidates but every usable detail fetch failed ("
      + detailFailures + " failures); treating source as degraded instead of empty");
  }

  return imported;
}

async function importSpeedrun() {
  const existingApplyUrls = new Set();
  let entries = [];
  try {
    entries = await fs.readdir(IMPORT_ROOT, { recursive: true });
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  const files = entries.filter(function(entry) {
    const normalized = String(entry).replace(/\\/g, "/");
    return normalized.endsWith(".md") && !normalized.startsWith("speedrun/");
  });
  const contents = await Promise.all(files.map(function(entry) {
    return fs.readFile(path.join(IMPORT_ROOT, entry), "utf8");
  }));
  contents.forEach(function(content) {
    const applyUrl = extractApplyUrlFromJobFile(content);
    if (applyUrl) existingApplyUrls.add(applyUrl);
  });

  const jobs = await collectSpeedrunJobs(fetchJsonWithRetry, { existingApplyUrls });
  console.log("[speedrun] filtered against " + existingApplyUrls.size + " existing apply URLs");
  return jobs;
}

async function importRemoteOk() {
  const url = "https://remoteok.com/json";
  const response = await fetch(url, {
    headers: { "User-Agent": USER_AGENT }
  });
  if (!response.ok) {
    // Remote OK has had multi-hour HTTP 500 outages. Skip with a warning
    // instead of failing the run; runSource keeps existing listings when
    // this returns an empty array.
    if (response.status >= 500) {
      console.warn("[remoteok] upstream HTTP " + response.status
        + (response.statusText ? " " + response.statusText : "")
        + "; skipping this run and keeping existing listings");
      return [];
    }
    throw new Error("Request failed: " + response.status + " " + response.statusText + " for " + url);
  }
  const payload = await response.json();
  const entries = Array.isArray(payload) ? payload.slice(1) : [];
  return entries.map(normalizeRemoteOkJob).filter(Boolean);
}

// UK aggregators are discovery sources only. We retain board attribution,
// use an advertised external URL where present, and never bypass blocks/login.
const REED_GRC_SEARCH_URL = "https://www.reed.co.uk/jobs/grc-jobs?keywords=grc";

function decodeHtmlEntities(value) {
  return String(value || "")
    .replace(/&quot;/g, "\"")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ");
}

function extractNextData(html) {
  const match = String(html || "").match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/i);
  if (!match) return null;
  try {
    return JSON.parse(decodeHtmlEntities(match[1]));
  } catch (_error) {
    return null;
  }
}

function collectReedJobDetails(html) {
  const data = extractNextData(html);
  const results = data && data.props && data.props.pageProps && data.props.pageProps.searchResults;
  const groups = [results && results.jobs, results && results.promotedJobs];
  const seen = new Set();
  const details = [];
  groups.forEach(function(group) {
    (Array.isArray(group) ? group : []).forEach(function(entry) {
      const detail = entry && entry.jobDetail;
      const id = detail && String(detail.jobId || "");
      if (!id || seen.has(id)) return;
      seen.add(id);
      details.push(detail);
    });
  });
  return details;
}

function normalizeReedJob(detail) {
  const title = detail && detail.jobTitle;
  const snippet = detail && detail.jobDescriptionSnippet || "";
  const company = detail && detail.ouName || "Unknown company";
  const location = [detail && detail.displayLocationName, detail && detail.countyLocation]
    .filter(Boolean).join(", ") || "United Kingdom";
  const text = [title, company, location, snippet].join(" ");
  if (!title || !looksRelevant(title, text)) return null;

  const id = String(detail.jobId || "");
  if (!id) return null;
  const roleUrl = safeHttpUrl(detail.externalUrl)
    || "https://www.reed.co.uk/jobs/" + slugify(title) + "/" + encodeURIComponent(id);
  const postedDate = toIsoDate(detail.dateCreated || detail.displayDate);
  const salaryFrom = Number(detail.salaryFrom) || 0;
  const salaryTo = Number(detail.salaryTo) || 0;

  return buildNormalizedJob({
    title,
    company: String(company).trim(),
    slug: slugify(["reed", id, title].join("-")).slice(0, 120),
    source: "Reed",
    sources: ["Reed"],
    source_url: REED_GRC_SEARCH_URL,
    role_url: roleUrl,
    apply_url: roleUrl,
    posted_date: postedDate,
    expires_date: detail.expiryDate ? toIsoDate(detail.expiryDate) : addDays(postedDate, 30),
    location,
    work_modes: /remote/i.test(String(detail.workingOption || "")) ? ["Remote"] : ["Hybrid / On-site"],
    job_types: [detail.isPartTime && !detail.isFullTime ? "Part-time" : "Full-time"],
    compensation: salaryFrom || salaryTo ? formatCompensation(salaryFrom, salaryTo, "GBP") : "",
    summary: snippet,
    body: snippet
  });
}

async function importReed(fetcher) {
  const html = await (fetcher || fetchText)(REED_GRC_SEARCH_URL);
  return collectReedJobDetails(html).map(normalizeReedJob).filter(Boolean);
}

async function importGreenhouse() {
  const boards = configuredBoards("GREENHOUSE_BOARDS", catalogGreenhouseBoards);
  if (!boards.length) return [];

  const imported = [];
  for (const board of boards) {
    try {
      const payload = await fetchJson("https://boards-api.greenhouse.io/v1/boards/" + encodeURIComponent(board) + "/jobs?content=true");
      const jobs = Array.isArray(payload.jobs) ? payload.jobs : [];
      jobs.forEach((job) => {
        const normalized = normalizeGreenhouseJob(board, job);
        if (normalized) imported.push(normalized);
      });
    } catch (error) {
      console.warn("[greenhouse] skipped board " + board + ": " + (error.message || error));
    }
  }

  return imported;
}

async function importAshby() {
  const boards = configuredBoards("ASHBY_JOB_BOARDS", catalogAshbyBoards);
  if (!boards.length) return [];

  const imported = [];
  for (const board of boards) {
    try {
      const payload = await fetchJson("https://api.ashbyhq.com/posting-api/job-board/" + encodeURIComponent(board) + "?includeCompensation=true");
      const jobs = Array.isArray(payload.jobs) ? payload.jobs : [];
      jobs.forEach((job) => {
        const normalized = normalizeAshbyJob(board, job);
        if (normalized) imported.push(normalized);
      });
    } catch (error) {
      console.warn("[ashby] skipped board " + board + ": " + (error.message || error));
    }
  }

  return imported;
}

function normalizeWorkableJob(boardSlug, job) {
  const summary = stripHtml(job.description || "");
  const locationParts = [job.city, job.state, job.country].filter(Boolean);
  const location = locationParts.join(", ") || "Remote";
  const text = [job.title, boardSlug, location, summary].join(" ");
  if (!looksRelevant(job.title, text)) return null;

  const postedDate = toIsoDate(job.published_on || job.created_at);
  const slug = slugify(["workable", boardSlug, job.shortcode, job.title].join("-"));

  return buildNormalizedJob({
    title: job.title,
    company: titleCaseFromSlug(boardSlug),
    slug,
    source: "Workable",
    sources: ["Workable"],
    source_url: "https://apply.workable.com/" + boardSlug,
    role_url: job.url || "",
    apply_url: job.application_url || job.url || "",
    posted_date: postedDate,
    expires_date: addDays(postedDate, 30),
    location,
    work_modes: job.telecommuting ? ["Remote"] : /remote/i.test(location + " " + summary) ? ["Remote"] : ["Hybrid / On-site"],
    job_types: [normalizeJobType(job.employment_type)],
    summary,
    body: htmlToMarkdown(job.description || "")
  });
}

async function importWorkable() {
  const boards = configuredBoards("WORKABLE_BOARDS", catalogWorkableBoards);
  if (!boards.length) return [];

  const imported = [];
  for (const board of boards) {
    try {
      const payload = await fetchJson("https://www.workable.com/api/accounts/" + encodeURIComponent(board) + "?details=true");
      const jobs = Array.isArray(payload.jobs) ? payload.jobs : [];
      jobs.forEach((job) => {
        const normalized = normalizeWorkableJob(board, job);
        if (normalized) imported.push(normalized);
      });
    } catch (error) {
      console.warn("[workable] skipped board " + board + ": " + (error.message || error));
    }
  }

  return imported;
}

function normalizeLeverJob(boardSlug, job) {
  const bodyParts = [job.descriptionBody || job.description || "", job.opening || ""];
  if (Array.isArray(job.lists)) {
    job.lists.forEach((list) => {
      bodyParts.push("<h3>" + (list.text || "") + "</h3>");
      bodyParts.push((list.content || ""));
    });
  }
  bodyParts.push(job.additional || "");
  const rawHtml = bodyParts.join("\n");
  const summary = stripHtml(rawHtml);
  const location = (job.categories && job.categories.location) || job.country || "Remote";
  const text = [job.text, boardSlug, location, summary].join(" ");
  if (!looksRelevant(job.text, text)) return null;

  const postedDate = toIsoDate(job.createdAt);
  const slug = slugify(["lever", boardSlug, job.id, job.text].join("-")).slice(0, 120);

  const compensation = job.salaryRange
    ? formatCompensation(job.salaryRange.min, job.salaryRange.max, job.salaryRange.currency)
    : "";

  return buildNormalizedJob({
    title: job.text,
    company: titleCaseFromSlug(boardSlug),
    slug,
    source: "Lever",
    sources: ["Lever"],
    source_url: "https://jobs.lever.co/" + boardSlug,
    role_url: job.hostedUrl || "",
    apply_url: job.applyUrl || job.hostedUrl || "",
    posted_date: postedDate,
    expires_date: addDays(postedDate, 30),
    location,
    work_modes: (job.workplaceType === "remote" || /remote/i.test(location + " " + ((job.categories && job.categories.commitment) || "")))
      ? ["Remote"]
      : ["Hybrid / On-site"],
    job_types: [normalizeJobType((job.categories && job.categories.commitment) || "")],
    compensation,
    summary,
    body: htmlToMarkdown(rawHtml)
  });
}

async function fetchLeverJson(url) {
  const response = await fetch(url, {
    headers: { "User-Agent": USER_AGENT }
  });
  if (!response.ok) {
    throw new Error("Request failed: " + response.status + " " + response.statusText + " for " + url);
  }
  const text = await response.text();
  const cleaned = text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "");
  return JSON.parse(cleaned);
}

async function importLever() {
  const boards = configuredBoards("LEVER_BOARDS", catalogLeverBoards);
  if (!boards.length) return [];

  const imported = [];
  for (const board of boards) {
    try {
      const data = await fetchLeverJson("https://api.lever.co/v0/postings/" + encodeURIComponent(board) + "?mode=json");
      const jobs = Array.isArray(data) ? data : [];
      jobs.forEach((job) => {
        const normalized = normalizeLeverJob(board, job);
        if (normalized) imported.push(normalized);
      });
    } catch (error) {
      console.warn("[lever] skipped board " + board + ": " + (error.message || error));
    }
  }

  return imported;
}

function normalizeRipplingJob(boardSlug, detail) {
  const descParts = [];
  if (detail.description) {
    if (typeof detail.description === "string") {
      descParts.push(detail.description);
    } else {
      if (detail.description.company) descParts.push(detail.description.company);
      if (detail.description.role) descParts.push(detail.description.role);
    }
  }
  const rawHtml = descParts.join("\n");
  const summary = stripHtml(rawHtml);

  const location = Array.isArray(detail.workLocations) && detail.workLocations.length
    ? detail.workLocations.join(" | ")
    : "Remote";

  const text = [detail.name, boardSlug, location, summary].join(" ");
  if (!looksRelevant(detail.name, text)) return null;

  const postedDate = toIsoDate(detail.createdOn);
  const slug = slugify(["rippling", boardSlug, detail.uuid, detail.name].join("-")).slice(0, 120);

  let compensation = "";
  if (Array.isArray(detail.payRangeDetails) && detail.payRangeDetails.length) {
    const range = detail.payRangeDetails.find(function(r) { return r.isRemote; })
      || detail.payRangeDetails[0];
    if (range.rangeStart || range.rangeEnd) {
      compensation = formatCompensation(range.rangeStart, range.rangeEnd, range.currency || "USD");
    }
  }

  const empType = (detail.employmentType && (detail.employmentType.id || detail.employmentType.label)) || "";
  const company = detail.companyName || titleCaseFromSlug(boardSlug);

  return buildNormalizedJob({
    title: detail.name,
    company,
    slug,
    source: "Rippling",
    sources: ["Rippling"],
    source_url: "https://ats.rippling.com/" + boardSlug + "/jobs",
    role_url: detail.url || "",
    apply_url: detail.url || "",
    posted_date: postedDate,
    expires_date: addDays(postedDate, 30),
    location,
    work_modes: /remote/i.test(location + " " + summary) ? ["Remote"] : ["Hybrid / On-site"],
    job_types: [normalizeJobType(empType)],
    compensation,
    summary,
    body: htmlToMarkdown(rawHtml)
  });
}

async function importRippling() {
  const boards = configuredBoards("RIPPLING_BOARDS", catalogRipplingBoards);
  if (!boards.length) return [];

  const imported = [];
  for (const board of boards) {
    try {
      const allJobs = [];
      let offset = 0;
      const limit = 100;
      const maxPages = 10;
      for (let page = 0; page < maxPages; page++) {
        const url = "https://api.rippling.com/platform/api/ats/v1/board/"
          + encodeURIComponent(board) + "/jobs?limit=" + limit + "&offset=" + offset;
        const result = await fetchJson(url);
        const jobs = Array.isArray(result) ? result : [];
        allJobs.push(...jobs);
        if (jobs.length < limit) break;
        offset += limit;
      }

      const candidates = allJobs.filter(function(job) {
        return titleMayBeRelevant(job.name);
      });
      console.log("[rippling] " + board + ": " + allJobs.length + " listed, "
        + candidates.length + " passed pre-filter");

      const BATCH_SIZE = 5;
      for (let i = 0; i < candidates.length; i += BATCH_SIZE) {
        const batch = candidates.slice(i, i + BATCH_SIZE);
        const details = await Promise.all(batch.map(function(job) {
          const detailUrl = "https://api.rippling.com/platform/api/ats/v1/board/"
            + encodeURIComponent(board) + "/jobs/" + encodeURIComponent(job.uuid);
          return fetchJson(detailUrl).catch(function(err) {
            console.warn("[rippling] failed to fetch detail for " + job.uuid + ": " + err.message);
            return null;
          });
        }));

        details.forEach(function(detail) {
          if (!detail) return;
          const normalized = normalizeRipplingJob(board, detail);
          if (normalized) imported.push(normalized);
        });
      }
    } catch (error) {
      console.warn("[rippling] skipped board " + board + ": " + (error.message || error));
    }
  }

  return imported;
}

async function countExistingImportedJobs(key) {
  try {
    const entries = await fs.readdir(path.join(IMPORT_ROOT, key));
    return entries.filter(function(entry) { return String(entry).endsWith(".md"); }).length;
  } catch (error) {
    if (error.code === "ENOENT") return 0;
    throw error;
  }
}

async function runSource(key, enabled, importer) {
  if (!enabled) {
    console.log("[" + key + "] skipped");
    return 0;
  }

  let jobs;
  try {
    jobs = await importer();
  } catch (error) {
    // A degraded or unreachable upstream must never wipe previously
    // imported listings (a16z Speedrun was zeroed out by 429s once).
    const kept = await countExistingImportedJobs(key);
    console.warn("[" + key + "] import failed: " + (error.message || error)
      + "; keeping " + kept + " existing listings");
    return kept;
  }

  if (jobs.length === 0) {
    const kept = await countExistingImportedJobs(key);
    if (kept > 0) {
      console.warn("[" + key + "] importer returned 0 jobs but " + kept
        + " existing listings are present; skipping wipe (possible upstream outage or rate limiting)");
      return kept;
    }
  }

  await writeImportedJobs(key, jobs);
  console.log("[" + key + "] wrote " + jobs.length + " jobs");
  return jobs.length;
}

const HIMALAYAS_SEARCH_URL = "https://himalayas.app/jobs/api/search";
const HIMALAYAS_SEARCH_TERMS = [
  "grc",
  "security compliance",
  "ai governance",
  "fedramp",
  "isso",
  "issm",
  "security assurance",
  "rmf"
];
// Marketplace and gig boards. Himalayas' ai_training=hide already drops
// annotation and RLHF tasks; this list catches the ones that still show up.
const HIMALAYAS_COMPANY_DENYLIST = ["mercor"];

const USAJOBS_SEARCH_URL = "https://data.usajobs.gov/api/search";
const USAJOBS_KEYWORDS = ["FedRAMP", "ISSO", "ISSM", "RMF", "GRC", "compliance"];

function fromUnixTimestamp(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  const ms = n > 100000000000 ? n : n * 1000;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

function himalayasCompanyDenied(job) {
  const blob = [job && job.companyName, job && job.companySlug].join(" ").toLowerCase();
  return HIMALAYAS_COMPANY_DENYLIST.some(function(name) { return blob.includes(name); });
}

function himalayasLocation(restrictions) {
  const countries = (Array.isArray(restrictions) ? restrictions : [])
    .map(function(country) { return String(country || "").trim(); })
    .filter(Boolean);
  if (!countries.length) return "Remote";
  if (countries.length <= 3) return "Remote, " + countries.join(", ");
  return "Remote, " + countries.slice(0, 3).join(", ") + " +" + (countries.length - 3);
}

function himalayasPublicUrl(job) {
  const guid = String(job && job.guid || "").trim();
  if (/^https?:\/\//i.test(guid)) return safeHttpUrl(guid) || "https://himalayas.app";
  return "https://himalayas.app";
}

function normalizeHimalayasJob(job) {
  if (!job || himalayasCompanyDenied(job)) return null;
  // Terms require the Apply action to use applicationLink unchanged.
  const applyUrl = safeHttpUrl(job.applicationLink);
  if (!applyUrl) return null;

  const expiry = fromUnixTimestamp(job.expiryDate);
  if (expiry && expiry.getTime() < Date.now()) return null;

  const title = job.title || "";
  const body = htmlToMarkdown(job.description || job.excerpt || "");
  const summary = stripHtml(job.excerpt || job.description || "");
  const company = job.companyName || "Unknown company";
  const location = himalayasLocation(job.locationRestrictions);
  const text = [title, company, location, summary, body].join(" ");
  if (!looksRelevant(title, text)) return null;

  const posted = fromUnixTimestamp(job.pubDate);
  const postedDate = posted ? posted.toISOString().slice(0, 10) : toIsoDate(Date.now());
  const publicUrl = himalayasPublicUrl(job);
  const slug = slugify(["himalayas", publicUrl, title].join("-")).slice(0, 120);
  if (!slug) return null;

  let compensation = formatCompensation(job.minSalary, job.maxSalary, job.currency || "USD");
  const period = String(job.salaryPeriod || "").toLowerCase();
  if (compensation && period && period !== "annual" && period !== "yearly") {
    compensation = compensation + " (" + period + ")";
  }

  return buildNormalizedJob({
    title: title,
    company: company,
    slug: slug,
    source: "Himalayas",
    sources: ["Himalayas"],
    source_url: publicUrl,
    role_url: publicUrl,
    apply_url: applyUrl,
    posted_date: postedDate,
    expires_date: expiry ? expiry.toISOString().slice(0, 10) : addDays(postedDate, 30),
    location: location,
    work_modes: ["Remote"],
    job_types: [normalizeJobType(job.employmentType)],
    compensation: compensation,
    summary: summary,
    body: body,
    // Himalayas terms: do not emit JobPosting structured data or resubmit
    // these listings to Google, LinkedIn, or other aggregators.
    job_posting_schema: false,
    noindex: true
  });
}

async function collectHimalayasJobs(fetcher, options) {
  const settings = options || {};
  const terms = settings.searchTerms || HIMALAYAS_SEARCH_TERMS;
  const maxPages = settings.maxPages || 2;
  const delayMs = settings.delayMs === undefined ? 1000 : settings.delayMs;
  const seen = new Set();
  const imported = [];
  let requestIndex = 0;

  for (let termIndex = 0; termIndex < terms.length; termIndex++) {
    const term = terms[termIndex];
    for (let page = 1; page <= maxPages; page++) {
      if (requestIndex > 0 && delayMs > 0) await sleep(delayMs);
      requestIndex += 1;
      const url = new URL(HIMALAYAS_SEARCH_URL);
      url.searchParams.set("q", term);
      url.searchParams.set("page", String(page));
      url.searchParams.set("ai_training", "hide");
      url.searchParams.set("sort", "relevant");
      const payload = await fetcher(url.toString());
      const jobs = payload && Array.isArray(payload.jobs) ? payload.jobs : [];
      if (!jobs.length) break;
      jobs.forEach(function(job) {
        const key = String(job.guid || job.applicationLink || "");
        if (!key || seen.has(key)) return;
        seen.add(key);
        const normalized = normalizeHimalayasJob(job);
        if (normalized) imported.push(normalized);
      });
    }
  }

  return imported;
}

async function importHimalayas() {
  try {
    return await collectHimalayasJobs(function(url) {
      return fetchJsonStatus(url);
    });
  } catch (error) {
    console.warn("[himalayas] " + (error.message || error) + "; skipping this run");
    return [];
  }
}

function usajobsCredentials() {
  return {
    apiKey: String(process.env.USAJOBS_API_KEY || "").trim(),
    email: String(process.env.USAJOBS_USER_AGENT_EMAIL || "").trim()
  };
}

function usajobsGradeLabel(descriptor) {
  const grades = Array.isArray(descriptor.JobGrade) ? descriptor.JobGrade : [];
  const plans = grades.map(function(grade) { return grade && grade.Code; }).filter(Boolean);
  const plan = plans[0] || "";
  const details = descriptor.UserArea && descriptor.UserArea.Details || {};
  const low = details.LowGrade ? String(details.LowGrade) : "";
  const high = details.HighGrade ? String(details.HighGrade) : "";
  if (plan && low && high && low !== high) return plan + "-" + low + "/" + high;
  if (plan && (low || high)) return plan + "-" + (low || high);
  return plan;
}

function usajobsCompensation(descriptor) {
  const band = usajobsGradeLabel(descriptor);
  const pay = Array.isArray(descriptor.PositionRemuneration) ? descriptor.PositionRemuneration[0] : null;
  let range = "";
  if (pay && (pay.MinimumRange || pay.MaximumRange)) {
    range = formatCompensation(Number(pay.MinimumRange) || 0, Number(pay.MaximumRange) || 0, "USD");
    const interval = String(pay.Description || "");
    if (range && interval && !/per year/i.test(interval)) range = range + " (" + interval + ")";
  }
  return [band, range].filter(Boolean).join(" · ");
}

function usajobsLocation(descriptor) {
  if (descriptor.PositionLocationDisplay) return String(descriptor.PositionLocationDisplay);
  const locations = Array.isArray(descriptor.PositionLocation) ? descriptor.PositionLocation : [];
  const names = locations.map(function(location) { return location && location.LocationName; }).filter(Boolean);
  return names.join("; ") || "United States";
}

function usajobsBody(descriptor) {
  const parts = [];
  if (descriptor.QualificationSummary) parts.push(String(descriptor.QualificationSummary));
  const details = descriptor.UserArea && descriptor.UserArea.Details || {};
  ["MajorDuties", "Requirements", "Evaluations", "Education", "OtherInformation"].forEach(function(key) {
    if (details[key]) parts.push(String(details[key]));
  });
  if (Array.isArray(details.KeyRequirements)) parts.push(details.KeyRequirements.join(" "));
  if (Array.isArray(descriptor.PositionFormattedDescription)) {
    descriptor.PositionFormattedDescription.forEach(function(section) {
      if (section && section.Content) parts.push(String(section.Content));
    });
  }
  return parts.join("\n\n");
}

function normalizeUsaJob(item, options) {
  const descriptor = item && (item.MatchedObjectDescriptor || item) || {};
  const title = descriptor.PositionTitle || "";
  if (!title) return null;

  const categories = Array.isArray(descriptor.JobCategory) ? descriptor.JobCategory : [];
  const seriesCodes = categories.map(function(category) {
    return category && (category.Code || category.Name);
  }).filter(Boolean);
  const in2210 = (options && options.series2210)
    || seriesCodes.some(function(code) { return /\b2210\b/.test(String(code)); });
  const location = usajobsLocation(descriptor);
  const rawBody = usajobsBody(descriptor);
  const summary = stripHtml(rawBody);
  const seriesNote = in2210 ? "2210" : seriesCodes.join(" ");
  const text = [title, seriesNote, location, summary].join(" ");
  if (!looksRelevant(title, text)) return null;

  const applyUri = Array.isArray(descriptor.ApplyURI) ? descriptor.ApplyURI[0] : descriptor.ApplyURI;
  const applyUrl = safeHttpUrl(applyUri) || safeHttpUrl(descriptor.PositionURI);
  if (!applyUrl) return null;

  const id = String(item.MatchedObjectId || descriptor.PositionID || "");
  const postedDate = toIsoDate(descriptor.PositionStartDate || descriptor.PublicationStartDate || Date.now());
  const closeRaw = descriptor.ApplicationCloseDate || descriptor.PositionEndDate;
  const company = descriptor.OrganizationName || descriptor.DepartmentName || "U.S. Federal Government";
  const slug = slugify(["usajobs", id || company, title].join("-")).slice(0, 120);
  if (!slug) return null;

  const schedule = Array.isArray(descriptor.PositionSchedule) && descriptor.PositionSchedule[0]
    ? descriptor.PositionSchedule[0].Name
    : "";

  return buildNormalizedJob({
    title: title,
    company: company,
    slug: slug,
    source: "USAJOBS",
    sources: ["USAJOBS"],
    source_url: USAJOBS_SEARCH_URL,
    role_url: safeHttpUrl(descriptor.PositionURI) || applyUrl,
    apply_url: applyUrl,
    posted_date: postedDate,
    expires_date: closeRaw ? toIsoDate(closeRaw) : addDays(postedDate, 30),
    location: location,
    work_modes: /remote/i.test(location + " " + summary) ? ["Remote"] : ["Hybrid / On-site"],
    job_types: [normalizeJobType(schedule)],
    compensation: usajobsCompensation(descriptor),
    summary: summary,
    body: htmlToMarkdown(rawBody)
  });
}

async function collectUsaJobs(fetcher, options) {
  const settings = options || {};
  const keywords = settings.keywords || USAJOBS_KEYWORDS;
  const maxPages = settings.maxPages || 2;
  const pageSize = settings.pageSize || 50;
  const delayMs = settings.delayMs === undefined ? 400 : settings.delayMs;
  const seen = new Set();
  const imported = [];
  let requestIndex = 0;

  for (let keywordIndex = 0; keywordIndex < keywords.length; keywordIndex++) {
    const keyword = keywords[keywordIndex];
    for (let page = 1; page <= maxPages; page++) {
      if (requestIndex > 0 && delayMs > 0) await sleep(delayMs);
      requestIndex += 1;
      const url = new URL(USAJOBS_SEARCH_URL);
      url.searchParams.set("JobCategoryCode", "2210");
      url.searchParams.set("Keyword", keyword);
      url.searchParams.set("ResultsPerPage", String(pageSize));
      url.searchParams.set("Page", String(page));
      const payload = await fetcher(url.toString(), {
        "Host": "data.usajobs.gov",
        "User-Agent": settings.email,
        "Authorization-Key": settings.apiKey
      });
      const result = payload && payload.SearchResult || {};
      const items = Array.isArray(result.SearchResultItems) ? result.SearchResultItems : [];
      items.forEach(function(item) {
        const id = String(item && item.MatchedObjectId || "");
        if (id && seen.has(id)) return;
        if (id) seen.add(id);
        const normalized = normalizeUsaJob(item, { series2210: true });
        if (normalized) imported.push(normalized);
      });
      if (items.length < pageSize) break;
    }
  }

  return imported;
}

async function importUsaJobs() {
  const credentials = usajobsCredentials();
  if (!credentials.apiKey || !credentials.email) {
    console.log("[usajobs] skipped: USAJOBS_API_KEY or USAJOBS_USER_AGENT_EMAIL is not set");
    return [];
  }

  try {
    return await collectUsaJobs(function(url, headers) {
      return fetchJsonStatus(url, headers);
    }, {
      apiKey: credentials.apiKey,
      email: credentials.email
    });
  } catch (error) {
    console.warn("[usajobs] " + (error.message || error) + "; skipping this run");
    return [];
  }
}

async function main() {
  await fs.mkdir(IMPORT_ROOT, { recursive: true });

  let total = 0;
  total += await runSource("remoteok", envFlag("REMOTEOK_ENABLED", true), importRemoteOk);
  total += await runSource("greenhouse", configuredBoards("GREENHOUSE_BOARDS", catalogGreenhouseBoards).length > 0, importGreenhouse);
  total += await runSource("ashby", configuredBoards("ASHBY_JOB_BOARDS", catalogAshbyBoards).length > 0, importAshby);
  total += await runSource("workable", configuredBoards("WORKABLE_BOARDS", catalogWorkableBoards).length > 0, importWorkable);
  total += await runSource("lever", configuredBoards("LEVER_BOARDS", catalogLeverBoards).length > 0, importLever);
  total += await runSource("rippling", configuredBoards("RIPPLING_BOARDS", catalogRipplingBoards).length > 0, importRippling);
  total += await runSource("speedrun", envFlag("SPEEDRUN_ENABLED", true), importSpeedrun);
  total += await runSource("reed", envFlag("REED_ENABLED", true), importReed);
  total += await runSource("himalayas", envFlag("HIMALAYAS_ENABLED", true), importHimalayas);
  const usajobsCreds = usajobsCredentials();
  if (!envFlag("USAJOBS_ENABLED", true)) {
    total += await runSource("usajobs", false, importUsaJobs);
  } else if (!usajobsCreds.apiKey || !usajobsCreds.email) {
    console.log("[usajobs] skipped: USAJOBS_API_KEY or USAJOBS_USER_AGENT_EMAIL is not set");
  } else {
    total += await runSource("usajobs", true, importUsaJobs);
  }

  if (total === 0) {
    console.log("No jobs matched the current GRC filters.");
    console.log("Tip: curated ATS boards, Himalayas, and the a16z Speedrun API are checked automatically.");
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.stack || error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  canonicalizeApplyUrl,
  collectHimalayasJobs,
  collectReedJobDetails,
  collectSpeedrunJobs,
  collectUsaJobs,
  extractApplyUrlFromJobFile,
  extractCompensation,
  htmlToMarkdown,
  importHimalayas,
  importReed,
  importSpeedrun,
  importUsaJobs,
  looksRelevant,
  mergeSpeedrunCandidates,
  importRemoteOk,
  normalizeAshbyJob,
  normalizeGreenhouseJob,
  normalizeHimalayasJob,
  normalizeReedJob,
  normalizeSpeedrunJob,
  normalizeUsaJob,
  serializeJob
};
