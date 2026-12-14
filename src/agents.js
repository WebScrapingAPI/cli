import { execFile } from "node:child_process"
import { stat } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

import { TOKEN_REFERENCE, writeJsoncServer, writeTokenEnv, writeYamlServer } from "./configFormats.js"
import { isMcpToken, isSharedApiKey, validateMcpUrl } from "./credentials.js"
import { exists, readText, writePrivateFile } from "./files.js"

export const SERVER_NAME = "webscrapingapi"

function appData(home, platform, env = process.env) {
	if(platform === "darwin") return path.join(home, "Library", "Application Support")
	if(platform === "win32") return env.APPDATA || path.join(home, "AppData", "Roaming")
	return env.XDG_CONFIG_HOME || path.join(home, ".config")
}

/** ~/.config on every OS: where OpenCode and Amp keep their user settings. */
function xdg(home, env = process.env) {
	return env?.XDG_CONFIG_HOME || path.join(home, ".config")
}

const claudeHome = ({ home, env }) => env?.CLAUDE_CONFIG_DIR || path.join(home, ".claude")
const grokHome = ({ home, env }) => env?.GROK_HOME || path.join(home, ".grok")
const codexHome = ({ home, env }) => env?.CODEX_HOME || path.join(home, ".codex")
const hermesHome = ({ home, env }) => env?.HERMES_HOME || path.join(home, ".hermes")
const openClawState = ({ home, env }) => env?.OPENCLAW_STATE_DIR || path.join(env?.OPENCLAW_HOME || home, ".openclaw")

/** Zed's config directory, as Zed computes it (crates/paths): ~/.config/zed on macOS too. */
function zedConfig({ home, platform, env }) {
	if(platform === "win32") return path.join(env?.APPDATA || path.join(home, "AppData", "Roaming"), "Zed")
	if(platform === "linux" || platform === "freebsd") return path.join(env?.FLATPAK_XDG_CONFIG_HOME || env?.XDG_CONFIG_HOME || path.join(home, ".config"), "zed")
	return path.join(home, ".config", "zed")
}

const header = (token) => ({ Authorization: `Bearer ${token}` })

/**
 * Agents we can connect. `markers` detect an install; `skillsDir` is where the
 * agent reads skills (the paths the open `skills` CLI uses), or null when it has none.
 * `project` writes a URL-only entry into the current folder: the agent signs in itself (OAuth), so no token lands in a repository.
 */
export const AGENTS = Object.freeze([
	{
		id: "claude-code", name: "Claude Code", command: "claude",
		markers: (context) => [claudeHome(context)],
		skillsDir: (context) => path.join(claudeHome(context), "skills"),
		mcp: { kind: "claude" },
		project: { kind: "json", key: ["mcpServers"], file: ({ cwd }) => path.join(cwd, ".mcp.json"), entry: (url) => ({ type: "http", url }) },
	},
	{
		id: "codex", name: "Codex", command: "codex",
		markers: (context) => [codexHome(context)],
		skillsDir: ({ home }) => path.join(home, ".agents", "skills"),
		mcp: { kind: "toml", headersKey: "http_headers", extra: ["tool_timeout_sec = 90"], file: (context) => path.join(codexHome(context), "config.toml") },
		project: { kind: "toml", file: ({ cwd }) => path.join(cwd, ".codex", "config.toml") },
	},
	{
		id: "gemini-cli", name: "Gemini CLI", command: "gemini",
		markers: ({ home }) => [path.join(home, ".gemini")],
		skillsDir: ({ home }) => path.join(home, ".gemini", "skills"),
		mcp: { kind: "json", key: ["mcpServers"], file: ({ home }) => path.join(home, ".gemini", "settings.json"), entry: (url, token) => ({ httpUrl: url, headers: header(token), timeout: 90000 }) },
		project: { kind: "json", key: ["mcpServers"], file: ({ cwd }) => path.join(cwd, ".gemini", "settings.json"), entry: (url) => ({ httpUrl: url, timeout: 90000 }) },
	},
	{
		id: "cursor", name: "Cursor",
		markers: ({ home }) => [path.join(home, ".cursor")],
		skillsDir: ({ home }) => path.join(home, ".cursor", "skills"),
		mcp: { kind: "json", key: ["mcpServers"], file: ({ home }) => path.join(home, ".cursor", "mcp.json"), entry: (url, token) => ({ url, headers: header(token) }) },
		project: { kind: "json", key: ["mcpServers"], file: ({ cwd }) => path.join(cwd, ".cursor", "mcp.json"), entry: (url) => ({ url }) },
	},
	{
		id: "vscode", name: "VS Code", command: "code",
		markers: ({ home, platform, env }) => [path.join(appData(home, platform, env), "Code", "User")],
		skillsDir: ({ home }) => path.join(home, ".copilot", "skills"),
		mcp: { kind: "json", key: ["servers"], file: ({ home, platform, env }) => path.join(appData(home, platform, env), "Code", "User", "mcp.json"), entry: (url, token) => ({ type: "http", url, headers: header(token) }) },
		project: { kind: "json", key: ["servers"], file: ({ cwd }) => path.join(cwd, ".vscode", "mcp.json"), entry: (url) => ({ type: "http", url }) },
	},
	{
		id: "windsurf", name: "Windsurf",
		markers: ({ home }) => [path.join(home, ".codeium", "windsurf")],
		skillsDir: ({ home }) => path.join(home, ".codeium", "windsurf", "skills"),
		mcp: { kind: "json", key: ["mcpServers"], file: ({ home }) => path.join(home, ".codeium", "windsurf", "mcp_config.json"), entry: (url, token) => ({ serverUrl: url, headers: header(token) }) },
	},
	{
		id: "opencode", name: "OpenCode", command: "opencode",
		markers: ({ home, env }) => [path.join(xdg(home, env), "opencode")],
		skillsDir: ({ home, env }) => path.join(xdg(home, env), "opencode", "skills"),
		mcp: { kind: "opencode", file: ({ home, env }) => path.join(xdg(home, env), "opencode", "opencode.json") },
	},
	{
		id: "amp", name: "Amp", command: "amp",
		markers: ({ home, env }) => [path.join(xdg(home, env), "amp")],
		// Amp reads ~/.config/agents/skills first (and ~/.agents/skills).
		skillsDir: ({ home, env }) => path.join(xdg(home, env), "agents", "skills"),
		mcp: { kind: "json", key: ["amp.mcpServers"], file: ({ home, env }) => path.join(xdg(home, env), "amp", "settings.json"), entry: (url, token) => ({ url, headers: header(token) }) },
	},
	{
		id: "kiro", name: "Kiro", command: "kiro-cli",
		markers: ({ home }) => [path.join(home, ".kiro")],
		skillsDir: ({ home }) => path.join(home, ".kiro", "skills"),
		mcp: { kind: "json", key: ["mcpServers"], file: ({ home }) => path.join(home, ".kiro", "settings", "mcp.json"), entry: (url, token) => ({ url, headers: header(token) }) },
	},
	{
		id: "grok", name: "Grok Build", command: "grok",
		markers: (context) => [grokHome(context)],
		skillsDir: null,
		mcp: { kind: "toml", headersKey: "headers", extra: [], file: (context) => path.join(grokHome(context), "config.toml") },
	},
	{
		id: "zed", name: "Zed", command: "zed",
		markers: (context) => [zedConfig(context)],
		skillsDir: null,
		// settings.json allows comments: edited in place, comments kept.
		mcp: { kind: "jsonc", key: ["context_servers"], file: (context) => path.join(zedConfig(context), "settings.json"), entry: (url, token) => ({ url, headers: header(token) }) },
	},
	{
		id: "antigravity", name: "Antigravity", command: "agy",
		markers: ({ home }) => ["antigravity", "antigravity-ide", "antigravity-cli", "config"].map((dir) => path.join(home, ".gemini", dir)),
		skillsDir: ({ home }) => path.join(home, ".gemini", "config", "skills"),
		// Antigravity registers remote servers only under serverUrl (url and httpUrl are ignored).
		mcp: { kind: "json", key: ["mcpServers"], file: ({ home }) => path.join(home, ".gemini", "config", "mcp_config.json"), entry: (url, token) => ({ serverUrl: url, headers: header(token) }) },
	},
	{
		id: "openclaw", name: "OpenClaw", command: "openclaw",
		markers: (context) => [openClawState(context)],
		skillsDir: (context) => path.join(openClawState(context), "skills"),
		mcp: { kind: "openclaw", env: (context) => path.join(openClawState(context), ".env") },
	},
	{
		id: "hermes", name: "Hermes Agent", command: "hermes",
		markers: (context) => [hermesHome(context)],
		skillsDir: (context) => path.join(hermesHome(context), "skills"),
		mcp: { kind: "hermes", file: (context) => path.join(hermesHome(context), "config.yaml"), env: (context) => path.join(hermesHome(context), ".env") },
	},
])

export function whichCommand(name, { env = process.env, platform = process.platform } = {}) {
	return new Promise((resolve) => {
		execFile(platform === "win32" ? "where" : "which", [name], { env, windowsHide: true }, (error) => resolve(!error))
	})
}

/** Runs a command without a shell; `input` is written to stdin. */
export function runCommand(command, args, { env = process.env, input } = {}) {
	return new Promise((resolve) => {
		const child = execFile(command, args, { env, windowsHide: true, timeout: 60_000 }, (error, stdout, stderr) => {
			resolve({ code: error ? (typeof error.code === "number" ? error.code : 1) : 0, stdout, stderr })
		})
		child.stdin?.on("error", () => {})
		child.stdin?.end(input ?? "")
	})
}

function contextOf(context = {}) {
	return { home: os.homedir(), platform: process.platform, env: process.env, cwd: process.cwd(), which: whichCommand, run: runCommand, ...context }
}

export async function detectAgents(context) {
	const resolved = contextOf(context)
	const found = []
	for(const agent of AGENTS) {
		const markers = agent.markers(resolved)
		const installed = (await Promise.all(markers.map(exists))).some(Boolean)
			|| (agent.command && await resolved.which(agent.command, resolved))
		if(installed) found.push(agent)
	}
	return found
}

function validate({ url, token }, { tokenRequired = true } = {}) {
	if(validateMcpUrl(url) !== url) throw new Error("Invalid MCP URL.")
	if(tokenRequired && !isMcpToken(token) && !isSharedApiKey(token, url)) throw new Error("Invalid MCP token.")
}

/** Reads a plain-JSON settings file; null when it holds something we must not rewrite (comments, arrays). */
export async function readJsonConfig(file) {
	const text = await readText(file)
	if(text === null || !text.trim()) return {}
	try {
		const config = JSON.parse(text)
		return config && typeof config === "object" && !Array.isArray(config) ? config : null
	} catch {
		return null
	}
}

/** Sets config[path...][SERVER_NAME] = entry, keeping every other key. */
function withServer(config, keyPath, entry) {
	const [head, ...rest] = keyPath
	const current = config[head] && typeof config[head] === "object" && !Array.isArray(config[head]) ? config[head] : {}
	return { ...config, [head]: rest.length ? withServer(current, rest, entry) : { ...current, [SERVER_NAME]: entry } }
}

async function writeJsonServer(file, keyPath, entry, mode) {
	const config = await readJsonConfig(file)
	if(config === null) return { status: "skipped", message: `could not read ${file} (it is not plain JSON). Add the server by hand.` }
	await writePrivateFile(file, `${JSON.stringify(withServer(config, keyPath, entry), null, 2)}\n`, { mode })
	return { status: "configured", message: file }
}

async function configureJson(agent, { url, token }, resolved) {
	return writeJsonServer(agent.mcp.file(resolved), agent.mcp.key, agent.mcp.entry(url, token), 0o600)
}

/** OpenCode: servers live under mcp.servers (current format), or directly under mcp in older configs. */
async function configureOpenCode(agent, { url, token }, resolved) {
	const file = agent.mcp.file(resolved)
	const config = await readJsonConfig(file)
	if(config === null) return { status: "skipped", message: `could not read ${file} (it is not plain JSON). Add the server by hand.` }
	const mcp = config.mcp && typeof config.mcp === "object" ? config.mcp : {}
	const legacy = !mcp.servers && Object.keys(mcp).length > 0
	const entry = { type: "remote", url, headers: header(token), ...(legacy ? { enabled: true } : {}) }
	return writeJsonServer(file, legacy ? ["mcp"] : ["mcp", "servers"], entry, 0o600)
}

/** Removes a TOML table and its sub-tables, then appends a fresh one. */
export function replaceTomlTable(text, table, lines) {
	const kept = []
	let skipping = false
	for(const line of text.split("\n")) {
		const heading = /^\s*\[\[?([^\]]+)\]\]?\s*(#.*)?$/u.exec(line)
		if(heading) {
			const name = heading[1].trim()
			skipping = name === table || name.startsWith(`${table}.`)
		}
		if(!skipping) kept.push(line)
	}
	const body = kept.join("\n").replace(/\n+$/u, "")
	return `${body ? `${body}\n\n` : ""}[${table}]\n${lines.join("\n")}\n`
}

/** Our server written as a quoted table name, a dotted key or an inline table: forms replaceTomlTable can't rewrite. */
function otherTomlForm(text) {
	return /^\s*\[\s*mcp_servers\s*\.\s*["']webscrapingapi["']/mu.test(text)
		|| /^\s*mcp_servers\s*\.\s*["']?webscrapingapi["']?\s*[.=]/mu.test(text)
		|| /^\s*\[\s*mcp_servers\s*\][^[]*^\s*["']?webscrapingapi["']?\s*[.=]/mu.test(text)
}

/** Codex and Grok Build: a [mcp_servers.webscrapingapi] table; the token line is left out for project files. */
async function writeTomlServer(file, lines, mode) {
	const text = (await readText(file)) ?? ""
	if(otherTomlForm(text)) return { status: "skipped", message: `${file} already defines webscrapingapi in a form we don't rewrite. Update it by hand.` }
	await writePrivateFile(file, replaceTomlTable(text, `mcp_servers.${SERVER_NAME}`, lines), { mode })
	return { status: "configured", message: file }
}

async function configureToml(agent, { url, token }, resolved) {
	return writeTomlServer(agent.mcp.file(resolved), [
		`url = "${url}"`,
		`${agent.mcp.headersKey} = { Authorization = "Bearer ${token}" }`,
		...agent.mcp.extra,
	], 0o600)
}

function claudeByHand(url) {
	return `claude mcp add --transport http ${SERVER_NAME} ${url}, then claude mcp login ${SERVER_NAME}`
}

async function configureClaude(agent, { url, token }, resolved) {
	// On Windows claude is a .cmd shim, which can only run through a shell; we don't pass tokens through one.
	if(resolved.platform === "win32") return { status: "skipped", message: `run: ${claudeByHand(url)}` }
	if(!await resolved.which("claude", resolved)) return { status: "skipped", message: "the claude command is not on PATH." }
	// Only send the credential over stdin. Command arguments can be visible to other users.
	const input = JSON.stringify({ type: "http", url, headers: header(token) })
	const add = () => resolved.run("claude", ["mcp", "add-json", "--scope", "user", SERVER_NAME, "-"], { ...resolved, input })
	let added = await add()
	if(added.code !== 0 && (resolved.env?.CLAUDECODE || /inside a Claude Code session/iu.test(added.stderr ?? ""))) {
		return { status: "skipped", message: "Run `npx -y webscrapingapi-cli setup mcp --agent claude-code` in a terminal outside Claude Code." }
	}
	if(added.code !== 0 && /already exists/iu.test(`${added.stdout ?? ""}${added.stderr ?? ""}`)) {
		await resolved.run("claude", ["mcp", "remove", SERVER_NAME, "--scope", "user"], resolved)
		added = await add()
	}
	return added.code === 0
		? { status: "configured", message: "claude mcp (user scope)" }
		: { status: "failed", message: `claude mcp add-json failed. Instead run: ${claudeByHand(url)}` }
}

/**
 * OpenClaw: the token goes in its .env, and `openclaw mcp set` gets only ${WEBSCRAPINGAPI_MCP_BEARER},
 * so no secret appears in process arguments. OpenClaw resolves the reference when it connects.
 */
async function configureOpenClaw(agent, { url, token }, resolved) {
	const entry = JSON.stringify({ url, transport: "streamable-http", headers: { Authorization: TOKEN_REFERENCE }, requestTimeoutMs: 90000 })
	if(!await resolved.which("openclaw", resolved)) return { status: "skipped", message: "the openclaw command is not on PATH." }
	await writeTokenEnv(agent.mcp.env(resolved), token)
	// On Windows openclaw is a .cmd shim that only runs through a shell: print the command instead.
	if(resolved.platform === "win32") return { status: "skipped", message: `run: openclaw mcp set ${SERVER_NAME} '${entry}'` }
	const result = await resolved.run("openclaw", ["mcp", "set", SERVER_NAME, entry], resolved)
	return result.code === 0
		? { status: "configured", message: "openclaw mcp set" }
		: { status: "failed", message: `openclaw mcp set failed. Instead run: openclaw mcp set ${SERVER_NAME} '${entry}'` }
}

/** Hermes Agent: config.yaml references ${WEBSCRAPINGAPI_MCP_BEARER}; the token itself goes in its .env. */
async function configureHermes(agent, { url, token }, resolved) {
	await writeTokenEnv(agent.mcp.env(resolved), token)
	return writeYamlServer(agent.mcp.file(resolved), ["mcp_servers", SERVER_NAME], { url, headers: { Authorization: TOKEN_REFERENCE }, timeout: 90 })
}

/** Adds the hosted MCP server to one agent's user-level configuration. */
export async function configureMcp(agent, connection, context) {
	validate(connection)
	const resolved = contextOf(context)
	if(agent.mcp.kind === "claude") return configureClaude(agent, connection, resolved)
	if(agent.mcp.kind === "toml") return configureToml(agent, connection, resolved)
	if(agent.mcp.kind === "opencode") return configureOpenCode(agent, connection, resolved)
	if(agent.mcp.kind === "jsonc") return writeJsoncServer(agent.mcp.file(resolved), [...agent.mcp.key, SERVER_NAME], agent.mcp.entry(connection.url, connection.token))
	if(agent.mcp.kind === "openclaw") return configureOpenClaw(agent, connection, resolved)
	if(agent.mcp.kind === "hermes") return configureHermes(agent, connection, resolved)
	return configureJson(agent, connection, resolved)
}

/** Adds a URL-only server entry to the current folder's config; the agent signs in on first use. */
export async function configureProjectMcp(agent, { url }, context) {
	validate({ url }, { tokenRequired: false })
	const resolved = contextOf(context)
	if(!agent.project) return { status: "skipped", message: "has no project-level MCP configuration we can write." }
	// In the home folder these paths are the user-level configs, which hold tokens.
	if(path.resolve(resolved.cwd) === path.resolve(resolved.home)) throw new Error("--project writes into the current folder. Run it from your project, not your home folder.")
	const file = agent.project.file(resolved)
	// New files are shared with the repository (readable, never holding a token); existing ones keep their permissions.
	const mode = await stat(file).then((info) => info.mode & 0o777, () => 0o644)
	if(agent.project.kind === "toml") return writeTomlServer(file, [`url = "${url}"`], mode)
	return writeJsonServer(file, agent.project.key, agent.project.entry(url), mode)
}
