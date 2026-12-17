# Releasing Imazeo Media

Release from `Imazeohq/imazeo-mcp` with the npm package `@imazeo/mcp`, the JSR package `@imazeo/mcp-server` and the MCP Registry name `com.imazeo/media`. Release steps require maintainer authorization.

## Release a new version

Merge the changes into `main` after configuring trusted publishing. Put
completed changes under `## Unreleased` so the release workflow can record
them under the new version.

1. Open **Actions → Create MCP release → Run workflow** and select `main`.
2. Choose `patch` for a fix, `minor` for a compatible feature, or `major` for a breaking release. Leave the confirmation checkbox clear to see the exact next tag in the run summary.
3. Run the workflow again with the same choice and check confirmation to release. GitHub checks the chosen version against npm and existing Git tags, then tests and pushes the release commit and its annotated tag together. Resolve an unpublished current tag before starting a new release.

GitHub dispatches **Release MCP package** on the new tag. With
`MCP_RELEASE_DISPATCH_TOKEN` configured, the same run publishes to npm and
JSR through OIDC. After npm succeeds, the workflow creates a GitHub Release
with the checked tarball and `server.json`. The workflow uses
`GITHUB_TOKEN` to push `main` and the tag, so GitHub rules for those refs
must permit the release write.

With no dispatch token set, the workflow publishes to npm. For JSR, start a
fresh **Release MCP package** run from GitHub using a scope member account.
Select the release tag and the `jsr` registry, then enable publication.

To open the workflow in your browser from a terminal, sign in to the GitHub CLI and run the following from this repository.

```sh
npm run release
```

## Set up JSR trusted publishing

Link `Imazeohq/imazeo-mcp` to the package and keep the scope's membership
check enabled. [JSR package settings](https://jsr.io/@imazeo/mcp-server/settings)

To publish to both registries from **Create MCP release**, create a
fine-grained GitHub token using a GitHub account that belongs to the JSR
`@imazeo` scope. Select only `Imazeohq/imazeo-mcp` and grant the repository
permission **Actions → Read and write**. Save the token as the
`MCP_RELEASE_DISPATCH_TOKEN` Actions repository secret. The token starts the
tagged workflow under that member's identity. The publishing jobs use
short-lived OIDC credentials. [GitHub workflow dispatch permissions](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event)

## Publish to npm

### Configure npm trusted publishing

Configure the `npm` GitHub environment with deployment rules allowing release tags. GitHub publishes automatically unless the environment has a reviewer or other approval gate. When the next version is ready, add the following trusted publisher in `@imazeo/mcp` package settings on npmjs.com. Complete its first successful publish within two days of creating the connection. [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/)

| npm setting | Value |
| --- | --- |
| Provider | GitHub Actions |
| Organization or user | `Imazeohq` |
| Repository | `imazeo-mcp` |
| Workflow filename | `publish.yml` |
| Environment | `npm` |
| Allowed action | Enable direct `npm publish` |

If publication still returns `E404` once the package is public, verify the exact spelling of these settings, the direct publish permission, and whether the trusted publisher configuration has expired.

### Retry an existing tag

Use **Re-run failed jobs** after fixing a transient failure. For JSR
`actorNotScopeMember`, start a new workflow run as a scope member. GitHub
retries keep the original triggering account. Select `npm`, `jsr` or `both`
when dispatching an existing tag manually. [JSR scope membership](https://jsr.io/docs/scopes#github-actions-publishing-security) ·
[GitHub rerun behavior](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs)

```sh
gh workflow run publish.yml --repo Imazeohq/imazeo-mcp --ref vX.Y.Z -f publish=true -f registry=jsr
```

Verify the published version and `mcpName` before submitting the registry listing.

```sh
npm view @imazeo/mcp@X.Y.Z version mcpName repository.url
```

Use the version you published in this command.

## Publish to the MCP Registry

Publish the matching npm version first. Use `server.json` from the same GitHub Release or workflow artifact. The Registry checks the versioned npm manifest's `mcpName` against the server name in `server.json`. The artifact's manifest passes `npm run check:registry` during preparation.

Authenticate with domain verification for `imazeo.com`. With DNS verification configured, run the following from the extracted artifact directory. The key file holds the hex signing key and belongs outside the checkout. The Registry also supports HTTP verification for this namespace. [MCP Registry authentication](https://github.com/modelcontextprotocol/registry/blob/main/docs/modelcontextprotocol-io/authentication.mdx) [Publisher commands](https://github.com/modelcontextprotocol/registry/blob/main/docs/reference/cli/commands.md)

```sh
mcp-publisher login dns --domain=imazeo.com --private-key-file=/secure/path/to/key.hex
mcp-publisher publish server.json
```

Verify that the listing shows `com.imazeo/media`, the released version, and the `@imazeo/mcp` stdio package.

## Submit to other registries

Registries that import the official MCP Registry can discover the listing after it is published. For direct submissions, reuse the artifact's `server.json` wherever the registry accepts the standard manifest. If it accepts individual fields, use `com.imazeo/media`, the public repository URL, and the same versioned launch command, such as `npx --yes @imazeo/mcp@1.0.0`. Declare `IMAZEO_API_KEY` as a required secret and the two local directory settings as optional. Choose the local `stdio` listing type where available. Follow each registry's account verification and submission process. [MCP Registry aggregators](https://github.com/modelcontextprotocol/registry/blob/main/docs/modelcontextprotocol-io/registry-aggregators.mdx)

If a correction is needed after publication, prepare a new version and repeat the checks. Coordinate any npm deprecation or Registry withdrawal with maintainers before changing a published listing.
