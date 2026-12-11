# Errors, headers and retries

| Status | Meaning | Action |
| --- | --- | --- |
| `401` | Missing or invalid `api_key`, or the key isn't entitled to this product | Don't retry. Check `WEBSCRAPINGAPI_API_KEY` and the plan in the dashboard. |
| `422` | The target website failed (`error_type: "website"`): invalid body, CAPTCHA, timeout or error status | Retry with backoff only if the failure looks transient. |
| `429` | `{"error":"max_concurrent_connections"}` (SERP and Data APIs): concurrency limit | Lower parallelism, then retry with backoff. |
| `500`, `502`, `503` | Temporary failure (`503`: `{"error":"other_failure"}`) | Retry with exponential backoff and jitter. |

Never retry parameter validation errors (for example `Parameter '<name>' not allowed.`); fix the request.

Useful response headers: `WSA-Scraped-Resolved-Url` (final URL) and `WSA-Scraped-Headers` on the Scraper and Browser APIs; `Searchdata-Call-Credit-Usage` (cost of this call; `0` on failure) and `Searchdata-Current-Credit-Usage` on the SERP and Data APIs.

For async jobs, poll every 10–30 seconds, cap the total wait, and store finished results yourself instead of re-polling old snapshot ids.
