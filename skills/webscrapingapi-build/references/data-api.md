# Data API

Use `https://ecom.webscrapingapi.com/v1` for structured records. Include `api_key`, `engine` and the relevant `type` in the query when submitting. Use GET for a supported single product. For engines that accept batches, POST a non-empty JSON array of input objects with `Content-Type: application/json`. Keep input identifiers in one place.

## Choose a supported input

| Engine | Type | Input |
| --- | --- | --- |
| `amazon` | `product` or `search` | `product_id` (ASIN) for products, `q` for search |
| `amazon` | `bestsellers`, `category`, `new-releases`, `todays-deals` | `category_id` |
| `amazon` | `seller_products`, `seller_profile`, `seller_feedback` | `seller_id` |
| `ebay` | `product` | `epid` or `url` |
| `homedepot`, `lowes` | `product` | `product_id` |
| `bestbuy` or `bestbuy_async` | `product` | HTTPS Best Buy product `url` without credentials or a custom port |
| `target` or `target_async` | `product` | Product `url` or `product_id`, one per input |
| `crateandbarrel`, `johnlewis` | `product`, `reviews` | `url` |
| `freedom` | `product`, `reviews` | `product_id` or `url` |
| `westelm` | `product` | `url` |

For Amazon, specify `type` explicitly. `amazon_domain` defaults to `amazon.com`. Use supported `delivery_location`, `hl`, `gl` and `zip_code` fields for localization. Listing options include `page`, `sort_by` and `filter_by`.

## Submit and retrieve jobs

- For synchronous collection use `engine=bestbuy` or `engine=target` with `type=product` and up to 20 inputs. For background jobs use [`bestbuy_async`](https://docs.webscrapingapi.com/bestbuy-search-api/bestbuy-async) or [`target_async`](https://docs.webscrapingapi.com/target-search-api/target-async) with `type=product`. These modes allow up to 5,000 inputs subject to the active batch limit. Send identifiers in the query for a single GET or in the array for POST, never both.
- Limits vary by engine and collection mode. Use distinct inputs on shared-key plans. If a batch is explicitly rejected with `accepted=false` and `error_code=async_batch_limit_exceeded`, split the rejected inputs according to `max_batch_size`. Never split and replay a batch whose acceptance is unknown.
- For `nordstrom_async` and `wayfair_async`, POST product URLs in an array of objects with a `url` field. For `booking_async`, check the requested travel product's input schema.
- For [AI prompt jobs](https://docs.webscrapingapi.com/chatgpt-api), use `type=prompt` and POST an array of objects with a non-empty `prompt` string even for one prompt. Use `chatgpt_async` for ChatGPT. Shared keys also support `gemini_async`, `perplexity_async`, `copilot_async` and `google_ai_mode_async` when enabled. Check the dashboard for the exact engine on product-specific plans.

## Recover a job

Inspect the response before throwing an HTTP error. On Best Buy and Target, `status=running` with a `snapshot_id` can accompany HTTP 502 or 504. Save the ID and retrieve the original job. A 502 with `status=failed` is terminal. A 503 can signal accepted work or pending reconciliation. Follow [recovery rules](errors.md) before any retry. A shared-key synchronous timeout may return only an `operation_id`, which cannot be polled.

Use GET on the same endpoint with the original `api_key` and `snapshot_id`. Omit `engine`, `type`, the body and product inputs for ordinary retrieval. This route also works for Best Buy and Target.

For Best Buy and Target you can alternatively add the base `engine=bestbuy` or `engine=target` and choose `type=progress` to check status. While `status=running`, follow the [polling limits](errors.md). On `status=ready`, switch to `type=snapshot` to fetch records. Stop on `status=failed` or when results arrive. Inspect each record in `results` for errors.
