(function () {
  var core = typeof module === "object" ? require("./directory-search") : window.DirectorySearch;
  var skills = ["specializations", "frameworks", "languages", "certifications"];
  var engineerSkills = ["available"].concat(skills);
  var hireGroups = ["workModes"].concat(skills);

  function readGroups(data, keys) {
    var tags = data.tags ? JSON.parse(data.tags) : data;
    var groups = {};
    keys.forEach(function (key) {
      groups[key] = [].concat(tags[key] || []).filter(Boolean).map(function (value) {
        return String(value).toLowerCase();
      });
    });
    return groups;
  }

  function readEngineer(data) {
    var groups = readGroups(data, engineerSkills);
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
      depth: engineerSkills.reduce(function (total, key) { return total + groups[key].length; }, 0)
    };
  }

  function readCandidate(data) {
    var groups = readGroups(data, hireGroups);
    var location = data.hireLocation || "";
    // Keep typed searches consistent with the checkbox for "no remote" listings.
    if (!groups.workModes.includes("remote")) location = location.replace(/\bremote(?:ly)?\b/gi, "");
    return {
      fields: [data.name, data.hireRole, data.github],
      role: data.hireRole || "",
      location: location,
      extra: [data.title, data.company].join(" "),
      groups: groups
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

  var shared = {
    noun: "engineer",
    groupLabels: {
      frameworks: "framework", specializations: "specialization",
      languages: "tool", certifications: "certification"
    },
    showTags: showTags,
    defaultSort: "name"
  };

  var engineers = core.directory(Object.assign({}, shared, {
    groups: engineerSkills.concat("hireNow"),
    skills: engineerSkills,
    read: readEngineer,
    sorts: {
      available: function (a, b) { return b.available - a.available; },
      profileDepth: function (a, b) { return b.depth - a.depth; }
    }
  }));

  var hire = core.directory(Object.assign({}, shared, {
    groups: hireGroups,
    skills: skills,
    read: readCandidate,
    sorts: {
      role: function (a, b) { return a.role.localeCompare(b.role); }
    }
  }));

  if (typeof module === "object") {
    module.exports = { createSearch: engineers.createSearch, createHireSearch: hire.createSearch };
  } else {
    (document.querySelector(".hire-directory") ? hire : engineers).start();
  }
})();
