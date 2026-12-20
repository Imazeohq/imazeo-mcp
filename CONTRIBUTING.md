# Contributing

Use a supported Node.js release and run the following from the project directory.

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run check:package
npm run check:registry
```

The final check downloads the published MCP Registry schema. The other checks run without production Imazeo credentials. Use mock API responses based on the reviewed backend contract. Keep fixtures synthetic and include coverage for contract changes, data disclosure, idempotency and local file handling as applicable.

## Review API changes

Compare the tools with the backend controllers and full OpenAPI export. Run `npm run check:contract -- "$CONTRACT_FILE"` with the path to that export. Add `--write` to refresh the project-key fixture after reviewing changes. Keep the full export outside this repository. The test suite runs against `test/contract.json` offline and checks method, route, field placement, required headers and tool coverage.

Keep the public tool surface aligned with the reviewed API contract. Describe each tool's data, credits and state effects in its description and annotations. Use the official Imazeo TypeScript SDK where it matches that contract. Route other calls through the bounded transport in `src/api.ts`. When changing the package version or tool behavior, update the release metadata and affected guides. See [releasing](docs/releasing.md) for the publishing procedure.
