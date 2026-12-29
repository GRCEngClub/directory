(function () {
  var core = typeof module === "object" ? require("./directory-search") : window.DirectorySearch;
  var skills = ["available", "specializations", "frameworks", "languages", "certifications"];

  function readEngineer(data) {
    var tags = data.tags ? JSON.parse(data.tags) : data;
    var groups = {};
    var depth = 0;
    skills.forEach(function (key) {
      groups[key] = [].concat(tags[key] || []).filter(Boolean).map(function (value) {
        return String(value).toLowerCase();
      });
      depth += groups[key].length;
    });
    // The Hire now opt-in is distinct from an engineer who is hiring others.
    groups.hireNow = data.hireRole ? ["1"] : [];
    var status = data.hireRole ? "open to work " + data.hireRole : "";
    if (groups.available.includes("hiring")) status += " is hiring";
    return {
      fields: [data.name, data.github, data.title, data.company],
      location: [data.location, data.hireLocation].join(" "),
      extra: status,
      groups: groups,
      available: groups.available.length > 0,
      depth: depth
    };
  }

  var tagClasses = {
    available: "tag-available",
    specializations: "tag-accent",
    frameworks: "tag-outline",
    languages: "tag-language",
    certifications: "tag-cert"
  };

  function makeTag(label, className) {
    var tag = document.createElement("span");
    tag.className = "tag " + className;
    tag.textContent = label;
    return tag;
  }

  // Show explicit selections first, then keyword matches, then the original
  // tags. Certifications only appear in the row when they match a search.
  function showTags(card, active, tags) {
    card.querySelectorAll("[data-tag-group]").forEach(function (group) {
      var list = group.querySelector(".card-tags");
      if (!list) return;
      var keys = group.dataset.tagGroup.split(" ");
      var matches = active.filter(function (tag) { return keys.includes(tag.key); });
      var rest = tags.filter(function (tag) {
        return keys.includes(tag.key) && tag.key !== "certifications" && !matches.includes(tag);
      });
      var limit = Math.max(Number(group.dataset.limit), matches.filter(function (tag) {
        return tag.input.checked;
      }).length);
      var ordered = matches.concat(rest);
      var fragment = document.createDocumentFragment();
      ordered.slice(0, limit).forEach(function (tag, i) {
        var matched = i < matches.length;
        fragment.appendChild(makeTag(matched ? tag.displayLabel : tag.label, matched ? "is-match" : tagClasses[tag.key]));
      });
      if (ordered.length > limit) {
        fragment.appendChild(makeTag("+" + (ordered.length - limit), "tag-muted tag-more"));
      }
      list.replaceChildren(fragment);
      var empty = group.querySelector(".card-empty");
      if (empty) empty.hidden = ordered.length > 0;
    });
  }

  var engineers = core.directory({
    noun: "engineer",
    groups: skills.concat("hireNow"),
    skills: skills,
    groupLabels: {
      frameworks: "framework", specializations: "specialization",
      languages: "tool", certifications: "certification"
    },
    read: readEngineer,
    showTags: showTags,
    defaultSort: "name",
    sorts: {
      available: function (a, b) { return b.available - a.available; },
      profileDepth: function (a, b) { return b.depth - a.depth; }
    }
  });

  if (typeof module === "object") module.exports = engineers;
  else engineers.start();
})();
