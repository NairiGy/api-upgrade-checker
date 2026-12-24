import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { createCheck, createContractLoader } from "./analyze.js";
import type { CheckReport, Finding } from "./analyze.js";
import type { Evaluation } from "./contract.js";

interface Inputs {
  current: string;
  proposed: string;
  fixtures: string;
}

const describe = (evaluation: Evaluation): string =>
  evaluation.status === "pass" ? "passed" : evaluation.reason;

function detail(finding: Finding): string {
  if (finding.issue !== undefined) {
    return " — " + finding.issue;
  }
  if (
    finding.outcome === "Still valid" ||
    finding.current === undefined ||
    finding.proposed === undefined
  ) {
    return "";
  }
  return (
    " — current: " +
    describe(finding.current) +
    "; proposed: " +
    describe(finding.proposed)
  );
}

function printReport({
  findings,
  coverage,
  regressions,
  incomplete,
}: CheckReport) {
  let endpoint: string | undefined;
  for (const finding of findings) {
    if (endpoint !== finding.endpoint) {
      endpoint = finding.endpoint;
      console.log("\n" + endpoint);
    }
    console.log("  " + finding.outcome + ": " + finding.name + detail(finding));
  }
  if (coverage.length > 0) {
    console.log("");
    for (const { endpoint, change } of coverage) {
      console.log(
        change === "unsupported"
          ? "Coverage not assessed: " +
              endpoint +
              " uses an unsupported body contract"
          : "Coverage gap: " +
              endpoint +
              " (" +
              change +
              ") has no matching fixtures",
      );
    }
  }
  console.log(
    "\nFixtures: " +
      findings.length +
      " | Regressions: " +
      regressions +
      " | Incomplete: " +
      incomplete,
  );
}

export async function runCheck(inputs: Inputs): Promise<number> {
  const load = createContractLoader();
  const current = load({
    label: inputs.current,
    source: await readFile(inputs.current, "utf8"),
  });
  const proposed = load({
    label: inputs.proposed,
    source: await readFile(inputs.proposed, "utf8"),
  });
  const check = createCheck(current, proposed);
  const entries = await readdir(inputs.fixtures, { withFileTypes: true });
  const names = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => entry.name)
    .sort();
  for (const name of names) {
    let source: string;
    try {
      source = await readFile(join(inputs.fixtures, name), "utf8");
    } catch (error) {
      check.addInputError(name, error);
      continue;
    }
    check.addFixture(name, source);
  }

  const report = check.report();
  printReport(report);
  return report.exitCode;
}
