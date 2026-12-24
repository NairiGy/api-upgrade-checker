import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import process from "node:process";
import { test } from "node:test";
import { URL, fileURLToPath } from "node:url";
import { createCheck, createContractLoader } from "../dist/analyze.js";

const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const example = new URL("../examples/github-dependabot/", import.meta.url);
const current = "2022-11-28.json";
const proposed = "2026-03-10.json";

test("the checker reproduces GitHub's repository ID type change and accepts the repair", () => {
  for (const [scenario, code, label] of [
    [
      "before",
      1,
      /Broken by upgrade: repository-access\.json.*\/selected_repository_ids\/0 must be integer/,
    ],
    ["after", 0, /Still valid: repository-access\.json/],
  ]) {
    const run = spawnSync(
      process.execPath,
      [
        cli,
        "--current",
        current,
        "--proposed",
        proposed,
        "--fixtures",
        scenario,
      ],
      { cwd: fileURLToPath(example), encoding: "utf8", timeout: 10000 },
    );
    assert.ifError(run.error);
    assert.equal(run.status, code, run.stdout + run.stderr);
    assert.match(run.stdout, label);
  }
});

test("the GitHub excerpt retains the original pattern validation in both contracts", async () => {
  const load = createContractLoader();
  const baseline = load({
    label: current,
    source: await readFile(new URL(current, example), "utf8"),
  });
  const candidate = load({
    label: proposed,
    source: await readFile(new URL(proposed, example), "utf8"),
  });
  const engine = createCheck(baseline, candidate);
  const fixture = JSON.parse(
    await readFile(new URL("after/repository-access.json", example), "utf8"),
  );
  fixture.body.encrypted_value = "not valid base64";
  engine.addFixture("invalid-pattern.json", JSON.stringify(fixture));
  const result = engine.report().findings[0];
  assert.equal(result?.outcome, "Already invalid");
  assert.match(result?.current?.reason, /\/encrypted_value must match pattern/);
  assert.match(
    result?.proposed?.reason,
    /\/encrypted_value must match pattern/,
  );
});

test("reordering anyOf branches alone produces no coverage warning", () => {
  const load = createContractLoader();
  const withBranches = (anyOf) =>
    JSON.stringify({
      openapi: "3.1.0",
      info: { title: "Test", version: "1" },
      paths: {
        "/values": {
          post: {
            requestBody: {
              content: { "application/json": { schema: { anyOf } } },
            },
          },
        },
      },
    });
  const branches = [{ type: "integer" }, { type: "string" }];
  const baseline = load({ label: current, source: withBranches(branches) });
  const candidate = load({
    label: proposed,
    source: withBranches([...branches].reverse()),
  });
  assert.deepEqual(createCheck(baseline, candidate).report().coverage, []);
});
