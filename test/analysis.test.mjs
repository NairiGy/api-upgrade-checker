import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { URL } from "node:url";
import { createCheck, createContractLoader } from "../dist/analyze.js";

const orders = new URL("../examples/orders/", import.meta.url);

async function checkDemo(scenario) {
  const fixtures = new URL(scenario + "/", orders);
  const load = createContractLoader();
  const current = load({
    label: "current.yaml",
    source: await readFile(new URL("current.yaml", orders), "utf8"),
  });
  const proposed = load({
    label: "proposed.yaml",
    source: await readFile(new URL("proposed.yaml", orders), "utf8"),
  });
  const check = createCheck(current, proposed);
  for (const name of (await readdir(fixtures)).sort()) {
    check.addFixture(name, await readFile(new URL(name, fixtures), "utf8"));
  }
  return check.report();
}

test("shared Orders report tracks repaired requests and preserves coverage gaps", async () => {
  const before = await checkDemo("before");
  const after = await checkDemo("after");
  assert.equal(before.exitCode, 1);
  assert.equal(after.exitCode, 0);
  assert.equal(before.regressions, 2);
  assert.equal(after.regressions, 0);
  assert.deepEqual(before.coverage, after.coverage);
  assert.equal(before.coverage[0]?.endpoint, "POST /refunds");
  assert.equal(before.coverage[0]?.change, "changed");
  assert.deepEqual(
    before.findings.map(({ outcome }) => outcome),
    ["Broken by upgrade", "Already invalid", "Broken by upgrade"],
  );
  assert.equal(
    before.findings[0]?.proposed?.reason,
    'body is missing required property "currency"',
  );
  assert.ok(
    after.findings.some(({ outcome }) => outcome === "Already invalid"),
  );
});
