# Documents and HTML

Use the tool list returned by your running server to check available operations. [Configure a client](clients.md) and call `imazeo_project_capabilities` with `{}` to check the project. Set `IMAZEO_OUTPUT_DIR` for generated files and `IMAZEO_INPUT_DIR` for uploads. Both directories must already exist.

## Choose a workflow

| Goal | MCP tool | Quote kind |
| --- | --- | --- |
| Read metadata, form fields or page previews | `imazeo_read_pdf_source` | No quote. Confirm the upload. |
| Get page count and dimensions | `imazeo_inspect_pdf` | `pdf.info` |
| Render selected pages to images | `imazeo_render_pdf` | `pdf.render` |
| Merge PDFs or extract pages | `imazeo_merge_pdfs`, `imazeo_extract_pdf_pages` | `pdf.merge`, `pdf.extract` |
| Reorder and rotate pages | `imazeo_organize_pdf` | `pdf.organize` |
| Split by page or range | `imazeo_split_pdf` | `pdf.split` |
| Extract text or embedded images | `imazeo_extract_pdf_content` | `pdf.text`, `pdf.images` |
| Compress, flatten, repair, recognize text or convert to PDF/A | `imazeo_process_pdf` | `pdf.compress`, `pdf.flatten`, `pdf.repair`, `pdf.ocr`, `pdf.pdfa` |
| Edit fields, metadata or page layout | `imazeo_edit_pdf` | `pdf.form-fields`, `pdf.metadata`, `pdf.crop`, `pdf.resize` |
| Add numbers or watermarks, or redact content | `imazeo_edit_pdf` | `pdf.page-numbers`, `pdf.watermark`, `pdf.redact` |
| Set or remove an opening password | `imazeo_secure_pdf` | `pdf.protect`, `pdf.unlock` |
| Convert an original image or public image URL | `imazeo_create_pdf` | `image.to-pdf` |
| Create a PDF from a DOCX page, worksheet or slide | `imazeo_create_pdf` | `docx.to-pdf`, `xlsx.to-pdf`, `pptx.to-pdf` |
| Print HTML or a website to PDF | `imazeo_create_pdf` | `pdf.html-to-pdf`, `pdf.website-to-pdf` |
| Render HTML to an image | `imazeo_capture_html` | `html.capture` |
| Render an Office document or website to an image | `imazeo_submit_conversion` | `docx.render`, `xlsx.render`, `pptx.render`, `website.capture` |

Request a quote from `imazeo_quote_credits` for one unit. For `pdf.render` use the number of pages selected, up to ten. For an image URL set `remote` to `true` on the `image.to-pdf` quote. Review the charge and data transfer with the user. For each approved processing request, pass the returned `quote.id` as `quoteId`, a new UUID v4 as `idempotencyKey` and `confirm: true`. Keep the key for recovery.

## Render PDF pages

The local `imazeo_render_pdf` tool defaults to page 1. Choose a selection before requesting the `pdf.render` quote.

| `selection` | Pages and quote units |
| --- | --- |
| `{"mode":"pages","pages":[3,1]}` | Pages 3 and 1 in that order, two units |
| `{"mode":"range","start":4,"end":6}` | Pages 4 through 6, three units |
| `{"mode":"all"}` | From page 1 up to the service limit. Quote the page count capped at 10, or 10 units if the count is unknown. |

Use a fresh output name. One page produces the requested file, such as `report.png`. Multiple pages produce `report-p1.png`, `report-p2.png` and so on. In `all` mode the server checks the plain name and all ten numbered names before uploading. For longer documents request subsequent ranges of up to ten pages with separate quotes. To create a PDF subset, use `imazeo_extract_pdf_pages` with `pages` or `range`. Comma-separated page numbers must fit in 200 characters.

## Print a packing slip

Ask the client to quote `pdf.html-to-pdf`, then call `imazeo_create_pdf` with this `source` object.

~~~json
{
  "type": "html",
  "html": "<main><h1>Packing slip</h1><p>Order 8421</p><ul><li>2 linen notebooks</li><li>1 black pen</li></ul></main>",
  "css": "main{font:16px sans-serif;margin:24px}h1{border-bottom:2px solid #172334;padding-bottom:12px}"
}
~~~

Set `output` to `packing-slip.pdf` and `layout` to `{"paperSize":"A4","marginTop":12,"preview":true}`. Inspect `packing-slip-preview.png` if returned. The PDF and any preview are separate files. A preview can be unavailable even when the PDF succeeded.

The HTML and CSS share a 256 KiB UTF-8 limit. Embed needed images or fonts as data URLs. Scripts, network access and file access are blocked for HTML input. To render the same markup as an image, quote `html.capture` and pass `html` and `css` directly to `imazeo_capture_html` with an output such as `packing-slip.png`.

## Select a worksheet or slide

For an XLSX print page, use this `source` with `imazeo_create_pdf` and a `xlsx.to-pdf` quote.

~~~json
{
  "type": "xlsx",
  "input": "inventory.xlsx",
  "options": { "sheet": 2, "renderMode": "print", "page": 1, "showGridLines": false }
}
~~~

The sheet and page numbers start at one. Use `layout` for output paper, orientation and margins in millimeters. To select slide three, use `{"type":"pptx","input":"briefing.pptx","options":{"page":3}}` and quote `pptx.to-pdf`. To print a public page, use `{"type":"website","url":"https://imazeo.com/","javascriptEnabled":false}` and quote `pdf.website-to-pdf`.

## Inspect and edit a PDF

1. Confirm sending `report.pdf`. Call `imazeo_read_pdf_source` with `input` set to `report.pdf` and `view` set to `{"type":"redact","page":1,"output":"before.png"}`. Inspect the displayed page.
2. Measure the rectangle from the top left in thousandths of the displayed width and height. The following `edit` object covers the top tenth of page one.
3. Review a `pdf.redact` quote and confirm processing. Call `imazeo_edit_pdf` with the original input, the edit object and `output` set to `redacted.pdf`. Inspect the result before sharing it.

~~~json
{
  "action": "redact",
  "boxes": [{ "page": 1, "left": 0, "top": 0, "right": 1000, "bottom": 100 }],
  "preview": true
}
~~~

Cropping changes page visibility. Use redaction for content removal. For a form, inspect `{"type":"form-fields"}` first and use the returned field names and supported choices. Submit an array of `name` and `value` entries under `edit.values` with `action` set to `form-fields`. Omit fields that should stay unchanged.

## Work with multiple files

- **Organize** accepts `inputs` in source order. With `["cover.pdf","report.pdf"]`, set `pages` to `[{"page":1},{"source":2,"page":3,"rotation":90}]` to keep the cover and rotate page three of the report clockwise.
- **Split** accepts `ranges` such as `1-3,5`. Omit it to split every page. With `output` set to `report.pdf`, files use names such as `report-part1.pdf`. Each result records the starting and ending page.
- **Extract** accepts `action` set to `text` for a UTF-8 `.txt` file or `images` for numbered `-imageN.png` files. Multiple images can share a page number. Page thumbnails use `-pN.png` and report unavailable pages in `missingPages`.
- **Recover** with `imazeo_get_operation` and `imazeo_get_operation_result` when a result is retained. Use a fresh output name. If `complete` is false, inspect the files already written before trying again.

## Passwords and retention

Configure [named secrets in the client](clients.md#example-with-two-pdf-passwords) when files use different passwords. For example, `passwordRef: "INCOMING"` selects `IMAZEO_PDF_PASSWORD_INCOMING`. Names start with an uppercase letter and contain up to 64 uppercase ASCII letters, digits or underscores. Passwords must be nonblank and at most 127 UTF-8 bytes, with no control characters.

| Request | Named password | With the optional `IMAZEO_PDF_PASSWORD` default |
| --- | --- | --- |
| Open an encrypted PDF with `imazeo_secure_pdf` | `{"action":"unlock","passwordRef":"INCOMING"}` | Omit `passwordRef` to use the default as the current password. |
| Set a new password with `imazeo_secure_pdf` | `{"action":"protect","passwordRef":"DELIVERY"}` | Omit `passwordRef` to set the default as the new password. |
| Encrypt a new `imazeo_create_pdf` output | `{"layout":{"passwordRef":"DELIVERY"}}` | Use `{"layout":{"usePassword":true}}`. |
| Validate an encrypted PDF with `imazeo_save_artifact` | `{"passwordRef":"DELIVERY"}` | `pdf_protect` uses the default automatically. For encrypted generated PDFs set `usePassword` to `true`. |

These are the password-related fields for each call. An unknown or invalid name stops the call before upload, even with a default configured. A reference enables password use on its own. Do not combine it with `usePassword: false`. Omitting both settings leaves newly generated PDFs unencrypted.

For example, to encrypt the packing slip or worksheet above, pass this `layout` to `imazeo_create_pdf`. Keep the separate PNG preview private.

~~~json
{
  "paperSize": "A4",
  "marginTop": 12,
  "preview": true,
  "passwordRef": "DELIVERY"
}
~~~

To change a password, first unlock the PDF with its current password. Restricted PDFs require the owner password. Place the decrypted output in the configured input directory, then protect it with the new password and a different output filename. Obtain a separate quote, approval and idempotency key for each step. Remove unencrypted copies when no longer needed.

To retain a local output, place it under the input directory and confirm `imazeo_save_artifact` with the matching kind. For an encrypted file, select the password used to create it. Keep passwords and references out of `requestSnapshot`. For completed asynchronous jobs, use `imazeo_save_conversion`.

[Back to setup and troubleshooting](../README.md) · [Security](../SECURITY.md)
