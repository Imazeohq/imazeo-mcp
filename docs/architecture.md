# Architecture and API contract

The executable starts the official MCP TypeScript SDK's stdio server. Its factory accepts both 2025-era MCP initialization and 2026-07-28 discovery. Tool inputs use explicit JSON schemas and a matching runtime validator. Results provide structured content and a text representation for clients that display text only. Tools cover project workflows and retrieve permission-checked data on demand.

An adapter around the official `@imazeo/sdk` resolves the current project through `GET /v1/api-key/context`. The adapter pins the production origin, rejects redirects, bounds response reads, honors cancellation and captures request IDs, operation IDs and rate limit advice. Each MCP call can make a project-context request if the project ID has yet to be resolved, followed by the requested API action. A failed resolution can be attempted again on the next user call.

## Document processing

The document, quote, operation lookup and artifact adapters use the same project scope and bounded transport as SDK requests. The server constructs endpoint paths from validated tool choices. It sends files and private PDF fields in multipart bodies, and HTML, CSS and website input in JSON. Generated Office PDFs separate source query settings from a multipart `pdf` layout field. Every upload contains one file part per source. Image watermarks use a separate `image` part.

The server reads named PDF passwords at startup from `IMAZEO_PDF_PASSWORD_<NAME>` variables. Each call resolves its own `passwordRef` before reading files. The server sends only the selected password in the API body. Tool discovery exposes the naming rule without listing configured names. Missing named secrets never select the default.

The output layer decodes previews, parts, thumbnails and extracted images into files. It assigns sequence numbers to parts and embedded images, preserving their source pages separately. Input and output paths are never selected by response data. Metadata and form inspection return structured content to the client. See [document workflows](documents.md).

## Conversion and processing contract

MCP submits conversions through `POST /v1/projects/{projectId}/conversions/{engine}`, where the engine is `docx`, `xlsx`, `pptx` or `website`. It lists recent jobs with `GET /v1/projects/{projectId}/conversions` and uses caller-directed status checks. Feature availability depends on project entitlements. See the [conversion guide](https://imazeo.com/docs/conversions/) for the API workflow.

Processing uses an expiring credit quote, an explicit confirmation field and a user-retained UUID v4 idempotency key. The Imazeo API enforces quote ownership, expiry, pricing, request matching and plan admission. The server performs single attempts. Unknown or locally failed outcomes include recovery information with sanitized errors. When durable processing is disabled, use project usage to investigate uncertain outcomes before authorizing another attempt. Conversion jobs use their documented lookup route.

Local file access is opt-in and independent for reads and writes. Reads are confined to regular unlinked files below a configured root, with a combined byte limit. Each output is staged in its destination directory and linked into place exclusively, so a concurrent call cannot overwrite an existing file. Multi-page output returns any files already published if a later write fails. Use account-controlled directories to protect the local filesystem from concurrent changes by untrusted processes.

Account usage is available through the customer portal. MCP tools offer per-operation credit quotes, output counts, conversion and dynamic QR capabilities, and aggregate analytics. See [Security](../SECURITY.md) for the data transfer and credential boundaries.

## Project media and analytics

Use `imazeo_project_capabilities` with `detail: "outputs"` and `scope: "generated"` to count generated outputs. Use `imazeo_list_transformations` and `imazeo_list_artifacts` for paginated inventories. `imazeo_get_media` reads one record by `source` (`original`, `transform`, or `artifact`) and `id`. `imazeo_delete_media` requires confirmation for the selected record. Use `imazeo_save_artifact` to retain a preview and optionally its generation settings. Artifact responses omit saved request snapshots.

Use `imazeo_get_dynamic_qr_analytics` for aggregate scan information. `imazeo_export_dynamic_qr_analytics` requires confirmation and saves detailed scan records as a new CSV in the configured output directory. The MCP response contains file metadata.

## Dynamic QR appearance

An appearance update with omitted `qrOptions.content` reads `GET /v1/projects/{projectId}/dynamic-codes/{id}` and sends that link's `redirectUrl` in the PATCH body. Both requests use the configured project key and share the MCP call deadline. The caller's expected revision and idempotency key are forwarded as supplied. The API validates the managed URL and decides revision conflicts and idempotent replays.
