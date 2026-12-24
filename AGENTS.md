# AGENTS.md

## Project and checks

- Read [SPEC.md](SPEC.md) for the CLI contract, supported OpenAPI subset, and acceptance cases. [README.md](README.md) has the setup and demo. [AI-DEVELOPMENT.md](AI-DEVELOPMENT.md) records the first AI-assisted case study.
- Use the Node version in `.node-version` and install with `npm ci`. Before handoff, run `npm run format:check`, `npm run lint`, `npm run typecheck`, and `npm test`. The last command builds and tests the compiled CLI.
- For behavior changes, write or update a focused acceptance fixture first and verify the result through the compiled CLI. Preserve the supported input and exit-code contract unless the change explicitly updates it.
- Keep commits focused and run the same checks as CI. Update the spec or demo when user-visible behavior changes.

## AI-assisted work

- Delegate substantial implementation to a separate implementation agent when available. Give it a scoped task brief with the spec, relevant files, constraints, and acceptance cases. Handle routine documentation and configuration edits directly unless the user requests delegation.
- For changes to route matching, validation, regression classification, CLI exit behavior, or similarly risky code, ask a fresh independent reviewer agent to challenge the diff against the spec and tests when available. Ask for concrete counterexamples, reproduce findings before acting on them, and report what changed.
- Keep the evidence reproducible. Identify which checks actually ran and report any verification or review limitations. Record a meaningful design decision or review finding and the evidence behind it when documenting AI-assisted work.
