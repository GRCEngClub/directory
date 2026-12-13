(function () {
  'use strict';

  var form = document.getElementById('post-job-form');
  if (!form) return;

  var REDUCE_MOTION = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var SCROLL_BEHAVIOR = REDUCE_MOTION ? 'auto' : 'smooth';
  var REPO_OWNER = 'GRCEngClub';
  var REPO_NAME = 'directory';
  var JOB_SUBMISSION_START = '<!-- JOB_SUBMISSION_START -->';
  var JOB_SUBMISSION_END = '<!-- JOB_SUBMISSION_END -->';
  var PREFILLED_ISSUE_BODY = [
    'Paste the copied job Markdown into this issue body, replacing this text, then click "Submit new issue".',
    '',
    'If the Markdown is not on your clipboard, return to https://directory.grcengclub.com/jobs/post/ and click "Copy job Markdown" again.'
  ].join('\n');

  var state = {
    work_modes: [],
    job_types: ['Full-time'],
    specializations: [],
    frameworks: [],
    languages: []
  };

  var submitState = {
    issueUrl: '',
    payload: '',
    markdown: ''
  };

  var currentStep = 1;
  var firstInvalidField = null;

  var matchIndex = [];
  var matchDataEl = document.getElementById('engineer-match-data');
  if (matchDataEl) {
    try {
      matchIndex = JSON.parse(matchDataEl.textContent || '[]');
    } catch (e) {
      matchIndex = [];
    }
  }

  function $(sel) { return document.querySelector(sel); }
  function $$(sel) { return document.querySelectorAll(sel); }

  function trimVal(sel) {
    var el = $(sel);
    return el ? (el.value || '').trim() : '';
  }

  function stripLeadingBullet(line) {
    return line.replace(/^[-*•]+\s+/, '');
  }

  function slugify(value) {
    return String(value || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 72);
  }

  function sanitizeNunjucks(value) {
    return String(value || '')
      .replace(/\{\{/g, '{ {')
      .replace(/\}\}/g, '} }')
      .replace(/\{%/g, '{ %')
      .replace(/%\}/g, '% }');
  }

  function escYaml(str) {
    return sanitizeNunjucks(str)
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"')
      .replace(/\r?\n/g, ' ');
  }

  function escHtml(str) {
    var div = document.createElement('div');
    div.textContent = str || '';
    return div.innerHTML;
  }

  function isValidHttpUrl(value) {
    try {
      var url = new URL(value);
      return url.protocol === 'http:' || url.protocol === 'https:';
    } catch (error) {
      return false;
    }
  }

  function isValidEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  }

  function hasDangerousHtml(value) {
    return /<script|<iframe|<embed|<object|onerror=|onload=|onclick=|onmouseover=|javascript:/i.test(value || '');
  }

  function addDaysIso(days) {
    var date = new Date();
    date.setDate(date.getDate() + (Number(days) || 30));
    return date.toISOString().slice(0, 10);
  }

  function todayIso() {
    return new Date().toISOString().slice(0, 10);
  }

  function showStep(n) {
    $$('#post-job-form .form-step').forEach(function (el) {
      el.hidden = Number(el.dataset.step) !== n;
    });

    $$('#job-step-indicator .step').forEach(function (el) {
      var stepNumber = Number(el.dataset.step);
      var isFuture = stepNumber > n;
      el.classList.toggle('active', stepNumber === n);
      el.classList.toggle('completed', stepNumber < n);
      el.disabled = isFuture;
      if (stepNumber === n) {
        el.setAttribute('aria-current', 'step');
        el.removeAttribute('aria-disabled');
      } else {
        el.removeAttribute('aria-current');
        if (isFuture) el.setAttribute('aria-disabled', 'true');
        else el.removeAttribute('aria-disabled');
      }
    });

    currentStep = n;
    if (n === 4) {
      renderFullPreview();
      updateEmailLink();
    }
    window.scrollTo({ top: 0, behavior: SCROLL_BEHAVIOR });
  }

  document.addEventListener('click', function (event) {
    var nextBtn = event.target.closest('#post-job-form [data-next]');
    if (nextBtn) {
      if (validateStep(currentStep)) showStep(Number(nextBtn.dataset.next));
      return;
    }

    var prevBtn = event.target.closest('#post-job-form [data-prev]');
    if (prevBtn) {
      showStep(Number(prevBtn.dataset.prev));
    }
  });

  $$('#job-step-indicator .step').forEach(function (el) {
    el.addEventListener('click', function () {
      var target = Number(el.dataset.step);
      if (target < currentStep) {
        showStep(target);
      } else if (target === currentStep + 1 && validateStep(currentStep)) {
        showStep(target);
      }
    });
  });

  /* --- Chip selectors --- */
  function syncChips(container, field) {
    state[field] = [];
    container.querySelectorAll('.chip.active').forEach(function (chip) {
      state[field].push(chip.dataset.value);
    });
    updateLiveSidebar();
  }

  $$('#post-job-form .chip-selector').forEach(function (container) {
    var field = container.dataset.field;
    container.addEventListener('click', function (event) {
      var chip = event.target.closest('.chip');
      if (!chip) return;
      var active = chip.classList.toggle('active');
      chip.setAttribute('aria-pressed', active ? 'true' : 'false');
      syncChips(container, field);
      clearFieldError(field);
    });
  });

  function addCustomChip(inputEl, containerId, fieldName) {
    var value = (inputEl.value || '').trim();
    if (!value) return;

    var container = $(containerId);
    var needle = value.toLowerCase();
    var existing = Array.prototype.find.call(container.querySelectorAll('.chip'), function (chip) {
      return (chip.dataset.value || '').toLowerCase() === needle;
    });

    if (existing) {
      existing.classList.add('active');
      existing.setAttribute('aria-pressed', 'true');
    } else {
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip active';
      chip.dataset.value = value;
      chip.setAttribute('aria-pressed', 'true');
      chip.textContent = value;
      container.appendChild(chip);
    }

    inputEl.value = '';
    syncChips(container, fieldName);
    clearFieldError(fieldName);
  }

  function bindCustomAdd(btnId, inputId, containerId, fieldName) {
    var btn = $(btnId);
    var input = $(inputId);
    if (!btn || !input) return;
    btn.addEventListener('click', function () {
      addCustomChip(input, containerId, fieldName);
    });
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        addCustomChip(input, containerId, fieldName);
      }
    });
  }

  bindCustomAdd('#add-custom-job-specialization', '#custom-job-specialization', '#chips-job-specializations', 'specializations');
  bindCustomAdd('#add-custom-job-language', '#custom-job-language', '#chips-job-languages', 'languages');

  /* --- Error handling --- */
  var FIELD_CONTAINERS = {
    title: '#job-title',
    company: '#job-company',
    location: '#job-location',
    work_modes: '#chips-work-modes',
    job_types: '#chips-job-types',
    apply_url: '#job-apply-url',
    role_url: '#job-role-url',
    specializations: '#chips-job-specializations',
    summary: '#job-summary',
    overview: '#job-overview',
    contact_linkedin: '#contact-linkedin',
    contact_email: '#contact-email'
  };

  function clearFieldError(field) {
    var err = $('#error-' + field);
    var container = FIELD_CONTAINERS[field] ? $(FIELD_CONTAINERS[field]) : null;
    if (err) err.textContent = '';
    if (container) {
      container.removeAttribute('aria-invalid');
      container.removeAttribute('aria-describedby');
    }
  }

  function clearErrors() {
    firstInvalidField = null;
    Object.keys(FIELD_CONTAINERS).forEach(clearFieldError);
  }

  function setError(field, message) {
    var err = $('#error-' + field);
    var container = FIELD_CONTAINERS[field] ? $(FIELD_CONTAINERS[field]) : null;
    if (err) err.textContent = message;
    if (container) {
      container.setAttribute('aria-invalid', 'true');
      container.setAttribute('aria-describedby', 'error-' + field);
    }
    if (!firstInvalidField && container) {
      firstInvalidField = container.classList.contains('chip-selector')
        ? container.querySelector('.chip') || container
        : container;
    }
  }

  function focusFirstInvalid() {
    if (!firstInvalidField) return;
    if (typeof firstInvalidField.focus === 'function') {
      firstInvalidField.focus({ preventScroll: true });
    }
    if (typeof firstInvalidField.scrollIntoView === 'function') {
      firstInvalidField.scrollIntoView({ behavior: SCROLL_BEHAVIOR, block: 'center' });
    }
  }

  function validateStep(step, options) {
    var cfg = options || {};
    clearErrors();
    var valid = true;

    if (step === 1) {
      if (!trimVal('#job-title')) {
        setError('title', 'Job title is required.');
        valid = false;
      }
      if (!trimVal('#job-company')) {
        setError('company', 'Company name is required.');
        valid = false;
      }
      if (!trimVal('#job-location')) {
        setError('location', 'Location is required.');
        valid = false;
      }
      if (!state.work_modes.length) {
        setError('work_modes', 'Select at least one work mode.');
        valid = false;
      }
      if (!state.job_types.length) {
        setError('job_types', 'Select at least one employment type.');
        valid = false;
      }
      var applyUrl = trimVal('#job-apply-url');
      if (!applyUrl) {
        setError('apply_url', 'Application URL is required.');
        valid = false;
      } else if (!isValidHttpUrl(applyUrl)) {
        setError('apply_url', 'Use a full URL starting with http:// or https://.');
        valid = false;
      }
      var roleUrl = trimVal('#job-role-url');
      if (roleUrl && !isValidHttpUrl(roleUrl)) {
        setError('role_url', 'Use a full URL starting with http:// or https://.');
        valid = false;
      }
    }

    if (step === 2) {
      if (!state.specializations.length) {
        setError('specializations', 'Select at least one GRC specialization so engineers can filter and match.');
        valid = false;
      }
    }

    if (step === 3) {
      var summary = trimVal('#job-summary');
      var overview = trimVal('#job-overview');
      if (!summary) {
        setError('summary', 'A short role summary is required.');
        valid = false;
      } else if (hasDangerousHtml(summary)) {
        setError('summary', 'Remove embedded HTML or scripts from the summary.');
        valid = false;
      }

      if (!overview) {
        setError('overview', 'A role overview is required.');
        valid = false;
      } else if (hasDangerousHtml(overview)) {
        setError('overview', 'Remove embedded HTML or scripts from the overview.');
        valid = false;
      }

      var linkedin = trimVal('#contact-linkedin');
      if (linkedin && !/^https?:\/\/(www\.)?linkedin\.com\//i.test(linkedin)) {
        setError('contact_linkedin', 'Use a valid LinkedIn URL starting with https://linkedin.com/.');
        valid = false;
      }

      var email = trimVal('#contact-email');
      if (email && !isValidEmail(email)) {
        setError('contact_email', 'Enter a valid email address.');
        valid = false;
      }
    }

    if (!valid && !cfg.deferFocus) focusFirstInvalid();
    return valid;
  }

  function validateAllSteps() {
    for (var s = 1; s <= 3; s += 1) {
      if (!validateStep(s, { deferFocus: true })) {
        showStep(s);
        focusFirstInvalid();
        return false;
      }
    }
    clearErrors();
    return true;
  }

  /* --- Data & Markdown generation --- */
  function getFormData() {
    var title = trimVal('#job-title');
    var company = trimVal('#job-company');
    var postedDate = todayIso();
    var duration = Number(trimVal('#job-duration')) || 30;
    var expiresDate = addDaysIso(duration);
    var baseSlug = slugify(company + '-' + title) || 'grc-role';

    return {
      title: title,
      company: company,
      slug: baseSlug + '-' + postedDate.replace(/-/g, ''),
      location: trimVal('#job-location'),
      compensation: trimVal('#job-compensation'),
      work_modes: state.work_modes.slice(),
      job_types: state.job_types.slice(),
      apply_url: trimVal('#job-apply-url'),
      role_url: trimVal('#job-role-url'),
      posted_date: postedDate,
      expires_date: expiresDate,
      specializations: state.specializations.slice(),
      frameworks: state.frameworks.slice(),
      languages: state.languages.slice(),
      summary: trimVal('#job-summary'),
      overview: trimVal('#job-overview'),
      responsibilities: trimVal('#job-responsibilities'),
      requirements: trimVal('#job-requirements'),
      contact_name: trimVal('#contact-name'),
      contact_role: trimVal('#contact-role'),
      contact_linkedin: trimVal('#contact-linkedin'),
      contact_email: trimVal('#contact-email')
    };
  }

  function pushYamlList(lines, key, values) {
    if (!values || !values.length) return;
    lines.push(key + ':');
    values.forEach(function (item) {
      lines.push('  - "' + escYaml(item) + '"');
    });
  }

  function generateJobMarkdown(data) {
    var lines = ['---'];
    lines.push('title: "' + escYaml(data.title) + '"');
    lines.push('company: "' + escYaml(data.company) + '"');
    lines.push('slug: "' + escYaml(data.slug) + '"');
    lines.push('status: "published"');
    lines.push('source: "Direct"');
    lines.push('sources:');
    lines.push('  - "Direct"');
    if (data.role_url) lines.push('role_url: "' + escYaml(data.role_url) + '"');
    lines.push('apply_url: "' + escYaml(data.apply_url) + '"');
    lines.push('posted_date: "' + data.posted_date + '"');
    lines.push('expires_date: "' + data.expires_date + '"');
    lines.push('location: "' + escYaml(data.location) + '"');
    pushYamlList(lines, 'work_modes', data.work_modes);
    pushYamlList(lines, 'job_types', data.job_types);
    pushYamlList(lines, 'specializations', data.specializations);
    pushYamlList(lines, 'frameworks', data.frameworks);
    pushYamlList(lines, 'languages', data.languages);
    if (data.compensation) lines.push('compensation: "' + escYaml(data.compensation) + '"');
    if (data.summary) lines.push('summary: "' + escYaml(data.summary) + '"');

    if (data.contact_name || data.contact_role || data.contact_linkedin || data.contact_email) {
      lines.push('hiring_contact:');
      if (data.contact_name) lines.push('  name: "' + escYaml(data.contact_name) + '"');
      if (data.contact_role) lines.push('  role: "' + escYaml(data.contact_role) + '"');
      if (data.contact_linkedin) lines.push('  linkedin: "' + escYaml(data.contact_linkedin) + '"');
      if (data.contact_email) lines.push('  email: "' + escYaml(data.contact_email) + '"');
    }

    lines.push('---');
    lines.push('');

    if (data.overview) {
      lines.push('## Role overview');
      lines.push('');
      lines.push(sanitizeNunjucks(data.overview));
      lines.push('');
    }

    if (data.responsibilities) {
      var respItems = data.responsibilities.split('\n').map(function (l) { return stripLeadingBullet(l.trim()); }).filter(Boolean);
      if (respItems.length) {
        lines.push('## What you will work on');
        lines.push('');
        respItems.forEach(function (item) {
          lines.push('- ' + sanitizeNunjucks(item));
        });
        lines.push('');
      }
    }

    if (data.requirements) {
      var reqItems = data.requirements.split('\n').map(function (l) { return stripLeadingBullet(l.trim()); }).filter(Boolean);
      if (reqItems.length) {
        lines.push('## What we are looking for');
        lines.push('');
        reqItems.forEach(function (item) {
          lines.push('- ' + sanitizeNunjucks(item));
        });
        lines.push('');
      }
    }

    return lines.join('\n');
  }

  /* --- Live Sidebar: Matching GRC Engineers + Board Card Preview --- */
  function scoreMatches() {
    var specSet = {};
    var fwSet = {};
    var langSet = {};
    state.specializations.forEach(function (v) { specSet[v.toLowerCase()] = true; });
    state.frameworks.forEach(function (v) { fwSet[v.toLowerCase()] = true; });
    state.languages.forEach(function (v) { langSet[v.toLowerCase()] = true; });

    var hasSelection = state.specializations.length || state.frameworks.length || state.languages.length;
    if (!hasSelection) {
      var hireNowCount = matchIndex.filter(function (e) { return e.hireNow; }).length;
      return {
        hasSelection: false,
        total: matchIndex.length,
        hireNow: hireNowCount,
        top: matchIndex.filter(function (e) { return e.hireNow; }).slice(0, 3)
      };
    }

    var scored = [];
    matchIndex.forEach(function (eng) {
      var score = 0;
      (eng.specializations || []).forEach(function (s) { if (specSet[s]) score += 4; });
      (eng.frameworks || []).forEach(function (f) { if (fwSet[f]) score += 2; });
      (eng.languages || []).forEach(function (l) { if (langSet[l]) score += 1; });
      if (score > 0) scored.push({ eng: eng, score: score });
    });

    scored.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      if (b.eng.hireNow !== a.eng.hireNow) return b.eng.hireNow ? 1 : -1;
      return a.eng.name.localeCompare(b.eng.name);
    });

    var hireNowMatched = scored.filter(function (item) { return item.eng.hireNow; }).length;
    return {
      hasSelection: true,
      total: scored.length,
      hireNow: hireNowMatched,
      top: scored.slice(0, 4).map(function (item) { return item.eng; })
    };
  }

  function updateLiveSidebar() {
    var matchCountEl = $('#match-count-num');
    var matchSummaryEl = $('#match-summary-text');
    var sampleListEl = $('#match-sample-list');
    var result = scoreMatches();

    if (matchCountEl) matchCountEl.textContent = String(result.total);
    if (matchSummaryEl) {
      if (!result.hasSelection) {
        matchSummaryEl.textContent = matchIndex.length + ' GRC engineers in the directory (' + result.hireNow + ' actively looking on Hire them now). Pick specializations or frameworks to estimate overlap.';
      } else if (result.total === 0) {
        matchSummaryEl.textContent = 'No exact tag overlaps yet. Broaden specializations or frameworks so your listing surfaces matching engineers.';
      } else {
        matchSummaryEl.textContent = result.total + ' directory ' + (result.total === 1 ? 'engineer matches' : 'engineers match') + ' your selected stack' + (result.hireNow ? ' (' + result.hireNow + ' actively looking on Hire them now).' : '.');
      }
    }

    if (sampleListEl) {
      sampleListEl.innerHTML = '';
      result.top.forEach(function (eng) {
        var link = document.createElement('a');
        link.href = '/engineers/' + encodeURIComponent(eng.github) + '/';
        link.target = '_blank';
        link.rel = 'noopener';
        link.className = 'match-sample-item';

        var img = document.createElement('img');
        img.src = 'https://github.com/' + encodeURIComponent(eng.github) + '.png?size=64';
        img.alt = '';
        img.width = 32;
        img.height = 32;
        img.className = 'match-sample-avatar';
        img.setAttribute('data-initial', (eng.name || '?').charAt(0));

        var info = document.createElement('div');
        info.className = 'match-sample-info';
        var nameSpan = document.createElement('span');
        nameSpan.className = 'match-sample-name';
        nameSpan.textContent = eng.name;
        var roleSpan = document.createElement('span');
        roleSpan.className = 'match-sample-role';
        roleSpan.textContent = eng.title || eng.company || 'GRC Engineer';
        info.appendChild(nameSpan);
        info.appendChild(roleSpan);

        link.appendChild(img);
        link.appendChild(info);

        if (eng.hireNow) {
          var badge = document.createElement('span');
          badge.className = 'hire-badge';
          badge.textContent = 'Hire now';
          link.appendChild(badge);
        }

        sampleListEl.appendChild(link);
      });
    }

    // Update live card preview
    var titleEl = $('#preview-card-title');
    var compEl = $('#preview-card-company');
    var tagsEl = $('#preview-card-tags');
    var title = trimVal('#job-title') || 'Your GRC role title';
    var company = trimVal('#job-company') || 'Company name';
    var loc = trimVal('#job-location') || 'Location';
    var pay = trimVal('#job-compensation');

    if (titleEl) titleEl.textContent = title;
    if (compEl) compEl.textContent = company + ' - ' + loc;
    if (tagsEl) {
      var html = '';
      state.work_modes.slice(0, 2).forEach(function (m) {
        html += '<span class="tag tag-available">' + escHtml(m) + '</span>';
      });
      state.job_types.slice(0, 1).forEach(function (t) {
        html += '<span class="tag tag-plain">' + escHtml(t) + '</span>';
      });
      if (pay) {
        html += '<span class="tag tag-accent">' + escHtml(pay) + '</span>';
      }
      state.frameworks.slice(0, 2).forEach(function (fw) {
        html += '<span class="tag tag-outline">' + escHtml(fw) + '</span>';
      });
      tagsEl.innerHTML = html || '<span class="tag tag-plain">Full-time</span>';
    }
  }

  ['#job-title', '#job-company', '#job-location', '#job-compensation'].forEach(function (sel) {
    var el = $(sel);
    if (el) el.addEventListener('input', updateLiveSidebar);
  });

  function renderFullPreview() {
    var data = getFormData();
    var container = $('#job-preview');
    if (!container) return;

    var html = '<div style="display:flex;flex-direction:column;gap:1rem;">';
    html += '<div>';
    html += '<span class="tag tag-direct" style="margin-bottom:0.5rem;">Direct post</span>';
    html += '<h3 style="font-size:1.35rem;margin-bottom:0.25rem;">' + escHtml(data.title) + '</h3>';
    html += '<p style="font-size:0.94rem;color:var(--text-primary);">' + escHtml(data.company) + ' - ' + escHtml(data.location) + '</p>';
    if (data.summary) html += '<p style="margin-top:0.65rem;font-size:0.92rem;">' + escHtml(data.summary) + '</p>';
    html += '<div class="tags" style="margin-top:0.75rem;">';
    data.work_modes.forEach(function (m) { html += '<span class="tag tag-available">' + escHtml(m) + '</span>'; });
    data.job_types.forEach(function (t) { html += '<span class="tag tag-plain">' + escHtml(t) + '</span>'; });
    if (data.compensation) html += '<span class="tag tag-accent">' + escHtml(data.compensation) + '</span>';
    html += '</div></div>';

    if (data.specializations.length || data.frameworks.length || data.languages.length) {
      html += '<div class="tags">';
      data.specializations.forEach(function (s) { html += '<span class="tag tag-accent">' + escHtml(s) + '</span>'; });
      data.frameworks.forEach(function (f) { html += '<span class="tag tag-outline">' + escHtml(f) + '</span>'; });
      data.languages.forEach(function (l) { html += '<span class="tag tag-language">' + escHtml(l) + '</span>'; });
      html += '</div>';
    }

    if (data.overview) {
      html += '<div class="job-body"><h3>Role overview</h3><p>' + escHtml(data.overview) + '</p></div>';
    }

    if (data.responsibilities) {
      var rList = data.responsibilities.split('\n').map(function (l) { return stripLeadingBullet(l.trim()); }).filter(Boolean);
      if (rList.length) {
        html += '<div class="job-body"><h3>What you will work on</h3><ul>';
        rList.forEach(function (item) { html += '<li>' + escHtml(item) + '</li>'; });
        html += '</ul></div>';
      }
    }

    if (data.requirements) {
      var qList = data.requirements.split('\n').map(function (l) { return stripLeadingBullet(l.trim()); }).filter(Boolean);
      if (qList.length) {
        html += '<div class="job-body"><h3>What we are looking for</h3><ul>';
        qList.forEach(function (item) { html += '<li>' + escHtml(item) + '</li>'; });
        html += '</ul></div>';
      }
    }

    if (data.contact_name || data.contact_role || data.contact_linkedin || data.contact_email) {
      html += '<div class="job-contact-box">';
      html += '<span class="job-contact-box-label">Hiring contact</span>';
      if (data.contact_name) html += '<span class="job-contact-box-name">' + escHtml(data.contact_name) + '</span>';
      if (data.contact_role) html += '<span class="job-contact-box-role">' + escHtml(data.contact_role) + '</span>';
      html += '<div class="job-contact-links">';
      if (data.contact_linkedin) html += '<a href="' + escHtml(data.contact_linkedin) + '" target="_blank" rel="noopener">LinkedIn</a>';
      if (data.contact_email) html += '<a href="mailto:' + escHtml(data.contact_email) + '">' + escHtml(data.contact_email) + '</a>';
      html += '</div></div>';
    }

    html += '</div>';
    container.innerHTML = html;
  }

  /* --- Submission Markdown & Clipboard --- */
  function sanitizeSubmissionMarkdown(markdown) {
    return String(markdown || '')
      .replace(/<!--\s*JOB_SUBMISSION_(?:START|END)\s*-->/g, '')
      .replace(/````/g, '```')
      .trim();
  }

  function buildSubmissionPayload(markdown) {
    var clean = sanitizeSubmissionMarkdown(markdown);
    return [
      JOB_SUBMISSION_START,
      '````markdown',
      clean,
      '````',
      JOB_SUBMISSION_END
    ].join('\n');
  }

  function buildIssueUrl(title, payload) {
    var base = 'https://github.com/' + REPO_OWNER + '/' + REPO_NAME + '/issues/new'
      + '?title=' + encodeURIComponent(title)
      + '&labels=' + encodeURIComponent('job-submission');

    if (payload) {
      var prefilled = base + '&body=' + encodeURIComponent(payload);
      if (prefilled.length <= 6500) {
        return { url: prefilled, prefilled: true };
      }
    }

    return {
      url: base + '&body=' + encodeURIComponent(PREFILLED_ISSUE_BODY),
      prefilled: false
    };
  }

  async function copyText(value) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(value);
        return true;
      } catch (e) {}
    }
    var temp = document.createElement('textarea');
    temp.value = value;
    temp.setAttribute('readonly', '');
    temp.style.position = 'fixed';
    temp.style.opacity = '0';
    document.body.appendChild(temp);
    temp.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(temp);
    return ok;
  }

  function updateEmailLink() {
    var emailBtn = $('#btn-email-job');
    if (!emailBtn) return;
    var data = getFormData();
    var subject = 'Job Posting: ' + data.title + ' at ' + data.company;
    var body = [
      'Role: ' + data.title,
      'Company: ' + data.company,
      'Location: ' + data.location,
      'Work modes: ' + data.work_modes.join(', '),
      'Job types: ' + data.job_types.join(', '),
      data.compensation ? 'Compensation: ' + data.compensation : '',
      'Apply URL: ' + data.apply_url,
      'Specializations: ' + data.specializations.join(', '),
      data.frameworks.length ? 'Frameworks: ' + data.frameworks.join(', ') : '',
      data.languages.length ? 'Languages & tools: ' + data.languages.join(', ') : '',
      '',
      'Summary:',
      data.summary,
      '',
      'Overview:',
      data.overview
    ].filter(Boolean).join('\n');

    emailBtn.href = 'mailto:hello@grcengclub.com?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
  }

  var submitBtn = $('#btn-submit-job-github');
  var fallbackBox = $('#job-submit-fallback');
  var fallbackStatus = $('#job-fallback-status');
  var issueLink = $('#job-issue-link');
  var payloadField = $('#job-submit-payload');
  var copyPayloadBtn = $('#btn-copy-job-payload');
  var copyMdBtn = $('#btn-copy-job-markdown');
  var altStatus = $('#alt-copy-status');

  if (submitBtn) {
    submitBtn.addEventListener('click', async function () {
      if (!validateAllSteps()) return;
      var data = getFormData();
      var markdown = generateJobMarkdown(data);
      var payload = buildSubmissionPayload(markdown);
      var issueTitle = 'New Job: ' + data.company + ' - ' + data.title;
      var built = buildIssueUrl(issueTitle, payload);
      var issueUrl = built.url;

      submitState.markdown = markdown;
      submitState.payload = payload;
      submitState.issueUrl = issueUrl;

      var copied = await copyText(payload);
      var opened = window.open(issueUrl, '_blank', 'noopener');

      if (fallbackBox && fallbackStatus && issueLink && payloadField) {
        fallbackBox.hidden = false;
        issueLink.href = issueUrl;
        payloadField.value = payload;
        if (built.prefilled) {
          fallbackStatus.textContent = opened
            ? 'GitHub issue opened with your job Markdown already filled in. Click "Submit new issue" on GitHub.'
            : 'Your job Markdown is ready and pre-filled. Pop-up was blocked, so use the button below to open the GitHub issue and submit it.';
        } else {
          fallbackStatus.textContent = copied
            ? (opened
                ? 'Job Markdown copied and GitHub issue opened in a new tab. Paste the Markdown and submit the issue.'
                : 'Job Markdown copied. Pop-up was blocked, so use the button below to open the GitHub issue and paste the Markdown.')
            : 'Could not copy automatically. Click "Copy job Markdown" below, then open the GitHub issue and paste it.';
        }
        fallbackBox.focus();
      }
    });
  }

  if (copyPayloadBtn) {
    copyPayloadBtn.addEventListener('click', async function () {
      if (!submitState.payload) return;
      var ok = await copyText(submitState.payload);
      if (fallbackStatus) {
        fallbackStatus.textContent = ok
          ? 'Job Markdown copied to clipboard.'
          : 'Copy did not work automatically. Select and copy the Markdown in the expandable panel below.';
      }
    });
  }

  if (copyMdBtn) {
    copyMdBtn.addEventListener('click', async function () {
      if (!validateAllSteps()) return;
      var md = generateJobMarkdown(getFormData());
      var ok = await copyText(md);
      if (altStatus) {
        altStatus.textContent = ok
          ? 'Formatted job Markdown copied to clipboard.'
          : 'Could not copy automatically. Use the expandable Markdown panel below to copy the listing.';
      }
    });
  }

  updateLiveSidebar();
})();
