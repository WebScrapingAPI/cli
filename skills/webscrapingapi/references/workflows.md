# Research workflows

Start with the session's [tool schemas](tools.md). If supported, the MCP resource `wsa://guides/web-research` provides guidance and the `web_research` prompt accepts a `question` of 1–4,096 characters.

## Answer a question with sources

1. Read a supplied public URL directly with `web_read`. Otherwise use `web_search` and select authoritative primary sources. Use the same `country` for search and reading when relevant.
2. Check the title, final destination and content. Follow `web_read_more` for needed evidence. If `content_thin` is true after a static `web-scraping-api` read and rendering could help, allow at most one more metered read with `render_js: true` within budget. For already rendered pages, look for another source.
3. Link claims to safe `final_url` values, falling back to `requested_url`. Verify dates in the content. `retrieved_at` only tells when the service fetched it. Disclose conflicting evidence, inaccessible pages, snippets and incomplete captures.

## Collect structured records

Use `serp_search` for places, travel, trends or full search results. For a supported retailer or listing site, use `data_fetch` with the exact engine and inputs. For page fields use `web_read` with `extract_rules`. For public links use `format: "links"`.

Check `account_usage` if available before large batches. Agree on scope and cost. Compare returned rows with the requested items. Inspect arrays and `result` or `results` for individual errors. Report successful, failed and missing records separately. Avoid repeating a whole batch to recover missing rows.

## Follow a pending job

Use `job_status` with the returned `job_id` every 10–30 seconds until a result, failure or agreed deadline. Continue large results with `web_read_more`. If polling stops early, retain the job ID and report that the result is pending. See [error handling](errors.md).

## Compare AI answers

For each explicitly requested engine, use `ai_ask` with the authorized prompt. Separate assistant statements from independently verified claims. Inspect cited URLs before opening them. Label missing answers and citations.

## Interact with a public page

Use `browser_interact` for required steps or screenshots. Confirm selectors from the page and limit actions to the user's request. Wait for a meaningful result with `wait_for_css`. Check the final text and any returned images before reporting success. Follow the [security guidance](../rules/security.md).
