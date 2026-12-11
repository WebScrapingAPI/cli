import { execFile } from "node:child_process"
import os from "node:os"
import path from "node:path"

import { exists, readText, writePrivateFile } from "./files.js"

export const SERVER_NAME = "webscrapingapi"
const TOKEN = /^wsa_mcp_[a-f0-9]{64}$/u

function appData(home, platform, env = process.env) {
	if(platform === "darwin") return path.join(home, "Library", "Application Support")
	if(platform === "win32") return env.APPDATA || path.join(home, "AppData", "Roaming")
	return env.XDG_CONFIG_HOME || path.join(home, ".config")
}

const header = (token) => ({ Authorization: `Bearer ${token}` })

/**
 * Agents we can connect. `markers` detect an install; `skillsDir` is where the
 * agent reads skills (the paths the open `skills` CLI uses).
 */
export const AGENTS = Object.freeze([
	{
		id: "claude-code", name: "Claude Code", command: "claude",
		markers: ({ home }) => [path.join(home, ".claude")],
		skillsDir: ({ home }) => path.join(home, ".claude", "skills"),
		mcp: { kind: "claude" },
	},
	{
		id: "codex", name: "Codex", command: "codex",
		markers: ({ home, env }) => [env?.CODEX_HOME || path.join(home, ".codex")],
		skillsDir: ({ home }) => path.join(home, ".agents", "skills"),
		mcp: { kind: "codex", file: ({ home, env }) => path.join(env?.CODEX_HOME || path.join(home, ".codex"), "config.toml") },
	},
	{
		id: "gemini-cli", name: "Gemini CLI", command: "gemini",
		markers: ({ home }) => [path.join(home, ".gemini")],
		skillsDir: ({ home }) => path.join(home, ".gemini", "skills"),
		mcp: { kind: "json", key: "mcpServers", file: ({ home }) => path.join(home, ".gemini", "settings.json"), entry: (url, token) => ({ httpUrl: url, headers: header(token), timeout: 90000 }) },
	},
	{
		id: "cursor", name: "Cursor",
		markers: ({ home }) => [path.join(home, ".cursor")],
		skillsDir: ({ home }) => path.join(home, ".cursor", "skills"),
		mcp: { kind: "json", key: "mcpServers", file: ({ home }) => path.join(home, ".cursor", "mcp.json"), entry: (url, token) => ({ url, headers: header(token) }) },
	},
	{
		id: "vscode", name: "VS Code", command: "code",
		markers: ({ home, platform, env }) => [path.join(appData(home, platform, env), "Code", "User")],
		skillsDir: ({ home }) => path.join(home, ".copilot", "skills"),
		mcp: { kind: "json", key: "servers", file: ({ home, platform, env }) => path.join(appData(home, platform, env), "Code", "User", "mcp.json"), entry: (url, token) => ({ type: "http", url, headers: header(token) }) },
	},
	{
		id: "windsurf", name: "Windsurf",
		markers: ({ home }) => [path.join(home, ".codeium", "windsurf")],
		skillsDir: ({ home }) => path.join(home, ".codeium", "windsurf", "skills"),
		mcp: { kind: "json", key: "mcpServers", file: ({ home }) => path.join(home, ".codeium", "windsurf", "mcp_config.json"), entry: (url, token) => ({ serverUrl: url, headers: header(token) }) },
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
	return { home: os.homedir(), platform: process.platform, env: process.env, which: whichCommand, run: runCommand, ...context }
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

function validate({ url, token }) {
	if(!TOKEN.test(token ?? "")) throw new Error("Invalid MCP token.")
	let parsed
	try { parsed = new URL(url) } catch { throw new Error("Invalid MCP URL.") }
	if(!["https:", "http:"].includes(parsed.protocol) || /["\\\s]/u.test(url) || parsed.href !== url) throw new Error("Invalid MCP URL.")
}

async function configureJson(agent, { url, token }, resolved) {
	const file = agent.mcp.file(resolved)
	const text = await readText(file)
	let config = {}
	if(text !== null && text.trim()) {
		try {
			config = JSON.parse(text)
		} catch {
			return { status: "skipped", message: `could not read ${file} (it is not plain JSON). Add the server by hand.` }
		}
		if(!config || typeof config !== "object" || Array.isArray(config)) return { status: "skipped", message: `could not read ${file}.` }
	}
	const servers = config[agent.mcp.key] && typeof config[agent.mcp.key] === "object" ? config[agent.mcp.key] : {}
	const updated = { ...config, [agent.mcp.key]: { ...servers, [SERVER_NAME]: agent.mcp.entry(url, token) } }
	await writePrivateFile(file, `${JSON.stringify(updated, null, 2)}\n`)
	return { status: "configured", message: file }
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

async function configureCodex(agent, { url, token }, resolved) {
	const file = agent.mcp.file(resolved)
	const text = (await readText(file)) ?? ""
	if(otherTomlForm(text)) return { status: "skipped", message: `${file} already defines webscrapingapi in a form we don't rewrite. Update it by hand.` }
	const updated = replaceTomlTable(text, `mcp_servers.${SERVER_NAME}`, [
		`url = "${url}"`,
		`http_headers = { Authorization = "Bearer ${token}" }`,
		"tool_timeout_sec = 90",
	])
	await writePrivateFile(file, updated)
	return { status: "configured", message: file }
}

function claudeByHand(url) {
	return `claude mcp add --transport http ${SERVER_NAME} ${url}, then claude mcp login ${SERVER_NAME}`
}

async function configureClaude(agent, { url, token }, resolved) {
	// On Windows claude is a .cmd shim, which can only run through a shell; we don't pass tokens through one.
	if(resolved.platform === "win32") return { status: "skipped", message: `run: ${claudeByHand(url)}` }
	if(!await resolved.which("claude", resolved)) return { status: "skipped", message: "the claude command is not on PATH." }
	await resolved.run("claude", ["mcp", "remove", SERVER_NAME, "--scope", "user"], resolved)
	// The token goes through stdin: process arguments are visible to other local users.
	const json = JSON.stringify({ type: "http", url, headers: header(token) })
	let added = await resolved.run("claude", ["mcp", "add-json", "--scope", "user", SERVER_NAME, "-"], { ...resolved, input: json })
	if(added.code !== 0 && resolved.env?.CLAUDECODE) {
		// Inside a Claude Code session, stdin input is refused; the header flag is the only way.
		added = await resolved.run("claude", ["mcp", "add", "--transport", "http", "--scope", "user", SERVER_NAME, url, "--header", `Authorization: Bearer ${token}`], resolved)
	}
	return added.code === 0
		? { status: "configured", message: "claude mcp (user scope)" }
		: { status: "failed", message: `claude mcp add-json failed. Instead run: ${claudeByHand(url)}` }
}

/** Adds the hosted MCP server to one agent's user-level configuration. */
export async function configureMcp(agent, connection, context) {
	validate(connection)
	const resolved = contextOf(context)
	if(agent.mcp.kind === "claude") return configureClaude(agent, connection, resolved)
	if(agent.mcp.kind === "codex") return configureCodex(agent, connection, resolved)
	return configureJson(agent, connection, resolved)
}
