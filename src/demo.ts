/// <reference lib="dom" />
import { createCheck, createContractLoader } from "./analyze.js";
import type { Finding, Outcome } from "./analyze.js";
import type { Evaluation } from "./contract.js";
import { asRecord, errorMessage } from "./values.js";

type ScenarioName = "before" | "after";
interface ExampleRequest {
  name: string;
  source: string;
}

declare const ORDERS_DEMO: {
  current: { label: string; source: string };
  proposed: { label: string; source: string };
  before: ExampleRequest[];
  after: ExampleRequest[];
};

function element(id: string): HTMLElement {
  const node = document.getElementById(id);
  if (node === null) throw new Error("Missing demo element " + id);
  return node;
}

const statusTone: Record<Outcome, string> = {
  "Broken by upgrade": "negative",
  "Still valid": "positive",
  "Already invalid": "neutral",
  "Newly supported": "positive",
  "Check incomplete": "negative",
};

function showEvaluation(id: string, evaluation: Evaluation | undefined) {
  const panel = element(id);
  const status = panel.querySelector(".evaluation-status");
  const reason = panel.querySelector(".evaluation-reason");
  if (status === null || reason === null)
    throw new Error("Missing evaluation detail");
  status.textContent =
    evaluation?.status === "pass"
      ? "Pass"
      : evaluation?.status === "fail"
        ? "Fail"
        : "Incomplete";
  panel.dataset.tone = evaluation?.status === "pass" ? "positive" : "negative";
  reason.textContent =
    evaluation?.status === "pass"
      ? "Accepted by this contract."
      : (evaluation?.reason ?? "Request could not be evaluated.");
}

function showFixture(finding: Finding, requests: ExampleRequest[]) {
  element("fixture-name").textContent = finding.name;
  element("fixture-endpoint").textContent = finding.endpoint;
  const badge = element("fixture-outcome");
  badge.textContent = finding.outcome;
  badge.dataset.tone = statusTone[finding.outcome];
  showEvaluation("current-result", finding.current);
  showEvaluation("proposed-result", finding.proposed);

  const request = requests.find(({ name }) => name === finding.name);
  const parsed: unknown =
    request === undefined ? {} : JSON.parse(request.source);
  const fixture = asRecord(parsed, finding.name);
  element("fixture-body").textContent = Object.hasOwn(fixture, "body")
    ? JSON.stringify(fixture.body, null, 2)
    : "(no request body)";

  element("request-list")
    .querySelectorAll<HTMLButtonElement>("button")
    .forEach((button) => {
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.fixture === finding.name),
      );
    });
}

function initialize() {
  const load = createContractLoader();
  const current = load(ORDERS_DEMO.current);
  const proposed = load(ORDERS_DEMO.proposed);

  function createReport(scenario: ScenarioName) {
    const check = createCheck(current, proposed);
    for (const { name, source } of ORDERS_DEMO[scenario])
      check.addFixture(name, source);
    return check.report();
  }

  const reports = {
    before: createReport("before"),
    after: createReport("after"),
  };
  let selected = "";

  function render(scenario: ScenarioName) {
    const report = reports[scenario];
    const coverage = report.coverage.filter(
      ({ change }) => change !== "unsupported",
    );
    element("before").setAttribute(
      "aria-pressed",
      String(scenario === "before"),
    );
    element("after").setAttribute("aria-pressed", String(scenario === "after"));

    const failures = report.regressions;
    const runStatus = element("run-status");
    runStatus.textContent =
      failures === 0 ? "No new regressions" : failures + " regressions found";
    runStatus.dataset.tone = failures === 0 ? "positive" : "negative";
    element("regression-count").textContent = String(failures);
    element("fixture-count").textContent = String(report.findings.length);
    element("coverage-count").textContent = String(coverage.length);
    element("coverage-list").replaceChildren(
      ...coverage.map(({ endpoint, change }) => {
        const warning = document.createElement("li");
        const route = document.createElement("code");
        route.textContent = endpoint;
        warning.append(route, " " + change + " and has no matching fixtures.");
        return warning;
      }),
    );

    const list = element("request-list");
    list.replaceChildren(
      ...report.findings.map((finding) => {
        const item = document.createElement("li");
        const button = document.createElement("button");
        button.className = "request-row";
        button.type = "button";
        button.dataset.fixture = finding.name;
        button.setAttribute("aria-controls", "fixture-detail");
        const label = document.createElement("span");
        label.textContent = finding.name;
        const status = document.createElement("span");
        status.className = "badge";
        status.dataset.tone = statusTone[finding.outcome];
        status.textContent = finding.outcome;
        button.append(label, status);
        button.addEventListener("click", () => select(finding));
        item.append(button);
        return item;
      }),
    );

    function select(finding: Finding) {
      selected = finding.name;
      showFixture(finding, ORDERS_DEMO[scenario]);
    }

    const initial =
      report.findings.find(({ name }) => name === selected) ??
      report.findings.find(({ outcome }) => outcome === "Broken by upgrade") ??
      report.findings[0];
    if (initial !== undefined) select(initial);
  }

  element("before").addEventListener("click", () => render("before"));
  element("after").addEventListener("click", () => render("after"));
  render("before");
  element("workspace").hidden = false;
}

try {
  initialize();
} catch (error) {
  const diagnostic = element("demo-error");
  diagnostic.textContent = "The demo could not run. " + errorMessage(error);
  diagnostic.hidden = false;
}
