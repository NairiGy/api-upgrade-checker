import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { fileURLToPath, URL } from "node:url";

const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));

const info = { title: "Test API", version: "1.0.0" };
const object = (properties = {}, required = []) => ({
  type: "object",
  properties,
  required,
});
const text = { type: "string" };
const number = { type: "number" };
const contract = (paths, components) => ({
  openapi: "3.1.0",
  info,
  paths,
  components,
});
const operation = (schema, required = false) => ({
  responses: { 200: { description: "OK" } },
  ...(schema === undefined
    ? {}
    : {
        requestBody: { required, content: { "application/json": { schema } } },
      }),
});
const post = (schema, required) => ({ post: operation(schema, required) });
const fixture = (path, body, method = "POST") => ({ method, path, body });

test("treats a null paths object as incomplete instead of removing operations", async (t) => {
  const current = contract({ "/orders": post() });
  const result = await run(t, current, contract(null), {
    order: fixture("/orders"),
  });
  assert.equal(result.status, 2, result.report);
  assert.match(result.report, /Check incomplete:.*paths must be an object/);
  assert.doesNotMatch(result.report, /Broken by upgrade/);
});

test("treats an OpenAPI document without paths, components, or webhooks as incomplete", async (t) => {
  const current = contract({ "/orders": post() });
  const incomplete = { openapi: current.openapi, info };
  const result = await run(t, current, incomplete, {
    order: fixture("/orders"),
  });
  assert.equal(result.status, 2, result.report);
  assert.match(
    result.report,
    /Check incomplete:.*must contain paths, components, or webhooks/,
  );
  assert.doesNotMatch(result.report, /Broken by upgrade/);
});

test("rejects malformed OpenAPI root metadata before comparing operations", async (t) => {
  const current = contract({ "/orders": post() });
  const incomplete = { ...contract({}), info: { title: "Test API" } };
  const result = await run(t, current, incomplete, {
    order: fixture("/orders"),
  });
  assert.equal(result.status, 2, result.report);
  assert.match(
    result.report,
    /Check incomplete:.*info\.title and info\.version must be strings/,
  );
  assert.doesNotMatch(result.report, /Broken by upgrade/);
});

test("allows a components-only OpenAPI document and reports removed operations", async (t) => {
  const current = contract({ "/orders": post() });
  const proposed = { openapi: current.openapi, info, components: {} };
  const result = await run(t, current, proposed, { order: fixture("/orders") });
  assert.equal(result.status, 1, result.report);
  assert.match(result.report, /Broken by upgrade:.*order.*operation/i);
});

test("allows a webhooks-only OpenAPI document and reports removed client operations", async (t) => {
  const current = contract({ "/orders": post() });
  const proposed = {
    openapi: current.openapi,
    info,
    webhooks: { order: post() },
  };
  const result = await run(t, current, proposed, { order: fixture("/orders") });
  assert.equal(result.status, 1, result.report);
  assert.match(result.report, /Broken by upgrade:.*order.*operation/i);
});

test("rejects malformed components even when webhooks is a valid object", async (t) => {
  const current = contract({ "/orders": post() });
  const proposed = {
    openapi: current.openapi,
    info,
    components: null,
    webhooks: {},
  };
  const result = await run(t, current, proposed, { order: fixture("/orders") });
  assert.equal(result.status, 2, result.report);
  assert.match(
    result.report,
    /Check incomplete:.*components must be an object/,
  );
  assert.doesNotMatch(result.report, /Broken by upgrade/);
});

test("rejects malformed webhooks even when components is a valid object", async (t) => {
  const current = contract({ "/orders": post() });
  const proposed = {
    openapi: current.openapi,
    info,
    components: {},
    webhooks: [],
  };
  const result = await run(t, current, proposed, { order: fixture("/orders") });
  assert.equal(result.status, 2, result.report);
  assert.match(result.report, /Check incomplete:.*webhooks must be an object/);
  assert.doesNotMatch(result.report, /Broken by upgrade/);
});

test("checks body presence before using an unsupported body schema", async (t) => {
  const current = contract({ "/orders": post(), "/drafts": post() });
  const unsupported = { not: { const: "bad" } };
  const proposed = contract({
    "/orders": post(unsupported, true),
    "/drafts": post(unsupported),
  });
  const result = await run(t, current, proposed, {
    order: fixture("/orders"),
    draft: fixture("/drafts"),
  });
  assert.equal(result.status, 1, result.report);
  assert.match(
    result.report,
    /Broken by upgrade:.*order.*missing required request body/i,
  );
  assert.match(result.report, /Still valid:.*draft/);
  assert.doesNotMatch(result.report, /Check incomplete/);
});

async function run(t, current, proposed, fixtures) {
  const temp = await mkdtemp(join(tmpdir(), "api-upgrade-check-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  await mkdir(join(temp, "fixtures"));
  await Promise.all([
    writeFile(join(temp, "current.json"), JSON.stringify(current)),
    writeFile(join(temp, "proposed.json"), JSON.stringify(proposed)),
    ...Object.entries(fixtures).map(([name, value]) =>
      writeFile(join(temp, "fixtures", name + ".json"), JSON.stringify(value)),
    ),
  ]);
  const result = spawnSync(
    process.execPath,
    [
      cli,
      "--current",
      "current.json",
      "--proposed",
      "proposed.json",
      "--fixtures",
      "fixtures",
    ],
    { cwd: temp, encoding: "utf8", timeout: 10000 },
  );
  assert.ifError(result.error);
  return { status: result.status, report: result.stdout + result.stderr };
}

test("classifies all four pass/fail pairs through the built CLI", async (t) => {
  const baseline = object({ quantity: number, currency: text }, ["quantity"]);
  const candidate = object({ quantity: number, currency: text }, [
    "quantity",
    "currency",
  ]);
  const current = contract({
    "/orders": post(baseline, true),
    "/drafts": post(candidate, true),
  });
  const proposed = contract({
    "/orders": post(candidate, true),
    "/drafts": post(baseline, true),
  });
  const result = await run(t, current, proposed, {
    "still-valid": fixture("/orders", { quantity: 1, currency: "USD" }),
    "new-failure": fixture("/orders", { quantity: 1 }),
    "already-invalid": fixture("/orders", { quantity: "one", currency: "USD" }),
    "new-support": fixture("/drafts", { quantity: 1 }),
  });
  assert.equal(result.status, 1, result.report);
  assert.match(result.report, /Still valid:.*still-valid/);
  assert.match(result.report, /Broken by upgrade:.*new-failure.*currency/);
  assert.match(result.report, /Already invalid:.*already-invalid/);
  assert.match(result.report, /Newly supported:.*new-support/);
});

test("chooses exact paths before templates independently of spec order", async (t) => {
  const exact = { get: operation(object({ format: text }, ["format"]), true) };
  const template = { get: operation(object({ id: number }, ["id"]), true) };
  const current = contract({
    "/orders/{id}": template,
    "/orders/export": exact,
  });
  const proposed = contract({
    "/orders/export": exact,
    "/orders/{id}": template,
  });
  const result = await run(t, current, proposed, {
    export: fixture("/orders/export", { format: "csv" }, "GET"),
  });
  assert.equal(result.status, 0, result.report);
  assert.match(result.report, /Still valid:.*export\.json/);
  assert.doesNotMatch(result.report, /Already invalid/);
});

test("reports both matching templates and marks the check incomplete", async (t) => {
  const current = contract({ "/books/{id}": { get: operation() } });
  const proposed = contract({
    "/{entity}/me": { get: operation() },
    "/books/{id}": { get: operation() },
  });
  const result = await run(t, current, proposed, {
    book: fixture("/books/me", undefined, "GET"),
  });
  assert.equal(result.status, 2, result.report);
  assert.match(result.report, /Check incomplete:.*book\.json.*ambiguous/i);
  assert.match(result.report, /\/\{entity\}\/me/);
  assert.match(result.report, /\/books\/\{id\}/);
});

test("reports removal rather than falling back to a template when the exact method is gone", async (t) => {
  const current = contract({
    "/orders": post(),
    "/orders/export": { get: operation() },
  });
  const proposed = contract({
    "/orders/export": post(),
    "/orders/{id}": { get: operation() },
  });
  const result = await run(t, current, proposed, {
    export: fixture("/orders/export", undefined, "GET"),
  });
  assert.equal(result.status, 1, result.report);
  assert.match(result.report, /Broken by upgrade:.*export.*operation/i);
});

test("reports previously valid fixtures for a deleted templated operation", async (t) => {
  const current = contract({ "/orders/{id}": { get: operation() } });
  const proposed = contract({});
  const result = await run(t, current, proposed, {
    order: fixture("/orders/123", undefined, "GET"),
  });
  assert.equal(result.status, 1, result.report);
  assert.match(result.report, /Broken by upgrade:.*order.*operation/i);
});

test("fails an omitted body that became required", async (t) => {
  const shape = object({ quantity: number }, ["quantity"]);
  const current = contract({ "/orders": post(shape) });
  const proposed = contract({ "/orders": post(shape, true) });
  const result = await run(t, current, proposed, {
    missing: fixture("/orders"),
  });
  assert.equal(result.status, 1, result.report);
  assert.match(
    result.report,
    /Broken by upgrade:.*missing.*missing required request body/i,
  );
});

test("distinguishes omitted body, empty object, and JSON null", async (t) => {
  const both = contract({
    "/orders": post(object({ quantity: number }, ["quantity"])),
  });
  const result = await run(t, both, both, {
    absent: fixture("/orders"),
    empty: fixture("/orders", {}),
    null: fixture("/orders", null),
  });
  assert.equal(result.status, 0, result.report);
  assert.match(result.report, /Still valid:.*absent\.json/);
  assert.match(result.report, /Already invalid:.*empty\.json.*quantity/);
  assert.match(result.report, /Already invalid:.*null\.json.*object/);
});

test("rejects a supplied JSON body when the proposed contract removes it", async (t) => {
  const current = contract({ "/orders": post(object()) });
  const proposed = contract({ "/orders": post() });
  const result = await run(t, current, proposed, {
    body: fixture("/orders", {}),
  });
  assert.equal(result.status, 1, result.report);
  assert.match(
    result.report,
    /Broken by upgrade:.*body\.json.*unexpected request body/i,
  );
});

test("ignores annotation edits and object key ordering when checking coverage", async (t) => {
  const before = {
    type: "object",
    description: "Old copy",
    properties: { a: text, b: number },
  };
  const after = {
    properties: { b: number, a: text },
    title: "New copy",
    type: "object",
  };
  const result = await run(
    t,
    contract({ "/orders": post(before) }),
    contract({ "/orders": post(after) }),
    {},
  );
  assert.equal(result.status, 0, result.report);
  assert.doesNotMatch(result.report, /Coverage gap/);
});

test("preserves payload fields named like annotations and follows local references", async (t) => {
  const ref = { $ref: "#/components/schemas/Order" };
  const sharedPaths = { "/orders": post(ref) };
  const current = contract(sharedPaths, {
    schemas: { Order: object({ description: text }) },
  });
  const proposed = contract(sharedPaths, {
    schemas: { Order: object({ description: number }) },
  });
  const result = await run(t, current, proposed, {});
  assert.equal(result.status, 0, result.report);
  assert.match(result.report, /Coverage gap:.*POST \/orders/);
});

test("a narrowed enum can leave all recorded requests valid", async (t) => {
  const current = contract({
    "/orders": post(object({ shipping: { enum: ["standard", "express"] } })),
  });
  const proposed = contract({
    "/orders": post(object({ shipping: { enum: ["standard"] } })),
  });
  const result = await run(t, current, proposed, {
    standard: fixture("/orders", { shipping: "standard" }),
  });
  assert.equal(result.status, 0, result.report);
  assert.match(result.report, /Still valid:.*standard\.json/);
  assert.doesNotMatch(result.report, /Coverage gap/);
});

test("warns about uncovered changed, added, and removed operations without failing CI", async (t) => {
  const current = contract({
    "/orders": post(),
    "/refunds": post(object()),
    "/removed": post(),
  });
  const proposed = contract({
    "/orders": post(),
    "/refunds": post(object({ reason: text }, ["reason"])),
    "/added": post(),
  });
  const result = await run(t, current, proposed, { order: fixture("/orders") });
  assert.equal(result.status, 0, result.report);
  assert.match(result.report, /Coverage gap:.*POST \/refunds/);
  assert.match(result.report, /Coverage gap:.*POST \/removed/);
  assert.match(result.report, /Coverage gap:.*POST \/added/);
});

test("exit 2 takes precedence and reports regressions found in the same run", async (t) => {
  const current = contract({ "/orders": post(object()), "/other": post(text) });
  const proposed = contract({
    "/orders": post(object({ currency: text }, ["currency"])),
    "/other": post({ not: { const: "bad" } }),
  });
  const result = await run(t, current, proposed, {
    regression: fixture("/orders", {}),
    unsupported: fixture("/other", "ok"),
  });
  assert.equal(result.status, 2, result.report);
  assert.match(result.report, /Broken by upgrade:.*regression\.json/);
  assert.match(
    result.report,
    /Check incomplete:.*unsupported\.json.*unsupported/i,
  );
});
