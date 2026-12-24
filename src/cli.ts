#!/usr/bin/env node
import { parseArgs } from "node:util";
import { runCheck } from "./check.js";
import { errorMessage } from "./values.js";

const usage =
  "Usage: api-upgrade-check --current <spec> --proposed <spec> --fixtures <directory>\n" +
  "Exit codes: 0 completed without new failures, 1 regression, 2 incomplete.";

try {
  const { values } = parseArgs({
    options: {
      current: { type: "string" },
      proposed: { type: "string" },
      fixtures: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    console.log(usage);
  } else if (!values.current || !values.proposed || !values.fixtures) {
    throw new Error("provide --current, --proposed, and --fixtures\n" + usage);
  } else {
    process.exitCode = await runCheck({
      current: values.current,
      proposed: values.proposed,
      fixtures: values.fixtures,
    });
  }
} catch (error) {
  console.error("Check incomplete: " + errorMessage(error));
  process.exitCode = 2;
}
