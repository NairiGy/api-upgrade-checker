import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { bodySignature, evaluate, readContract } from "./contract.js";
import type { Contract, Evaluation, Fixture } from "./contract.js";
import { createSchemaCompiler } from "./schemas.js";
import { asRecord, compareText, errorMessage } from "./values.js";

interface Inputs {
  current: string;
  proposed: string;
  fixtures: string;
}

type Outcome =
  | "Still valid"
  | "Broken by upgrade"
  | "Newly supported"
  | "Already invalid"
  | "Check incomplete";

interface Finding {
  endpoint: string;
  name: string;
  outcome: Outcome;
  detail: string;
}

const describe = (evaluation: Evaluation): string =>
  evaluation.status === "pass" ? "passed" : evaluation.reason;

function classify(current: Evaluation, proposed: Evaluation): Outcome {
  if (current.status === "incomplete" || proposed.status === "incomplete") {
    return "Check incomplete";
  }
  if (current.status === "pass") {
    return proposed.status === "pass" ? "Still valid" : "Broken by upgrade";
  }
  return proposed.status === "pass" ? "Newly supported" : "Already invalid";
}

async function parseFixture(folder: string, name: string): Promise<Fixture> {
  const data = asRecord(
    JSON.parse(await readFile(join(folder, name), "utf8")) as unknown,
    name,
  );
  if (typeof data.method !== "string" || !/^[A-Za-z]+$/u.test(data.method)) {
    throw new Error("method must be an HTTP method");
  }
  if (
    typeof data.path !== "string" ||
    !data.path.startsWith("/") ||
    /[?#{}]/u.test(data.path)
  ) {
    throw new Error(
      "path must be a concrete URL path without a query string or fragment",
    );
  }
  return {
    name,
    method: data.method.toUpperCase(),
    path: data.path,
    hasBody: Object.hasOwn(data, "body"),
    body: data.body,
  };
}

function coverageFindings(
  current: Contract,
  proposed: Contract,
  covered: Set<string>,
): string[] {
  const keys = new Set([
    ...current.operations.keys(),
    ...proposed.operations.keys(),
  ]);
  const findings: string[] = [];
  for (const key of [...keys].sort()) {
    const before = current.operations.get(key);
    const after = proposed.operations.get(key);
    const a = before === undefined ? "absent" : bodySignature(before.body);
    const b = after === undefined ? "absent" : bodySignature(after.body);
    if (a === undefined || b === undefined) {
      if (!covered.has(key)) {
        findings.push(
          "Coverage not assessed: " +
            key +
            " uses an unsupported body contract",
        );
      }
    }
    if (
      (before === undefined ||
        after === undefined ||
        (a !== undefined && b !== undefined && a !== b)) &&
      !covered.has(key)
    ) {
      const change =
        before === undefined
          ? "added"
          : after === undefined
            ? "removed"
            : "changed";
      findings.push(
        "Coverage gap: " + key + " (" + change + ") has no matching fixtures",
      );
    }
  }
  return findings;
}

export async function runCheck(inputs: Inputs): Promise<number> {
  const compile = createSchemaCompiler();
  const current = await readContract(inputs.current, compile);
  const proposed = await readContract(inputs.proposed, compile);
  const entries = await readdir(inputs.fixtures, { withFileTypes: true });
  const names = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => entry.name)
    .sort();
  const covered = new Set<string>();
  const findings: Finding[] = [];

  for (const name of names) {
    let fixture: Fixture;
    try {
      fixture = await parseFixture(inputs.fixtures, name);
    } catch (error) {
      findings.push({
        endpoint: "Fixture input",
        name,
        outcome: "Check incomplete",
        detail: errorMessage(error),
      });
      continue;
    }

    const before = evaluate(current, fixture);
    const after = evaluate(proposed, fixture);
    if (before.operation !== undefined) {
      covered.add(before.operation);
    }
    if (after.operation !== undefined) {
      covered.add(after.operation);
    }

    const outcome = classify(before, after);
    const detail =
      outcome === "Still valid"
        ? ""
        : "current: " + describe(before) + "; proposed: " + describe(after);
    findings.push({
      endpoint:
        after.operation ??
        before.operation ??
        fixture.method + " " + fixture.path,
      name: fixture.name,
      outcome,
      detail,
    });
  }

  findings.sort(
    (a, b) =>
      compareText(a.endpoint, b.endpoint) || compareText(a.name, b.name),
  );
  let endpoint: string | undefined;
  for (const finding of findings) {
    if (endpoint !== finding.endpoint) {
      endpoint = finding.endpoint;
      console.log("\n" + endpoint);
    }
    const detail = finding.detail === "" ? "" : " — " + finding.detail;
    console.log("  " + finding.outcome + ": " + finding.name + detail);
  }

  const coverage = coverageFindings(current, proposed, covered);
  if (coverage.length > 0) {
    console.log("\n" + coverage.join("\n"));
  }
  const regressions = findings.filter(
    (finding) => finding.outcome === "Broken by upgrade",
  ).length;
  const incomplete = findings.filter(
    (finding) => finding.outcome === "Check incomplete",
  ).length;
  console.log(
    "\nFixtures: " +
      names.length +
      " | Regressions: " +
      regressions +
      " | Incomplete: " +
      incomplete,
  );

  if (incomplete > 0) {
    return 2;
  }
  return regressions > 0 ? 1 : 0;
}
