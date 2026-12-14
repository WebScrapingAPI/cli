# Errors, metering and retries

Check both the HTTP status and the product's response fields. Never interpret a field named `error` or `status` inside the scraped target body as an API error by itself.

## Recover the original operation first

- A submission can create a paid job even over GET. Inspect error responses for a job ID before throwing. If the service accepted the job, save its ID and use the product's retrieval flow. A timeout without an ID can leave acceptance unknown. Stop and report the uncertainty.
- Keep an `operation_id` or `WSA-Package-Operation-Id` for support if supplied. It cannot replace a `snapshot_id`. Follow any instruction from the API to avoid resubmission.
- On a pending response (including HTTP 202 or a running status with HTTP 200), poll the same job every 10–30 seconds, honoring a longer `Retry-After`. Cap total waiting time. Save completed results promptly and check individual records for failures. A snapshot ID may also appear with completed results.
- Only retry a request if repeating it is safe and the extra usage is acceptable. Never automatically replay an ambiguous submission, target write or browser interaction. Bound retries with a deadline, exponential backoff and jitter.

## Classify the failure

| Signal | Action |
| --- | --- |
| Validation error or HTTP 400 | Correct the parameters or unsupported combination. |
| 401 or 403 | Check the product key, environment and access. A valid key may lack permission for the operation. |
| 402 or exhausted allowance | Check the plan, balance or billing period before continuing. |
| 422 with `error_type: "website"` | Inspect the target status and failure type. Only transient failures on safe reads are retry candidates. |
| 429 | Reduce parallelism, especially for `max_concurrent_connections`. Honor the server's wait interval. |
| 500, 502, 503 or 504 | Check for pending, failed or uncertain work first. Retry only transient, safe reads or retrievals. Stop on terminal job failure. |

For diagnosis, record the product, status, elapsed time and a safe request identifier. `WSA-Scraped-Resolved-Url` can contain sensitive query parameters. `WSA-Scraped-Headers` and cookies can contain secrets. Avoid recording them verbatim. Where available, `Searchdata-Call-Credit-Usage` and `Searchdata-Current-Credit-Usage` report call and account usage.

See [errors and headers](https://docs.webscrapingapi.com/current-api-reference/errors-and-headers).
