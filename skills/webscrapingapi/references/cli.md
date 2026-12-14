# WebScrapingAPI CLI

The npm package `wsa-cli` requires Node.js 20 or newer. Use the CLI when shell access is appropriate. Check the intended account and available engines first.

```bash
npx -y wsa-cli@latest status
npx -y wsa-cli@latest tools --json
```

`status` reports the local sign-in and tries to check credits. `tools --json` lists the server's tools and input schemas. The agent's MCP connection can have different permissions.

## Sign in

Use `npx -y wsa-cli@latest login` for browser sign-in. The user completes authentication. For agent configuration see [targeted setup](../rules/connect.md).

For service commands and `status`, the CLI checks `WEBSCRAPINGAPI_MCP_TOKEN`, then `WEBSCRAPINGAPI_API_KEY` (eligible shared key), then the saved sign-in for the same MCP URL. Per-product keys are for API integrations. Check any `WEBSCRAPINGAPI_MCP_URL` override before sending credentials.

For automation, use a private environment variable or pass an MCP token or shared key from a secret manager to `npx -y wsa-cli@latest login --api-key -` on standard input. This login saves the credential. Never put secrets in command arguments. `npx -y wsa-cli@latest logout` clears the saved sign-in and attempts browser token revocation. Agent settings, environment variables, dashboard tokens and shared keys remain separate.

## Choose a command

Run only the commands needed and authorized. Examples assume a POSIX shell and a supported engine. For `job`, set `JOB_ID` to the exact returned ID. The screenshot example writes a local file.

```bash
npx -y wsa-cli@latest search "Mozilla Readability documentation" --country us --limit 5
npx -y wsa-cli@latest search "coffee shops in Austin" --engine google_maps --param type=search
npx -y wsa-cli@latest read "https://example.com/" --json
npx -y wsa-cli@latest read "https://example.com/" --extract '{"title":"h1"}'
npx -y wsa-cli@latest data amazon --type product --param product_id=B07G9MNF3Q
npx -y wsa-cli@latest ask chatgpt "How does a solar eclipse occur?" --no-web-search --no-wait --json
npx -y wsa-cli@latest job "$JOB_ID" --wait
npx -y wsa-cli@latest browse "https://example.com/" --wait-for-css h1 --screenshot page.png
npx -y wsa-cli@latest usage
```

- Plain Google search uses `web_search`. Other engines or `--param` use `serp_search`. Repeat `--param` for different fields. For batch data use `--input` with JSON.
- For `read`, use `--render` when needed. Choose `--format html`, `--format links` or `--extract` separately. `--backend browser-api` always renders.
- `data` and `ask` poll running jobs every 15 seconds for about 10 minutes unless given `--no-wait`. `job` checks once unless given `--wait`. Keep the ID if waiting ends early.
- The CLI follows captures up to `--max-chunks` (default 100). Check `complete` for Markdown `read --json`. Incomplete structured results raise an error. Browser output can stop at the limit without warning. Verify screenshot contents since the filename doesn't set the image format.
- `--json` gives machine-readable output. `-o` writes to a file. Choose trusted paths and protect private data. See [security guidance](../rules/security.md) and [error handling](errors.md).
