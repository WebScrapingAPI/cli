# Connecting WebScrapingAPI

Load this when the WebScrapingAPI tools are missing, a call returns `AUTHENTICATION_FAILED` or HTTP 401, or the user asks how to connect an agent.

## Check first

- If tools named `web_search`, `web_read` or `account_usage` are available, you are connected. Call `account_usage` to confirm (it is free).
- If you can run shell commands, `npx -y webscrapingapi-cli status` shows the sign-in, credits left, the agents on this computer and skills that need updating.

## Connect (the user runs this)

```bash
npx -y webscrapingapi-cli init --browser
```

It opens the browser to sign in (or create a free account), adds the MCP server to the selected agents and installs this skill. A human must complete the sign-in: never create accounts, approve connections or type passwords on anyone's behalf. Suggest the command and let the user run it, or run it only if they ask you to. Then the agent must be restarted (or the MCP servers reloaded) before the tools appear.

- Use `--agent <id>` for one agent (repeatable). Use `--all` only when connecting every detected agent. IDs: `claude-code`, `codex`, `gemini-cli`, `cursor`, `vscode`, `windsurf`, `opencode`, `amp`, `kiro`, `grok`, `zed`, `antigravity`, `openclaw`, `hermes`.
- No browser on this machine (SSH): add `--no-browser`; the user opens the printed link elsewhere.
- Requires Node.js 20 or newer.

## Connect by hand

The server is `https://mcp.webscrapingapi.com/mcp` (Streamable HTTP).

| Client | Command or config |
| --- | --- |
| Claude Code | `claude mcp add --transport http --scope user webscrapingapi https://mcp.webscrapingapi.com/mcp`, then `claude mcp login webscrapingapi` |
| Codex | `codex mcp add webscrapingapi --url https://mcp.webscrapingapi.com/mcp`, then `codex mcp login webscrapingapi` |
| Cursor | `~/.cursor/mcp.json`: `{"mcpServers":{"webscrapingapi":{"url":"https://mcp.webscrapingapi.com/mcp"}}}`, then sign in from Cursor's MCP settings |
| VS Code | User `mcp.json`: `{"servers":{"webscrapingapi":{"type":"http","url":"https://mcp.webscrapingapi.com/mcp"}}}`, then allow authentication |
| Gemini CLI | `~/.gemini/settings.json`: `{"mcpServers":{"webscrapingapi":{"httpUrl":"https://mcp.webscrapingapi.com/mcp","timeout":90000}}}`, then `/mcp auth webscrapingapi` |
| Claude app | Settings → Connectors → Add custom connector, with the URL above |
| Other clients | The URL above; OAuth sign-in if the client supports it, otherwise the header `Authorization: Bearer <MCP token>` with a token from https://app.webscrapingapi.com/mcp |

Per-agent pages with exact file paths: https://docs.webscrapingapi.com/web-mcp/agents

## No MCP, but a shell

The CLI runs the same tools from the terminal with the user's sign-in. See [../references/cli.md](../references/cli.md).

## Authentication errors are terminal

An `AUTHENTICATION_FAILED`, HTTP 401, `ENTITLEMENT_DENIED` or `QUOTA_EXCEEDED` result will not change if you retry the same call. Check once (`account_usage`, or `status` in a shell), tell the user what is blocking, and stop. To reconnect, the user runs the `init` command above again for the intended agents.
