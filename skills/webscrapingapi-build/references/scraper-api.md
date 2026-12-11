# Scraper API

`https://api.webscrapingapi.com/v2` — methods `GET`, `POST`, `PUT`, `PATCH`.

## Parameters

| Parameter | Notes |
| --- | --- |
| `api_key` | Required. |
| `url` | Required (except when polling with `snapshot_id`). |
| `method` | Target request method: `GET`, `POST`, `PUT`, `PATCH`. |
| `body` | Forwarded to the target for body-capable methods. |
| `render_js` | `1` to render JavaScript. |
| `country` | 2-letter code. |
| `state` | Only with `country=us` or `country=au`. |
| `city` | Requires `country` (and `state` for `us`/`au`). |
| `asn` | Requires `country`; `AS12345` or `12345`. |
| `extract_rules` | JSON string of CSS/XPath rules (below). Not with `json_dom=1`. |
| `json_dom` | `1` for a parsed DOM-like JSON. |
| `json_response` | `1` to wrap body, headers, status, type and metadata in JSON. |
| `async` | `1` to submit a job; returns `{"response_id": "..."}`. |
| `snapshot_id` | Poll an async job. Not with `url`. |
| `timeout` | Maximum request timeout. |

Custom target headers are only forwarded on body-capable methods, not on plain GET.

Without `json_response`, `json_dom`, `extract_rules` or `async`, the response body is the target page itself.

## Extraction rules

Each rule is a selector string or an object with `selector`, `selector_type` (`css` or `xpath`), `output` (for example `text` or `@href`), `all` (`0`/`1`) and `clean` (`0`/`1`).

```bash
RULES='{"title":{"selector":"h1","output":"text","clean":1},"links":{"selector":"a","output":"@href","all":1}}'
curl --get "https://api.webscrapingapi.com/v2" \
  --data-urlencode "api_key=$WEBSCRAPINGAPI_API_KEY" \
  --data-urlencode "url=https://example.com" \
  --data-urlencode "extract_rules=$RULES"
```

## Async

Submit with `async=1` (accepts only `url`, `method`, `body`, `country`, `render_js=1`), then poll:

```bash
curl --get "https://api.webscrapingapi.com/v2" \
  --data-urlencode "api_key=$WEBSCRAPINGAPI_API_KEY" \
  --data-urlencode "snapshot_id=$RESPONSE_ID" \
  --data-urlencode "json_response=1"
```

Poll every 10–30 seconds with backoff until the job is ready.
