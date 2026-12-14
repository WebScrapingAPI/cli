# WebScrapingAPI CLI

Connect an AI agent to [WebScrapingAPI](https://www.webscrapingapi.com) or use the tools in your terminal. Search the web, read public pages as Markdown, retrieve structured data, ask AI assistants, automate a browser and check your credits. Requires Node.js 20 or newer.

```bash
npx -y webscrapingapi-cli init --browser
```

Complete sign-in in your browser and choose the agents to configure. The CLI adds `https://mcp.webscrapingapi.com/mcp` to those agents and installs the `webscrapingapi` skill where supported. Restart the selected agents to load the changes. Add `--all` to configure every detected agent.

For terminal use only, run `npx -y webscrapingapi-cli login` and then `npx -y webscrapingapi-cli tools` to see which tools your account can use. See [terminal commands](#use-the-apis-from-the-terminal) for examples. Requests can use credits.

Keep credentials out of chats, shell history, logs and version control. A person must complete browser sign-in.

## Supported agents

| Agent | `--agent` | Where the MCP server goes | Skill folder |
| --- | --- | --- | --- |
| Claude Code | `claude-code` | `claude mcp` (user scope) | `~/.claude/skills` |
| Codex | `codex` | `~/.codex/config.toml` | `~/.agents/skills` |
| Gemini CLI | `gemini-cli` | `~/.gemini/settings.json` | `~/.gemini/skills` |
| Cursor | `cursor` | `~/.cursor/mcp.json` | `~/.cursor/skills` |
| VS Code (Copilot) | `vscode` | User `mcp.json` | `~/.copilot/skills` |
| Windsurf | `windsurf` | `~/.codeium/windsurf/mcp_config.json` | `~/.codeium/windsurf/skills` |
| OpenCode | `opencode` | `~/.config/opencode/opencode.json` | `~/.config/opencode/skills` |
| Amp | `amp` | `~/.config/amp/settings.json` | `~/.config/agents/skills` |
| Kiro | `kiro` | `~/.kiro/settings/mcp.json` | `~/.kiro/skills` |
| Grok Build | `grok` | `~/.grok/config.toml` | none |
| Zed | `zed` | Zed `settings.json` (`context_servers`, comments kept) | none |
| Antigravity | `antigravity` | `~/.gemini/config/mcp_config.json` (`serverUrl`) | `~/.gemini/config/skills` |
| OpenClaw | `openclaw` | `openclaw mcp set`; token in `~/.openclaw/.env` | `~/.openclaw/skills` |
| Hermes Agent | `hermes` | `~/.hermes/config.yaml` (comments kept); token in `~/.hermes/.env` | `~/.hermes/skills` |

`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `GROK_HOME`, `XDG_CONFIG_HOME`, `OPENCLAW_STATE_DIR` and `HERMES_HOME` are respected. Without `--all` or `--agent`, `init` asks which detected agents to set up.

Claude, ChatGPT and other apps can use the same URL as a custom connector. See the [agent setup guides](https://docs.webscrapingapi.com/web-mcp/agents).

## Set up agents

| Command | What it does |
| --- | --- |
| `init` | Sign in, connect MCP and add the `webscrapingapi` skill (`--skip-mcp`, `--skip-skills` leave a step out) |
| `setup mcp` | Connect MCP only |
| `setup skill` | Add (or update) the `webscrapingapi` skill only |
| `setup build` | Add the `webscrapingapi-build` skill, for agents that write code calling the APIs (signs in first) |
| `setup defaults` | Turn off Claude Code's `WebFetch`/`WebSearch` and Codex's web search for the selected agents. Use `--undo` to reverse the CLI's changes |
| `env` | Write `WEBSCRAPINGAPI_API_KEY` to `./.env`, for code you build |

`--project` (with `init` or `setup mcp`) writes the server into the current folder's config instead (`.mcp.json`, `.codex/config.toml`, `.gemini/settings.json`, `.cursor/mcp.json`, `.vscode/mcp.json`). The entry contains only the URL. Each teammate signs in through the browser on first use. Check the rest of the file for existing credentials before committing it.

Building an app that calls the APIs?

```bash
npx -y webscrapingapi-cli setup build --browser
npx -y webscrapingapi-cli env   # writes WEBSCRAPINGAPI_API_KEY to ./.env
```

## Use the APIs from the terminal

Every command runs through the MCP server with your sign-in, so it can do what your account can.

```bash
npx -y webscrapingapi-cli search "best web scraping api" --limit 5
npx -y webscrapingapi-cli search "coffee in Lisbon" --engine google_maps
npx -y webscrapingapi-cli read https://example.com --render
npx -y webscrapingapi-cli read https://example.com --extract '{"title":"h1","price":".price"}'
npx -y webscrapingapi-cli data amazon --type product --param product_id=B07G9MNF3Q
npx -y webscrapingapi-cli ask chatgpt "best CRM for startups"
npx -y webscrapingapi-cli browse https://example.com --action '{"action":"click","selector":"a"}' --screenshot page.png
npx -y webscrapingapi-cli usage
```

| Command | What it does |
| --- | --- |
| `search <query>` | Web search. `--engine bing\|duckduckgo\|yandex\|google_maps\|google_hotels\|google_flights\|google_trends\|google_reverse_image`, `--country`, `--limit`, `--param key=value` |
| `read <url>` | A page as Markdown. `--render`, `--backend browser-api`, `--format html\|links`, `--extract '{"title":"h1"}'` (or `@rules.json`), `--country` |
| `data <engine>` | Structured data from the Data API, e.g. `data amazon --type product --param product_id=B07G9MNF3Q`. `--input <json>` for engines that take a list. Waits for async jobs unless `--no-wait` |
| `ask <model> <prompt>` | Ask `chatgpt`, `gemini`, `perplexity`, `copilot` or `google_ai_mode`; prints the answer and its sources. `--no-web-search` (ChatGPT) |
| `job <job_id>` | The result of a `data` or `ask` job that was still running (`--wait` to wait for it) |
| `browse <url>` | Drive a real browser with `--action '{"action":"click","selector":"a"}'` (repeatable) or `--actions <json array>`, `--wait-for-css`, `--wait-for <ms>`, `--device mobile`, `--screenshot page.png`, `--full-page` |
| `usage` | Credits left and this period's usage |
| `tools` | The MCP tools your account can use |

Long pages and large results are read to the end (up to `--max-chunks`, default 100). `-o <file>` writes the result to a file and `--json` prints the full JSON result. The CLI returns 0 for success, 1 for failure and 2 for invalid service arguments. It sends errors to stderr.

## Account

| Command | What it does |
| --- | --- |
| `login` | Sign in through the browser. `--no-browser` prints the link (for SSH), `--api-key -` reads a shared API key or dashboard MCP token from stdin. Prefer stdin over command-line arguments to keep secrets out of shell history |
| `logout` | Clear the saved CLI sign-in and request revocation for browser sign-ins |
| `status` | Sign-in, credits left, detected agents, and skills that need updating |
| `version` | Print the version (also `--version`) |

Run `npx -y webscrapingapi-cli --help` for all setup and service options.

### Sign in over SSH

Run `login --no-browser` on the remote host. In a second terminal on your local computer, run the printed SSH command with your username and host. Keep it running while you open the sign-in link in your local browser. Close the forwarding session once the CLI confirms sign-in.

### Environment variables

| Variable | Use |
| --- | --- |
| `WEBSCRAPINGAPI_API_KEY` | A shared API key (`sk-wsa-…` or legacy `cpm_…`) for service commands. Per-product keys are ignored. |
| `WEBSCRAPINGAPI_MCP_TOKEN` | An MCP token from the dashboard, for accounts without a shared key |
| `WEBSCRAPINGAPI_MCP_URL` | Optional override for local development. Use only a trusted server. Saved credentials are scoped to the exact MCP URL. |

Environment credentials take precedence over a saved sign-in. If both variables are set, the MCP token takes priority.

## How sign-in works

The CLI opens `app.webscrapingapi.com` in your browser and listens on `127.0.0.1` for the redirect (OAuth 2.1 with PKCE). When you approve the connection, the CLI receives an MCP token for your account.

- The CLI saves credentials in your user config directory. User-level agent setup also writes credentials to the selected agents. On macOS and Linux, the CLI restricts private files it writes to your user account. On Windows, access depends on your user profile permissions.
- Hermes Agent and OpenClaw read secrets from their own `.env` files. The token goes there (as `WEBSCRAPINGAPI_MCP_BEARER`), and the MCP entry refers to it as `${WEBSCRAPINGAPI_MCP_BEARER}`, so the token never appears in a config file or a command line. Restart a running OpenClaw gateway so it reads the new `.env`.
- Zed's and Hermes Agent's config files keep your comments and other settings; the CLI edits only its own entry. Running `init` again replaces that entry instead of adding a second one.
- `logout` clears the saved CLI sign-in and requests revocation of the browser sign-in. Agent configurations and environment variables stay in place. Shared API keys and dashboard tokens remain valid until you rotate or revoke them in the dashboard.

Prefer not to use the CLI? Any MCP client that supports OAuth can sign in directly:

```bash
claude mcp add --transport http webscrapingapi https://mcp.webscrapingapi.com/mcp
claude mcp login webscrapingapi
```

## Troubleshooting

| Problem | Fix |
| --- | --- |
| An agent wasn't found | Run it once so it creates its config folder, or name it with `--agent <id>` |
| `could not read … Add the server by hand` | The config file has something the CLI won't rewrite safely (invalid JSON, an unusual TOML form). It left the file untouched; add the entry by hand from the [agent guide](https://docs.webscrapingapi.com/web-mcp/agents) |
| Tools don't appear after `init` | Restart the agent (or reload its MCP servers) |
| `AUTHENTICATION_FAILED` / 401 | Check your sign-in. Run `login` to refresh it, then `init` for agents that need to reconnect |
| Claude Code skips MCP setup inside a session | Run `npx -y webscrapingapi-cli setup mcp --agent claude-code` in a terminal outside Claude Code. The CLI passes the credential through stdin to keep it off the command line |
| Windows: Claude Code or OpenClaw skipped | Their commands are `.cmd` shims the CLI won't pass a token through; it prints the command to run instead |

## Development

```bash
npm ci
npm test
npm run test:package
```

See the [CLI guide](https://docs.webscrapingapi.com/web-mcp/cli) and [release workflow](https://github.com/WebScrapingAPI/cli/blob/production/RELEASING.md).

## License

MIT
