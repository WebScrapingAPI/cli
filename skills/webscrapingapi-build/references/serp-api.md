# SERP API

`GET https://serpapi.webscrapingapi.com/v2` with `api_key` and `engine`. Parameters an engine doesn't accept return `Parameter '<name>' not allowed.`

| Engine | Required input |
| --- | --- |
| `google`, `bing`, `duckduckgo`, `yandex`, `google_trends`, `google_flights` | `q` |
| `google_async` | `q` (returns a `response_id`; see below) |
| `google_hotels` | `type=search` with `q`, or `type=place` with `pid` |
| `google_maps` | `type=search` with `q`, or `type=place` with `data` |
| `google_maps_reviews` | `fid` |
| `google_reverse_image` | `url` |

Only these engines are supported.

`response=json` returns parsed JSON where the engine supports it; `response=html` returns raw HTML in `result`. Organic results are in `organic` (some responses use `organic_results`); check both.

```bash
curl --get "https://serpapi.webscrapingapi.com/v2" \
  --data-urlencode "api_key=$WEBSCRAPINGAPI_API_KEY" \
  --data-urlencode "engine=google" \
  --data-urlencode "q=coffee" \
  --data-urlencode "response=json" \
  --data-urlencode "device=desktop"
```

Async: submit with `engine=google_async`, then poll with `snapshot_id=<response_id>&type=serp`. Async also accepts `device` (`mobile`, `tablet`), `response=json` and `country`.

Answers from AI assistants (ChatGPT) are a Data API engine (`chatgpt_async`), not a SERP engine.
