---
name: webscrapingapi-build
description: Write code that calls the WebScrapingAPI REST APIs (Scraper API, SERP API, Data API for structured retailer and site data, Browser API) with the user's API key. Use when the user asks you to build a scraper, crawler, price tracker, search pipeline or any integration with WebScrapingAPI, or to add WebScrapingAPI to their codebase.
---

# Build with the WebScrapingAPI APIs

## The API key

- Read the key from the environment variable `WEBSCRAPINGAPI_API_KEY`. Never hardcode it, print it, log it or commit it.
- If it isn't set, ask the user to run `npx -y github:webscrapingapi/cli env` in the project (it writes the key to `.env`) or to copy it from https://app.webscrapingapi.com. Make sure `.env` is in `.gitignore`.
- Send it as the `api_key` parameter on every request. Build URLs with a URL/query builder so values are encoded; never concatenate user input into URLs.
- Use the key the dashboard shows for the product you're calling. If the account has a single key for all products, the same key works everywhere.

## Choose the product

| Need | Product | Endpoint |
| --- | --- | --- |
| The HTML (or extracted fields) of any public URL | Scraper API | `GET https://api.webscrapingapi.com/v2` |
| Search engine results (Google, Bing, DuckDuckGo, Yandex, Google Maps…) | SERP API | `GET https://serpapi.webscrapingapi.com/v2` |
| Structured JSON for a supported site (Amazon, eBay, Target, Home Depot…) | Data API | `GET/POST https://ecom.webscrapingapi.com/v1` |
| A real browser: clicks, scrolling, screenshots, waiting for elements | Browser API | `GET/POST https://api.webscrapingapi.com/v1` |

Use the Data API when the site has an engine (see `references/data-api.md`); it returns parsed JSON, so there is no HTML parsing to maintain. Otherwise use the Scraper API, adding `render_js=1` for JavaScript-heavy pages, and switch to the Browser API only when the page needs interaction.

## First request

```bash
curl --get "https://api.webscrapingapi.com/v2" \
  --data-urlencode "api_key=$WEBSCRAPINGAPI_API_KEY" \
  --data-urlencode "url=https://example.com"
```

```js
// Node 18+
const params = new URLSearchParams({ api_key: process.env.WEBSCRAPINGAPI_API_KEY, url: "https://example.com" })
const response = await fetch(`https://api.webscrapingapi.com/v2?${params}`, { signal: AbortSignal.timeout(125_000) })
if (!response.ok) throw new Error(`WebScrapingAPI ${response.status}: ${await response.text()}`)
const html = await response.text()
```

```python
import os, requests

response = requests.get(
    "https://api.webscrapingapi.com/v2",
    params={"api_key": os.environ["WEBSCRAPINGAPI_API_KEY"], "url": "https://example.com"},
    timeout=125,
)
response.raise_for_status()
html = response.text
```

## Write production-ready code

- Use generous client timeouts (the examples use about two minutes); rendered pages and retailer engines can be slow.
- Retry `429`, `500`, `502` and `503` with exponential backoff and jitter. `422` (the target website failed) may succeed on a later retry. Never retry `401` or parameter validation errors; fix the request.
- On the SERP and Data APIs, a `429` with `{"error":"max_concurrent_connections"}` means the account's concurrency limit: lower parallelism rather than retrying faster.
- For many URLs or long jobs, use the async flows in the references (submit, then poll every 10–30 seconds).
- Keep requests to what the user needs: every successful request uses the account's balance.
- Only collect public data and respect each site's terms.

## References

- `references/scraper-api.md`: parameters, extraction rules, JSON responses, async
- `references/serp-api.md`: engines and their parameters
- `references/data-api.md`: engines, types and batch jobs
- `references/browser-api.md`: browser parameters, JavaScript instructions, screenshots
- `references/errors.md`: status codes, response headers and retry rules

Full documentation: https://docs.webscrapingapi.com
