/// <reference lib="dom" />
import { createCheck, createContractLoader } from "./analyze.js";
import type { Finding, Outcome } from "./analyze.js";
import type { Contract, Evaluation } from "./contract.js";
import { asRecord, errorMessage } from "./values.js";
import type { RecordValue } from "./values.js";

type ScenarioName = "before" | "after";
type CaseName = "github" | "orders";
interface ExampleRequest {
  name: string;
  source: string;
}
interface Example {
  current: { label: string; source: string };
  proposed: { label: string; source: string };
  before: ExampleRequest[];
  after: ExampleRequest[];
}
interface RequestEditor {
  originalSource: string;
  originalBody: string;
  fixture: RecordValue;
  appliedSource: string;
  draft: string;
  error: string | undefined;
}
interface ScenarioState {
  selected: string | undefined;
  requests: Map<string, RequestEditor>;
}
interface CaseState {
  current: Contract;
  proposed: Contract;
  scenario: ScenarioName;
  scenarios: Record<ScenarioName, ScenarioState>;
}

declare const DEMO_CASES: Record<CaseName, Example>;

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

function prepareScenario(examples: ExampleRequest[]): ScenarioState {
  const requests = new Map<string, RequestEditor>();
  for (const { name, source } of examples) {
    const parsed: unknown = JSON.parse(source);
    const fixture = asRecord(parsed, name);
    const body = Object.hasOwn(fixture, "body")
      ? JSON.stringify(fixture.body, null, 2)
      : "";
    requests.set(name, {
      originalSource: source,
      originalBody: body,
      fixture,
      appliedSource: source,
      draft: body,
      error: undefined,
    });
  }
  return { selected: undefined, requests };
}

function prepareCase(example: Example): CaseState {
  const load = createContractLoader();
  return {
    current: load(example.current),
    proposed: load(example.proposed),
    scenario: "before",
    scenarios: {
      before: prepareScenario(example.before),
      after: prepareScenario(example.after),
    },
  };
}

function initialize() {
  const editorElement = element("fixture-body");
  if (!(editorElement instanceof HTMLTextAreaElement))
    throw new Error("Missing request editor");
  const editor = editorElement;
  const cases = {
    github: prepareCase(DEMO_CASES.github),
    orders: prepareCase(DEMO_CASES.orders),
  };
  let active: CaseName = "github";

  function selectedRequest(): RequestEditor | undefined {
    const { scenario, scenarios } = cases[active];
    const state = scenarios[scenario];
    return state.selected === undefined
      ? undefined
      : state.requests.get(state.selected);
  }

  function showEditorError(error: string | undefined) {
    const diagnostic = element("editor-error");
    diagnostic.textContent = error ?? "";
    diagnostic.hidden = error === undefined;
    editor.setAttribute("aria-invalid", String(error !== undefined));
  }

  function showFixture(finding: Finding, state: ScenarioState) {
    state.selected = finding.name;
    element("fixture-name").textContent = finding.name;
    element("fixture-endpoint").textContent = finding.endpoint;
    const badge = element("fixture-outcome");
    badge.textContent = finding.outcome;
    badge.dataset.tone = statusTone[finding.outcome];
    showEvaluation("current-result", finding.current);
    showEvaluation("proposed-result", finding.proposed);

    const request = state.requests.get(finding.name);
    editor.value = request?.draft ?? "";
    showEditorError(request?.error);
    element("request-list")
      .querySelectorAll<HTMLButtonElement>("button")
      .forEach((button) => {
        button.setAttribute(
          "aria-pressed",
          String(button.dataset.fixture === finding.name),
        );
      });
  }

  function render() {
    const { current, proposed, scenario, scenarios } = cases[active];
    const state = scenarios[scenario];
    const checker = createCheck(current, proposed);
    for (const [name, request] of state.requests)
      checker.addFixture(name, request.appliedSource);
    const report = checker.report();
    const coverage = report.coverage.filter(
      ({ change }) => change !== "unsupported",
    );
    element("github").setAttribute("aria-pressed", String(active === "github"));
    element("orders").setAttribute("aria-pressed", String(active === "orders"));
    element("github-case").hidden = active !== "github";
    element("orders-case").hidden = active !== "orders";
    element("current-label").textContent =
      active === "github" ? "2022-11-28 contract" : "Current contract";
    element("proposed-label").textContent =
      active === "github" ? "2026-03-10 contract" : "Proposed contract";
    element("before").setAttribute(
      "aria-pressed",
      String(scenario === "before"),
    );
    element("after").setAttribute("aria-pressed", String(scenario === "after"));

    const failures = report.regressions;
    const runStatus = element("run-status");
    runStatus.textContent =
      failures === 0
        ? "No new regressions"
        : failures === 1
          ? "1 regression found"
          : failures + " regressions found";
    runStatus.dataset.tone = failures === 0 ? "positive" : "negative";
    element("regression-count").textContent = String(failures);
    element("fixture-count").textContent = String(report.findings.length);
    element("coverage-count").textContent = String(coverage.length);
    element("coverage").hidden = coverage.length === 0;
    element("coverage-list").replaceChildren(
      ...coverage.map(({ endpoint, change }) => {
        const warning = document.createElement("li");
        const route = document.createElement("code");
        route.textContent = endpoint;
        warning.append(route, " " + change + " and has no matching fixtures.");
        return warning;
      }),
    );

    element("request-list").replaceChildren(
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
        button.addEventListener("click", () => showFixture(finding, state));
        item.append(button);
        return item;
      }),
    );

    const initial =
      report.findings.find(({ name }) => name === state.selected) ??
      report.findings.find(({ outcome }) => outcome === "Broken by upgrade") ??
      report.findings[0];
    if (initial !== undefined) showFixture(initial, state);
  }

  for (const name of ["github", "orders"] as const) {
    element(name).addEventListener("click", () => {
      active = name;
      render();
    });
  }
  for (const name of ["before", "after"] as const) {
    element(name).addEventListener("click", () => {
      cases[active].scenario = name;
      render();
    });
  }

  editor.addEventListener("input", () => {
    const request = selectedRequest();
    if (request === undefined) return;
    request.draft = editor.value;
    request.error = undefined;
    showEditorError(undefined);
  });
  element("request-editor").addEventListener("submit", (event) => {
    event.preventDefault();
    const request = selectedRequest();
    if (request === undefined) return;

    let body: unknown;
    try {
      body = JSON.parse(request.draft);
    } catch {
      request.error = "Invalid JSON. Fix the request body and recheck.";
      showEditorError(request.error);
      editor.focus();
      return;
    }
    request.appliedSource = JSON.stringify({ ...request.fixture, body });
    request.error = undefined;
    render();
  });
  element("reset-request").addEventListener("click", () => {
    const request = selectedRequest();
    if (request === undefined) return;
    request.draft = request.originalBody;
    request.appliedSource = request.originalSource;
    request.error = undefined;
    render();
  });

  render();
  element("workspace").hidden = false;
}

try {
  initialize();
} catch (error) {
  const diagnostic = element("demo-error");
  diagnostic.textContent = "The demo could not run. " + errorMessage(error);
  diagnostic.hidden = false;
}
