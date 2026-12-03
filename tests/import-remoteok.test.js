const test = require("node:test");
const assert = require("node:assert/strict");
const { importRemoteOk } = require("../scripts/import-jobs");

test("importRemoteOk skips HTTP 500 with a warning and does not throw", async (t) => {
  const warnings = [];
  const originalWarn = console.warn;
  const originalFetch = globalThis.fetch;
  t.after(() => {
    console.warn = originalWarn;
    globalThis.fetch = originalFetch;
  });
  console.warn = function() {
    warnings.push(Array.from(arguments).join(" "));
  };
  globalThis.fetch = async function() {
    return {
      ok: false,
      status: 500,
      statusText: "Internal Server Error",
      json: async function() { throw new Error("should not parse body on 500"); }
    };
  };

  const jobs = await importRemoteOk();
  assert.deepEqual(jobs, []);
  assert.ok(warnings.some(function(line) {
    return line.includes("[remoteok]") && line.includes("500") && line.includes("skipping");
  }), "expected a skip warning, got: " + JSON.stringify(warnings));
});

test("importRemoteOk still throws on unexpected HTTP 4xx", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = async function() {
    return {
      ok: false,
      status: 404,
      statusText: "Not Found",
      json: async function() { return {}; }
    };
  };

  await assert.rejects(
    importRemoteOk(),
    function(error) {
      assert.match(String(error.message), /Request failed: 404/);
      return true;
    }
  );
});
