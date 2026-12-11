# webscrapingapi-cli

Connect your AI agents to WebScrapingAPI in one command.

```bash
npx -y github:webscrapingapi/cli init --all --browser
```

This signs you in through your browser, finds the AI agents on this computer (Claude Code, Codex, Gemini CLI, Cursor, VS Code, Windsurf), adds the WebScrapingAPI MCP server (`https://mcp.webscrapingapi.com/mcp`) to each one and installs the `webscrapingapi` skill.

Building an app that calls the APIs?

```bash
npx -y github:webscrapingapi/cli setup build --browser
npx -y github:webscrapingapi/cli env   # writes WEBSCRAPINGAPI_API_KEY to ./.env
```

## Commands

| Command | What it does |
| --- | --- |
| `init` | Sign in, connect MCP and add the `webscrapingapi` skill |
| `setup mcp` | Connect MCP only |
| `setup skill` | Add the `webscrapingapi` skill only |
| `setup build` | Add the `webscrapingapi-build` skill (signs in first) |
| `env` | Write `WEBSCRAPINGAPI_API_KEY` to `./.env` |
| `login` / `logout` | Sign in through the browser / sign out and revoke this computer's token |
| `status` | Show sign-in state and detected agents |

Options: `--all`, `--agent <id>` (repeatable), `--browser`, `--yes`, `--help`.

## How sign-in works

The CLI opens `app.webscrapingapi.com` in your browser and listens on `127.0.0.1` for the redirect (OAuth 2.1 with PKCE). You approve the connection there; the CLI receives an MCP token for your account. The token is written into each agent's user-level MCP configuration and saved in your user config directory with owner-only file permissions. `logout` revokes it. You can also revoke it from the MCP page in the dashboard.

Prefer not to use the CLI? Any MCP client that supports OAuth can sign in directly:

```bash
claude mcp add --transport http webscrapingapi https://mcp.webscrapingapi.com/mcp
claude mcp login webscrapingapi
```

## Other MCP servers

`WEBSCRAPINGAPI_MCP_URL` points the CLI at another MCP server, for example a staging one:

```bash
WEBSCRAPINGAPI_MCP_URL=https://mcp-staging.webscrapingapi.com/mcp npx -y github:webscrapingapi/cli status
```

## Development

```bash
npm test
WEBSCRAPINGAPI_MCP_URL=http://127.0.0.1:3005/mcp node bin/webscrapingapi-cli.js status
```

The source lives in the WebScrapingAPI monorepo (`apps/cli`, skills in `agent-skills/`); this repository is its published copy. Requires Node.js 20 or newer.

## License

MIT
