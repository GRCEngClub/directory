const fs = require("fs");
const path = require("path");

const iconCache = new Map();

function loadPhosphorIcon(name, size, className) {
  const safeName = String(name || "").replace(/[^a-z0-9-]/gi, "");
  if (!safeName) return "";
  if (!iconCache.has(safeName)) {
    const svgPath = path.join(
      __dirname,
      "node_modules",
      "@phosphor-icons",
      "core",
      "assets",
      "regular",
      safeName + ".svg"
    );
    iconCache.set(safeName, fs.readFileSync(svgPath, "utf8").trim());
  }
  const px = Number(size) || 16;
  const cls = ["icon", className].filter(Boolean).join(" ");
  return iconCache
    .get(safeName)
    .replace(
      "<svg ",
      `<svg width="${px}" height="${px}" class="${cls}" aria-hidden="true" focusable="false" `
    );
}

function toValidDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function sortByRecent(a, b) {
  const aDate = toValidDate(a.data.posted_date) || toValidDate(a.date) || new Date(0);
  const bDate = toValidDate(b.data.posted_date) || toValidDate(b.date) || new Date(0);
  return bDate - aDate;
}

function isLiveJob(data) {
  const status = String(data.status || "published").toLowerCase();
  if (["draft", "expired", "filled", "archived"].includes(status)) return false;

  const expires = toValidDate(data.expires_date);
  if (!expires) return true;

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  return expires >= today;
}

function asArray(value) {
  if (Array.isArray(value)) return value;
  if (value === undefined || value === null || value === "") return [];
  return [value];
}

function normalizedSet(values) {
  return new Set(asArray(values).map((item) => String(item).toLowerCase()));
}

function overlapScore(sourceSet, values, weight) {
  return asArray(values).reduce((score, value) => {
    return score + (sourceSet.has(String(value).toLowerCase()) ? weight : 0);
  }, 0);
}

module.exports = function (eleventyConfig) {
  eleventyConfig.ignores.add("README.md");
  eleventyConfig.ignores.add("AGENTS.md");
  eleventyConfig.ignores.add("CLAUDE.md");
  eleventyConfig.ignores.add("CONTRIBUTING.md");
  eleventyConfig.ignores.add("CODE_OF_CONDUCT.md");
  eleventyConfig.ignores.add("snapshot-nav.md");
  eleventyConfig.ignores.add(".impeccable.md");
  eleventyConfig.ignores.add(".github/**");
  eleventyConfig.ignores.add(".agent/**");
  eleventyConfig.ignores.add(".agents/**");
  eleventyConfig.ignores.add(".claude/**");
  eleventyConfig.ignores.add(".crush/**");
  eleventyConfig.ignores.add(".kiro/**");
  eleventyConfig.ignores.add("engineers/_template.md");
  eleventyConfig.ignores.add("jobs/_template.md");
  eleventyConfig.ignores.add("jobs/**/_template.md");
  eleventyConfig.ignores.add("chapters/_template.md");

  eleventyConfig.addCollection("engineers", function (api) {
    return api
      .getFilteredByGlob("engineers/*.md")
      .filter((item) => item.page.fileSlug !== "_template")
      // Same order search.js uses for "Name A-Z", so the server-rendered first
      // page matches what the script shows and nothing shifts on load.
      .sort((a, b) =>
        String(a.data.name || "").toLowerCase().localeCompare(String(b.data.name || "").toLowerCase())
      );
  });

  // Get Hired Month: members actively looking, who opted in with a hire_now block.
  eleventyConfig.addCollection("hireNow", function (api) {
    return api
      .getFilteredByGlob("engineers/*.md")
      .filter((item) => item.page.fileSlug !== "_template")
      .filter((item) => item.data.hire_now && item.data.hire_now.role)
      .sort((a, b) =>
        String(a.data.name || "").toLowerCase().localeCompare(String(b.data.name || "").toLowerCase())
      );
  });

  eleventyConfig.addCollection("allJobs", function (api) {
    return api
      .getFilteredByGlob("jobs/**/*.md")
      .filter((item) => !String(item.page.fileSlug || "").startsWith("_"))
      .sort(sortByRecent);
  });

  eleventyConfig.addCollection("jobs", function (api) {
    return api
      .getFilteredByGlob("jobs/**/*.md")
      .filter((item) => !String(item.page.fileSlug || "").startsWith("_"))
      .filter((item) => isLiveJob(item.data))
      .sort(sortByRecent);
  });

  eleventyConfig.addCollection("chapters", function (api) {
    return api
      .getFilteredByGlob("chapters/*.md")
      .filter((item) => item.page.fileSlug !== "_template")
      .sort((a, b) => {
        const statusRank = { official: 0, provisional: 1, open: 2 };
        const aRank = statusRank[String(a.data.status || "").toLowerCase()] ?? 9;
        const bRank = statusRank[String(b.data.status || "").toLowerCase()] ?? 9;
        if (aRank !== bRank) return aRank - bRank;
        return String(a.data.city || "").localeCompare(String(b.data.city || ""));
      });
  });

  eleventyConfig.addPassthroughCopy("site/assets");
  eleventyConfig.addPassthroughCopy({
    "node_modules/@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-latin-wght-normal.woff2":
      "site/assets/fonts/schibsted-grotesk-latin-wght-normal.woff2",
    "node_modules/@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-latin-wght-italic.woff2":
      "site/assets/fonts/schibsted-grotesk-latin-wght-italic.woff2",
    "node_modules/@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-latin-ext-wght-normal.woff2":
      "site/assets/fonts/schibsted-grotesk-latin-ext-wght-normal.woff2",
    "node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2":
      "site/assets/fonts/ibm-plex-mono-latin-400-normal.woff2",
    "node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2":
      "site/assets/fonts/ibm-plex-mono-latin-500-normal.woff2",
    "node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-600-normal.woff2":
      "site/assets/fonts/ibm-plex-mono-latin-600-normal.woff2"
  });
  eleventyConfig.addPassthroughCopy({ "site/CNAME": "CNAME" });
  eleventyConfig.addPassthroughCopy({ "site/logo.jpeg": "logo.jpeg" });

  eleventyConfig.addShortcode("icon", function (name, size, className) {
    return loadPhosphorIcon(name, size, className);
  });

  eleventyConfig.addFilter("isDirectJob", function (jobData) {
    if (!jobData) return false;
    const sources = asArray(jobData.sources).concat(jobData.source ? [jobData.source] : []);
    return sources.some((s) => ["direct", "employer", "community", "manual"].includes(String(s).toLowerCase()));
  });

  eleventyConfig.addFilter("engineerMatchIndex", function (engineers) {
    return (engineers || []).map((engineer) => ({
      name: engineer.data.name || "",
      github: engineer.data.github || "",
      title: engineer.data.title || "",
      company: engineer.data.company || "",
      specializations: asArray(engineer.data.specializations).map((v) => String(v).toLowerCase()),
      frameworks: asArray(engineer.data.frameworks).map((v) => String(v).toLowerCase()),
      languages: asArray(engineer.data.languages).map((v) => String(v).toLowerCase()),
      hireNow: Boolean(engineer.data.hire_now && engineer.data.hire_now.role)
    }));
  });

  eleventyConfig.addFilter("uniqueValues", function (collection, field) {
    const seen = new Map();
    collection.forEach((item) => {
      asArray(item.data[field]).forEach((v) => {
        if (v) {
          const key = String(v).toLowerCase();
          if (!seen.has(key)) seen.set(key, v);
        }
      });
    });
    return [...seen.values()].sort((a, b) =>
      a.toLowerCase().localeCompare(b.toLowerCase())
    );
  });

  eleventyConfig.addFilter("countValues", function (collection, field) {
    const counts = {};
    const canonical = {};
    collection.forEach((item) => {
      asArray(item.data[field]).forEach((v) => {
        if (v) {
          const key = String(v).toLowerCase();
          if (!canonical[key]) canonical[key] = v;
          counts[key] = (counts[key] || 0) + 1;
        }
      });
    });
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .reduce((obj, [key, count]) => { obj[canonical[key]] = count; return obj; }, {});
  });

  // Display labels for `available_for` values. Stored values stay lowercase
  // (they drive filters and URLs); only the visible text changes. "hiring"
  // means the engineer is hiring, so it reads "Is hiring" rather than
  // "Hiring", which visitors took to mean "available to be hired".
  const AVAILABILITY_LABELS = {
    "open-source": "Open source",
    hiring: "Is hiring"
  };
  eleventyConfig.addFilter("availabilityLabel", function (value) {
    const raw = String(value || "").trim();
    const key = raw.toLowerCase();
    if (AVAILABILITY_LABELS[key]) return AVAILABILITY_LABELS[key];
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  });

  // Importers derive some company names from ATS board slugs ("Openai",
  // "Andurilindustries"). Map the known ones to their real names for display.
  const COMPANY_NAMES = {
    openai: "OpenAI",
    andurilindustries: "Anduril Industries",
    "1password": "1Password",
    xai: "xAI",
    "kraken.com": "Kraken"
  };
  eleventyConfig.addFilter("companyName", function (value) {
    const raw = String(value || "").trim();
    return COMPANY_NAMES[raw.toLowerCase()] || raw;
  });

  // Top N values of a field with counts, for the "Browse the directory" lists.
  eleventyConfig.addFilter("topValues", function (collection, field, limit, minCount) {
    const counts = new Map();
    collection.forEach((item) => {
      asArray(item.data[field]).forEach((v) => {
        if (!v) return;
        const key = String(v).toLowerCase();
        const entry = counts.get(key) || { label: String(v), value: key, count: 0 };
        entry.count += 1;
        counts.set(key, entry);
      });
    });
    return [...counts.values()]
      .filter((entry) => entry.count >= (minCount || 1))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
      .slice(0, limit || 8);
  });

  eleventyConfig.addFilter("lower", function (str) {
    return (str || "").toLowerCase();
  });

  eleventyConfig.addFilter("slugify", function (str) {
    return (str || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");
  });

  eleventyConfig.addFilter("socialUrl", function (social, value) {
    if (!value) return null;
    value = String(value);
    if (social.stripAt) value = value.replace(/^@/, "");
    return social.urlPrefix ? social.urlPrefix + value : value;
  });

  eleventyConfig.addFilter("readableDate", function (value) {
    const date = toValidDate(value);
    if (!date) return value;
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "UTC",
      month: "short",
      day: "numeric",
      year: "numeric"
    }).format(date);
  });

  eleventyConfig.addFilter("engineerHandleMap", function (engineers) {
    const map = {};
    (engineers || []).forEach((engineer) => {
      const gh = String(engineer.data.github || "").trim();
      if (gh) map[gh.toLowerCase()] = gh;
    });
    return map;
  });

  eleventyConfig.addFilter("engineerProfileJson", function (engineer) {
    if (!engineer || !engineer.data) return {};
    const d = engineer.data;
    let rawBody = "";
    try {
      if (engineer.inputPath && fs.existsSync(engineer.inputPath)) {
        const raw = fs.readFileSync(engineer.inputPath, "utf8");
        const fmMatch = raw.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?([\s\S]*)$/);
        rawBody = fmMatch ? fmMatch[1].trim() : "";
      }
    } catch (e) {
      rawBody = "";
    }

    const sections = { about: "", highlights: "", contact: "", extra: "" };
    if (rawBody) {
      const chunks = rawBody.split(/^##\s+/m);
      const intro = (chunks[0] || "").trim();
      const extraParts = [];
      if (intro) sections.about = intro;

      for (let i = 1; i < chunks.length; i += 1) {
        const lines = chunks[i].split(/\r?\n/);
        const heading = (lines.shift() || "").trim();
        const body = lines.join("\n").trim();
        const key = heading.toLowerCase();
        if (key === "about me" || key === "about") {
          sections.about = sections.about ? sections.about + "\n\n" + body : body;
        } else if (key === "experience highlights" || key === "highlights") {
          sections.highlights = body
            .split(/\r?\n/)
            .map((line) => line.replace(/^\s*[-*•]+\s+/, "").trim())
            .filter(Boolean)
            .join("\n");
        } else if (key === "get in touch" || key === "contact") {
          sections.contact = body;
        } else if (heading || body) {
          extraParts.push("## " + heading + (body ? "\n\n" + body : ""));
        }
      }
      sections.extra = extraParts.join("\n\n").trim();
    }

    return {
      name: d.name || "",
      github: d.github || "",
      title: d.title || "",
      company: d.company || "",
      location: d.location || "",
      linkedin: d.linkedin || "",
      twitter: d.twitter || "",
      bluesky: d.bluesky || "",
      blog: d.blog || d.website || "",
      huggingface: d.huggingface || "",
      specializations: asArray(d.specializations),
      frameworks: asArray(d.frameworks),
      languages: asArray(d.languages),
      certifications: asArray(d.certifications),
      available_for: asArray(d.available_for),
      hire_now: d.hire_now && d.hire_now.role
        ? { role: String(d.hire_now.role || ""), where: String(d.hire_now.where || "") }
        : null,
      projects: Array.isArray(d.projects)
        ? d.projects.map((p) => ({
            name: String((p && p.name) || ""),
            url: String((p && p.url) || ""),
            description: String((p && p.description) || "")
          })).filter((p) => p.name)
        : [],
      about: sections.about,
      highlights: sections.highlights,
      contact: sections.contact,
      extra_sections: sections.extra
    };
  });

  eleventyConfig.addFilter("relatedEngineers", function (engineers, specializations, frameworks, languages, limit) {
    const specSet = normalizedSet(specializations);
    const frameworkSet = normalizedSet(frameworks);
    const languageSet = normalizedSet(languages);

    return (engineers || [])
      .map((engineer) => {
        const score =
          overlapScore(specSet, engineer.data.specializations, 4) +
          overlapScore(frameworkSet, engineer.data.frameworks, 2) +
          overlapScore(languageSet, engineer.data.languages, 1);

        return { engineer, score };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return a.engineer.data.name.localeCompare(b.engineer.data.name);
      })
      .slice(0, limit || 3)
      .map((item) => item.engineer);
  });

  return {
    dir: {
      input: ".",
      output: "_site",
      includes: "site/_includes",
      data: "site/_data",
    },
    markdownTemplateEngine: "njk",
  };
};
