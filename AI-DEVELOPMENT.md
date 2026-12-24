# How this project was developed with AI

## Task brief

The user defined a deterministic CLI and delegated implementation to an AI coding agent. The key task was to distinguish a request broken by a proposed contract from a request that was already invalid or could not be evaluated. The brief specified exact-route precedence, independent route matching under both contracts, JSON body presence rules, coverage warnings, and exit-code precedence.

## Design choices

The implementation agent considered ranking all matching route patterns by the number or position of literal segments. It chose exact paths first and ambiguity errors for overlapping templates. A route such as `/books/me` can match both `/books/{id}` and `/{entity}/me`. A ranking rule would choose a contract even though the fixture leaves the intended route unclear.

The agent also considered using a schema diff to classify regressions. It instead validates every request under both contracts. The fixture that narrows the shipping enum while retaining a valid `standard` request verifies why the distinction matters. Schema comparison drives coverage warnings.

## Verification

The implementation agent wrote the black-box acceptance cases before writing the CLI. They invoke the compiled executable with temporary specs and fixtures. Named cases cover exact-route precedence regardless of key order, ambiguity with both templates shown, omitted versus supplied JSON, and a combined regression and evaluation failure that exits `2`.

Run `npm test` to reproduce the acceptance output. The demo also exercises YAML specs and the change from an exit-`1` run to an exit-`0` run after updating the affected fixtures.

## Independent review

A fresh reviewer found that `paths: null` was treated as an empty paths map, which incorrectly reported valid operations as removed. The fix distinguishes an omitted paths member from a supplied invalid value. The regression test now expects exit `2` and an invalid paths diagnostic.

The reviewer also found that the checker stopped at an unsupported schema before checking a known body requirement. The regression test now verifies that an omitted required body fails and an omitted optional body passes even when the schema for a supplied value would be unsupported.
