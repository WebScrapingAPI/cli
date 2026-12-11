# Data API

`https://ecom.webscrapingapi.com/v1` — `GET` for one input, `POST` for batches. Returns structured JSON. Parameters: `api_key`, `engine` (required unless polling `snapshot_id`), `type`, plus the engine's inputs.

| Engine | Types and inputs |
| --- | --- |
| `amazon` | `product` (`product_id` = ASIN), `search` (`q`), `bestsellers`, `category` (`category_id`), `new-releases`, `todays-deals`, `seller_products` / `seller_profile` / `seller_feedback` (`seller_id`) |
| `ebay` | `product` (`epid` or `url`) |
| `homedepot`, `lowes`, `target` | `product` (`product_id`) |
| `walmart_spreetail`, `wayfair_spreetail` | `product` (`product_id` or `url`) |
| `crateandbarrel`, `johnlewis` | `product`, `reviews` (`url`) |
| `freedom` | `product`, `reviews` (`product_id` or `url`) |
| `westelm` | `product` (`url`) |
| `bestbuy_async`, `nordstrom_async`, `wayfair_async`, `target_async` | `product` (async) |
| `booking_async` | `hotel`, `hotel_pricing`, `search` (async) |
| `chatgpt_async` | `prompt` (async; POST `body` array) |

There are no plain `walmart` or `bestbuy` engines; use the names above. Responses may still report `search_parameters.engine` as `walmart` or `wayfair`.

Amazon options: `amazon_domain` (default `amazon.com`), `delivery_location` (`au`, `br`, `ca`, `cn`, `de`, `es`, `fr`, `gb`, `in`, `jp`, `mx`, `us`), `hl`, `gl`, `zip_code`, `page`, `sort_by`, `filter_by`.

```bash
curl --get "https://ecom.webscrapingapi.com/v1" \
  --data-urlencode "api_key=$WEBSCRAPINGAPI_API_KEY" \
  --data-urlencode "engine=amazon" \
  --data-urlencode "type=product" \
  --data-urlencode "product_id=B07G9MNF3Q"
```

## Batches and async engines

For the async engines in the table above, POST to `?engine=<async engine>&type=<type>` with a JSON array body (up to 5,000 inputs). The response contains a `snapshot_id`; poll `GET ...?api_key=...&snapshot_id=<id>` every 10–30 seconds. Finished results stay available for a limited download window, so fetch them promptly.
