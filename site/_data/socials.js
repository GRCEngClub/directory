const fs = require("fs");
const path = require("path");

function phosphor(name) {
  const svgPath = path.join(
    __dirname,
    "..",
    "..",
    "node_modules",
    "@phosphor-icons",
    "core",
    "assets",
    "regular",
    name + ".svg"
  );
  return fs
    .readFileSync(svgPath, "utf8")
    .trim()
    .replace(
      "<svg ",
      '<svg width="16" height="16" class="icon" aria-hidden="true" focusable="false" '
    );
}

module.exports = [
  {
    key: "github",
    label: "GitHub",
    ctaLabel: "GitHub Profile",
    urlPrefix: "https://github.com/",
    isHandle: true,
    alwaysShow: true,
    icon: phosphor("github-logo"),
  },
  {
    key: "linkedin",
    label: "LinkedIn",
    ctaLabel: "Connect on LinkedIn",
    urlPrefix: null,
    isHandle: false,
    ctaPrimary: true,
    icon: phosphor("linkedin-logo"),
  },
  {
    key: "twitter",
    label: "X / Twitter",
    ctaLabel: "Follow on X",
    urlPrefix: "https://x.com/",
    isHandle: true,
    stripAt: true,
    icon: phosphor("x-logo"),
  },
  {
    key: "bluesky",
    label: "Bluesky",
    ctaLabel: "Follow on Bluesky",
    urlPrefix: "https://bsky.app/profile/",
    isHandle: true,
    icon: phosphor("butterfly"),
  },
  {
    key: "youtube",
    label: "YouTube",
    ctaLabel: "Watch on YouTube",
    urlPrefix: "https://youtube.com/@",
    isHandle: true,
    icon: phosphor("youtube-logo"),
  },
  {
    key: "huggingface",
    label: "Hugging Face",
    ctaLabel: "Hugging Face",
    urlPrefix: "https://huggingface.co/",
    isHandle: true,
    icon: phosphor("robot"),
  },
  {
    key: "blog",
    label: "Blog",
    ctaLabel: "Visit Blog",
    urlPrefix: null,
    isHandle: false,
    icon: phosphor("book-open"),
  },
  {
    key: "website",
    label: "Website",
    ctaLabel: "Visit Website",
    urlPrefix: null,
    isHandle: false,
    icon: phosphor("globe"),
  },
  {
    key: "portfolio",
    label: "Portfolio",
    ctaLabel: "Visit Portfolio",
    urlPrefix: null,
    isHandle: false,
    icon: phosphor("identification-card"),
  },
  {
    key: "credly",
    label: "Credly",
    ctaLabel: "View Badges",
    urlPrefix: null,
    isHandle: false,
    icon: phosphor("medal"),
  },
];
