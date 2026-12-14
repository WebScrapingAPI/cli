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
| `bestbuy` | `product` | HTTPS Best Buy product `url` |
| `target` | `product` | Product `url` or `product_id`, one per input |
| `crateandbarrel`, `johnlewis` | `product`, `reviews` | `url` |
| `freedom` | `product`, `reviews` | `product_id` or `url` |
| `westelm` | `product` | `url` |

For Amazon, specify `type` explicitly. `amazon_domain` defaults to `amazon.com`. Use supported `delivery_location`, `hl`, `gl` and `zip_code` fields for localization. Listing options include `page`, `sort_by` and `filter_by`.

## Submit and retrieve jobs

- [Best Buy](https://docs.webscrapingapi.com/bestbuy-search-api/bestbuy-async) and [Target](https://docs.webscrapingapi.com/target-search-api/target-async) accept up to 20 synchronous inputs or 5,000 async inputs. For background jobs use `bestbuy_async` or `target_async` with `type=product`. Check the specific engine's limits for other batches. Use distinct inputs on shared-key plans.
- For `nordstrom_async` and `wayfair_async`, submit product URLs. For `booking_async`, check the requested travel product's input schema.
- For [AI prompt jobs](https://docs.webscrapingapi.com/chatgpt-api), select the requested engine, such as `chatgpt_async`, `gemini_async`, `perplexity_async`, `copilot_async` or `google_ai_mode_async`. Use `type=prompt` and POST an array of objects with a non-empty `prompt` string even for one prompt.

## Recover a job

Save the returned `snapshot_id`. On Best Buy and Target, even a synchronous HTTP 504 with a `snapshot_id` means the accepted job continues. Retrieve it without resubmitting the inputs.

Use GET on the same endpoint with the original `api_key` and `snapshot_id`. Omit the body and product inputs. The shared retrieval route needs only those two parameters and also works for Best Buy and Target.

For Best Buy and Target you can alternatively add the base `engine=bestbuy` or `engine=target` and choose `type=progress` to check status. While `status=running`, follow the [polling limits](errors.md). On `status=ready`, switch to `type=snapshot` to fetch records. Stop on `status=failed` or when results arrive. Inspect each record in `results` for errors.
