# Scraper API

Send `GET` to `https://api.webscrapingapi.com/v2` with `api_key` and the public target `url`. A standard read returns the page body. Use the [Browser API](browser-api.md) for browser actions, screenshots or custom target headers on GET.

| Parameter | Behavior |
| --- | --- |
| `method`, `body` | Target method can be GET, POST, PUT or PATCH. Forward a body and custom target headers only on body-capable requests. |
| `render_js` | Set to `1` for JavaScript rendering. |
| `country`, `state`, `city` | Use a two-letter country code. State applies to `us` or `au` only. City requires country and, for those two countries, state. |
| `asn` | Requires country. Accepts an AS number with or without the `AS` prefix. |
| `timeout` | Request timeout in milliseconds. |
| `json_response=1` | Wrap the body, headers, status and metadata in JSON. |
| `json_dom=1` | Return the parsed DOM as JSON. Mutually exclusive with `extract_rules`. |

## Extract fields

Serialize one object as the `extract_rules` query value. Each field maps to a selector string or a rule object. Use `selector_type` of `css` or `xpath`. Set `all` explicitly for one or multiple matches and `clean` to control whitespace cleanup.

```json
{
  "title": { "selector": "h1", "output": "text", "all": 0, "clean": 1 },
  "links": { "selector": "a[href]", "output": "@href", "all": 1 }
}
```

Handle missing matches before iterating. Resolve relative links against the final page URL.

## Async scrapes

Use synchronous requests for generic URLs on monthly shared-key plans. For an eligible service key, submit with `async=1`, `api_key` and `url`. Optional inputs are `method`, `body`, `country` and `render_js=1`. Omit state, city, ASN and extraction rules on submission.

Save the returned `response_id`. Poll the same endpoint with GET, the same `api_key` and that value as `snapshot_id`. Omit `url` and `async`. Add `json_response=1` if you need a wrapper. If submission times out without an ID, stop and report that the outcome is unknown. Follow the [polling limits](errors.md).

See [GET examples](https://docs.webscrapingapi.com/webscrapingapi/basic-api-requests/get-request) and [async examples](https://docs.webscrapingapi.com/webscrapingapi/basic-api-requests/async-request).
