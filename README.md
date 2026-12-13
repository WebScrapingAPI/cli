# webscrapingapi-cli

Connect your AI agents to WebScrapingAPI in one command. Requires Node.js 20 or newer.

```bash
npx -y webscrapingapi-cli init --all --browser
```

This signs you in through your browser, finds the AI agents on this computer (Claude Code, Codex, Gemini CLI, Cursor, VS Code, Windsurf), adds the WebScrapingAPI MCP server (`https://mcp.webscrapingapi.com/mcp`) to each one and installs the `webscrapingapi` skill.

Building an app that calls the APIs?

```bash
npx -y webscrapingapi-cli setup build --browser
npx -y webscrapingapi-cli env   # writes WEBSCRAPINGAPI_API_KEY to ./.env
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

The CLI opens `app.webscrapingapi.com` in your browser and listens on `127.0.0.1` for the redirect (OAuth 2.1 with PKCE). When you approve the connection, the CLI receives an MCP token and saves it in your user config directory and each selected agent's MCP configuration. On macOS and Linux, the CLI restricts the files it writes to your user account. On Windows, access depends on your user profile's permissions. You can revoke the token with `logout` or from the MCP page in the dashboard.

Prefer not to use the CLI? Any MCP client that supports OAuth can sign in directly:

```bash
claude mcp add --transport http webscrapingapi https://mcp.webscrapingapi.com/mcp
claude mcp login webscrapingapi
```

## Development

The CLI uses `https://mcp.webscrapingapi.com/mcp` by default. For local testing, set `WEBSCRAPINGAPI_MCP_URL` to an HTTPS endpoint or a loopback HTTP address.

```bash
npm test
npm run test:package
WEBSCRAPINGAPI_MCP_URL=http://127.0.0.1:3005/mcp node bin/webscrapingapi-cli.js login
```

The source lives in the WebScrapingAPI monorepo (`apps/cli`, skills in `agent-skills/`). This repository contains the public copy and the [release workflow](https://github.com/WebScrapingAPI/cli/blob/production/RELEASING.md).

## License

MIT
