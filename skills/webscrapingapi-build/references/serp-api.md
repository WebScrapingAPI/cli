# SERP API

Send GET to `https://serpapi.webscrapingapi.com/v2` with `api_key`, `engine` and the engine's inputs. Pass the original query to the URL builder. Engine-specific parameters are validated separately.

| Engine | Input |
| --- | --- |
| `google`, `bing`, `duckduckgo`, `yandex`, `google_trends`, `google_flights` | `q` |
| `google_hotels` | `type=search` with `q`, or `type=place` with `pid` |
| `google_maps` | `type=search` with `q`, or `type=place` with `data` |
| `google_reverse_image` | `url` |
| `google_async` | `q` for a background Google search |

For a standard Google search use `engine=google`, `q` and `response=json`. Check `organic` and `organic_results` for ranked results. Handle a missing section without assuming that every engine uses the Google response shape. Where supported, `response=html` returns raw HTML in `result`. For AI prompt results see the [Data API](data-api.md).

## Async Google search

1. Submit once on the SERP endpoint with `engine=google_async`. Save `snapshot_id` or, if absent, `response_id`.
2. Retrieve with GET on the **snapshot endpoint** `https://ecom.webscrapingapi.com/v1`. Use the same `api_key`, the saved ID as `snapshot_id`, and `type=serp`. Omit `engine` and `q`.
3. Check for pending or failed status before parsing results. Follow the [polling limits](errors.md).

See [Google Search](https://docs.webscrapingapi.com/google-search-api/google-search-engines/google-search-api) and [Google async retrieval](https://docs.webscrapingapi.com/google-search-api/google-search-engines/google-search-api-async).
