# Workflows

Recipes for common tasks. Each step names the tool; the same steps work with the CLI (see [cli.md](cli.md)).

## Answer a question with cited sources

1. `web_search` with a focused query (add `country` if geography matters).
2. Pick 2–5 relevant, preferably primary sources from `results`. Skip duplicates and obvious content farms.
3. `web_read` each one. Continue with `web_read_more` while `truncated` is true and the answer may be further down.
4. If `content_thin` is true, retry that URL once with `render_js: true`, or use another source.
5. Answer from what you read, linking each claim to `final_url` (or `requested_url`). Say when the sources disagree or don't cover something.
6. Check dates on the page when freshness matters: `retrieved_at` is when you fetched it, not when it was published.

## Read a page you already have

Call `web_read` with the URL directly; no search needed. For only a few fields, use `extract_rules`. For a list of links to follow, use `format: "links"`.

## Product, listing or review data

1. If the site has a Data API engine (Amazon, eBay, Walmart, Target, Home Depot, Lowe's, Booking.com and others: check `data_fetch`'s `engine` list), use `data_fetch`. It returns parsed JSON.
2. Otherwise use `web_read` with `extract_rules` for the fields you need.
3. For many items, ask the user before running dozens of calls; batch engines take up to 100 `inputs` in one call.

## Local businesses, travel and trends

Use `serp_search`: `google_maps` for places (then `params: {"type":"place","data":"..."}` for one place's details), `google_hotels`, `google_flights`, or `google_trends` (`params: {"geo":"US","date":"..."}`).

## What do AI assistants say about a brand or topic?

1. `ai_ask` the same prompt to each engine the user cares about (`chatgpt`, `gemini`, `perplexity`, `copilot`, `google_ai_mode`).
2. Each call usually returns a `job_id` with `status: "running"`. Call `job_status` for each every 10–30 seconds until it returns the answer.
3. Compare the answers and their cited sources. Report them as what each assistant said, not as facts.

## Pages that need clicks, typing or scrolling

Use `browser_interact` with `actions` (up to 25 steps), then `wait_for_css` for the element that shows the result. Ask for `screenshot: true` when the user needs to see the page. Use it only when `web_read` (with `render_js`) can't get the content: it costs more.

## Before a large job

Call `account_usage` (free). Estimate the calls the job needs, tell the user what it will use, and ask before going ahead when it is more than a handful.
