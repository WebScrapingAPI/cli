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

1. Submit once on the SERP endpoint with `engine=google_async` and `q`. Save `snapshot_id` or, if absent, `response_id`. Check for an accepted job even on an HTTP error. If acceptance is uncertain, stop and follow [recovery rules](errors.md).
2. Switch to GET on the **snapshot endpoint** `https://ecom.webscrapingapi.com/v1`. Use the original SERP key as `api_key`, the saved ID as `snapshot_id` and `type=serp`. Omit `engine` and `q`. Repeating the original search starts another job.
3. If the job is pending, poll that same snapshot within the [polling limits](errors.md). Stop on failure or completed results.

See [Google Search](https://docs.webscrapingapi.com/google-search-api/google-search-engines/google-search-api) and [Google async retrieval](https://docs.webscrapingapi.com/google-search-api/google-search-engines/google-search-api-async).
