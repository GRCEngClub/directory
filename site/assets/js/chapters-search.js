(function () {
  var core = typeof module === "object" ? require("./directory-search") : window.DirectorySearch;

  // Chapter titles use postal abbreviations. Let people type full state names too.
  var states = {
    AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
    CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia",
    FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
    IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana",
    ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
    MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada",
    NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York",
    NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon",
    PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota",
    TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia",
    WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming"
  };

  var stateCodes = {};
  Object.keys(states).forEach(function (code) {
    stateCodes[states[code].toLowerCase()] = code;
  });
  var compoundStates = Object.keys(stateCodes).filter(function (name) { return name.includes(" "); });

  function chapterTerms(query, isLocation) {
    if (!query) return [];
    // Resolve complete phrases first, so "South Carolina North America"
    // cannot borrow "north" from the region to form North Carolina.
    var text = " " + (isLocation ? query : query.replace(/ in /g, " ")) + " ";
    compoundStates.forEach(function (name) {
      text = text.replace(" " + name + " ", " " + stateCodes[name] + " ");
    });
    var words = text.trim().split(" ");
    compoundStates.forEach(function (name) {
      var parts = name.split(" ");
      if (!parts.every(function (part) { return words.includes(part); })) return;
      parts.forEach(function (part) { words.splice(words.indexOf(part), 1); });
      words.push(stateCodes[name]);
    });
    return words.map(function (word) {
      // Only expanded state names are uppercase. A typed "Ky" in keywords
      // can also be the start of a lead's name.
      var exact = Object.hasOwn(states, isLocation ? word.toUpperCase() : word) || /^(us|uk|sf|vp)$/.test(word);
      return " " + word.toLowerCase() + (exact ? " " : "");
    });
  }

  function readCard(card) {
    // Read each name with its own role. No second copy of the roster in HTML.
    var leads = Array.from(card.querySelectorAll(".chapter-card-lead"), function (item) {
      return {
        name: item.querySelector(".chapter-card-lead-name").textContent.trim(),
        role: item.querySelector(".chapter-lead-role").textContent.trim(),
        element: item
      };
    });
    return Object.assign({ leads: leads }, card.dataset);
  }

  function readChapter(data, normalize) {
    var city = data.city || "";
    var country = (data.country || "").toLowerCase();
    var region = (data.region || "").toLowerCase();
    var status = (data.status || "").toLowerCase();
    var place = [city, data.slug, region, country];
    var state = city.match(/,\s*([A-Z]{2})$/);
    if (country === "united states") {
      if (state) place.push(states[state[1]]);
      else {
        var title = " " + normalize(city) + " ";
        Object.keys(stateCodes).forEach(function (name) {
          if (title.includes(" " + name + " ")) place.push(stateCodes[name]);
        });
      }
    }
    if (data.slug === "bay-area") place.push("San Francisco Oakland");
    if (data.slug === "los-angeles") place.push("LA");
    if (country === "united arab emirates") place.push("UAE");
    var leads = (data.leads || []).map(function (lead) {
      var role = (lead.role || "").toLowerCase();
      var text = normalize(lead.name + " " + role);
      if (role === "vice president") text += " vp";
      return { role: role, text: " " + text + " ", element: lead.element };
    });
    return {
      city: city,
      country: country,
      leads: leads,
      fields: [city, leads.map(function (lead) { return lead.text; }).join(" ")],
      location: place.join(" "),
      extra: status,
      groups: {
        status: [status], region: [region], country: [country],
        role: leads.map(function (lead) { return lead.role; })
      }
    };
  }

  // A chapter-wide match can span different people. Check the remaining words
  // and any selected roles against a single lead before showing the chapter.
  function matchRow(row, words, filters) {
    var chapter = row.location + row.extra + " ";
    var personal = words.filter(function (word) {
      var postal = Object.hasOwn(states, word.trim().toUpperCase());
      return !chapter.includes(postal ? word.trimEnd() + " " : word);
    });
    var roles = filters.role || [];
    if (!personal.length && !roles.length) {
      row.matches = null;
      return true;
    }
    row.matches = row.leads.map(function (lead) {
      if (roles.length && !roles.includes(lead.role)) return false;
      if (lead.role === "vice president" && personal.includes(" president") &&
          !personal.includes(" vice") && !personal.includes(" vp ")) return false;
      return personal.every(function (word) { return lead.text.includes(word); });
    });
    return row.matches.some(Boolean);
  }

  function renderRow(card, row) {
    row.leads.forEach(function (lead, i) {
      var hidden = row.matches !== null && !row.matches[i];
      if (lead.element.hidden !== hidden) lead.element.hidden = hidden;
    });
  }

  function byCity(a, b) { return a.city.localeCompare(b.city); }

  var chapters = core.directory({
    noun: "chapter",
    groups: ["status", "region", "role", "country"],
    skills: [],
    terms: chapterTerms,
    readCard: readCard,
    read: readChapter,
    matchRow: matchRow,
    renderRow: renderRow,
    defaultSort: "status",
    sorts: {
      city: byCity,
      country: function (a, b) { return a.country.localeCompare(b.country) || byCity(a, b); }
    }
  });

  if (typeof module === "object") module.exports = chapters;
  else chapters.start();
})();
