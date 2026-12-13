const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

function source(relativePath) {
  return fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8');
}

function workflowScript() {
  const workflow = source('.github/workflows/process-submission.yml');
  const marker = '          script: |\n';
  const start = workflow.indexOf(marker);
  assert.notEqual(start, -1, 'workflow script block must exist');
  return workflow
    .slice(start + marker.length)
    .split('\n')
    .map(function (line) {
      return line.startsWith('            ') ? line.slice(12) : line;
    })
    .join('\n');
}

async function runWorkflow(issue, github) {
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const execute = new AsyncFunction('github', 'context', 'core', 'require', workflowScript());
  process.env.GITHUB_WORKSPACE = path.join(__dirname, '..');
  const core = { warning() {}, setFailed(message) { throw new Error(message); } };
  await execute(github, {
    payload: { issue },
    repo: { owner: 'GRCEngClub', repo: 'directory' }
  }, core, require);
}

test('submission workflow accepts new profiles only', function () {
  const workflow = source('.github/workflows/process-submission.yml');

  assert.match(
    workflow,
    /if: github\.event_name == 'workflow_dispatch' \|\| startsWith\(github\.event\.issue\.title, 'New Profile:'\)/
  );
  assert.doesNotMatch(workflow, /Update Profile:/);
});

test('valid new profile submission creates the automated pull request', async function () {
  const calls = {
    refs: [],
    files: [],
    pulls: [],
    comments: [],
    updates: [],
    dispatches: []
  };
  const markdown = [
    '---',
    'name: "New Engineer"',
    'github: "new-engineer"',
    'specializations:',
    '  - "Cloud Security"',
    'certifications:',
    '  - "CYSA +"',
    'available_for:',
    '  - "Hiring"',
    '---',
    ''
  ].join('\n');
  const encoded = Buffer.from(JSON.stringify({ version: 1, markdown })).toString('base64');
  const issue = {
    number: 404,
    title: 'New Profile: new-engineer',
    user: { login: 'New-Engineer' },
    body: `<!-- PROFILE_SUBMISSION_START -->\n${encoded}\n<!-- PROFILE_SUBMISSION_END -->`
  };
  const github = {
    rest: {
      repos: {
        async getContent(options) {
          assert.equal(options.path, 'engineers');
          return { data: [] };
        },
        async createOrUpdateFileContents(options) {
          calls.files.push(options);
        }
      },
      git: {
        async getRef(options) {
          assert.equal(options.ref, 'heads/main');
          return { data: { object: { sha: 'main-sha' } } };
        },
        async createRef(options) {
          calls.refs.push(options);
        },
        async deleteRef() {
          throw new Error('unexpected branch deletion');
        }
      },
      pulls: {
        async create(options) {
          calls.pulls.push(options);
          return { data: { html_url: 'https://github.com/GRCEngClub/directory/pull/999' } };
        }
      },
      issues: {
        async addLabels() {},
        async createComment(options) {
          calls.comments.push(options);
        },
        async update(options) {
          calls.updates.push(options);
        }
      },
      actions: {
        async createWorkflowDispatch(options) {
          calls.dispatches.push(options);
        }
      }
    }
  };

  await runWorkflow(issue, github);

  assert.equal(calls.refs.length, 1);
  assert.equal(calls.refs[0].ref, 'refs/heads/profile/new-engineer');
  assert.equal(calls.refs[0].sha, 'main-sha');
  assert.equal(calls.files.length, 1);
  assert.equal(calls.files[0].path, 'engineers/new-engineer.md');
  assert.equal(calls.files[0].branch, 'profile/new-engineer');
  assert.equal(calls.pulls.length, 1);
  assert.equal(calls.pulls[0].head, 'profile/new-engineer');
  assert.equal(calls.pulls[0].base, 'main');
  assert.match(calls.pulls[0].body, /Submitted by the profile owner, @New-Engineer\./);
  const written = Buffer.from(calls.files[0].content, 'base64').toString('utf8');
  assert.match(written, /  - "CySA\+"/);
  assert.match(written, /  - "hiring"/);
  assert.equal(calls.dispatches.length, 1);
  assert.equal(calls.dispatches[0].workflow_id, 'validate-submission.yml');
  assert.equal(calls.dispatches[0].ref, 'profile/new-engineer');
  assert.match(calls.comments[0].body, /pull\/999/);
  assert.equal(calls.updates[0].state, 'closed');
  assert.equal(calls.updates[0].state_reason, 'completed');
});

test('valid plain-Markdown profile submission creates the automated pull request', async function () {
  const calls = {
    refs: [],
    files: [],
    pulls: [],
    comments: [],
    updates: [],
    dispatches: []
  };
  const markdown = [
    '---',
    'name: "Plain Markdown Engineer"',
    'github: "plain-md-engineer"',
    'specializations:',
    '  - "Cloud Security"',
    'certifications:',
    '  - "CYSA +"',
    'available_for:',
    '  - "Hiring"',
    '---',
    '',
    '## About',
    '',
    'Builds automated compliance checks in Python and Terraform.'
  ].join('\n');
  const issue = {
    number: 405,
    title: 'New Profile: plain-md-engineer',
    user: { login: 'Plain-MD-Engineer' },
    body: [
      '<!-- PROFILE_SUBMISSION_START -->',
      '````markdown',
      markdown,
      '````',
      '<!-- PROFILE_SUBMISSION_END -->'
    ].join('\n')
  };
  const github = {
    rest: {
      repos: {
        async getContent(options) {
          assert.equal(options.path, 'engineers');
          return { data: [] };
        },
        async createOrUpdateFileContents(options) {
          calls.files.push(options);
        }
      },
      git: {
        async getRef(options) {
          assert.equal(options.ref, 'heads/main');
          return { data: { object: { sha: 'main-sha' } } };
        },
        async createRef(options) {
          calls.refs.push(options);
        },
        async deleteRef() {
          throw new Error('unexpected branch deletion');
        }
      },
      pulls: {
        async create(options) {
          calls.pulls.push(options);
          return { data: { html_url: 'https://github.com/GRCEngClub/directory/pull/1000' } };
        }
      },
      issues: {
        async addLabels() {},
        async createComment(options) {
          calls.comments.push(options);
        },
        async update(options) {
          calls.updates.push(options);
        }
      },
      actions: {
        async createWorkflowDispatch(options) {
          calls.dispatches.push(options);
        }
      }
    }
  };

  await runWorkflow(issue, github);

  assert.equal(calls.refs.length, 1);
  assert.equal(calls.refs[0].ref, 'refs/heads/profile/plain-md-engineer');
  assert.equal(calls.files.length, 1);
  assert.equal(calls.files[0].path, 'engineers/plain-md-engineer.md');
  const written = Buffer.from(calls.files[0].content, 'base64').toString('utf8');
  assert.match(written, /  - "CySA\+"/);
  assert.match(written, /  - "hiring"/);
  assert.match(written, /Builds automated compliance checks/);
  assert.equal(calls.pulls.length, 1);
  assert.equal(calls.dispatches.length, 1);
  assert.equal(calls.updates[0].state, 'closed');
  assert.equal(calls.updates[0].state_reason, 'completed');
});

test('web submission client can create new-profile issues only without base64', function () {
  const submitScript = source('site/assets/js/submit.js');

  assert.match(submitScript, /var issueTitle = 'New Profile: ' \+ formData\.github;/);
  assert.doesNotMatch(submitScript, /Update Profile:/);
  assert.doesNotMatch(submitScript, /\b(?:toBase64|btoa)\b/);
});

test('existing profile changes link directly to the GitHub PR backend', function () {
  const profile = source('site/_includes/layouts/profile.njk');

  assert.match(
    profile,
    /https:\/\/github\.com\/GRCEngClub\/directory\/edit\/main\/engineers\/\{\{ github \}\}\.md/
  );
  assert.match(profile, />Edit your profile on GitHub</);
  assert.match(
    profile,
    /Sign in to GitHub to edit this profile and submit the change as your pull request\./
  );
});

test('new-profile form directs existing members to GitHub pull requests and avoids duplicate hire-now ids', function () {
  const submit = source('site/submit.njk');

  assert.match(submit, /Already in the directory\?/);
  assert.match(submit, /Updates are submitted directly through GitHub/);
  assert.equal((submit.match(/id="field-hire-now"/g) || []).length, 1);
  assert.match(submit, /data-next="4">Skip to Preview</);
});

test('profile workflow supports unquoted YAML fields, rejects Nunjucks syntax, and detects duplicates in one directory lookup', async function () {
  const unquotedCalls = { files: [], pulls: [], updates: [] };
  const unquotedIssue = {
    number: 406,
    title: 'New Profile: edited-engineer',
    user: { login: 'edited-engineer' },
    body: [
      '<!-- PROFILE_SUBMISSION_START -->',
      '````markdown',
      '---',
      'name: Edited Engineer',
      'github: edited-engineer',
      'specializations:',
      '  - Cloud Security',
      '---',
      '````',
      '<!-- PROFILE_SUBMISSION_END -->'
    ].join('\n')
  };

  await runWorkflow(unquotedIssue, {
    rest: {
      repos: {
        async getContent(options) {
          assert.equal(options.path, 'engineers');
          return { data: [{ type: 'file', name: 'existing-user.md', path: 'engineers/existing-user.md' }] };
        },
        async createOrUpdateFileContents(options) { unquotedCalls.files.push(options); }
      },
      git: {
        async getRef() { return { data: { object: { sha: 'main-sha' } } }; },
        async createRef() {}
      },
      pulls: {
        async create(options) {
          unquotedCalls.pulls.push(options);
          return { data: { html_url: 'https://github.com/GRCEngClub/directory/pull/1001' } };
        }
      },
      issues: {
        async addLabels() {},
        async createComment() {},
        async update(options) { unquotedCalls.updates.push(options); }
      },
      actions: {
        async createWorkflowDispatch() {}
      }
    }
  });

  assert.equal(unquotedCalls.files.length, 1);
  assert.equal(unquotedCalls.files[0].path, 'engineers/edited-engineer.md');
  assert.equal(unquotedCalls.pulls.length, 1);

  const dupCalls = { getContentCalls: 0, files: [], comments: [], updates: [] };
  const dupIssue = {
    number: 407,
    title: 'New Profile: existing-user',
    user: { login: 'existing-user' },
    body: [
      '<!-- PROFILE_SUBMISSION_START -->',
      '````markdown',
      '---',
      'name: "Existing User"',
      'github: "existing-user"',
      'specializations:',
      '  - "Cloud Security"',
      '---',
      '````',
      '<!-- PROFILE_SUBMISSION_END -->'
    ].join('\n')
  };

  await runWorkflow(dupIssue, {
    rest: {
      repos: {
        async getContent(options) {
          dupCalls.getContentCalls += 1;
          assert.equal(options.path, 'engineers');
          return { data: [{ type: 'file', name: 'Existing-User.md', path: 'engineers/Existing-User.md' }] };
        },
        async createOrUpdateFileContents(options) { dupCalls.files.push(options); }
      },
      issues: {
        async addLabels() {},
        async createComment(options) { dupCalls.comments.push(options); },
        async update(options) { dupCalls.updates.push(options); }
      }
    }
  });

  assert.equal(dupCalls.getContentCalls, 1);
  assert.equal(dupCalls.files.length, 0);
  assert.match(dupCalls.comments[0].body, /already exists/);

  const nunjucksCalls = { files: [], comments: [], updates: [] };
  const nunjucksIssue = {
    number: 408,
    title: 'New Profile: template-test',
    user: { login: 'template-test' },
    body: [
      '<!-- PROFILE_SUBMISSION_START -->',
      '````markdown',
      '---',
      'name: "Template Test"',
      'github: "template-test"',
      'specializations:',
      '  - "Cloud Security"',
      '---',
      '',
      '{{ 7 * 7 }}',
      '````',
      '<!-- PROFILE_SUBMISSION_END -->'
    ].join('\n')
  };

  await runWorkflow(nunjucksIssue, {
    rest: {
      repos: {
        async createOrUpdateFileContents(options) { nunjucksCalls.files.push(options); }
      },
      issues: {
        async createComment(options) { nunjucksCalls.comments.push(options); },
        async update(options) { nunjucksCalls.updates.push(options); }
      }
    }
  });

  assert.equal(nunjucksCalls.files.length, 0);
  assert.match(nunjucksCalls.comments[0].body, /template syntax/);
  assert.equal(nunjucksCalls.updates[0].state_reason, 'not_planned');
});
