# Errors, metering and retries

Check both the HTTP status and the product's response fields. Never interpret a field named `error` or `status` inside the scraped target body as an API error by itself.

## Recover the original operation first

Even GET can start a paid job. Before raising an HTTP error, inspect the API response for `status`, `error_code`, `snapshot_id` and `response_id`. Preserve the original job ID across polls, including when a poll fails. Never automatically replay an ambiguous submission, target write or browser interaction.

| What the API returned | Next step |
| --- | --- |
| Completed results, possibly with an ID | Save results promptly. Check individual records for errors and stop polling. |
| `status=failed`, including HTTP 502 | Stop. Report the failure without restarting the job. |
| `snapshot_access_registration_failed` or denied access to an accepted job | Stop and keep the ID for support, even if the status says `accepted`. Do not resubmit. |
| An accessible job ID with `status=accepted`, `status=running`, HTTP 202 or a receipt without results | Save the ID. Poll **only that job** using the product's retrieval flow. A running job can return HTTP 200, 502 or 504. An accepted job can return 503. |
| `operation_id` or `WSA-Package-Operation-Id` without a job ID | Keep the operation reference for support. It cannot be used as `snapshot_id`. If reconciliation is pending, stop and contact support if it persists. |
| Lost response, timeout or unknown acceptance without a job ID | Stop and report the uncertainty. A delay hint or zero usage header does not prove that the job was rejected. |

Poll every 10–30 seconds, honoring a longer `Retry-After`. Cap total waiting time and retain the ID so retrieval can resume later. For transient failures on safe reads or retrievals, bound retries with a deadline, exponential backoff and jitter. Check that any extra usage is acceptable.

## Classify the failure

| Signal | Action |
| --- | --- |
| Validation error or HTTP 400 | Correct the parameters or unsupported combination. |
| 401 or 403 | Check the product key, environment, remaining credits and access. A valid key may lack permission for the operation. |
| 402 or exhausted allowance | Check the plan, balance or billing period before continuing. |
| 422 with `error_type: "website"` | Inspect the target status and failure type. Only transient failures on safe reads are retry candidates. |
| 429 | Reduce parallelism, especially for `max_concurrent_connections`. Honor the server's wait interval. For submissions, verify rejection before considering another attempt. |
| 500, 502, 503 or 504 | Check for pending, failed or uncertain work first. Retry only transient, safe reads or retrievals. Stop on terminal job failure. |

For diagnosis, record only the product, HTTP status, elapsed time and a safe request identifier. Never log raw exceptions, bodies, `WSA-Scraped-Resolved-Url`, `WSA-Scraped-Headers` or cookies. Where available, `Searchdata-Call-Credit-Usage` and `Searchdata-Current-Credit-Usage` report call and account usage. Shared plans can report successful inputs separately from billing. Check `WSA-Package-Billing-Status` and the dashboard for settlement.

See [errors and headers](https://docs.webscrapingapi.com/current-api-reference/errors-and-headers).
