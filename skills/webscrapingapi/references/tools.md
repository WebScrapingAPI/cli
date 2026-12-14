# Web MCP tool reference

Read the current session's `tools/list` first. Each tool's `inputSchema` lists its available engines, backends and parameters. The examples below show the `name` and `arguments` for `tools/call`. Only use examples within the user's authorized scope.

The text block normally contains JSON. Check `isError` before using it. Text results have a 16 KiB budget. Screenshots arrive separately. Structured results usually contain `source`, `retrieved_at` and `data`. Large results can become captures. See `web_read_more` below.

Use public HTTP(S) URLs without credentials, up to 8,192 characters for `url`. When supported, `country` is a two-letter code. For `serp_search` and `data_fetch`, `params` accepts up to 30 engine-specific fields. Keys match `^[a-z][a-z0-9_]{0,63}$`. Values are strings up to 2,048 characters, numbers or booleans. Keep credentials, routing, callbacks, job controls and timeouts out of `params`.

## web_search

Google organic search requires `query` (1–2,048 characters). Optional `country` and `limit` (integer 1–10, default 5) control geography and result count. The limit only affects returned rows.

```json
{"name":"web_search","arguments":{"query":"Mozilla Readability documentation","country":"us","limit":5}}
```

Read `results` for `rank`, `title`, `url` and `snippet`. If `truncated` is true, the server shortened text or dropped rows. Search has no continuation cursor.

## web_read

Supply `url` and optionally `country`. Normally omit `backend`. The server chooses `web-scraping-api` when available (credits, static by default), otherwise `browser-api` (bandwidth, always rendered). Set `render_js` to `true` for JavaScript if needed. Browser API rejects `false`.

```json
{"name":"web_read","arguments":{"url":"https://example.com/","country":"us"}}
```

Default `format` is `markdown`. The result includes `markdown`, `title`, `requested_url`, `final_url`, `retrieved_at`, `backend`, `render_js`, `content_thin`, `extraction` and capture metadata. Select `html` for page HTML or `links` for up to 1,000 distinct public links with `url` and `text`.

For specific fields, omit `format` and supply nonempty `extract_rules` (up to 8 KiB). Field names match `^[A-Za-z_][A-Za-z0-9_-]{0,63}$`. Each field maps to a CSS selector or an object with `selector` (1–512 characters), optional `selector_type` (`css` or `xpath`), `output` (such as `text`, `html` or `@href`), `all` and `clean` (booleans or 0/1).

```json
{"name":"web_read","arguments":{"url":"https://example.com/","extract_rules":{"title":"h1","links":{"selector":"a","output":"@href","all":1}}}}
```

HTML, links and field extraction use the structured result format.

## web_read_more

Replace both placeholders with the original `source_id` and latest non-null `next_cursor` from the same capture. Use the same connection and send the cursor unchanged. Continuation is free.

```json
{"name":"web_read_more","arguments":{"source_id":"SOURCE_ID_FROM_CAPTURE","cursor":"NEXT_CURSOR_FROM_PREVIOUS_CHUNK"}}
```

- For page text, read `markdown` while `truncated` is true and more evidence is needed.
- For `kind: "data"`, join every `content` chunk in order without separators until `next_cursor` is null. Parse only complete `format: "json"` results as JSON. Keep `format: "html"` as text.
- If a chunk is missing, a cursor repeats or the capture expires, report incomplete coverage. Captures expire by `expires_at` within an hour and can disappear earlier. Keep new captures separate.

## serp_search

Choose an advertised `engine` from `google`, `bing`, `duckduckgo`, `yandex`, `google_maps`, `google_hotels`, `google_flights`, `google_trends` or `google_reverse_image`. Most require `query` (1–2,048 characters). Add `country` and `params` as applicable. Reverse image search takes a public image URL in `params.url`.

```json
{"name":"serp_search","arguments":{"engine":"google_maps","query":"coffee shops in Austin","country":"us","params":{"type":"search"}}}
```

## data_fetch

Use the exact advertised `engine` such as `amazon` or `ebay`. Supply its required `type` and `params`, or `inputs` for batch engines such as `target_async` when available. The schema accepts 1–100 input objects. Engine limits and the hosted 64 KiB request limit may require smaller batches.

```json
{"name":"data_fetch","arguments":{"engine":"amazon","type":"product","params":{"product_id":"B07G9MNF3Q"}}}
```

Check each returned record for errors or missing fields, even on success. If still running, use `job_status`.

## ai_ask

Only when explicitly requested, send `prompt` (1–10,000 characters) to an advertised `engine`. Supported names are `chatgpt`, `gemini`, `perplexity`, `copilot` or `google_ai_mode`. Optional `country` has no effect on `gemini`. Only `chatgpt` accepts `web_search` (default `true`).

```json
{"name":"ai_ask","arguments":{"engine":"chatgpt","prompt":"How does a solar eclipse occur?","web_search":false}}
```

Attribute the answer to the assistant and verify any citations. A pending result includes a `job_id`.

## job_status

For `status: "running"`, replace the entire placeholder with the exact `job_id` from `data_fetch` or `ai_ask`. Poll on the same account every 10–30 seconds. Set a stopping time. Checking is free.

```json
{"name":"job_status","arguments":{"job_id":"chatgpt:JOB_ID_FROM_AI_ASK"}}
```

A finished job returns data or a capture. Preserve the ID if a check fails or the job still runs. Avoid resubmission.

## browser_interact

Requires `url`. Optional fields include `country`, `device` (`desktop`, `tablet` or `mobile`), `wait_for_css` (1–512 characters), `wait_for` (100–60,000 ms) and `wait_until` (`load`, `domcontentloaded`, `networkidle0` or `networkidle2`).

`actions` accepts up to 25 ordered steps within 16 KiB. Check the schema for exact action names such as `click`, `typed_value`, `select`, `scrollTo` and `wait_for_css`. Each step needs `action` and any relevant scalar arguments. Follow [security guidance](../rules/security.md) before interacting.

```json
{"name":"browser_interact","arguments":{"url":"https://example.com/","device":"desktop","wait_for_css":"h1","screenshot":true,"full_page":true}}
```

Expect a Markdown capture. Use `screenshot` for the final image and `full_page` with it for the whole page. Inspect each image block's `mimeType` and `data`. Images may be omitted due to size limits.

## account_usage

```json
{"name":"account_usage","arguments":{}}
```

Free. The response covers up to 12 credentials. Inspect each entry in `accounts` for `products` and `usage` or `error`. Report `credits.available` when present, with `credits.funded` and `credits.renews_at` if useful. One credit equals 1,000,000 micros. Otherwise use the reported quota and unit. Treat missing or failed entries as unknown.
