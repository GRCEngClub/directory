(function () {
  var core = typeof module === "object" ? require("./directory-search") : window.DirectorySearch;
  var groups = ["workModes", "jobTypes", "frameworks", "specializations", "languages", "sources"];

  function readJob(data) {
    var tags = {};
    groups.forEach(function (key) {
      tags[key] = (data[key] || "").split(",").filter(Boolean);
    });
    return {
      fields: [data.title, data.company],
      title: data.title,
      company: data.company,
      location: (data.location || "") + (tags.workModes.includes("remote") ? " remote" : ""),
      extra: tags.workModes.concat(tags.jobTypes, tags.sources).join(" "),
      groups: tags,
      posted: data.posted
    };
  }

  // Include matching tools and any tags omitted from the compact static row.
  function showTags(card, active) {
    var cell = card.querySelector(".job-card-skills");
    cell.querySelectorAll(".job-extra").forEach(function (tag) { tag.remove(); });
    var tags = Array.from(cell.querySelectorAll(".tag"));
    tags.forEach(function (tag) { tag.classList.remove("job-match"); });
    active.forEach(function (option) {
      var tag = tags.find(function (item) { return item.textContent.toLowerCase() === option.value; });
      if (!tag) {
        tag = document.createElement("span");
        tag.className = "tag job-extra";
        tag.textContent = option.label;
        cell.prepend(tag);
      }
      tag.classList.add("job-match");
    });
  }

  var jobs = core.directory({
    noun: "role",
    groups: groups,
    skills: ["specializations", "frameworks", "languages"],
    read: readJob,
    showTags: showTags,
    defaultSort: "newest",
    sorts: {
      title: function (a, b) { return a.title.localeCompare(b.title); },
      company: function (a, b) { return a.company.localeCompare(b.company) || a.title.localeCompare(b.title); }
    }
  });

  if (typeof module === "object") module.exports = jobs;
  else jobs.start();
})();
