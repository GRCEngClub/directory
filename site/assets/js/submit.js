(function () {
  'use strict';

  var REDUCE_MOTION = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var SCROLL_BEHAVIOR = REDUCE_MOTION ? 'auto' : 'smooth';
  var REPO_OWNER = 'GRCEngClub';
  var REPO_NAME = 'directory';
  var GH_USERNAME_RE = /^[a-z0-9]([a-z0-9-]{0,37}[a-z0-9])?$/;
  var GH_USERNAME_CASE_RE = /^[A-Za-z0-9]([A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
  var PROFILE_SUBMISSION_START = '<!-- PROFILE_SUBMISSION_START -->';
  var PROFILE_SUBMISSION_END = '<!-- PROFILE_SUBMISSION_END -->';
  var PREFILLED_ISSUE_BODY = [
    'Paste the copied profile Markdown into this issue body, replacing this text, then click "Submit new issue".',
    '',
    'If the Markdown is not on your clipboard, return to the submit form and click "Copy profile Markdown" again.'
  ].join('\n');

  var state = {
    specializations: [],
    frameworks: [],
    languages: [],
    available_for: [],
    certifications: [],
    projects: []
  };

  var submitState = {
    issueUrl: '',
    payload: ''
  };

  var editState = {
    active: false,
    originalGithub: '',
    extraSections: ''
  };

  var handleMap = {};
  var handleMapEl = document.getElementById('engineer-handle-map');
  if (handleMapEl) {
    try {
      handleMap = JSON.parse(handleMapEl.textContent || '{}');
    } catch (e) {
      handleMap = {};
    }
  }

  var currentStep = 1;
  var firstInvalidField = null;

  function $(sel) { return document.querySelector(sel); }
  function $$(sel) { return document.querySelectorAll(sel); }

  var githubInput = $('#field-github');
  var fetchGithubBtn = $('#btn-fetch-github');
  var githubFetchStatus = $('#github-fetch-status');
  var avatarPreview = $('#github-avatar-preview');
  var hireNowCheckbox = $('#field-hire-now');
  var hireNowFields = $('#hire-now-fields');
  var hireRoleInput = $('#field-hire-role');
  var hireWhereInput = $('#field-hire-where');
  var directPrLink = $('#btn-submit-direct-pr');
  var certInput = $('#field-certifications');
  var certTagsEl = $('#cert-tags');
  var projectsList = $('#projects-list');
  var addProjectBtn = $('#add-project');
  var submitBtn = $('#btn-submit-github');
  var submitFallback = $('#submit-fallback');
  var submitFallbackStatus = $('#submit-fallback-status');
  var submitIssueLink = $('#submit-issue-link');
  var submitPayloadField = $('#submit-payload');
  var submitPayloadWrap = $('.submit-payload-wrap');
  var copyPayloadBtn = $('#btn-copy-payload');
  var submitHeading = $('#submit-heading');
  var submitTagline = $('#submit-tagline');
  var editLookupInput = $('#edit-lookup-handle');
  var loadExistingBtn = $('#btn-load-existing-profile');
  var editLookupStatus = $('#edit-lookup-status');
  var editLookupWrap = $('#submit-edit-lookup');
  var editBanner = $('#submit-edit-banner');
  var editBannerText = $('#submit-edit-banner-text');
  var hireNowBox = $('#hire-now');
  var lastFetchedHandle = '';

  function normalizeGitHubUsername(value) {
    return (value || '').trim().toLowerCase();
  }

  function normalizeFreeText(value) {
    return (value || '').trim();
  }

  // Users often paste highlights that already start with "- ", "* ", or "• ";
  // strip those so the generator's own "- " prefix doesn't double up.
  function stripLeadingBullet(line) {
    return line.replace(/^[-*•]+\s+/, '');
  }

  function showStep(n) {
    $$('.form-step').forEach(function (el) {
      el.hidden = Number(el.dataset.step) !== n;
    });

    $$('.step-indicator .step').forEach(function (el) {
      var stepNumber = Number(el.dataset.step);
      el.classList.toggle('active', stepNumber === n);
      el.classList.toggle('completed', stepNumber < n);
      el.disabled = false;
      el.removeAttribute('aria-disabled');
      if (stepNumber === n) {
        el.setAttribute('aria-current', 'step');
      } else {
        el.removeAttribute('aria-current');
      }
    });

    currentStep = n;
    if (n === 4) renderPreview();
    window.scrollTo({ top: 0, behavior: SCROLL_BEHAVIOR });
  }

  function navigateToStep(target) {
    if (target <= currentStep) {
      showStep(target);
      return;
    }

    if (target === 4) {
      if (validateAllSteps()) showStep(4);
      return;
    }

    for (var s = 1; s < target; s += 1) {
      if (!validateStep(s, { deferFocus: true })) {
        showStep(s);
        focusFirstInvalidField();
        return;
      }
    }
    clearErrors();
    showStep(target);
  }

  document.addEventListener('click', function (event) {
    var button = event.target.closest('[data-next]');
    if (button) {
      navigateToStep(Number(button.dataset.next));
      return;
    }

    button = event.target.closest('[data-prev]');
    if (button) {
      showStep(Number(button.dataset.prev));
    }
  });

  $$('.step-indicator .step').forEach(function (el) {
    el.addEventListener('click', function () {
      navigateToStep(Number(el.dataset.step));
    });
  });

  $$('.chip-selector').forEach(function (container) {
    var field = container.dataset.field;
    container.addEventListener('click', function (event) {
      var chip = event.target.closest('.chip');
      if (!chip) return;
      chip.classList.toggle('active');
      syncChips(container, field);
      clearFieldError(field);
    });
  });

  function syncChips(container, field) {
    state[field] = [];
    container.querySelectorAll('.chip.active').forEach(function (chip) {
      state[field].push(chip.dataset.value);
    });
  }

  function findChipByValue(container, value) {
    var needle = value.toLowerCase();
    return Array.prototype.find.call(container.querySelectorAll('.chip'), function (chip) {
      return chip.dataset.value.toLowerCase() === needle;
    });
  }

  function addCustomChip(inputEl, containerId, fieldName) {
    var value = inputEl.value.trim();
    if (!value) return;

    var container = $(containerId);
    var existing = findChipByValue(container, value);
    if (existing) {
      existing.classList.add('active');
      inputEl.value = '';
      syncChips(container, fieldName);
      clearFieldError(fieldName);
      return;
    }

    var chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip active';
    chip.dataset.value = value;
    chip.textContent = value;
    container.appendChild(chip);
    inputEl.value = '';
    syncChips(container, fieldName);
    clearFieldError(fieldName);
  }

  var addSpecBtn = $('#add-custom-specialization');
  var customSpecInput = $('#custom-specialization');
  if (addSpecBtn) {
    addSpecBtn.addEventListener('click', function () {
      addCustomChip(customSpecInput, '#chips-specializations', 'specializations');
    });
    customSpecInput.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        addCustomChip(customSpecInput, '#chips-specializations', 'specializations');
      }
    });
  }

  var addLangBtn = $('#add-custom-language');
  var customLangInput = $('#custom-language');
  if (addLangBtn) {
    addLangBtn.addEventListener('click', function () {
      addCustomChip(customLangInput, '#chips-languages', 'languages');
    });
    customLangInput.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        addCustomChip(customLangInput, '#chips-languages', 'languages');
      }
    });
  }

  if (certInput) {
    certInput.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter') return;

      event.preventDefault();
      var value = certInput.value.trim();
      if (!value) return;

      var exists = state.certifications.some(function (cert) {
        return cert.toLowerCase() === value.toLowerCase();
      });

      if (!exists) {
        state.certifications.push(value);
        renderCertTags();
      }
      certInput.value = '';
    });
  }

  function renderCertTags() {
    if (!certTagsEl) return;
    certTagsEl.innerHTML = '';

    state.certifications.forEach(function (certification, index) {
      var tag = document.createElement('span');
      tag.className = 'tag tag-outline tag-removable';
      tag.textContent = certification + ' ';

      var removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.dataset.removeCert = index;
      removeBtn.setAttribute('aria-label', 'Remove ' + certification);
      removeBtn.innerHTML = '&times;';
      tag.appendChild(removeBtn);
      certTagsEl.appendChild(tag);
    });
  }

  if (certTagsEl) {
    certTagsEl.addEventListener('click', function (event) {
      var button = event.target.closest('[data-remove-cert]');
      if (!button) return;
      state.certifications.splice(Number(button.dataset.removeCert), 1);
      renderCertTags();
    });
  }

  if (addProjectBtn) {
    addProjectBtn.addEventListener('click', function () {
      if (state.projects.length >= 5) return;
      state.projects.push({ name: '', url: '', description: '' });
      renderProjects();
    });
  }

  function renderProjects() {
    if (!projectsList || !addProjectBtn) return;

    projectsList.innerHTML = '';
    state.projects.forEach(function (project, index) {
      var entry = document.createElement('div');
      entry.className = 'project-entry';
      entry.innerHTML =
        '<div class="project-entry-header"><strong>Project ' + (index + 1) + '</strong><button type="button" class="btn-remove" data-remove-project="' + index + '" aria-label="Remove project ' + (index + 1) + '">&times;</button></div>' +
        '<input type="text" placeholder="Project name" value="' + escHtml(project.name) + '" data-proj="' + index + '" data-field="name">' +
        '<input type="url" placeholder="https://github.com/..." value="' + escHtml(project.url) + '" data-proj="' + index + '" data-field="url">' +
        '<input type="text" placeholder="Brief description" value="' + escHtml(project.description) + '" data-proj="' + index + '" data-field="description">';
      projectsList.appendChild(entry);
    });

    addProjectBtn.style.display = state.projects.length >= 5 ? 'none' : '';
  }

  if (projectsList) {
    projectsList.addEventListener('input', function (event) {
      var input = event.target;
      if (input.dataset.proj === undefined) return;
      state.projects[Number(input.dataset.proj)][input.dataset.field] = input.value;
      clearFieldError('projects');
    });

    projectsList.addEventListener('click', function (event) {
      var button = event.target.closest('[data-remove-project]');
      if (!button) return;
      state.projects.splice(Number(button.dataset.removeProject), 1);
      renderProjects();
      clearFieldError('projects');
    });
  }

  function fillIfEmpty(selector, value) {
    var el = $(selector);
    if (!el || !value || el.value.trim()) return false;
    el.value = value;
    return true;
  }

  async function importFromGitHub(force) {
    if (!githubInput) return;
    var username = normalizeGitHubUsername(githubInput.value);
    githubInput.value = username;

    if (!username || !GH_USERNAME_RE.test(username)) {
      if (force) {
        setError('github', 'Enter a valid GitHub username first.');
        focusFirstInvalidField();
      }
      return;
    }

    if (!force && username === lastFetchedHandle) return;
    lastFetchedHandle = username;

    if (fetchGithubBtn) {
      fetchGithubBtn.disabled = true;
      fetchGithubBtn.textContent = 'Importing...';
    }
    if (githubFetchStatus) githubFetchStatus.textContent = 'Looking up @' + username + ' on GitHub...';

    try {
      var userRes = await fetch('https://api.github.com/users/' + encodeURIComponent(username));
      if (!userRes.ok) {
        if (githubFetchStatus) {
          githubFetchStatus.textContent = userRes.status === 404
            ? 'GitHub user @' + username + ' was not found.'
            : 'Could not reach GitHub API right now. You can still fill out the form manually.';
        }
        return;
      }

      var user = await userRes.json();
      var filledFields = [];

      if (fillIfEmpty('#field-name', normalizeFreeText(user.name))) filledFields.push('name');
      if (fillIfEmpty('#field-company', normalizeFreeText((user.company || '').replace(/^@/, '')))) filledFields.push('company');
      if (fillIfEmpty('#field-location', normalizeFreeText(user.location))) filledFields.push('location');
      if (fillIfEmpty('#field-twitter', user.twitter_username ? '@' + user.twitter_username : '')) filledFields.push('X');

      var blog = normalizeFreeText(user.blog);
      if (blog && !/^https?:\/\//i.test(blog)) blog = 'https://' + blog;
      if (blog && isValidHttpUrl(blog) && fillIfEmpty('#field-blog', blog)) filledFields.push('website');

      if (fillIfEmpty('#field-about', normalizeFreeText(user.bio))) filledFields.push('bio');

      var importedRepos = 0;
      if (state.projects.length === 0) {
        try {
          var reposRes = await fetch('https://api.github.com/users/' + encodeURIComponent(username) + '/repos?sort=updated&per_page=6&type=owner');
          if (reposRes.ok) {
            var repos = await reposRes.json();
            if (Array.isArray(repos)) {
              repos
                .filter(function (repo) { return !repo.fork && repo.name && repo.html_url; })
                .slice(0, 3)
                .forEach(function (repo) {
                  state.projects.push({
                    name: repo.name,
                    url: repo.html_url,
                    description: normalizeFreeText(repo.description || '')
                  });
                  importedRepos += 1;
                });
              if (importedRepos > 0) renderProjects();
            }
          }
        } catch (repoErr) {}
      }

      if (githubFetchStatus) {
        if (filledFields.length || importedRepos) {
          var parts = [];
          if (filledFields.length) parts.push(filledFields.join(', '));
          if (importedRepos) parts.push(importedRepos + ' ' + (importedRepos === 1 ? 'repo' : 'repos'));
          githubFetchStatus.textContent = 'Imported from @' + username + ': ' + parts.join(' + ') + '. Review or edit on the next steps.';
        } else {
          githubFetchStatus.textContent = 'Verified @' + username + ' on GitHub (existing form fields left unchanged).';
        }
      }
    } catch (err) {
      if (githubFetchStatus) {
        githubFetchStatus.textContent = 'Could not fetch GitHub profile details right now. You can continue filling out the form manually.';
      }
    } finally {
      if (fetchGithubBtn) {
        fetchGithubBtn.disabled = false;
        fetchGithubBtn.textContent = 'Import from GitHub';
      }
    }
  }

  if (fetchGithubBtn) {
    fetchGithubBtn.addEventListener('click', function () {
      importFromGitHub(true);
    });
  }

  if (hireNowCheckbox && hireNowFields) {
    hireNowCheckbox.addEventListener('change', function () {
      hireNowFields.hidden = !hireNowCheckbox.checked;
      clearFieldError('hire_role');
    });
  }

  if (githubInput) {
    githubInput.addEventListener('input', function () {
      clearFieldError('github');
      if (!githubInput.value.trim()) {
        avatarPreview.hidden = true;
        if (githubFetchStatus) githubFetchStatus.textContent = '';
      }
    });

    githubInput.addEventListener('blur', function () {
      if (editState.active) return;

      var username = normalizeGitHubUsername(githubInput.value);
      githubInput.value = username;

      if (!username || !GH_USERNAME_RE.test(username)) {
        avatarPreview.hidden = true;
        return;
      }

      if (handleMap[username]) {
        var existingExact = handleMap[username];
        if (githubFetchStatus) {
          githubFetchStatus.innerHTML = '@' + escHtml(existingExact) + ' is already in the directory. <a href="/submit/?edit=' + encodeURIComponent(existingExact) + '">Load your existing profile to edit it</a>.';
        }
        return;
      }

      var image = new Image();
      image.onload = function () {
        avatarPreview.src = image.src;
        avatarPreview.alt = username;
        avatarPreview.hidden = false;
      };
      image.onerror = function () {
        avatarPreview.hidden = true;
      };
      image.src = 'https://github.com/' + username + '.png?size=80';
      importFromGitHub(false);
    });
  }

  function applyChipSelection(containerSelector, fieldName, values) {
    var container = $(containerSelector);
    if (!container) return;

    container.querySelectorAll('.chip').forEach(function (chip) {
      chip.classList.remove('active');
    });

    (values || []).forEach(function (rawVal) {
      var val = normalizeFreeText(rawVal);
      if (!val) return;
      var existing = findChipByValue(container, val);
      if (existing) {
        existing.classList.add('active');
      } else {
        var chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'chip active';
        chip.dataset.value = val;
        chip.textContent = val;
        container.appendChild(chip);
      }
    });

    syncChips(container, fieldName);
  }

  function highlightHireNowBox(autoCheck) {
    if (autoCheck && hireNowCheckbox && hireNowFields) {
      hireNowCheckbox.checked = true;
      hireNowFields.hidden = false;
    }
    if (hireNowBox) {
      hireNowBox.classList.add('is-highlighted');
      hireNowBox.scrollIntoView({ behavior: SCROLL_BEHAVIOR, block: 'center' });
    }
    if (hireNowCheckbox && hireNowCheckbox.checked && hireRoleInput) {
      hireRoleInput.focus({ preventScroll: true });
    } else if (hireNowCheckbox) {
      hireNowCheckbox.focus({ preventScroll: true });
    }
  }

  async function loadExistingProfile(rawHandle, options) {
    var cfg = options || {};
    var normalized = normalizeGitHubUsername(rawHandle);
    if (!normalized) {
      if (editLookupStatus) editLookupStatus.textContent = 'Enter your GitHub username to load your profile.';
      return false;
    }

    var exactHandle = handleMap[normalized];
    if (!exactHandle) {
      if (editLookupStatus) {
        editLookupStatus.textContent = 'No existing profile found for @' + normalized + '. Fill out the form below to join.';
      }
      return false;
    }

    if (editLookupStatus) editLookupStatus.textContent = 'Loading profile for @' + exactHandle + '...';

    try {
      var res = await fetch('/engineers/' + encodeURIComponent(exactHandle) + '/profile.json');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var profile = await res.json();

      editState.active = true;
      editState.originalGithub = profile.github || exactHandle;
      editState.extraSections = profile.extra_sections || '';

      if (githubInput) {
        githubInput.value = editState.originalGithub;
        githubInput.readOnly = true;
      }
      if (fetchGithubBtn) fetchGithubBtn.hidden = true;
      if (avatarPreview) {
        avatarPreview.src = 'https://github.com/' + encodeURIComponent(editState.originalGithub) + '.png?size=80';
        avatarPreview.alt = editState.originalGithub;
        avatarPreview.hidden = false;
      }
      if (githubFetchStatus) {
        githubFetchStatus.textContent = 'Editing existing profile for @' + editState.originalGithub + ' (filename locked to match your GitHub username).';
      }

      $('#field-name').value = profile.name || '';
      $('#field-title').value = profile.title || '';
      $('#field-company').value = profile.company || '';
      $('#field-location').value = profile.location || '';
      $('#field-linkedin').value = profile.linkedin || '';
      $('#field-twitter').value = profile.twitter || '';
      $('#field-bluesky').value = profile.bluesky || '';
      $('#field-blog').value = profile.blog || '';
      $('#field-huggingface').value = profile.huggingface || '';
      $('#field-about').value = profile.about || '';
      $('#field-highlights').value = profile.highlights || '';
      $('#field-contact').value = profile.contact || '';

      applyChipSelection('#chips-specializations', 'specializations', profile.specializations);
      applyChipSelection('#chips-frameworks', 'frameworks', profile.frameworks);
      applyChipSelection('#chips-languages', 'languages', profile.languages);
      applyChipSelection('#chips-available', 'available_for', profile.available_for);

      state.certifications = Array.isArray(profile.certifications) ? profile.certifications.slice() : [];
      renderCertTags();

      state.projects = Array.isArray(profile.projects)
        ? profile.projects.slice(0, 5).map(function (p) {
            return { name: p.name || '', url: p.url || '', description: p.description || '' };
          })
        : [];
      renderProjects();

      if (hireNowCheckbox && hireNowFields) {
        var hasHire = Boolean(profile.hire_now && profile.hire_now.role);
        hireNowCheckbox.checked = hasHire;
        hireNowFields.hidden = !hasHire;
        if (hireRoleInput) hireRoleInput.value = hasHire ? (profile.hire_now.role || '') : '';
        if (hireWhereInput) hireWhereInput.value = hasHire ? (profile.hire_now.where || '') : '';
      }

      if (submitHeading) submitHeading.textContent = 'Update Your Profile';
      if (submitTagline) {
        submitTagline.textContent = 'Update your details below and submit from @' + editState.originalGithub + ' on GitHub. Owner-verified updates pass automated checks and merge automatically.';
      }
      if (editLookupWrap) editLookupWrap.hidden = true;
      if (editBanner && editBannerText) {
        editBanner.hidden = false;
        editBannerText.innerHTML = 'Editing <strong>@' + escHtml(editState.originalGithub) + '</strong>. Submit from that GitHub account to auto-merge your update.';
      }
      if (submitBtn) {
        submitBtn.dataset.defaultLabel = 'Open Pre-filled GitHub Update Issue →';
        submitBtn.textContent = 'Open Pre-filled GitHub Update Issue →';
      }
      if (directPrLink) {
        directPrLink.textContent = 'Edit File Directly on GitHub';
      }

      clearErrors();
      showStep(1);

      if (cfg.focusHireNow || cfg.enableHireNow) {
        highlightHireNowBox(Boolean(cfg.enableHireNow));
      }
      return true;
    } catch (err) {
      if (editLookupStatus) {
        editLookupStatus.textContent = 'Could not load profile JSON for @' + exactHandle + '. You can still edit directly on GitHub.';
      }
      return false;
    }
  }

  if (loadExistingBtn && editLookupInput) {
    loadExistingBtn.addEventListener('click', function () {
      loadExistingProfile(editLookupInput.value, {});
    });
    editLookupInput.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        loadExistingProfile(editLookupInput.value, {});
      }
    });
  }

  function getFieldContainer(field) {
    switch (field) {
      case 'github': return githubInput;
      case 'name': return $('#field-name');
      case 'hire_role': return hireRoleInput;
      case 'linkedin': return $('#field-linkedin');
      case 'blog': return $('#field-blog');
      case 'specializations': return $('#chips-specializations');
      case 'projects': return projectsList;
      default: return null;
    }
  }

  function getFocusableTarget(field, targetOverride) {
    if (targetOverride) return targetOverride;

    switch (field) {
      case 'specializations': return $('#chips-specializations .chip');
      case 'projects': return projectsList ? projectsList.querySelector('input, button') || addProjectBtn : addProjectBtn;
      default: return getFieldContainer(field);
    }
  }

  function clearFieldError(field) {
    var errorEl = $('#error-' + field);
    var container = getFieldContainer(field);
    if (errorEl) errorEl.textContent = '';
    if (!container) return;

    container.removeAttribute('aria-invalid');
    container.removeAttribute('aria-describedby');
    if (container.classList && (container.classList.contains('chip-selector') || container.id === 'projects-list')) {
      container.removeAttribute('tabindex');
    }
  }

  function clearErrors() {
    firstInvalidField = null;
    $$('.form-error').forEach(function (el) {
      el.textContent = '';
    });
    ['github', 'name', 'hire_role', 'linkedin', 'blog', 'specializations', 'projects'].forEach(clearFieldError);
  }

  function setError(field, message, targetOverride) {
    var errorEl = $('#error-' + field);
    var container = getFieldContainer(field);
    var focusTarget = getFocusableTarget(field, targetOverride);

    if (errorEl) errorEl.textContent = message;
    if (container) {
      container.setAttribute('aria-invalid', 'true');
      container.setAttribute('aria-describedby', 'error-' + field);
      if (container.classList && (container.classList.contains('chip-selector') || container.id === 'projects-list')) {
        container.setAttribute('tabindex', '-1');
      }
    }

    if (!firstInvalidField) {
      firstInvalidField = focusTarget || container;
    }
  }

  function focusFirstInvalidField() {
    if (!firstInvalidField) return;

    var focusTarget = firstInvalidField;
    if (focusTarget.matches && (focusTarget.matches('.chip-selector') || focusTarget.id === 'projects-list')) {
      focusTarget = focusTarget.querySelector('button, input, textarea') || focusTarget;
    }

    if (focusTarget && typeof focusTarget.focus === 'function') {
      focusTarget.focus({ preventScroll: true });
    }

    if (focusTarget && typeof focusTarget.scrollIntoView === 'function') {
      focusTarget.scrollIntoView({ behavior: SCROLL_BEHAVIOR, block: 'center' });
    }
  }

  function isValidHttpUrl(value) {
    try {
      var url = new URL(value);
      return url.protocol === 'http:' || url.protocol === 'https:';
    } catch (error) {
      return false;
    }
  }

  function validateStep(step, options) {
    var config = options || {};
    clearErrors();

    var valid = true;

    if (step === 1) {
      var github = editState.active
        ? normalizeFreeText(editState.originalGithub || githubInput.value)
        : normalizeGitHubUsername(githubInput.value);
      if (!editState.active) githubInput.value = github;
      if (!github) {
        setError('github', 'GitHub username is required.');
        valid = false;
      } else if (!(editState.active ? GH_USERNAME_CASE_RE : GH_USERNAME_RE).test(github)) {
        setError('github', 'Use a valid GitHub username: 1-39 lowercase letters, numbers, or hyphens, with no leading or trailing hyphen.');
        valid = false;
      }

      var name = normalizeFreeText($('#field-name').value);
      if (!name) {
        setError('name', 'Name is required.');
        valid = false;
      }

      if (state.specializations.length === 0) {
        setError('specializations', 'Select at least one specialization.');
        valid = false;
      }

      if (hireNowCheckbox && hireNowCheckbox.checked && !normalizeFreeText(hireRoleInput ? hireRoleInput.value : '')) {
        setError('hire_role', 'Add the role you are targeting so hiring teams know what to reach out about.');
        valid = false;
      }
    }

    if (step === 2) {
      var linkedin = normalizeFreeText($('#field-linkedin').value);
      if (linkedin && !/^https?:\/\/(www\.)?linkedin\.com\/in\//i.test(linkedin)) {
        setError('linkedin', 'Use a LinkedIn profile URL in the form https://linkedin.com/in/your-name.');
        valid = false;
      }

      var blog = normalizeFreeText($('#field-blog').value);
      if (blog && !isValidHttpUrl(blog)) {
        setError('blog', 'Use a full URL that starts with http:// or https://.');
        valid = false;
      }
    }

    if (step === 3) {
      var hasProjectError = false;

      state.projects.forEach(function (project, index) {
        if (hasProjectError) return;

        var nameValue = normalizeFreeText(project.name);
        var urlValue = normalizeFreeText(project.url);
        var descriptionValue = normalizeFreeText(project.description);
        var hasAnyValue = Boolean(nameValue || urlValue || descriptionValue);

        if (!hasAnyValue) return;

        if (!nameValue) {
          setError(
            'projects',
            'Every project with a link or description also needs a project name.',
            projectsList.querySelector('[data-proj="' + index + '"][data-field="name"]')
          );
          hasProjectError = true;
          valid = false;
          return;
        }

        if (urlValue && !isValidHttpUrl(urlValue)) {
          setError(
            'projects',
            'Project links must start with http:// or https://.',
            projectsList.querySelector('[data-proj="' + index + '"][data-field="url"]')
          );
          hasProjectError = true;
          valid = false;
        }
      });
    }

    if (!valid && !config.deferFocus) {
      focusFirstInvalidField();
    }

    return valid;
  }

  function validateAllSteps() {
    var step;
    for (step = 1; step <= 3; step += 1) {
      if (!validateStep(step, { deferFocus: true })) {
        showStep(step);
        focusFirstInvalidField();
        return false;
      }
    }

    clearErrors();
    return true;
  }

  function generateMarkdown() {
    var data = getFormData();
    var lines = ['---'];

    lines.push('name: "' + escYaml(data.name) + '"');
    lines.push('github: "' + escYaml(data.github) + '"');
    lines.push('specializations:');
    data.specializations.forEach(function (specialization) {
      lines.push('  - "' + escYaml(specialization) + '"');
    });

    if (data.title) lines.push('title: "' + escYaml(data.title) + '"');
    if (data.company) lines.push('company: "' + escYaml(data.company) + '"');
    if (data.location) lines.push('location: "' + escYaml(data.location) + '"');
    if (data.linkedin) lines.push('linkedin: "' + escYaml(data.linkedin) + '"');
    if (data.twitter) lines.push('twitter: "' + escYaml(data.twitter) + '"');
    if (data.bluesky) lines.push('bluesky: "' + escYaml(data.bluesky) + '"');
    if (data.blog) lines.push('blog: "' + escYaml(data.blog) + '"');
    if (data.huggingface) lines.push('huggingface: "' + escYaml(data.huggingface) + '"');

    if (data.frameworks.length) {
      lines.push('frameworks:');
      data.frameworks.forEach(function (framework) {
        lines.push('  - "' + escYaml(framework) + '"');
      });
    }

    if (data.languages.length) {
      lines.push('languages:');
      data.languages.forEach(function (language) {
        lines.push('  - "' + escYaml(language) + '"');
      });
    }

    if (data.certifications.length) {
      lines.push('certifications:');
      data.certifications.forEach(function (certification) {
        lines.push('  - "' + escYaml(certification) + '"');
      });
    }

    if (data.available_for.length) {
      lines.push('available_for:');
      data.available_for.forEach(function (value) {
        lines.push('  - "' + escYaml(value) + '"');
      });
    }

    if (data.hire_now && data.hire_now.role) {
      lines.push('hire_now:');
      lines.push('  role: "' + escYaml(data.hire_now.role) + '"');
      if (data.hire_now.where) lines.push('  where: "' + escYaml(data.hire_now.where) + '"');
    }

    if (data.projects.length) {
      lines.push('projects:');
      data.projects.forEach(function (project) {
        lines.push('  - name: "' + escYaml(project.name) + '"');
        if (project.url) lines.push('    url: "' + escYaml(project.url) + '"');
        if (project.description) lines.push('    description: "' + escYaml(project.description) + '"');
      });
    }

    lines.push('---');
    lines.push('');

    if (data.about) {
      lines.push('## About Me');
      lines.push('');
      lines.push(sanitizeNunjucks(data.about));
      lines.push('');
    }

    if (data.highlights) {
      lines.push('## Experience Highlights');
      lines.push('');
      data.highlights.split('\n').forEach(function (line) {
        var trimmed = stripLeadingBullet(line.trim());
        if (trimmed) lines.push('- ' + sanitizeNunjucks(trimmed));
      });
      lines.push('');
    }

    if (data.contact) {
      lines.push('## Get in Touch');
      lines.push('');
      lines.push(sanitizeNunjucks(data.contact));
      lines.push('');
    }

    if (editState.active && editState.extraSections) {
      lines.push(sanitizeNunjucks(editState.extraSections));
      lines.push('');
    }

    return lines.join('\n');
  }

  function getFormData() {
    return {
      github: editState.active
        ? normalizeFreeText(editState.originalGithub || githubInput.value)
        : normalizeGitHubUsername(githubInput.value),
      name: normalizeFreeText($('#field-name').value),
      specializations: state.specializations.slice(),
      title: normalizeFreeText($('#field-title').value),
      company: normalizeFreeText($('#field-company').value),
      location: normalizeFreeText($('#field-location').value),
      linkedin: normalizeFreeText($('#field-linkedin').value),
      twitter: normalizeFreeText($('#field-twitter').value),
      bluesky: normalizeFreeText($('#field-bluesky').value),
      blog: normalizeFreeText($('#field-blog').value),
      huggingface: normalizeFreeText($('#field-huggingface').value),
      frameworks: state.frameworks.slice(),
      languages: state.languages.slice(),
      certifications: state.certifications.slice(),
      available_for: state.available_for.slice(),
      hire_now: (hireNowCheckbox && hireNowCheckbox.checked && normalizeFreeText(hireRoleInput ? hireRoleInput.value : ''))
        ? {
            role: normalizeFreeText(hireRoleInput.value),
            where: normalizeFreeText(hireWhereInput ? hireWhereInput.value : '')
          }
        : null,
      projects: state.projects
        .map(function (project) {
          return {
            name: normalizeFreeText(project.name),
            url: normalizeFreeText(project.url),
            description: normalizeFreeText(project.description)
          };
        })
        .filter(function (project) { return project.name; }),
      about: normalizeFreeText($('#field-about').value),
      highlights: normalizeFreeText($('#field-highlights').value),
      contact: normalizeFreeText($('#field-contact').value)
    };
  }

  function renderPreview() {
    var data = getFormData();
    var avatarUrl = 'https://github.com/' + encodeURIComponent(data.github) + '.png?size=120';
    var html = '<div class="profile-header">';

    html += '<img class="profile-avatar" src="' + escHtml(avatarUrl) + '" alt="' + escHtml(data.name) + '">';
    html += '<div>';
    html += '<div class="profile-name">' + escHtml(data.name) + '</div>';

    if (data.hire_now && data.hire_now.role) {
      html += '<p class="profile-hire-now"><span class="hire-badge">Hire now</span> <span>Looking for ' + escHtml(data.hire_now.role) + (data.hire_now.where ? ' - ' + escHtml(data.hire_now.where) : '') + '</span></p>';
    }

    if (data.title) {
      html += '<div class="profile-title">' + escHtml(data.title) + (data.company ? ' at ' + escHtml(data.company) : '') + '</div>';
    } else if (data.company) {
      html += '<div class="profile-company">' + escHtml(data.company) + '</div>';
    }

    if (data.location) html += '<div class="profile-location">' + escHtml(data.location) + '</div>';

    var socials = [];
    if (data.linkedin) socials.push('<a href="' + escHtml(data.linkedin) + '" target="_blank" rel="noopener">LinkedIn</a>');
    if (data.twitter) socials.push('<a href="https://x.com/' + escHtml(data.twitter.replace(/^@/, '')) + '" target="_blank" rel="noopener">Twitter</a>');
    if (data.bluesky) socials.push('<a href="https://bsky.app/profile/' + escHtml(data.bluesky) + '" target="_blank" rel="noopener">Bluesky</a>');
    if (data.huggingface) socials.push('<a href="https://huggingface.co/' + escHtml(data.huggingface) + '" target="_blank" rel="noopener">Hugging Face</a>');
    if (data.blog) socials.push('<a href="' + escHtml(data.blog) + '" target="_blank" rel="noopener">Blog</a>');
    socials.push('<a href="https://github.com/' + escHtml(data.github) + '" target="_blank" rel="noopener">GitHub</a>');

    html += '<div class="profile-socials">' + socials.join('') + '</div>';
    html += '</div></div>';

    html += '<div class="profile-sections">';
    html += '<div class="profile-section"><h2>Specializations</h2><div class="tags">';
    data.specializations.forEach(function (specialization) {
      html += '<span class="tag tag-accent">' + escHtml(specialization) + '</span>';
    });
    html += '</div></div>';

    if (data.languages.length) {
      html += '<div class="profile-section"><h2>Languages & Tools</h2><div class="tags">';
      data.languages.forEach(function (language) {
        html += '<span class="tag tag-language">' + escHtml(language) + '</span>';
      });
      html += '</div></div>';
    }

    if (data.frameworks.length) {
      html += '<div class="profile-section"><h2>Frameworks</h2><div class="tags">';
      data.frameworks.forEach(function (framework) {
        html += '<span class="tag tag-outline">' + escHtml(framework) + '</span>';
      });
      html += '</div></div>';
    }

    if (data.certifications.length) {
      html += '<div class="profile-section"><h2>Certifications</h2><div class="tags">';
      data.certifications.forEach(function (certification) {
        html += '<span class="tag tag-outline">' + escHtml(certification) + '</span>';
      });
      html += '</div></div>';
    }

    if (data.available_for.length) {
      html += '<div class="profile-section"><h2>Available For</h2><div class="tags">';
      data.available_for.forEach(function (value) {
        html += '<span class="tag tag-available">' + escHtml(value) + '</span>';
      });
      html += '</div></div>';
    }
    html += '</div>';

    if (data.projects.length) {
      html += '<div class="profile-section"><h2>Projects</h2><div class="project-list">';
      data.projects.forEach(function (project) {
        html += '<div class="project-card">';
        html += '<div class="project-name">' + (project.url ? '<a href="' + escHtml(project.url) + '" target="_blank" rel="noopener">' + escHtml(project.name) + '</a>' : escHtml(project.name)) + '</div>';
        if (project.description) html += '<div class="project-desc">' + escHtml(project.description) + '</div>';
        html += '</div>';
      });
      html += '</div></div>';
    }

    if (data.about) {
      html += '<div class="profile-body"><h2>About Me</h2>';
      data.about.split('\n\n').forEach(function (paragraph) {
        if (paragraph.trim()) html += '<p>' + escHtml(paragraph.trim()) + '</p>';
      });
      html += '</div>';
    }

    if (data.highlights) {
      html += '<div class="profile-body"><h2>Experience Highlights</h2><ul>';
      data.highlights.split('\n').forEach(function (line) {
        var trimmed = stripLeadingBullet(line.trim());
        if (trimmed) html += '<li>' + escHtml(trimmed) + '</li>';
      });
      html += '</ul></div>';
    }

    if (data.contact) {
      html += '<div class="profile-body"><h2>Get in Touch</h2>';
      data.contact.split('\n\n').forEach(function (paragraph) {
        if (paragraph.trim()) html += '<p>' + escHtml(paragraph.trim()) + '</p>';
      });
      html += '</div>';
    }

    $('#profile-preview').innerHTML = html;

    if (directPrLink && data.github) {
      if (editState.active) {
        directPrLink.href = 'https://github.com/' + REPO_OWNER + '/' + REPO_NAME + '/edit/main/engineers/' + encodeURIComponent(data.github) + '.md';
      } else {
        var md = generateMarkdown();
        var directUrl = 'https://github.com/' + REPO_OWNER + '/' + REPO_NAME + '/new/main/engineers'
          + '?filename=' + encodeURIComponent(data.github + '.md')
          + '&value=' + encodeURIComponent(md);
        directPrLink.href = directUrl.length <= 7500
          ? directUrl
          : 'https://github.com/' + REPO_OWNER + '/' + REPO_NAME + '/new/main/engineers?filename=' + encodeURIComponent(data.github + '.md');
      }
    }
  }

  function sanitizeMarkers(value) {
    return String(value || '')
      .replace(/<!--\s*PROFILE_SUBMISSION_(?:START|END)\s*-->/gi, '')
      .replace(/````/g, '```');
  }

  function buildSubmissionPayload(markdown) {
    var clean = sanitizeMarkers(markdown).trim();
    return PROFILE_SUBMISSION_START + '\n````markdown\n' + clean + '\n````\n' + PROFILE_SUBMISSION_END;
  }

  function buildIssueUrl(title, payload) {
    var base = 'https://github.com/' + REPO_OWNER + '/' + REPO_NAME + '/issues/new'
      + '?title=' + encodeURIComponent(title)
      + '&labels=' + encodeURIComponent('profile-submission');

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

  async function copyTextToClipboard(value) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await Promise.race([
          navigator.clipboard.writeText(value),
          new Promise(function (_, reject) {
            window.setTimeout(function () {
              reject(new Error('Clipboard write timed out.'));
            }, 1200);
          })
        ]);
        return true;
      } catch (error) {
        // Fall through to legacy copy path.
      }
    }

    if (submitPayloadWrap) submitPayloadWrap.open = true;
    if (submitPayloadField) {
      submitPayloadField.value = value;
      submitPayloadField.focus();
      submitPayloadField.select();
      submitPayloadField.setSelectionRange(0, value.length);
    }

    try {
      return document.execCommand('copy');
    } catch (error) {
      return false;
    }
  }

  function setSubmitButtonBusy(isBusy) {
    if (!submitBtn) return;

    if (!submitBtn.dataset.defaultLabel) {
      submitBtn.dataset.defaultLabel = submitBtn.textContent;
    }

    submitBtn.disabled = isBusy;
    submitBtn.textContent = isBusy ? 'Preparing GitHub submission issue…' : submitBtn.dataset.defaultLabel;
  }

  function showSubmitFallback(copyWorked, issueOpened, wasPrefilled) {
    if (!submitFallback || !submitFallbackStatus || !submitIssueLink || !submitPayloadField) return;

    submitFallback.hidden = false;
    submitIssueLink.href = submitState.issueUrl;
    submitPayloadField.value = submitState.payload;

    var message;
    if (wasPrefilled) {
      message = issueOpened
        ? 'Your GitHub issue opened with your profile Markdown already filled in. Just click "Submit new issue" on GitHub.'
        : 'Your profile Markdown is ready and pre-filled. Click "Open GitHub submission issue" below and submit the issue.';
    } else {
      message = copyWorked
        ? 'Profile Markdown copied. Paste it into the GitHub issue body before you submit the issue.'
        : 'Automatic copy did not work. Use the button below or copy the Markdown from the expandable panel before submitting the GitHub issue.';

      if (!issueOpened) {
        message += ' GitHub did not open automatically, so use the "Open GitHub submission issue" button below.';
      }
    }

    submitFallbackStatus.textContent = message;

    if (!wasPrefilled && !copyWorked && submitPayloadWrap) {
      submitPayloadWrap.open = true;
    }

    submitFallback.focus({ preventScroll: true });
    submitFallback.scrollIntoView({ behavior: SCROLL_BEHAVIOR, block: 'start' });
  }

  if (copyPayloadBtn) {
    copyPayloadBtn.addEventListener('click', async function () {
      if (!submitState.payload) return;
      var copied = await copyTextToClipboard(submitState.payload);
      submitFallbackStatus.textContent = copied
        ? 'Profile Markdown copied again. Paste it into the GitHub issue body, then submit the issue.'
        : 'Copy still needs to happen manually. Select the Markdown below and copy it into the GitHub issue body.';
      if (!copied && submitPayloadWrap) submitPayloadWrap.open = true;
    });
  }

  if (submitBtn) {
    submitBtn.addEventListener('click', async function () {
      if (!validateAllSteps()) return;

      setSubmitButtonBusy(true);

      try {
        var formData = getFormData();
        var markdown = generateMarkdown();
        var issueTitle = (editState.active ? 'Update Profile: ' : 'New Profile: ') + formData.github;
        var popup = window.open('', '_blank');

        submitState.payload = buildSubmissionPayload(markdown);
        var built = buildIssueUrl(issueTitle, submitState.payload);
        submitState.issueUrl = built.url;

        var copied = await copyTextToClipboard(submitState.payload);
        if (popup) {
          popup.opener = null;
          popup.location = submitState.issueUrl;
        }

        showSubmitFallback(copied, Boolean(popup), built.prefilled);
      } finally {
        setSubmitButtonBusy(false);
      }
    });
  }

  // Prefill from URL params (/submit/?edit=<handle>&focus=hire_now or /submit/?location=...&hire_now=1)
  (function applyUrlPrefill() {
    if (typeof URLSearchParams !== 'function') return;
    var params = new URLSearchParams(window.location.search);
    var editHandle = params.get('edit') || '';
    var focusHire = params.get('focus') === 'hire_now' || window.location.hash === '#hire-now';
    var enableHire = params.get('hire_now') === '1';

    if (editHandle) {
      loadExistingProfile(editHandle, { focusHireNow: focusHire, enableHireNow: enableHire });
      return;
    }

    var gh = normalizeGitHubUsername(params.get('github') || '');
    if (gh && githubInput) {
      githubInput.value = gh;
      githubInput.dispatchEvent(new Event('blur'));
    }
    fillIfEmpty('#field-name', normalizeFreeText(params.get('name') || ''));
    fillIfEmpty('#field-company', normalizeFreeText(params.get('company') || ''));
    fillIfEmpty('#field-location', normalizeFreeText(params.get('location') || ''));
    if (enableHire && hireNowCheckbox && hireNowFields) {
      hireNowCheckbox.checked = true;
      hireNowFields.hidden = false;
    }
    if (focusHire) {
      highlightHireNowBox(enableHire);
    }
  })();

  function escHtml(value) {
    var div = document.createElement('div');
    div.appendChild(document.createTextNode(value));
    return div.innerHTML;
  }

  function sanitizeNunjucks(value) {
    return String(value || '')
      .replace(/\{\{/g, '{ {')
      .replace(/\}\}/g, '} }')
      .replace(/\{%/g, '{ %')
      .replace(/%\}/g, '% }');
  }

  function escYaml(value) {
    return sanitizeNunjucks(value)
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"')
      .replace(/\n/g, '\\n')
      .replace(/\r/g, '\\r')
      .replace(/\t/g, '\\t');
  }
})();
