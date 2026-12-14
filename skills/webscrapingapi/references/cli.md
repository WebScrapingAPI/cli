# Using WebScrapingAPI from a shell

When you can run shell commands but have no WebScrapingAPI MCP tools, the CLI calls the same tools with the user's sign-in. It needs Node.js 20 or newer. Check the sign-in first:

```bash
npx -y webscrapingapi-cli status
```

If it is not signed in, the user runs `npx -y webscrapingapi-cli login` (a browser sign-in only a human can complete).

| Task | Command |
| --- | --- |
| Web search | `npx -y webscrapingapi-cli search "query" --limit 5 [--country us]` |
| Other engines | `... search "coffee in Lisbon" --engine google_maps` (`bing`, `duckduckgo`, `yandex`, `google_hotels`, `google_flights`, `google_trends`, `google_reverse_image`; `--param key=value`) |
| Read a page | `... read "https://example.com" [--render] [--format html\|links] [--extract '{"title":"h1"}']` |
| Structured data | `... data amazon --type product --param product_id=B07G9MNF3Q` (`--input '[{...}]'` for list engines) |
| Ask an AI assistant | `... ask perplexity "best CRM for startups"` |
| Real browser | `... browse "https://example.com" --action '{"action":"click","selector":"a"}' --wait-for-css main --screenshot page.png` |
| A running job | `... job <job_id> --wait` |
| Credits | `... usage` |
| Available tools | `... tools` |

- `--json` prints the full JSON result; use it when you parse the output.
- `-o <file>` writes the result to a file. For long pages, write to a file and read only the parts you need, rather than loading everything into context.
- Long pages are read to the end automatically; `data` and `ask` wait for jobs unless `--no-wait`.
- Exit code `0` success, `1` failure, `2` wrong usage; errors go to stderr.
- Always quote URLs and JSON arguments.
