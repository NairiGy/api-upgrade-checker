# MVP specification

## Product

The command compares a current and proposed OpenAPI 3.1 document against a directory of saved JSON request fixtures. Its scope is the behavior of the supported request contract for those examples. The report exposes changed operations without matching fixtures.

The static browser demo runs the same checker on a documented GitHub Dependabot API change and the bundled Orders examples. It opens the GitHub case with a synthetic request that uses a string repository ID. Reviewers can switch cases or scenarios, edit the selected fixture's JSON body, and recheck or reset that fixture. Valid JSON edits update the report using the shared checker. Invalid JSON displays an error while the prior report stays visible. Drafts and applied edits are scoped to their case, scenario, and fixture and stay in the browser.

```mermaid
flowchart TD
    SPECS["Current + proposed OpenAPI specs"] --> LOAD["Load specs and resolve local references"]
    LOAD --> VALIDATORS["Compile and reuse Ajv validators"]
    FIX["Saved request fixtures"] --> OLD["Match and validate under current contract"]
    FIX --> NEW["Match and validate under proposed contract"]
    VALIDATORS --> OLD
    VALIDATORS --> NEW
    OLD --> CMP["Classify each fixture"]
    NEW --> CMP
    OLD --> COVERAGE["Find changed operations without fixtures"]
    NEW --> COVERAGE
    LOAD --> COVERAGE
    CMP --> REPORT["Impact report and CI exit code"]
    COVERAGE --> REPORT
```

## Inputs and matching

- Specs can be YAML or JSON. The checker supports local JSON Pointer references to schemas and request body definitions. The schema subset covers boolean schemas, `type`, `required`, `properties`, `enum`, `const`, `items`, `additionalProperties`, `anyOf`, and `pattern`. Reference cycles, validation siblings on schema references, custom dialects, and unsupported schema keywords produce diagnostics when they prevent evaluation.
- Require OpenAPI root metadata and at least one of `paths`, `components`, or `webhooks`. Each supplied section must be an object. An explicit empty paths map or a valid spec with only components or webhooks can represent a contract with no client paths. [OpenAPI 3.1.1 root definition](https://spec.openapis.org/oas/v3.1.1.html#openapi-object)
- Saved requests are `.json` files directly inside the fixture directory. Each defines `method`, a concrete `path`, and optionally `body`. Paths and methods identify operations. Validation covers the `application/json` body. Paths are matched as written, with whole-segment templates such as `/orders/{id}`.
- Each spec is matched independently. An exact route beats every template. If exact matching fails and several templates match, report ambiguity. Resolve the HTTP method after choosing a route. A missing operation fails that contract.
- Body presence is determined by the `body` key. An absent required body fails. An absent optional body passes. Supplied values, including `{}` and `null`, are validated as JSON. A supplied body with no declared request body fails under the checker's strict policy.

## Report and exit codes

| Current                         | Proposed | Result            |
| ------------------------------- | -------- | ----------------- |
| Pass                            | Pass     | Still valid       |
| Pass                            | Fail     | Broken by upgrade |
| Fail                            | Pass     | Newly supported   |
| Fail                            | Fail     | Already invalid   |
| Either side cannot be evaluated |          | Check incomplete  |

Compare changes by method and path template, including added and removed operations, body requiredness, and the normalized JSON schema. Canonicalization removes annotations only in schema positions and preserves literal JSON keys. A property named `description` is part of the schema. Object key order and annotation-only edits preserve the signature. For unsupported body contracts with no applicable fixtures, report that coverage could not be assessed.

Exit `2` for an incomplete run, otherwise `1` for any new failure, otherwise `0`. Show completed findings alongside fixture-level errors. A coverage warning alone exits `0`.

## Acceptance and delivery

The acceptance suite runs the compiled CLI and covers the four result buckets, exact-route precedence, ambiguous routes, removed operations, missing and supplied bodies, documentation-only edits, referenced payload fields, enum narrowing with passing fixtures, uncovered operations, and mixed regression/incomplete exit precedence.

The first week covers acceptance fixtures, implementation, demo contracts, and CI. A second week can add another real example and report polish. Use a scoped branch and focused commits, strict TypeScript, ESLint, Prettier, a checked-in lockfile, and CI. A change is ready when its acceptance behavior passes through the compiled CLI and its user-facing contract is documented.
