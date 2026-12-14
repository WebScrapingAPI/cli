# Browser API

Send requests to `https://api.webscrapingapi.com/v1` with `api_key` and the public target `url`. Use GET for an ordinary read. Browser API already renders JavaScript. Omit `render_js` and `session`.

| Parameter | Behavior |
| --- | --- |
| `method`, `body` | Target method can be GET, POST, PUT or PATCH. Multipart bodies are unsupported. |
| `country` | Two-letter country code, or `eu` for a European location. |
| `device` | `desktop`, `tablet`, `mobile` or `none`. |
| `timeout` | Overall request timeout in milliseconds. |
| `wait_until` | `load`, `domcontentloaded`, `networkidle0` or `networkidle2`. |
| `wait_for_css`, `wait_for` | Prefer a specific readiness selector. Fixed delays use 100–60,000 milliseconds. |
| `window_width`, `window_height` | 1–10,000 pixels. |
| `extract_rules`, `json_dom`, `json_response` | Same [output options as Scraper API](scraper-api.md). |
| `block_resources` | Comma-separated categories to block. Avoid blocking resources the page requires. |

Prefix intended target headers with `WSA-`, for example `WSA-Accept-Language`. `WSA-Cookie` forwards cookies to the target. Send only cookies authorized for that site. Never forward WebScrapingAPI credentials.

## Interactions and captures

Serialize the action array once as `js_instructions`. For example, wait for a heading before taking a named screenshot on a GET target.

```json
[
  { "action": "wait_for_css", "selector": "h1", "timeout": 10000 },
  { "action": "screenshot", "name": "heading" }
]
```

- For one final screenshot use `screenshot=1`. The optional JSON `screenshot_options` requires this flag. Choose either `full_page` or `screenshot_selector`. Other options include `width`, `height` and `return_html`.
- Named screenshot actions require GET and work independently of the final screenshot flag. Use unique names of 1–64 ASCII letters, digits, underscores or hyphens. Limit the request to 10 captures and 20 MiB of combined base64 data. Read `name`, `mime_type` and `data` from each entry in `screenshots`. Do not combine these actions with downloads or `redirect_chain`.
- Other actions include `click`, `click_and_navigate`, `scrollPx`, `scrollTo`, `select` and `typed_value`. Check the action's exact fields before use. Downloads require prior domain approval. Confirm the intended effect of an interaction before performing a write. Even a GET can execute actions before a timeout. Never automatically repeat an interaction. See [retry limits](errors.md).

See the [Browser API reference](https://docs.webscrapingapi.com/current-api-reference/browser-api) and [screenshot examples](https://docs.webscrapingapi.com/browser-api/advanced-api-features/multiple-screenshots).
