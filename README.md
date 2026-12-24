# API Upgrade Checker

[![Check](https://github.com/NairiGy/api-upgrade-checker/actions/workflows/check.yml/badge.svg?branch=main)](https://github.com/NairiGy/api-upgrade-checker/actions/workflows/check.yml)

Find saved client requests that pass your current OpenAPI contract and fail a proposed upgrade. Each finding names the endpoint, fixture, and validation reason.

**[Try the browser demo](https://nairigy.github.io/api-upgrade-checker/)** to reproduce GitHub’s real Dependabot API change with a synthetic request. Change `"12345"` to `12345` in the request body and select **Recheck**. **Reset** restores the selected example. The demo also includes the sample Orders API and runs the same checker as the CLI. Edits stay in the browser. [GitHub example sources and license](examples/github-dependabot/SOURCES.md)

## Try it in a minute

### On GitHub

Open the repository’s **Actions** tab, choose **Check**, and open the **verify** job in a workflow run. Expand the two **Orders demo** steps to see the reports before and after the client requests are updated. The workflow runs on pull requests and pushes to `main`. Use **Run workflow** to start it manually.

### Locally

Use Node 22 or newer and npm.

To build the browser demo, run `npm ci` and `npm run demo:build`. Open `dist/web-demo/index.html` in your browser.

To run the CLI examples:

```sh
npm ci
npm run build
npm run demo:before
npm run demo:after
```

The first run reports two regressions and exits `1`. Requiring `currency` breaks the legacy checkout, and removing `express` breaks the mobile request. The second run uses updated fixtures and exits `0`. Both runs report that the changed refunds endpoint has no fixtures. An already malformed order appears separately in both reports.

## Check your own contracts

```sh
node dist/cli.js --current current.yaml --proposed proposed.yaml --fixtures requests
```

Each JSON fixture contains an HTTP method, concrete path, and optional JSON body.

```json
{
  "method": "POST",
  "path": "/orders",
  "body": { "quantity": 2, "currency": "USD" }
}
```

The CLI exits `0` when the check completes with zero new failures, `1` for regressions, and `2` for an incomplete check. If it finds a regression and cannot evaluate another request, it reports both and exits `2`. Coverage warnings help you interpret a passing check.

The MVP covers JSON request bodies in OpenAPI 3.1. See the [project spec](SPEC.md) for the exact validation subset, route precedence, fixtures, and coverage rules.

## Development

```sh
npm run format:check
npm run lint
npm run typecheck
npm test
```

[CI](.github/workflows/check.yml) runs these checks and exercises the compiled CLI. To gate a contract PR, build the CLI and invoke it with the base and proposed spec files and your saved fixtures. The report goes to the job log and the exit code controls the result.

The [AI-assisted development case study](AI-DEVELOPMENT.md) records the delegated task, design choices, and verification evidence.
