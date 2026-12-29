(function () {
  function normalize(value) {
    return (value || "").toLowerCase().normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .replace(/(\w)\+\+/g, "$1plusplus")
      .replace(/(\w)\+/g, "$1plus")
      .replace(/(\w)#/g, "$1sharp")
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
      .replace(/\bd c\b/g, "dc")
      .replace(/\bu k\b/g, "uk");
  }

  function locationText(location) {
    var text = normalize(location);
    if (/\b(?:united states|usa|us)\b/.test(text)) text += " united states usa us";
    if (/\b(?:united kingdom|uk)\b/.test(text)) text += " united kingdom uk";
    return text;
  }

  // Word starts allow partial queries. Give short terms like "Go" both
  // boundaries so they cannot accidentally match "governance".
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

  function indexRecord(data, index, config) {
    var record = config.read(data, normalize);
    record.index = index;
    record.location = " " + locationText(record.location) + " ";
    // Priority fields are ordered by relevance, e.g. person, title, company.
    record.fields = record.fields.map(function (field) { return " " + normalize(field) + " "; });
    var tags = config.skills.map(function (key) { return record.groups[key].join(" "); });
    record.text = record.fields.join("") + record.location + normalize(tags.concat(record.extra).join(" ")) + " ";
    return record;
  }

  function relevance(record, query, words) {
    var score = 0;
    record.fields.forEach(function (field, index) {
      var weight = record.fields.length - index;
      if (field.trim() === query) score += 100 * weight;
      else if (field.includes(" " + query)) score += 10;
      words.forEach(function (word) {
        if (field.includes(word)) score += weight;
      });
    });
    return score;
  }

  function createSearch(records, config) {
    var queryTerms = config.terms || terms;
    // Eleventy supplies the default order. Stable sorts retain it for ties.
    // Reuse the ranking when only the location or selected filters change.
    var orders = new Map();
    var previousQuery, previousSort, ordered;
    function order(query, sort, words) {
      if (query === previousQuery && sort === previousSort) return ordered;
      previousQuery = query;
      previousSort = sort;
      var compare = Object.hasOwn(config.sorts, sort) && config.sorts[sort];
      if (compare && !orders.has(sort)) orders.set(sort, records.slice().sort(compare));
      var source = orders.get(sort) || records;
      if (!query) return source;
      var found = source.filter(function (row) { return matches(row.text, words); });
      if (sort === "relevance" && found.length > 1) {
        found.forEach(function (row) { row.score = relevance(row, query, words); });
        if (found.some(function (row) { return row.score !== found[0].score; })) {
          found.sort(function (a, b) { return b.score - a.score; });
        }
      }
      return found;
    }

    return function search(state) {
      var query = normalize(state.query);
      var words = queryTerms(query);
      ordered = order(query, state.sort || "relevance", words);
      var location = queryTerms(normalize(state.location), true);
      var filters = state.filters || {};
      var keys = config.groups.filter(function (key) { return filters[key] && filters[key].length; });
      var cutoff = "";
      if (state.days) {
        var date = new Date();
        date.setUTCDate(date.getUTCDate() - Number(state.days) + 1);
        cutoff = date.toISOString().slice(0, 10);
      }
      return ordered.filter(function (row) {
        if (cutoff && (!row.posted || row.posted < cutoff)) return false;
        if (!matches(row.location, location)) return false;
        var selected = keys.every(function (key) {
          return filters[key].some(function (value) { return row.groups[key].includes(value); });
        });
        return selected && (!config.matchRow || config.matchRow(row, words, filters));
      }).map(function (row) { return row.index; });
    };
  }

  // Retain legacy comma-separated URLs. When a label itself contains a
  // comma (common in certification names), use repeated URL parameters.
  function readGroup(params, key, known) {
    return params.getAll(key).flatMap(function (raw) {
      var value = raw.toLowerCase().trim();
      if (known.has(value)) return [value];
      return value.split(",").map(function (item) { return item.trim(); })
        .filter(function (item) { return known.has(item); });
    });
  }

  function writeGroup(params, key, values) {
    params.delete(key);
    if (values.some(function (value) { return value.includes(","); })) {
      values.forEach(function (value) { params.append(key, value); });
    } else if (values.length) {
      params.set(key, values.join(","));
    }
  }

  // Engineers and Hire now link to the same profiles. A profile referrer
  // alone cannot tell us whether this is the listing the visitor came from.
  function returnPosition(saved, listing, referrer) {
    if (!saved || saved.from !== listing || saved.to !== referrer) return null;
    return Number.isFinite(saved.y) ? saved.y : null;
  }

  function directory(config) {
    function index(data, i) { return indexRecord(data, i, config); }
    return {
      createSearch: function (data) { return createSearch(data.map(index), config); },
      start: function () { bind(config, index); }
    };
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { directory: directory, readGroup: readGroup, writeGroup: writeGroup, returnPosition: returnPosition };
    return;
  }
  window.DirectorySearch = { directory: directory };

  function bind(config, index) {
    var form = document.querySelector(".search-query");
    if (!form) return;
    var pageSize = 30;
    var grid = document.querySelector(".directory .card-grid");
    var cards = Array.from(grid.children);
    var records = cards.map(function (card, i) {
      return index(config.readCard ? config.readCard(card) : card.dataset, i);
    });
    var search = createSearch(records, config);
    var keywords = document.getElementById("search-input");
    var locationInput = document.getElementById("location-input");
    var datePosted = document.getElementById("date-posted");
    var sortSelect = document.getElementById("sort-select");
    var resultHeading = document.querySelector(".search-summary h2");
    var count = document.getElementById("results-count");
    var noun = document.getElementById("results-noun");
    var noResults = document.getElementById("no-results");
    var toolbar = document.querySelector(".directory-toolbar");
    var showMore = document.querySelector("[data-show-more]");
    var moreButton = showMore.querySelector("button");
    var clear = document.querySelector(".search-summary [data-clear-filters]");
    var dialog = document.querySelector(".search-filters");
    var openFilters = document.getElementById("open-filters");
    var badge = openFilters.querySelector(".count-badge");
    var showMatches = document.getElementById("show-matches");
    var findFilter = document.getElementById("find-filter");
    var panels = Array.from(dialog.querySelectorAll("[data-filter-group]"));
    var selections = document.querySelector(".search-refine .active-filter-pills");
    var params = new URLSearchParams(window.location.search);
    var page = Math.max(1, parseInt(params.get("page"), 10) || 1);
    var visible = new Set(cards.slice(0, pageSize));
    var filters = {};
    var results;
    var frame, urlTimer;

    keywords.value = params.get("q") || "";
    locationInput.value = params.get("location") || "";
    if (datePosted) {
      datePosted.value = params.get("days") || "";
      if (datePosted.selectedIndex < 0) datePosted.value = "";
    }
    sortSelect.value = params.get("sort") || "";
    var selectedSort = sortSelect.value;
    var lookup = {};
    config.groups.forEach(function (key) { lookup[key] = new Map(); });
    var options = Array.from(dialog.querySelectorAll("input[type=checkbox]")).map(function (input, id) {
      var label = input.parentElement.textContent.trim();
      var option = {
        id: id, input: input, key: input.name, value: input.value, label: label,
        text: " " + normalize(label) + " "
      };
      lookup[input.name].set(input.value, option);
      return option;
    });
    config.groups.forEach(function (key) {
      readGroup(params, key, lookup[key]).forEach(function (value) {
        lookup[key].get(value).input.checked = true;
      });
    });

    // An engineer can list the same standard as a framework and a credential.
    // Keep selections distinct outside the dialog, where group titles are gone.
    options.forEach(function (option) {
      var group = config.groupLabels && config.groupLabels[option.key];
      var shared = group && config.groups.some(function (key) {
        return key !== option.key && lookup[key].has(option.value);
      });
      option.displayLabel = shared ? option.label + " (" + group + ")" : option.label;
    });

    document.querySelectorAll(".search-quick").forEach(function (button) {
      var option = lookup[button.dataset.group].get(button.value);
      if (!option) {
        button.hidden = true;
        return;
      }
      option.quick = button;
      if (option.displayLabel !== option.label) button.setAttribute("aria-label", option.displayLabel);
      button.addEventListener("click", function () {
        option.input.checked = !option.input.checked;
        changeFilters();
      });
    });

    function syncOptions() {
      filters = {};
      selections.replaceChildren();
      var total = 0;
      options.forEach(function (option) {
        if (option.quick) option.quick.setAttribute("aria-pressed", String(option.input.checked));
        if (!option.input.checked) return;
        total++;
        if (!filters[option.key]) filters[option.key] = [];
        filters[option.key].push(option.value);
        if (option.quick) return;
        var pill = document.createElement("button");
        pill.type = "button";
        pill.className = "active-filter-pill";
        pill.textContent = option.displayLabel + " ×";
        pill.setAttribute("aria-label", "Remove " + option.displayLabel);
        pill.addEventListener("click", function () {
          option.input.checked = false;
          changeFilters();
          (selections.querySelector("button") || openFilters).focus();
        });
        selections.appendChild(pill);
      });
      panels.forEach(function (group) {
        var counter = group.querySelector(".count-badge");
        if (!counter) return;
        var selected = group.querySelectorAll("input:checked").length;
        counter.hidden = !selected;
        counter.textContent = selected;
      });
      badge.hidden = !total;
      badge.textContent = total;
      if (datePosted) datePosted.parentElement.classList.toggle("is-active", Boolean(datePosted.value));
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
      if (datePosted) set("days", datePosted.value);
      set("page", page > 1 ? page : "");
      config.groups.forEach(function (key) { writeGroup(params, key, filters[key] || []); });
      var query = params.toString();
      if (window.location.search.slice(1) !== query) {
        var next = window.location.pathname + (query ? "?" + query : "") + window.location.hash;
        history.replaceState(history.state, "", next);
      }
    }

    // Only decorate the visible rows and only when their matching skills change.
    records.forEach(function (row) {
      row.tags = config.skills.flatMap(function (key) {
        return row.groups[key].map(function (value) { return lookup[key].get(value); }).filter(Boolean);
      });
      row.highlighted = "";
    });

    function prioritizeTags() {
      var query = " " + normalize(keywords.value) + " ";
      // Once a complete phrase matches, e.g. ISO 27001, don't highlight
      // every other ISO standard on the same row.
      var phrases = options.filter(function (option) { return query.includes(option.text); });
      var words = terms(query.trim()).filter(function (word) {
        return word.trim().length >= 2 && !phrases.some(function (option) { return option.text.includes(word); });
      });
      options.forEach(function (option) {
        if (option.input.checked) option.priority = 3;
        else if (query.includes(option.text)) option.priority = 2;
        else option.priority = words.some(function (word) { return option.text.includes(word); }) ? 1 : 0;
      });
    }

    function renderTags(card, row) {
      var active = row.tags.filter(function (tag) { return tag.priority; });
      if (active.length > 1) active.sort(function (a, b) { return b.priority - a.priority; });
      var highlight = active.map(function (tag) { return tag.id + ":" + tag.priority; }).join(",");
      if (highlight !== row.highlighted) {
        config.showTags(card, active, row.tags);
        row.highlighted = highlight;
      }
    }

    function renderRows() {
      if (config.showTags) prioritizeTags();
      var next = new Set();
      results.slice(0, page * pageSize).forEach(function (i) {
        var card = cards[i], row = records[i];
        if (config.showTags) renderTags(card, row);
        if (config.renderRow) config.renderRow(card, row);
        next.add(card);
      });
      visible.forEach(function (card) {
        if (!next.has(card)) card.hidden = true;
      });

      // Keep all static links in the document. Move rows only as needed and
      // keep the keyboard traversal order consistent with what is displayed.
      var cursor = grid.firstElementChild;
      next.forEach(function (card) {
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
      sortSelect.value = selectedSort || (query ? "relevance" : config.defaultSort);
      if (!query && selectedSort === "relevance") sortSelect.value = config.defaultSort;
      results = search({
        query: query, location: location, filters: filters, days: datePosted && datePosted.value, sort: sortSelect.value
      });
      page = Math.min(page, Math.ceil(results.length / pageSize) || 1);
      renderRows();
      count.textContent = results.length;
      noun.textContent = config.noun + (results.length === 1 ? "" : "s");
      showMatches.textContent = "Show " + results.length + " " + noun.textContent;
      clear.hidden = !(query || location || (datePosted && datePosted.value) || Object.keys(filters).length);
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
        document.querySelector(".search-refine").scrollIntoView({ block: "start" });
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

    // Keep the search on the listing URL and remember the exact position in this tab.
    var returnKey = config.noun + "-return";
    grid.addEventListener("click", function (event) {
      var link = event.target.closest(".card-name");
      if (!link) return;
      flush();
      try {
        sessionStorage.setItem(returnKey, JSON.stringify({
          from: window.location.pathname + window.location.search, to: link.href, y: window.scrollY
        }));
      } catch (error) { /* Storage is optional. */ }
    });

    function restorePosition() {
      if (!document.referrer) return;
      var saved;
      try {
        saved = JSON.parse(sessionStorage.getItem(returnKey));
      } catch (error) { return; }
      var y = returnPosition(saved, window.location.pathname + window.location.search, document.referrer);
      if (y === null) return;
      var link = Array.from(visible).map(function (card) {
        return card.querySelector(".card-name");
      }).find(function (link) { return link.href === document.referrer; });
      if (!link) return;
      document.fonts.ready.then(function () {
        link.focus({ preventScroll: true });
        window.scrollTo(0, y);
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

    if (datePosted) datePosted.addEventListener("change", changeFilters);
    dialog.addEventListener("change", function (event) {
      if (event.target.type === "checkbox") changeFilters();
    });
    function narrowOptions() {
      var words = terms(normalize(findFilter.value));
      options.forEach(function (option) {
        option.input.parentElement.hidden = !matches(option.text, words);
      });
      panels.forEach(function (group) {
        group.hidden = !group.querySelector("label:not([hidden])");
        if (group.tagName !== "DETAILS") return;
        if (words.length) {
          if (group.dataset.wasOpen === undefined) group.dataset.wasOpen = String(group.open);
          group.open = !group.hidden;
        } else if (group.dataset.wasOpen !== undefined) {
          group.open = group.dataset.wasOpen === "true";
          delete group.dataset.wasOpen;
        }
      });
      dialog.querySelector("[role=status]").hidden = panels.some(function (group) { return !group.hidden; });
      dialog.querySelector(".search-filter-options").scrollTop = 0;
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
      if (datePosted) datePosted.value = "";
      options.forEach(function (option) { option.input.checked = false; });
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
      firstNew.querySelector(".card-name").focus();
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
  }
})();
