(function () {
  var GROUPS = ["workModes", "jobTypes", "frameworks", "specializations", "languages", "sources"];

  function normalize(value) {
    return (value || "").toLowerCase().normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim()
      .replace(/\bsoc (?:2|ii)\b/g, "soc2")
      .replace(/\biso ?(?:iec )?(?=\d)/g, "iso ")
      .replace(/\bnist ?(?:sp ?)?(?=800)/g, "nist ")
      .replace(/\b800(53|171)\b/g, "800 $1")
      .replace(/\bfed ramp\b/g, "fedramp")
      .replace(/\bpci dss\b/g, "pcidss")
      .replace(/\bon site\b/g, "onsite")
      .replace(/\b(full|part)time\b/g, "$1 time")
      .replace(/\bgolang\b/g, "go")
      .replace(/\bnode ?js\b/g, "javascript")
      .replace(/\bu s(?: a)?\b/g, "us")
      .replace(/\bu k\b/g, "uk");
  }

  function locationText(location) {
    var text = normalize(location);
    if (/\b(?:united states|usa|us)\b/.test(text)) text += " united states usa us";
    if (/\b(?:united kingdom|uk)\b/.test(text)) text += " united kingdom uk";
    return text;
  }

  // Match word starts as people type. Short tokens like "Go", "US" and "AI"
  // need both boundaries so "governance" is not a match for the Go language.
  function terms(text) {
    if (!text) return [];
    return text.split(" ").map(function (word) {
      var exact = /^(go|ai|us|uk|it|eu|ca|ny|wa|dc|tx)$/.test(word);
      return " " + word + (exact ? " " : "");
    });
  }

  function matches(text, words) {
    return words.every(function (word) { return text.includes(word); });
  }

  function indexJob(data, index) {
    var title = " " + normalize(data.title) + " ";
    var company = " " + normalize(data.company) + " ";
    var location = " " + locationText(data.location) + " ";
    var groups = {};
    GROUPS.forEach(function (key) {
      groups[key] = (data[key] || "").split(",").filter(Boolean);
    });
    if (groups.workModes.includes("remote")) location += "remote ";
    var tags = GROUPS.map(function (key) { return data[key]; }).join(" ");
    return {
      index: index,
      title: title,
      company: company,
      location: location,
      text: title + company + location + normalize(tags) + " ",
      groups: groups,
      posted: data.posted
    };
  }

  function relevance(job, query, words) {
    if (job.title.trim() === query || job.company.trim() === query) return 100;
    var score = job.title.includes(" " + query) || job.company.includes(" " + query) ? 10 : 0;
    words.forEach(function (word) {
      if (job.title.includes(word)) score += 3;
      else if (job.company.includes(word)) score += 2;
    });
    return score;
  }

  function createSearch(records) {
    // Eleventy already supplies newest-first order. Stable sorts retain that
    // order for ties. Never sort or read the DOM to apply a location or facet.
    var orders = { newest: records.map(indexJob) };
    var previousQuery, previousSort, ordered;

    function order(query, sort) {
      if (query === previousQuery && sort === previousSort) return ordered;
      previousQuery = query;
      previousSort = sort;
      if (sort === "title" || sort === "company") {
        if (!orders[sort]) {
          orders[sort] = orders.newest.slice().sort(function (a, b) {
            return a[sort].localeCompare(b[sort]) || a.title.localeCompare(b.title);
          });
        }
      }
      var words = terms(query);
      var source = orders[sort] || orders.newest;
      if (!query) return source;
      var found = source.filter(function (job) { return matches(job.text, words); });
      if (sort === "relevance" && found.length > 1) {
        found.forEach(function (job) { job.score = relevance(job, query, words); });
        if (found.some(function (job) { return job.score !== found[0].score; })) {
          found.sort(function (a, b) { return b.score - a.score; });
        }
      }
      return found;
    }

    return function search(state) {
      ordered = order(normalize(state.query), state.sort || "relevance");
      var location = terms(normalize(state.location));
      var filters = state.filters || {};
      var keys = GROUPS.filter(function (key) { return filters[key] && filters[key].length; });
      var cutoff = "";
      if (state.days) {
        var date = new Date();
        date.setUTCDate(date.getUTCDate() - Number(state.days) + 1);
        cutoff = date.toISOString().slice(0, 10);
      }
      return ordered.filter(function (job) {
        if (cutoff && (!job.posted || job.posted < cutoff)) return false;
        if (!matches(job.location, location)) return false;
        return keys.every(function (key) {
          return filters[key].some(function (value) { return job.groups[key].includes(value); });
        });
      }).map(function (job) { return job.index; });
    };
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { createSearch: createSearch };
    return;
  }

  var pageSize = 30;
  var grid = document.querySelector(".jobs-directory .card-grid");
  var cards = Array.from(grid.children);
  var search = createSearch(cards.map(function (card) { return card.dataset; }));
  var form = document.querySelector(".job-query");
  var keywords = document.getElementById("search-input");
  var locationInput = document.getElementById("location-input");
  var datePosted = document.getElementById("date-posted");
  var sortSelect = document.getElementById("sort-select");
  var resultHeading = document.getElementById("job-results");
  var count = document.getElementById("results-count");
  var noun = document.getElementById("results-noun");
  var noResults = document.getElementById("no-results");
  var toolbar = document.querySelector(".jobs-toolbar");
  var showMore = document.querySelector("[data-show-more]");
  var moreButton = showMore.querySelector("button");
  var clear = document.querySelector(".job-summary [data-clear-filters]");
  var dialog = document.getElementById("job-filters");
  var openFilters = document.getElementById("open-filters");
  var badge = openFilters.querySelector(".count-badge");
  var showMatches = document.getElementById("show-matches");
  var findFilter = document.getElementById("find-filter");
  var options = Array.from(dialog.querySelectorAll("input[type=checkbox]"));
  var skills = options.filter(function (option) {
    return ["specializations", "frameworks", "languages"].includes(option.name);
  });
  var quickFilters = Array.from(document.querySelectorAll(".job-quick"));
  var selections = document.getElementById("job-selections");
  var params = new URLSearchParams(window.location.search);
  var page = Math.max(1, parseInt(params.get("page"), 10) || 1);
  var visible = new Set(cards.slice(0, pageSize));
  var filters = {};
  var results;
  var frame, urlTimer;

  // Restore known choices only. Existing shared URLs use comma-separated
  // group values, including the original workModes and jobTypes keys.
  keywords.value = params.get("q") || "";
  locationInput.value = params.get("location") || "";
  datePosted.value = params.get("days") || "";
  if (datePosted.selectedIndex < 0) datePosted.value = "";
  sortSelect.value = params.get("sort") || "";
  var selectedSort = sortSelect.value;
  options.forEach(function (option) {
    var values = (params.get(option.name) || "").toLowerCase().split(",");
    option.checked = values.some(function (value) { return value.trim() === option.value; });
  });

  function syncOptions() {
    var selected = options.filter(function (option) { return option.checked; });
    filters = {};
    selections.replaceChildren();
    selected.forEach(function (option) {
      if (!filters[option.name]) filters[option.name] = [];
      filters[option.name].push(option.value);
      if (quickFilters.some(function (button) { return button.option === option; })) return;
      var label = option.parentElement.textContent.trim();
      var pill = document.createElement("button");
      pill.type = "button";
      pill.className = "active-filter-pill";
      pill.textContent = label + " ×";
      pill.setAttribute("aria-label", "Remove " + label);
      pill.addEventListener("click", function () {
        option.checked = false;
        changeFilters();
        (selections.querySelector("button") || openFilters).focus();
      });
      selections.appendChild(pill);
    });
    quickFilters.forEach(function (button) {
      button.setAttribute("aria-pressed", String(button.option.checked));
    });
    badge.hidden = !selected.length;
    badge.textContent = selected.length;
    datePosted.parentElement.classList.toggle("is-active", Boolean(datePosted.value));
  }

  function writeUrl() {
    clearTimeout(urlTimer);
    function set(key, value) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    set("q", keywords.value.trim());
    set("location", locationInput.value.trim());
    set("sort", selectedSort);
    set("days", datePosted.value);
    set("page", page > 1 ? page : "");
    GROUPS.forEach(function (key) { set(key, (filters[key] || []).join(",")); });
    var query = params.toString();
    var next = window.location.pathname + (query ? "?" + query : "") + window.location.hash;
    if (next !== window.location.pathname + window.location.search + window.location.hash) {
      history.replaceState(history.state, "", next);
    }
  }

  // The static row has room for only the first two tags in each group.
  // Highlight matching tags, including tools and any omitted by the template.
  function showSkills(card, active) {
    var cell = card.querySelector(".job-card-skills");
    cell.querySelectorAll(".job-extra").forEach(function (tag) { tag.remove(); });
    var tags = Array.from(cell.querySelectorAll(".tag"));
    tags.forEach(function (tag) { tag.classList.remove("job-match"); });
    active.forEach(function (option) {
      if (!card.dataset[option.name].split(",").includes(option.value)) return;
      var tag = tags.find(function (item) { return item.textContent.toLowerCase() === option.value; });
      if (!tag) {
        tag = document.createElement("span");
        tag.className = "tag job-extra";
        tag.textContent = option.parentElement.textContent.trim();
        cell.prepend(tag);
      }
      tag.classList.add("job-match");
    });
  }

  function renderRows() {
    var words = terms(normalize(keywords.value)).filter(function (word) { return word.trim().length >= 2; });
    var active = skills.filter(function (option) {
      var label = " " + normalize(option.value) + " ";
      return option.checked || words.some(function (word) { return label.includes(word); });
    });
    var next = new Set(results.slice(0, page * pageSize).map(function (index) { return cards[index]; }));
    visible.forEach(function (card) {
      if (!next.has(card)) card.hidden = true;
    });

    // Keep the remaining static job links in the document. Only move rows
    // whose position changed, in the same order as keyboard navigation.
    var cursor = grid.firstElementChild;
    next.forEach(function (card) {
      if (active.length || card.querySelector(".job-match")) showSkills(card, active);
      if (!visible.has(card)) {
        card.removeAttribute("data-paged");
        card.hidden = false;
      }
      if (card === cursor) cursor = cursor.nextElementSibling;
      else grid.insertBefore(card, cursor);
    });
    visible = next;

    var remaining = results.length - next.size;
    showMore.hidden = !remaining;
    if (remaining) {
      showMore.querySelector("[data-show-more-status]").textContent = "Showing " + next.size + " of " + results.length;
      moreButton.textContent = "Show " + Math.min(pageSize, remaining) + " more";
    }
  }

  function update() {
    cancelAnimationFrame(frame);
    frame = null;
    var query = keywords.value.trim();
    var location = locationInput.value.trim();
    sortSelect.options[0].disabled = !query;
    sortSelect.value = selectedSort || (query ? "relevance" : "newest");
    if (!query && selectedSort === "relevance") sortSelect.value = "newest";
    results = search({
      query: query, location: location, filters: filters, days: datePosted.value, sort: sortSelect.value
    });
    page = Math.min(page, Math.ceil(results.length / pageSize) || 1);
    renderRows();
    count.textContent = results.length;
    noun.textContent = results.length === 1 ? "role" : "roles";
    showMatches.textContent = "Show " + results.length + " " + noun.textContent;
    clear.hidden = !(query || location || datePosted.value || Object.keys(filters).length);
    grid.hidden = toolbar.hidden = !results.length;
    noResults.hidden = Boolean(results.length);
  }

  function changeFilters() {
    page = 1;
    syncOptions();
    update();
    writeUrl();
  }

  function typeQuery() {
    if (window.scrollY && resultHeading.getBoundingClientRect().top < form.getBoundingClientRect().bottom) {
      document.querySelector(".job-refine").scrollIntoView({ block: "start" });
    }
    page = 1;
    if (!frame) frame = requestAnimationFrame(update);
    clearTimeout(urlTimer);
    urlTimer = setTimeout(writeUrl, 200);
  }

  function flush() {
    if (frame) update();
    writeUrl();
  }

  // Keep job URLs canonical. The detail page links back to its same-origin
  // referrer, and this tab remembers the exact position for that round trip.
  grid.addEventListener("click", function (event) {
    var link = event.target.closest(".job-card-title");
    if (!link) return;
    flush();
    try {
      sessionStorage.setItem("job-return", JSON.stringify({
        from: window.location.href, to: link.href, y: window.scrollY
      }));
    } catch (error) { /* Storage is optional. */ }
  });

  function restorePosition() {
    if (!document.referrer) return;
    var link = Array.from(visible).map(function (card) {
      return card.querySelector(".job-card-title");
    }).find(function (link) { return link.href === document.referrer; });
    if (!link) return;
    var saved;
    try {
      saved = JSON.parse(sessionStorage.getItem("job-return"));
    } catch (error) { /* Fall back to the returning role. */ }
    document.fonts.ready.then(function () {
      link.focus({ preventScroll: true });
      if (saved && saved.from === window.location.href && saved.to === link.href) {
        window.scrollTo(0, saved.y);
      } else {
        link.scrollIntoView({ block: "center" });
      }
    });
  }

  form.addEventListener("input", typeQuery);
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    flush();
    resultHeading.focus();
  });
  sortSelect.addEventListener("change", function () {
    selectedSort = sortSelect.value;
    page = 1;
    update();
    writeUrl();
  });

  quickFilters = quickFilters.filter(function (button) {
    button.option = options.find(function (option) {
      return option.name === button.dataset.group && option.value === button.value;
    });
    button.hidden = !button.option;
    button.addEventListener("click", function () {
      button.option.checked = !button.option.checked;
      changeFilters();
    });
    return button.option;
  });

  datePosted.addEventListener("change", changeFilters);
  dialog.addEventListener("change", function (event) {
    if (event.target.type === "checkbox") changeFilters();
  });
  function narrowOptions() {
    var words = terms(normalize(findFilter.value));
    options.forEach(function (option) {
      option.parentElement.hidden = !matches(" " + normalize(option.value) + " ", words);
    });
    dialog.querySelectorAll("fieldset").forEach(function (group) {
      group.hidden = !group.querySelector("label:not([hidden])");
    });
    dialog.querySelector("[role=status]").hidden = Boolean(dialog.querySelector("fieldset:not([hidden])"));
    dialog.querySelector(".job-filter-options").scrollTop = 0;
  }
  findFilter.addEventListener("input", narrowOptions);
  openFilters.addEventListener("click", function () {
    findFilter.value = "";
    narrowOptions();
    dialog.showModal();
  });
  dialog.querySelectorAll("[data-close-filters]").forEach(function (button) {
    button.addEventListener("click", function () { dialog.close(); });
  });
  dialog.addEventListener("click", function (event) {
    if (event.target === dialog) dialog.close();
  });

  function resetFilters() {
    datePosted.value = "";
    options.forEach(function (option) { option.checked = false; });
    changeFilters();
  }

  document.getElementById("reset-options").addEventListener("click", resetFilters);
  document.querySelectorAll("[data-clear-filters]").forEach(function (button) {
    button.addEventListener("click", function () {
      keywords.value = locationInput.value = selectedSort = "";
      resetFilters();
      keywords.focus();
    });
  });
  moreButton.addEventListener("click", function () {
    var firstNew = cards[results[visible.size]];
    page += 1;
    renderRows();
    writeUrl();
    firstNew.querySelector(".job-card-title").focus();
  });

  document.addEventListener("keydown", function (event) {
    if (dialog.open || event.isComposing || event.altKey) return;
    if (event.key === "Escape" && form.contains(event.target) && event.target.type === "search") {
      event.preventDefault();
      event.target.value = "";
      typeQuery();
      return;
    }
    var slash = event.key === "/" && !event.target.matches("input, textarea, select, [contenteditable]");
    if (slash || ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k")) {
      event.preventDefault();
      keywords.focus();
      keywords.select();
    }
  });

  syncOptions();
  update();
  restorePosition();
})();
