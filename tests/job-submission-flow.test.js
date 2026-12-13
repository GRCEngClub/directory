const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

function source(relativePath) {
  return fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8');
}

function workflowScript() {
  const workflow = source('.github/workflows/process-job-submission.yml');
  const marker = '          script: |\n';
  const start = workflow.indexOf(marker);
  assert.notEqual(start, -1, 'job workflow script block must exist');
  return workflow
    .slice(start + marker.length)
    .split('\n')
    .map(function (line) {
      return line.startsWith('            ') ? line.slice(12) : line;
    })
    .join('\n');
}

async function runJobWorkflow(issue, github) {
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const execute = new AsyncFunction('github', 'context', 'core', 'require', workflowScript());
  const core = { warning() {}, setFailed(message) { throw new Error(message); } };
  await execute(github, {
    payload: { issue },
    repo: { owner: 'GRCEngClub', repo: 'directory' }
  }, core, require);
}

test('job submission workflow triggers only on New Job issues', function () {
  const workflow = source('.github/workflows/process-job-submission.yml');
  assert.match(
    workflow,
    /if: github\.event_name == 'workflow_dispatch' \|\| startsWith\(github\.event\.issue\.title, 'New Job:'\)/
  );
});

test('valid job submission creates a branch, file under jobs/posted/, and review PR', async function () {
  const calls = { refs: [], files: [], pulls: [], comments: [], updates: [], dispatches: [] };
  const markdown = [
    '---',
    'title: "Senior GRC Engineer"',
    'company: "Northstar Cloud"',
    'slug: "northstar-cloud-senior-grc-engineer-20261213"',
    'status: "published"',
    'source: "Direct"',
    'sources:',
    '  - "Direct"',
    'apply_url: "https://northstarcloud.example/jobs/grc-engineer"',
    'posted_date: "2026-12-13"',
    'expires_date: "2027-01-12"',
    'location: "Remote - United States"',
    'work_modes:',
    '  - "Remote"',
    'job_types:',
    '  - "Full-time"',
    'specializations:',
    '  - "Compliance Automation"',
    'frameworks:',
    '  - "FedRAMP"',
    '---',
    '',
    '## Role overview',
    '',
    'Own compliance automation pipelines.',
    ''
  ].join('\n');

  const issue = {
    number: 512,
    title: 'New Job: Northstar Cloud - Senior GRC Engineer',
    user: { login: 'maya-hiring' },
    body: [
      '<!-- JOB_SUBMISSION_START -->',
      '````markdown',
      markdown.trim(),
      '````',
      '<!-- JOB_SUBMISSION_END -->'
    ].join('\n')
  };

  const github = {
    rest: {
      git: {
        async getRef() { return { data: { object: { sha: 'main-sha' } } }; },
        async createRef(options) { calls.refs.push(options); }
      },
      repos: {
        async createOrUpdateFileContents(options) { calls.files.push(options); }
      },
      pulls: {
        async create(options) {
          calls.pulls.push(options);
          return { data: { html_url: 'https://github.com/GRCEngClub/directory/pull/777' } };
        }
      },
      issues: {
        async addLabels() {},
        async createComment(options) { calls.comments.push(options); },
        async update(options) { calls.updates.push(options); }
      },
      actions: {
        async createWorkflowDispatch(options) { calls.dispatches.push(options); }
      }
    }
  };

  await runJobWorkflow(issue, github);

  assert.equal(calls.refs.length, 1);
  assert.equal(calls.refs[0].ref, 'refs/heads/job/northstar-cloud-senior-grc-engineer-20261213');
  assert.equal(calls.files.length, 1);
  assert.equal(calls.files[0].path, 'jobs/posted/northstar-cloud-senior-grc-engineer-20261213.md');
  assert.equal(calls.pulls.length, 1);
  assert.equal(calls.pulls[0].title, 'Add job: Senior GRC Engineer at Northstar Cloud');
  assert.equal(calls.dispatches.length, 1);
  assert.equal(calls.dispatches[0].workflow_id, 'validate-job-submission.yml');
  assert.match(calls.comments[0].body, /pull\/777/);
  assert.equal(calls.updates[0].state, 'closed');
  assert.equal(calls.updates[0].state_reason, 'completed');
});

test('job submission workflow rejects unsafe slugs and script injection', async function () {
  const calls = { files: [], pulls: [], comments: [], updates: [] };
  const markdown = [
    '---',
    'title: "GRC Engineer"',
    'company: "Bad Co"',
    'slug: "../engineers/pwn"',
    'apply_url: "https://example.com/apply"',
    'specializations:',
    '  - "Cloud Security"',
    '---',
    '',
    '<script>alert(1)</script>'
  ].join('\n');

  const issue = {
    number: 513,
    title: 'New Job: Bad Co - GRC Engineer',
    user: { login: 'attacker' },
    body: [
      '<!-- JOB_SUBMISSION_START -->',
      '````markdown',
      markdown.trim(),
      '````',
      '<!-- JOB_SUBMISSION_END -->'
    ].join('\n')
  };

  const github = {
    rest: {
      repos: {
        async createOrUpdateFileContents(options) { calls.files.push(options); }
      },
      pulls: {
        async create(options) { calls.pulls.push(options); }
      },
      issues: {
        async createComment(options) { calls.comments.push(options); },
        async update(options) { calls.updates.push(options); }
      }
    }
  };

  await runJobWorkflow(issue, github);

  assert.equal(calls.files.length, 0);
  assert.equal(calls.pulls.length, 0);
  assert.equal(calls.comments.length, 1);
  assert.equal(calls.updates[0].state, 'closed');
  assert.equal(calls.updates[0].state_reason, 'not_planned');
});

test('post-job page and client script wire up GitHub issue flow and live directory matching', function () {
  const page = source('site/post-job.njk');
  const script = source('site/assets/js/post-job.js');

  assert.match(page, /permalink:\s*\/jobs\/post\/index\.html/);
  assert.match(page, /id="post-job-form"/);
  assert.match(page, /id="engineer-match-data"/);
  assert.match(page, /assets\/js\/post-job\.js/);
  assert.match(script, /JOB_SUBMISSION_START/);
  assert.match(script, /New Job: /);
  assert.match(script, /source: "Direct"/);
  assert.doesNotMatch(script, /\b(?:toBase64|btoa)\b/);
});
