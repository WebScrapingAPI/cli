# Tool reference

Every tool returns JSON in the MCP result's text content. A complete tool result is at most 16 KiB; anything larger arrives in chunks you continue with `web_read_more`. You only see the tools and engines the user's plan includes.

Full reference: https://docs.webscrapingapi.com/web-mcp/tools

## web_search

Google organic results.

| Argument | Notes |
| --- | --- |
| `query` | Required, 1–2,048 characters |
| `country` | Two-letter code, e.g. `us`. Reuse it when reading the results |
| `limit` | 1–10, default 5 |

Returns `results` (`rank`, `title`, `url`, `snippet`), `retrieved_at`, `truncated`. Snippets are not evidence: read the pages.

```json
{ "query": "Mozilla Readability documentation", "country": "us", "limit": 5 }
```

## web_read

One public page as Markdown (or raw HTML, links or extracted fields).

| Argument | Notes |
| --- | --- |
| `url` | Required, public HTTP(S), no credentials in it |
| `country` | Two-letter code |
| `render_js` | `true` for JavaScript-heavy pages (Web Scraping API). Browser API always renders; don't send `false` with it |
| `backend` | `web-scraping-api` or `browser-api`. Leave unset: the server picks Web Scraping API when available |
| `format` | `markdown` (default), `html`, or `links` (`{url, text}` objects) |
| `extract_rules` | Only these fields. Each value is a CSS selector, or `{selector, selector_type: "css"\|"xpath", output: "text"\|"html"\|"@attr", all: 1}` |

Markdown result fields: `source_id`, `backend`, `render_js`, `requested_url`, `final_url`, `title`, `retrieved_at`, `expires_at`, `content_thin`, `extraction`, `markdown`, `truncated`, `next_cursor`.

- `truncated: true` → call `web_read_more` with `source_id` and `next_cursor` until `next_cursor` is `null` (or you have what you need). Continuing is free.
- `content_thin: true` → retry once with `render_js: true` (Web Scraping API only), or pick another source.
- `format`/`extract_rules` results hold `source`, `retrieved_at` and `data`. If too large, they become a capture with a `content` chunk: read every chunk, join them in order, then parse the JSON.

```json
{ "url": "https://example.com/", "extract_rules": { "title": "h1", "links": { "selector": "a", "output": "@href", "all": 1 } } }
```

## web_read_more

| Argument | Notes |
| --- | --- |
| `source_id` | Exactly as returned |
| `cursor` | The previous `next_cursor`, unchanged |

Same fields as `web_read`. Captures last at most one hour and can be evicted sooner; on `SOURCE_EXPIRED`, call `web_read` again only if you still need the page (it is a new, billed fetch and may differ).

## serp_search

Structured results from other engines, including ads, local results, knowledge graph, prices and trends.

| Argument | Notes |
| --- | --- |
| `engine` | `google`, `bing`, `duckduckgo`, `yandex`, `google_maps`, `google_hotels`, `google_flights`, `google_trends`, `google_reverse_image` (only those the account has) |
| `query` | The `q` parameter; required by most engines |
| `country` | Two-letter code |
| `params` | Other engine parameters: `{"type":"place","data":"..."}` for a Maps place, `{"hl":"fr","device":"mobile"}`, `{"geo":"US","date":"2026-01-01 2026-06-30"}` for Trends, `{"url":"..."}` for reverse image |

```json
{ "engine": "google_maps", "query": "coffee shops in Austin", "country": "us" }
```

## data_fetch

Parsed JSON from the Data API for supported sites; no HTML parsing.

| Argument | Notes |
| --- | --- |
| `engine` | e.g. `amazon`, `ebay`, `walmart_spreetail`, `homedepot`, `lowes`, `target_async`, `booking_async` (the schema lists the account's engines) |
| `type` | e.g. `product`, `search`, `reviews`, `bestsellers` |
| `params` | Query parameters, e.g. `{"product_id":"B07G9MNF3Q","amazon_domain":"amazon.de"}` or `{"q":"usb c hub"}` |
| `inputs` | Async and batch engines: 1–100 input objects, e.g. `[{"url":"https://www.target.com/p/..."}]` |

Returns `source`, `retrieved_at`, `data`; large results become a capture (see `web_read`). Async engines may return `job_id` and `status: "running"`: call `job_status`.

```json
{ "engine": "amazon", "type": "product", "params": { "product_id": "B07G9MNF3Q" } }
```

## ai_ask

What an AI assistant answers a signed-out user, with its citations.

| Argument | Notes |
| --- | --- |
| `engine` | `chatgpt`, `gemini`, `perplexity`, `copilot`, `google_ai_mode` |
| `prompt` | 1–10,000 characters, as a user would type it |
| `country` | Two-letter code (not used by `gemini`) |
| `web_search` | `chatgpt` only, default `true` |

Answers take 30–90 seconds. The tool waits about 25 seconds, then returns `job_id` and `status: "running"`.

## job_status

| Argument | Notes |
| --- | --- |
| `job_id` | From `data_fetch` or `ai_ask`, e.g. `chatgpt:…` |

Free. Returns the result, or `status: "running"`: wait 10–30 seconds and check again. Don't poll faster.

## browser_interact

A real browser: runs actions, then returns the final page like `web_read`, plus a screenshot image if asked.

| Argument | Notes |
| --- | --- |
| `url` | Required |
| `actions` | Up to 25 steps: `{"action":"click","selector":"..."}`, `typed_value` (`selector`, `value`), `select`, `scrollTo`, `scrollInf`, `scrollPx`, `wait_for_css`, `submit`, `solve_captcha`, `load_full_page`, `screenshot`, and others |
| `wait_for_css` | Wait for a selector before reading |
| `wait_for` | Extra wait, 100–60,000 ms |
| `wait_until` | `load`, `domcontentloaded`, `networkidle0`, `networkidle2` |
| `device` | `desktop`, `tablet`, `mobile` |
| `country` | Two-letter code |
| `screenshot`, `full_page` | Return a PNG of the final page (whole page with `full_page`) |

```json
{ "url": "https://example.com/search", "actions": [{ "action": "typed_value", "selector": "#q", "value": "shoes" }, { "action": "click", "selector": "button[type=submit]" }, { "action": "wait_for_css", "selector": ".results" }], "screenshot": true }
```

## account_usage

No arguments, free. Returns `accounts`, one per credential, each with `products` and either `usage` or `error`. Package accounts also get `credits`: `available` (spendable credits), `funded` (this period's total) and `renews_at`. The raw `usage.period` values are in micros (1 credit = 1,000,000 micros); report `credits` to the user, not micros.
