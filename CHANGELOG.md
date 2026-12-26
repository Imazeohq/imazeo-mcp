# Changelog

## Unreleased

- Updated `@imazeo/sdk` from 1.1.1 to 1.2.1. Document processing, conversions, artifact uploads, project summaries, credit quotes and operation lookups now use native SDK methods.
- Added render selection `all`, conditional transformation downloads and scan feedback for designed QR codes and barcodes.
- Checked the SDK against the reviewed project API contract and added hosted MCP setup alongside local stdio instructions.

## 1.1.0

- Allowed dynamic QR appearance updates without a caller-supplied payload. The server resolves the managed redirect URL and accepts QR design options.
- Submitted DOCX jobs through the project API's DOCX conversion endpoint.
- Added output scope filters, media inventory and deletion tools, and Dynamic QR CSV export.

## 1.0.2

- Added a guided GitHub release workflow for the npm package and MCP Registry metadata.

## 1.0.1

- Added an interactive command for starting a release.

## 1.0.0

- Introduced the Imazeo Media MCP server for local stdio clients.
- Added project credit quotes, image and PDF processing, QR and barcode generation, conversion jobs, dynamic QR management and project outputs.
- Added opt-in local file access, no-overwrite downloads and retained operation recovery.
