---
name: webscrapingapi
description: Search the web and read public web pages with WebScrapingAPI through its hosted MCP server (tools web_search, web_read, web_read_more). Use when the user asks you to look something up online, read or summarise a URL, compare sources, or get data from a website with WebScrapingAPI, or to connect WebScrapingAPI to an AI agent.
---

# WebScrapingAPI for AI agents

WebScrapingAPI gives you live web search and readable page content through a hosted MCP server: `https://mcp.webscrapingapi.com/mcp` (Streamable HTTP). Requests run on the user's WebScrapingAPI account.

## Tools

| Tool | Use it to | Inputs |
| --- | --- | --- |
| `web_search` | Find sources for a question | `query` (required), `country` (2-letter code), `limit` (1–10, default 5) |
| `web_read` | Read one page as Markdown | `url` (required), `country`, `render_js` (true for JavaScript-heavy pages), `backend` (`web-scraping-api` or `browser-api`; leave unset to let the server choose) |
| `web_read_more` | Continue a long page | `source_id` and `cursor` from the previous `web_read` result |

`web_read` returns `title`, `final_url`, `markdown`, `content_thin`, `truncated` and `next_cursor`. When `truncated` is true, call `web_read_more` with the `next_cursor`; continuing costs nothing extra. When `content_thin` is true, retry once with `render_js: true`.

## How to work

1. Search with `web_search`, pick the most relevant and authoritative results, then read them with `web_read`. Don't answer from snippets alone when the user needs facts from the page.
2. Cite the pages you used (title and `final_url`).
3. Read only what the task needs. Every search and read uses the account's plan and balance; ask before large or repeated jobs (for example, reading hundreds of pages).
4. Only collect public data and respect each site's terms.

## If the tools are not available

The user needs to connect WebScrapingAPI once. Suggest the line for their client and let them run it:

- Any supported agent on this computer (Claude Code, Codex, Gemini CLI, Cursor, VS Code, Windsurf): `npx -y github:webscrapingapi/cli init --all --browser`
- Claude Code: `claude mcp add --transport http webscrapingapi https://mcp.webscrapingapi.com/mcp`, then `claude mcp login webscrapingapi`
- Other MCP clients: add the server URL above; the client opens a browser to sign in to WebScrapingAPI on first use.

Signing in creates an account at https://app.webscrapingapi.com/register if the user has none. A human must complete sign-up; never create accounts on anyone's behalf.

## Rules

- Never print, log or repeat a token or API key, and never ask the user to paste one into the chat.
- Never put a token or API key in a URL.
- If a tool returns `AUTHENTICATION_FAILED`, ask the user to sign in again (`claude mcp login webscrapingapi` or `npx -y github:webscrapingapi/cli init --all --browser`, which reconnects every agent). If it returns `ENTITLEMENT_DENIED` or `QUOTA_EXCEEDED`, tell the user their plan or balance doesn't cover the request and point them to https://app.webscrapingapi.com. On `RATE_LIMITED`, wait `retry_after_seconds` before retrying.

## Building code instead?

If the user wants code that calls WebScrapingAPI from their own app (Scraper API, SERP API, Data API, Browser API), use the `webscrapingapi-build` skill.
