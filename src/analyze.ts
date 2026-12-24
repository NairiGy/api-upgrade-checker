import { bodySignature, evaluate, parseContract } from "./contract.js";
import type { Contract, Evaluation, Fixture } from "./contract.js";
import { createSchemaCompiler } from "./schemas.js";
import { asRecord, compareText, errorMessage } from "./values.js";

interface SpecInput {
  source: string;
  label: string;
}

export type Outcome =
  | "Still valid"
  | "Broken by upgrade"
  | "Newly supported"
  | "Already invalid"
  | "Check incomplete";

export interface Finding {
  endpoint: string;
  name: string;
  outcome: Outcome;
  current?: Evaluation;
  proposed?: Evaluation;
  issue?: string;
}

interface Coverage {
  endpoint: string;
  change: "added" | "removed" | "changed" | "unsupported";
}

export interface CheckReport {
  findings: Finding[];
  coverage: Coverage[];
  regressions: number;
  incomplete: number;
  exitCode: 0 | 1 | 2;
}

function classify(current: Evaluation, proposed: Evaluation): Outcome {
  if (current.status === "incomplete" || proposed.status === "incomplete") {
    return "Check incomplete";
  }
  if (current.status === "pass") {
    return proposed.status === "pass" ? "Still valid" : "Broken by upgrade";
  }
  return proposed.status === "pass" ? "Newly supported" : "Already invalid";
}

function parseFixture(source: string, name: string): Fixture {
  const parsed: unknown = JSON.parse(source);
  const data = asRecord(parsed, name);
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
): Coverage[] {
  const keys = new Set([
    ...current.operations.keys(),
    ...proposed.operations.keys(),
  ]);
  const findings: Coverage[] = [];
  for (const key of [...keys].sort()) {
    if (covered.has(key)) {
      continue;
    }
    const before = current.operations.get(key);
    const after = proposed.operations.get(key);
    const a = before === undefined ? "absent" : bodySignature(before.body);
    const b = after === undefined ? "absent" : bodySignature(after.body);
    if (a === undefined || b === undefined) {
      findings.push({ endpoint: key, change: "unsupported" });
    }
    if (
      before === undefined ||
      after === undefined ||
      (a !== undefined && b !== undefined && a !== b)
    ) {
      const change =
        before === undefined
          ? "added"
          : after === undefined
            ? "removed"
            : "changed";
      findings.push({ endpoint: key, change });
    }
  }
  return findings;
}

export function createContractLoader() {
  const compile = createSchemaCompiler();
  return ({ source, label }: SpecInput) =>
    parseContract(source, label, compile);
}

export function createCheck(current: Contract, proposed: Contract) {
  const covered = new Set<string>();
  const findings: Finding[] = [];

  function addInputError(name: string, error: unknown) {
    findings.push({
      endpoint: "Fixture input",
      name,
      outcome: "Check incomplete",
      issue: errorMessage(error),
    });
  }

  return {
    addInputError,
    addFixture(name: string, source: string) {
      let fixture: Fixture;
      try {
        fixture = parseFixture(source, name);
      } catch (error) {
        addInputError(name, error);
        return;
      }

      const before = evaluate(current, fixture);
      const after = evaluate(proposed, fixture);
      if (before.operation !== undefined) {
        covered.add(before.operation);
      }
      if (after.operation !== undefined) {
        covered.add(after.operation);
      }
      findings.push({
        endpoint:
          after.operation ??
          before.operation ??
          fixture.method + " " + fixture.path,
        name: fixture.name,
        outcome: classify(before, after),
        current: before,
        proposed: after,
      });
    },
    report(): CheckReport {
      const regressions = findings.filter(
        (finding) => finding.outcome === "Broken by upgrade",
      ).length;
      const incomplete = findings.filter(
        (finding) => finding.outcome === "Check incomplete",
      ).length;
      return {
        findings: [...findings].sort(
          (a, b) =>
            compareText(a.endpoint, b.endpoint) || compareText(a.name, b.name),
        ),
        coverage: coverageFindings(current, proposed, covered),
        regressions,
        incomplete,
        exitCode: incomplete > 0 ? 2 : regressions > 0 ? 1 : 0,
      };
    },
  };
}
