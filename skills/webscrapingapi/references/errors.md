# Errors and what to do

Tool errors come back as an error result with a `code` and a message. Retrying the same call only helps where this table says so.

| Code | What to do |
| --- | --- |
| `INVALID_INPUT` (or an argument validation error) | Fix the arguments: public HTTP(S) URL, two-letter country code, an engine from the tool's list. The message names the problem; "The API rejected the request: …" quotes the API's own reason (an unsupported `type`, a missing parameter) |
| `AUTHENTICATION_FAILED`, HTTP 401 | Terminal. The sign-in expired or was revoked. Ask the user to reconnect: `npx -y webscrapingapi-cli init --all --browser` |
| `ENTITLEMENT_DENIED` | Terminal. The plan doesn't include this product, engine or option. Tell the user; point them to https://app.webscrapingapi.com |
| `QUOTA_EXCEEDED` | Terminal. The balance or allowance is used up. Tell the user; `account_usage` shows what's left |
| `RATE_LIMITED`, HTTP 429 | Wait `retry_after_seconds` (if given), reduce parallel calls (at most four at once per connection), then retry |
| `TIMEOUT` | Retry once if the result still matters; a retry is a new, billed request. For slow pages, prefer `browser_interact` with `wait_for_css` |
| `CANCELLED` | Retry only if still needed |
| `UNSUPPORTED_CONTENT` | Not an HTML page (PDF, image, download). Use another source |
| `CONTENT_TOO_LARGE` | Page over 10 MiB. Pick a more focused URL |
| `UNREADABLE_PAGE` | Retry once with `render_js: true`, or use another source |
| `SOURCE_EXPIRED` | The capture is gone. Call `web_read` again only if you still need it (new fetch, may differ) |
| `INVALID_CURSOR` | Pass the `next_cursor` unchanged, with the `source_id` it came from |
| `UPSTREAM_ERROR`, `INVALID_RESPONSE` | The site or API failed. Retry once later, or try another source. When the message quotes the API ("The Data API returned an error: Item not available (dead_page)", "The AI model returned an error: …"), the request itself worked: the item or model is unavailable, so don't retry the same input. "The API has not confirmed whether this request ran … Do not resubmit it" means exactly that: a retry could run and bill it twice, so tell the user instead |
| HTTP 404 on the connection | The MCP session expired. Reconnect (most clients do this automatically) |

An engine your account can't use fails with a message listing the engines it can use; pick one of those.
