# GitHub Dependabot API case

GitHub's REST API version 2026-03-10 requires integer repository IDs when updating a Dependabot organization secret. Version 2022-11-28 accepted strings or integers for the same property. See [the documented breaking change](https://docs.github.com/en/rest/about-the-rest-api/breaking-changes#version-2026-03-10).

The two OpenAPI excerpts retain the original PUT path and its exact request body. They omit unrelated operations and response definitions. Both are pinned to commit 969698b2f8d0d511d3ed208a3868d0772d4f5df6 of GitHub's REST API description repository.

- [2022-11-28 upstream OpenAPI document](https://github.com/github/rest-api-description/blob/969698b2f8d0d511d3ed208a3868d0772d4f5df6/descriptions-next/api.github.com/api.github.com.2022-11-28.json)
- [2026-03-10 upstream OpenAPI document](https://github.com/github/rest-api-description/blob/969698b2f8d0d511d3ed208a3868d0772d4f5df6/descriptions-next/api.github.com/api.github.com.2026-03-10.json)
- [Original upstream license](LICENSE)

The requests are synthetic. Verification compares them against the vendored contracts offline and makes no live GitHub API calls.

After `npm run build`, run this command from the project root:

```sh
node dist/cli.js --current examples/github-dependabot/2022-11-28.json --proposed examples/github-dependabot/2026-03-10.json --fixtures examples/github-dependabot/before
```

The string ID passes the old contract and fails the new one. Use the `after` fixture directory to verify both contracts accept the repaired integer ID.
