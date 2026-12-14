# Connect WebScrapingAPI

## Check the active connection

Find WebScrapingAPI in the client's MCP server list. Inspect its tools and schemas (`tools/list`), including the allowed `engine` and `backend` values. An absent tool can reflect account permissions. If available, `account_usage` checks usage for this connection for free.

Installing the skill alone doesn't connect MCP. A [CLI](../references/cli.md) sign-in can use a different account from the agent. Change settings only when the user requests setup.

## Choose one connection method

Use `https://mcp.webscrapingapi.com/mcp` over Streamable HTTP. Set the tool timeout above 60 seconds. A page visit can return HTTP 405. Verify the connection through the MCP client.

- **OAuth** — Add the URL in the intended client's MCP settings. The user signs in, checks the account and approves the `mcp` scope. The account's active products determine access.
- **Cursor plugin** — The account owner creates a dedicated [MCP token](https://app.webscrapingapi.com/mcp). The user enters it in the plugin's private `WEBSCRAPINGAPI_MCP_TOKEN` setting.
- **Other bearer clients** — Use the client's private secret setting for the `Authorization` header with the `Bearer` scheme. Prefer a dedicated MCP token. Eligible shared API keys also work. Per-product API keys cannot authenticate to MCP.

Leave account creation, passwords and approvals to the user. Never ask for secrets in chat.

## Target one agent with the CLI

With Node.js 20 or newer, choose just the requested operation. These examples target Codex.

| Task | Command |
| --- | --- |
| Sign in to the CLI only | `npx -y wsa-cli@latest login` |
| Connect the agent only | `npx -y wsa-cli@latest setup mcp --agent codex` |
| Add or update this skill only | `npx -y wsa-cli@latest setup skill --agent codex` |
| Sign in again, connect MCP and install this skill | `npx -y wsa-cli@latest init --agent codex --browser` |
| Add the URL only in the current project | `npx -y wsa-cli@latest setup mcp --agent codex --project` |

User-level MCP setup can save a bearer credential in the agent's private configuration. Project setup writes the URL only for `claude-code`, `codex`, `gemini-cli`, `cursor` and `vscode`. Each user signs in through their own client.

Repeat `--agent` for specific clients. Other supported IDs are `windsurf`, `opencode`, `amp`, `kiro`, `grok`, `zed`, `antigravity`, `openclaw` and `hermes`. Grok and Zed support MCP setup only. Use `--all` only on an explicit request to configure every detected agent. Avoid the CLI's `--yes` flag without a specific target.

For SSH, use `npx -y wsa-cli@latest login --no-browser` and follow the printed loopback forwarding instructions before opening the private link. After setup check for skipped steps, reload the agent and inspect its tools again. See [agent guides](https://docs.webscrapingapi.com/web-mcp/agents) and [error handling](../references/errors.md).
