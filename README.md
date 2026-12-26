# Imazeo Media MCP Server

[![npm version](https://img.shields.io/npm/v/@imazeo/mcp)](https://www.npmjs.com/package/@imazeo/mcp)
[![JSR version](https://img.shields.io/jsr/v/@imazeo/mcp-server)](https://jsr.io/@imazeo/mcp-server)
[![CI](https://github.com/Imazeohq/imazeo-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/Imazeohq/imazeo-mcp/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/npm/l/@imazeo/mcp)](LICENSE)

Connect an MCP client to your Imazeo project to process images and PDFs, render Office files and websites, generate QR codes and barcodes, manage dynamic links and save private outputs. Both connection options use a [project API key](https://imazeo.com/docs/authentication/) and share your project's credits, plan limits and storage quota.

[MCP documentation](https://imazeo.com/docs/mcp/) · [Client setup](docs/clients.md) · [Document workflows](docs/documents.md) · [API documentation](https://imazeo.com/docs/)

## Choose a connection

| | [Hosted MCP](https://mcp.imazeo.com/) | [Local npm package](#run-locally) |
| --- | --- | --- |
| Transport | Streamable HTTP at `https://mcp.imazeo.com/mcp` | stdio over a local Node.js process |
| Authentication | Secret `X-API-Key` request header | Private `IMAZEO_API_KEY` environment variable |
| Files | Inline base64 or supported URLs and project IDs | Dedicated local directories, supported URLs and project IDs |
| Tools | 39 tools, no PDF passwords | 40 tools including `imazeo_secure_pdf` |

For hosted access, follow the [Codex, Claude Code or VS Code setup](docs/clients.md#hosted-streamable-http). No npm installation is needed. Keep the key out of URLs and prompts. The hosted server accepts at most 4 MiB of request JSON including base64. Check its advertised input schemas before sending files.

This repository provides the MIT-licensed stdio server. The local process sends approved work to the Imazeo API. Choose it for password-protected workflows or to keep binary results out of the conversation. The tool examples below use local filenames.

## Run locally

Use Node.js 22.19 or later in the 22.x line, 24.x, or 26.x and an MCP client that can launch a local stdio server. Create an Imazeo project and issue a [project API key](https://imazeo.com/docs/authentication/). Configure the client to launch the published package with the following command.

~~~sh
npx --yes @imazeo/mcp@1.2.1
~~~

Set the command to `npx` and give it `--yes` and the versioned package specifier as separate arguments. The client starts the server and uses its standard input and output for MCP messages.

To build from source, clone the repository. To reproduce the npm release, check
out the matching Git tag (prefixed with `v`) before installing dependencies.

~~~sh
git clone https://github.com/Imazeohq/imazeo-mcp.git
cd imazeo-mcp
npm ci
npm run build
~~~

Configure the client to run `node` with the absolute path to `dist/cli.js` as its only argument.

| Environment variable | Purpose |
| --- | --- |
| `IMAZEO_API_KEY` | Required project API key. Configure as a secret in the client. |
| `IMAZEO_INPUT_DIR` | Optional absolute path to an existing directory. Enables local uploads. |
| `IMAZEO_PDF_PASSWORD` | Optional default for requests that need a PDF password. |
| `IMAZEO_PDF_PASSWORD_<NAME>` | Optional named secret. For example, `passwordRef: "INCOMING"` selects `IMAZEO_PDF_PASSWORD_INCOMING`. [PDF password examples](docs/documents.md#passwords-and-retention) |
| `IMAZEO_OUTPUT_DIR` | Optional absolute path to an existing writable directory on a filesystem that supports hard links. Enables local downloads. |

See [client configuration](docs/clients.md) for Cursor, Claude Desktop, Claude Code and VS Code. After starting the server, call `imazeo_project_capabilities` with `{}` to get the project ID without using processing credits. This connection check works without an input or output directory.

## Tools

This reference describes the source in this checkout. For an installed package, use the matching release tag and the tools advertised by your client.

All names below have the `imazeo_` prefix in MCP. The 40 tools group 76 project-key API operations, including all 36 credit quote kinds. Account administration, key management and customer billing require separate credentials and stay outside the tool catalog.

| Workflow | Tools |
| --- | --- |
| Project and credits | project_capabilities, quote_credits, get_operation, get_operation_result |
| Images | upload_image, list_originals, transform_image, list_transformations |
| PDF inspection and page selection | inspect_pdf, read_pdf_source, render_pdf, merge_pdfs, extract_pdf_pages, organize_pdf, split_pdf |
| PDF editing and extraction | edit_pdf, process_pdf, secure_pdf, extract_pdf_content |
| PDF creation and HTML rendering | create_pdf, capture_html |
| Static codes | generate_qr, generate_barcode |
| Office and website rendering | submit_conversion, list_conversions, get_conversion, cancel_conversion, save_conversion |
| Private outputs | list_outputs, download_output, save_artifact, list_artifacts, get_media, delete_media |
| Dynamic QR | list_dynamic_qr, get_dynamic_qr, create_dynamic_qr, update_dynamic_qr, get_dynamic_qr_analytics, export_dynamic_qr_analytics |

### Start with a document

Ask your client to **quote a PDF of the Imazeo homepage and wait for approval**. The client can request `{"kind":"pdf.website-to-pdf","units":1}` from `imazeo_quote_credits`. After approval, use `imazeo_create_pdf` with `{"type":"website","url":"https://imazeo.com/"}` as `source`, `homepage.pdf` as `output` and `{"preview":true}` as `layout`. Supply the quote ID, a fresh idempotency key and confirmation. Review the PDF and any returned PNG preview.

The [document guide](docs/documents.md) maps quote kinds to tools and walks through HTML printing, worksheet selection, page organization, redaction and password handling.

### Generate a QR code

1. Call `imazeo_quote_credits` with `{"kind":"code.qr","units":1}`.
2. Review the credit amount and confirm with the user before the quote expires.
3. Call `imazeo_generate_qr` with the returned `quote.id` as `quoteId`, a newly generated UUID v4 as `idempotencyKey`, and `confirm: true`. Use `{"content":"https://imazeo.com/","format":"png"}` as `options` and `menu.png` as `output`.
4. Open `menu.png` from the configured output directory. The tool returns file metadata and an operation ID when the API provides one.

### Update saved dynamic QR appearance

1. Call `imazeo_get_dynamic_qr` with the link ID. Record `code.revision` and `code.redirectUrl` from the result.
2. After approval, call `imazeo_update_dynamic_qr` with the same `id`, that revision as `expectedRevision`, a new UUID v4 `idempotencyKey`, and `confirm: true`. Include the appearance settings in `qrOptions`, such as `format: "svg"`, `size: 512`, and `foreground: "#000000"`. The server uses the managed redirect URL when `content` is omitted.

The update replaces the saved appearance options. Include any settings you want to keep.

### Render a DOCX page

1. Put `report.docx` in the configured input directory. Call `imazeo_project_capabilities` with `{"detail":"conversions"}` to check that DOCX is enabled for the project.
2. Request a one-unit `docx.render` quote and confirm its cost and file upload.
3. Call `imazeo_submit_conversion` with `{"engine":"docx","input":"report.docx","options":{"page":1,"format":"png"}}` as `source`. Supply the reviewed quote ID, a new UUID v4 idempotency key and `confirm: true`.
4. Call `imazeo_get_conversion` with a `lookup` object containing `by: "id"` and the returned `job.id` as `id`. When the status is completed, pass the ID to `imazeo_download_output` with source `conversion` and a new filename such as `report.png`. Set `IMAZEO_OUTPUT_DIR` for the download. To retain the result in project storage, confirm and call `imazeo_save_conversion`.

### Processing and recovery

Get a quote for each processing request. Use one unit for each processing request except PDF rendering. For PDF rendering, quote the number of pages you select, up to 10. The default is page 1. For a public image URL, set `remote: true` when quoting `image.transform` or `image.to-pdf`. Output files for multi-page PDF rendering receive a `-pN` suffix with the original page number.

Keep the idempotency key with the exact request. A network error or MCP cancellation can leave a remote request running. Use `imazeo_get_operation` or `imazeo_get_conversion` with the original key to recover status and retrieve available results. If a quote reports `replayEnabled: false`, synchronous processing may have no durable record. Check project usage before authorizing another attempt. Conversion jobs have their own lookup and cancellation endpoints. A cancellation request can race with completion, so check the returned job.

### Checking results

- For PDF renders, [choose pages or render from the beginning](docs/documents.md#render-pdf-pages). Extraction always requires specific pages or a range.
- When Imazeo reports an exact QR or barcode scan, inspect `scan.warnings`. A `dense` code has small modules, `logo` indicates an embedded logo and `stress-failed` means the additional scan test failed. Test the code at its intended print size.
- To refresh a retained transformation, call `imazeo_download_output` with `source: "transform"`, the same ID, a new output filename and the previous `etag` as `ifNoneMatch`. Preserve the quotes within the tag. If the bytes are unchanged, the tool returns `notModified: true` and an empty `files` list.

### Files and privacy

Choose directories you control. Provide relative input paths with forward slashes and a single new filename for each output. The server rejects traversal, links and existing output paths. Upload requests send the file's basename, media type, bytes and operation inputs. Tool results return media metadata and local filenames. Uploads, source URLs, dynamic QR destinations and code payloads are sent to Imazeo for the requested action. See [Security](SECURITY.md) for the trust boundary.

## Limits and troubleshooting

- Project capabilities and the active plan control what you can use. Check current credits and account usage in the [customer portal](https://app.imazeo.com/).
- Use one project key per server process. For local file access, grant only the directories you need. PDF metadata and form inspection can return document text to the client.
- The local upload limit is 32 MiB per call. Responses from Imazeo are capped at 64 MiB. The server allows two calls in flight and applies a two-minute call deadline. The API or your MCP client can impose lower limits.
- For authentication failures, check the project key and restart the client after updating its configuration. For a 429 response, wait according to the retry guidance. For a conflict, review the quote expiry, request key, job state or revision before retrying.
- If a local write fails after processing, check `operationId` and `remoteAccepted` in the error. Recover retained output with a fresh filename when available. For multi-page results, the error can include files already written.
- Use the client's MCP logs for startup diagnostics. The server emits protocol messages on stdout and diagnostics on stderr.

[Architecture and API contract](https://github.com/Imazeohq/imazeo-mcp/blob/main/docs/architecture.md) · [Contributing](https://github.com/Imazeohq/imazeo-mcp/blob/main/CONTRIBUTING.md)
