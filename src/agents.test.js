import assert from "node:assert/strict"
import { lstat, mkdtemp, mkdir, readFile, stat, symlink, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test from "node:test"

import { AGENTS, configureMcp, detectAgents, replaceTomlTable } from "./agents.js"

const url = "https://mcp.example.test/mcp"
const token = ["wsa", "mcp", "f".repeat(64)].join("_")

async function home() {
	return mkdtemp(path.join(os.tmpdir(), "wsa-cli-home-"))
}

test("detects agents by their home directories, without PATH lookups when told not to", async () => {
	const dir = await home()
	await mkdir(path.join(dir, ".cursor"))
	await mkdir(path.join(dir, ".gemini"))
	await mkdir(path.join(dir, ".codex"))
	const found = await detectAgents({ home: dir, env: {}, platform: "linux", which: async () => false })
	assert.deepEqual(found.map((agent) => agent.id), ["codex", "gemini-cli", "cursor"])
	assert.deepEqual(AGENTS.map((agent) => agent.id), ["claude-code", "codex", "gemini-cli", "cursor", "vscode", "windsurf"])
})

test("JSON-config agents get the server under their own key, keeping other servers and settings", async () => {
	const dir = await home()
	await mkdir(path.join(dir, ".cursor"))
	await writeFile(path.join(dir, ".cursor/mcp.json"), JSON.stringify({ mcpServers: { other: { url: "https://other.example" } }, theme: "dark" }))
	await mkdir(path.join(dir, ".config/Code/User"), { recursive: true })
	await mkdir(path.join(dir, ".gemini"))
	await mkdir(path.join(dir, ".codeium/windsurf"), { recursive: true })
	const context = { home: dir, env: {}, platform: "linux", which: async () => false }
	for(const id of ["cursor", "vscode", "gemini-cli", "windsurf"]) {
		const result = await configureMcp(AGENTS.find((agent) => agent.id === id), { url, token }, context)
		assert.equal(result.status, "configured", id)
	}
	const cursor = JSON.parse(await readFile(path.join(dir, ".cursor/mcp.json"), "utf8"))
	assert.deepEqual(cursor.mcpServers.other, { url: "https://other.example" })
	assert.equal(cursor.theme, "dark")
	assert.deepEqual(cursor.mcpServers.webscrapingapi, { url, headers: { Authorization: `Bearer ${token}` } })
	const vscode = JSON.parse(await readFile(path.join(dir, ".config/Code/User/mcp.json"), "utf8"))
	assert.deepEqual(vscode.servers.webscrapingapi, { type: "http", url, headers: { Authorization: `Bearer ${token}` } })
	const gemini = JSON.parse(await readFile(path.join(dir, ".gemini/settings.json"), "utf8"))
	assert.deepEqual(gemini.mcpServers.webscrapingapi, { httpUrl: url, headers: { Authorization: `Bearer ${token}` }, timeout: 90000 })
	const windsurf = JSON.parse(await readFile(path.join(dir, ".codeium/windsurf/mcp_config.json"), "utf8"))
	assert.deepEqual(windsurf.mcpServers.webscrapingapi, { serverUrl: url, headers: { Authorization: `Bearer ${token}` } })
	if(process.platform !== "win32") {
		assert.equal((await stat(path.join(dir, ".cursor/mcp.json"))).mode & 0o077, 0, "token files are private")
	}
})

test("a config file we cannot parse is left untouched and reported", async () => {
	const dir = await home()
	await mkdir(path.join(dir, ".cursor"))
	const original = "{ // comment\n \"mcpServers\": {} }"
	await writeFile(path.join(dir, ".cursor/mcp.json"), original)
	const result = await configureMcp(AGENTS.find((agent) => agent.id === "cursor"), { url, token }, { home: dir, env: {}, platform: "linux" })
	assert.equal(result.status, "skipped")
	assert.match(result.message, /could not read/u)
	assert.equal(await readFile(path.join(dir, ".cursor/mcp.json"), "utf8"), original)
})

test("Codex TOML keeps every other table and replaces only ours", async () => {
	const original = [
		"model = \"gpt-5\"",
		"",
		"[mcp_servers.webscrapingapi]",
		"url = \"https://old.example/mcp\"",
		"",
		"[mcp_servers.webscrapingapi.env]",
		"X = \"1\"",
		"",
		"[mcp_servers.other]",
		"command = \"other\"",
		"",
	].join("\n")
	const updated = replaceTomlTable(original, "mcp_servers.webscrapingapi", ["url = \"https://new.example/mcp\""])
	assert.equal(updated, [
		"model = \"gpt-5\"",
		"",
		"[mcp_servers.other]",
		"command = \"other\"",
		"",
		"[mcp_servers.webscrapingapi]",
		"url = \"https://new.example/mcp\"",
		"",
	].join("\n"))
	const dir = await home()
	await mkdir(path.join(dir, ".codex"))
	await writeFile(path.join(dir, ".codex/config.toml"), original)
	const result = await configureMcp(AGENTS.find((agent) => agent.id === "codex"), { url, token }, { home: dir, env: {}, platform: "linux" })
	assert.equal(result.status, "configured")
	const toml = await readFile(path.join(dir, ".codex/config.toml"), "utf8")
	assert.match(toml, /\[mcp_servers\.webscrapingapi\]\nurl = "https:\/\/mcp\.example\.test\/mcp"\nhttp_headers = \{ Authorization = "Bearer wsa_mcp_f+" \}\ntool_timeout_sec = 90\n/u)
	assert.match(toml, /\[mcp_servers\.other\]/u)
	assert.doesNotMatch(toml, /old\.example/u)
})

test("Claude Code is configured through its own CLI; the token goes through stdin, never the process arguments", async () => {
	const calls = []
	const inputs = []
	const run = async (command, args, options = {}) => {
		calls.push([command, ...args])
		inputs.push(options.input)
		return { code: 0 }
	}
	const result = await configureMcp(AGENTS.find((agent) => agent.id === "claude-code"), { url, token }, { home: "/nowhere", platform: "linux", which: async (name) => name === "claude", run })
	assert.equal(result.status, "configured")
	assert.deepEqual(calls, [
		["claude", "mcp", "remove", "webscrapingapi", "--scope", "user"],
		["claude", "mcp", "add-json", "--scope", "user", "webscrapingapi", "-"],
	])
	assert.equal(calls.flat().some((arg) => arg.includes(token)), false)
	assert.deepEqual(JSON.parse(inputs[1]), { type: "http", url, headers: { Authorization: `Bearer ${token}` } })
	// Inside a Claude Code session, stdin input is refused: fall back to the header flag.
	const fallbackCalls = []
	const refusing = async (command, args) => {
		fallbackCalls.push(args[1])
		return { code: args[1] === "add-json" ? 1 : 0 }
	}
	const claude = AGENTS.find((agent) => agent.id === "claude-code")
	const fallback = await configureMcp(claude, { url, token }, { home: "/nowhere", platform: "linux", env: { CLAUDECODE: "1" }, which: async (name) => name === "claude", run: refusing })
	assert.equal(fallback.status, "configured")
	assert.deepEqual(fallbackCalls, ["remove", "add-json", "add"])
	// Anywhere else a failure is reported, without putting the token in process arguments.
	fallbackCalls.length = 0
	const failed = await configureMcp(claude, { url, token }, { home: "/nowhere", platform: "linux", env: {}, which: async (name) => name === "claude", run: refusing })
	assert.equal(failed.status, "failed")
	assert.deepEqual(fallbackCalls, ["remove", "add-json"])
	assert.match(failed.message, /claude mcp login webscrapingapi/u)
	// Windows runs claude through a .cmd shim that needs a shell: we print the commands instead.
	const windows = await configureMcp(claude, { url, token }, { home: "/nowhere", platform: "win32", env: {}, which: async () => true, run: async () => { throw new Error("must not run") } })
	assert.equal(windows.status, "skipped")
	assert.match(windows.message, /claude mcp add --transport http webscrapingapi/u)
	const missing = await configureMcp(AGENTS.find((agent) => agent.id === "claude-code"), { url, token }, { home: "/nowhere", platform: "linux", which: async () => false, run })
	assert.equal(missing.status, "skipped")
})

test("tokens and URLs that could break a config file are refused", async () => {
	const dir = await home()
	await mkdir(path.join(dir, ".codex"))
	const codex = AGENTS.find((agent) => agent.id === "codex")
	await assert.rejects(configureMcp(codex, { url, token: "bad\"token" }, { home: dir, env: {}, platform: "linux" }), /Invalid MCP token/u)
	await assert.rejects(configureMcp(codex, { url: "https://x\"y/mcp", token }, { home: dir, env: {}, platform: "linux" }), /Invalid MCP URL/u)
})

test("a symlinked config file is updated through the link, which stays a link", async () => {
	const dir = await home()
	await mkdir(path.join(dir, ".cursor"))
	await mkdir(path.join(dir, "dotfiles"))
	const target = path.join(dir, "dotfiles", "mcp.json")
	await writeFile(target, JSON.stringify({ mcpServers: { other: { url: "https://example.com/mcp" } } }))
	await symlink(target, path.join(dir, ".cursor", "mcp.json"))
	const result = await configureMcp(AGENTS.find((agent) => agent.id === "cursor"), { url, token }, { home: dir, env: {}, platform: "linux" })
	assert.equal(result.status, "configured")
	assert.equal((await lstat(path.join(dir, ".cursor", "mcp.json"))).isSymbolicLink(), true)
	assert.deepEqual(Object.keys(JSON.parse(await readFile(target, "utf8")).mcpServers), ["other", "webscrapingapi"])
})

test("Codex configs that name our server in a form we don't rewrite are left alone", async () => {
	for(const original of [
		"[mcp_servers.\"webscrapingapi\"]\nurl = \"https://old.example/mcp\"\n",
		"mcp_servers.webscrapingapi.url = \"https://old.example/mcp\"\n",
		"[mcp_servers]\nwebscrapingapi = { url = \"https://old.example/mcp\" }\n",
	]) {
		const dir = await home()
		await mkdir(path.join(dir, ".codex"))
		await writeFile(path.join(dir, ".codex/config.toml"), original)
		const result = await configureMcp(AGENTS.find((agent) => agent.id === "codex"), { url, token }, { home: dir, env: {}, platform: "linux" })
		assert.equal(result.status, "skipped", original)
		assert.equal(await readFile(path.join(dir, ".codex/config.toml"), "utf8"), original)
	}
})
