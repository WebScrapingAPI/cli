# Browser API

`https://api.webscrapingapi.com/v1` — a real browser for pages that need interaction. Parameters: `api_key` and `url` (required), and:

| Parameter | Notes |
| --- | --- |
| `method`, `body` | Target request method and body (no multipart). |
| `country` | 2-letter code, or `eu` for a random European location. |
| `device` | `desktop`, `tablet`, `mobile`, `none`. |
| `timeout` | Maximum request timeout. |
| `wait_until` | `load`, `domcontentloaded`, `networkidle0`, `networkidle2`. |
| `wait_for` | Milliseconds, `100`–`60000`. |
| `wait_for_css` | Wait for a selector. |
| `window_width`, `window_height` | `1`–`10000`. |
| `screenshot`, `screenshot_options` | Final screenshot (`full_page`, `width`, `height`, `screenshot_selector`, `return_html`). |
| `extract_rules`, `json_dom`, `json_response` | As on the Scraper API. |
| `js_instructions` | URL-encoded JSON array of actions (below). |
| `block_resources` | Comma-separated resource categories to block. |
| `auto_solve` | Needs `wait_for_css` (or a `wait_for_css` action). |

Don't send `render_js` or `session`; the Browser API ignores them.

Target headers: send them prefixed with `WSA-` (for example `WSA-Accept-Language`). Cookies: `WSA-Cookie: name=value; other=value`.

`js_instructions` actions: `click`, `click_and_navigate`, `click_and_wait_response`, `delete_element`, `focus`, `load_full_page`, `scrollInf`, `scrollPx`, `scrollTo`, `solve_captcha`, `submit`, `submit_and_navigate`, `typed_value`, `value`, `wait_for_css`, `select`, `screenshot`, `download_file`, `download_file_native`. `screenshot` actions each need a unique `name` (up to 10 captures, 20 MiB); results come back in a `screenshots` array of `{ name, mime_type, data }`. Download actions need the target domain to be approved by support first.

```bash
curl --get "https://api.webscrapingapi.com/v1" \
  --data-urlencode "api_key=$WEBSCRAPINGAPI_API_KEY" \
  --data-urlencode "url=https://example.com" \
  --data-urlencode "wait_for_css=h1"
```

A `401` with an authentication-failure body means the key isn't entitled to the Browser API.
