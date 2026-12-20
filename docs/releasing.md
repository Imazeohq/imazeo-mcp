# Releasing Imazeo Media

Release from `Imazeohq/imazeo-mcp` with the npm package `@imazeo/mcp`, the JSR package `@imazeo/mcp-server` and the MCP Registry name `com.imazeo/media`. Release steps require maintainer authorization.

## Release a new version

Merge reviewed changes into `main`. Put completed changes under `## Unreleased` in the changelog. Choose **one** of the following paths per version. Use a GitHub account that can push releases and belongs to the JSR `@imazeo` scope.

### From a local checkout

Start on clean `main` synchronized with `origin/main`. In PowerShell, run

```powershell
$env:RELEASE_MODE = "true"
npm run release
```

Choose `patch`, `minor` or `major`. Review the proposed tag and type it exactly to confirm. The command checks npm and Git history, updates the versioned files, runs the project checks, commits and pushes the commit and annotated tag together. A failed check leaves local changes for inspection. If a push fails, inspect the local release commit and tag before retrying.

Your tag push starts [Release MCP package](https://github.com/Imazeohq/imazeo-mcp/actions/workflows/publish.yml). Its npm and JSR jobs publish the same release through GitHub Actions. Local publication credentials are unnecessary.

### From GitHub Actions

1. Open [Create MCP release](https://github.com/Imazeohq/imazeo-mcp/actions/workflows/release.yml) and select `main`.
2. Select the version increase. Leave confirmation clear for a preview.
3. Confirm a new run with the same choice. The workflow tests and pushes the release commit and tag together. It calls the publishing workflow as the initiating maintainer for JSR and starts a separate npm run on the tag. Check both results.

GitHub rules must allow the release workflow to write `main` and the release tag. The npm job runs under the tag's `npm` environment. Once npm succeeds, GitHub creates or completes the release with the checked tarball and `server.json`.

## Retry an existing release

Use [Release MCP package](https://github.com/Imazeohq/imazeo-mcp/actions/workflows/publish.yml) for an existing version. Keep **Use workflow from** on `main` to use the current workflow, then supply the existing tag in **Existing release tag**. Choose `jsr` to publish only to JSR, `npm` for npm and the GitHub Release, or `both` for both registries. Enable **Publish** and run. With publication unchecked, the workflow validates the release without publishing.

For example, to retry JSR for `v1.2.0` using the GitHub CLI, run

```sh
gh workflow run publish.yml --repo Imazeohq/imazeo-mcp --ref main -f tag=v1.2.0 -f publish=true -f registry=jsr
```

The workflow verifies the tag against the package version and main history, then checks out the exact release commit. It skips an existing JSR version. For `actorNotScopeMember`, start a fresh run as a scope member. [GitHub reruns retain the original actor](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs).

## Set up JSR trusted publishing

Link [@imazeo/mcp-server](https://jsr.io/@imazeo/mcp-server) to `Imazeohq/imazeo-mcp` and keep [scope membership checks](https://jsr.io/docs/scopes#github-actions-publishing-security) enabled. [JSR authenticates the GitHub Actions run through OIDC](https://jsr.io/docs/publishing-packages#publishing-from-github-actions). No personal dispatch token is required.

## Publish to npm

### Configure npm trusted publishing

Configure the `npm` GitHub environment with deployment rules allowing release tags. GitHub publishes automatically unless the environment has a reviewer or other approval gate. When the next version is ready, add the following trusted publisher in `@imazeo/mcp` package settings on npmjs.com. [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/)

| npm setting | Value |
| --- | --- |
| Provider | GitHub Actions |
| Organization or user | `Imazeohq` |
| Repository | `imazeo-mcp` |
| Workflow filename | `publish.yml` |
| Environment | `npm` |
| Allowed action | Enable direct `npm publish` |

If publication still returns `E404` once the package is public, verify the exact spelling of these settings, the direct publish permission, and whether the trusted publisher configuration has expired.

### Verify the npm package

Verify the published version and `mcpName` before submitting the registry listing.

```sh
version=$(node -p "require('./package.json').version")
npm view "@imazeo/mcp@$version" version mcpName repository.url
```

Run both commands from a checkout of the exact release tag.

## Publish to the MCP Registry

Publish the matching npm version first. Use `server.json` from the same GitHub Release or workflow artifact. The Registry checks the versioned npm manifest's `mcpName` against the server name in `server.json`. The artifact's manifest passes `npm run check:registry` during preparation.

Authenticate with domain verification for `imazeo.com`. With DNS verification configured, run the following from the extracted artifact directory. Set `MCP_DNS_KEY_FILE` to the path to your hex signing key outside the checkout. The Registry also supports HTTP verification for this namespace. [MCP Registry authentication](https://github.com/modelcontextprotocol/registry/blob/main/docs/modelcontextprotocol-io/authentication.mdx) [Publisher commands](https://github.com/modelcontextprotocol/registry/blob/main/docs/reference/cli/commands.md)

```sh
mcp-publisher login dns --domain=imazeo.com --private-key-file="$MCP_DNS_KEY_FILE"
mcp-publisher publish server.json
```

Verify that the listing shows `com.imazeo/media`, the released version, and the `@imazeo/mcp` stdio package.

## Submit to other registries

Registries that import the official MCP Registry can discover the listing after it is published. For direct submissions, reuse the artifact's `server.json` wherever the registry accepts the standard manifest. If it accepts individual fields, use `com.imazeo/media`, the public repository URL, and the versioned launch command from the matching release README. Declare `IMAZEO_API_KEY` as a required secret, `IMAZEO_PDF_PASSWORD` as the optional default PDF secret and both local directory settings as optional. Users configure [named PDF secrets](clients.md#example-with-two-pdf-passwords) privately in their client. Keep user-defined names out of the registry manifest. Choose the local `stdio` listing type where available. Follow each registry's account verification and submission process. [MCP Registry aggregators](https://github.com/modelcontextprotocol/registry/blob/main/docs/modelcontextprotocol-io/registry-aggregators.mdx)

If a correction is needed after publication, prepare a new version and repeat the checks. Coordinate any npm deprecation or Registry withdrawal with maintainers before changing a published listing.
