import assert from "node:assert/strict"
import { chmod, lstat, mkdtemp, mkdir, readFile, stat, symlink, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test from "node:test"

import { AGENTS, configureMcp, configureProjectMcp, detectAgents, replaceTomlTable } from "./agents.js"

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
	const found = await detectAgents({ home: dir, platform: "linux", env: {}, which: async () => false })
	assert.deepEqual(found.map((agent) => agent.id), ["codex", "gemini-cli", "cursor"])
	assert.deepEqual(AGENTS.map((agent) => agent.id), ["claude-code", "codex", "gemini-cli", "cursor", "vscode", "windsurf", "opencode", "amp", "kiro", "grok", "zed", "antigravity", "openclaw", "hermes"])
})

// A simulated agent platform does not change the host filesystem. Windows uses ACLs.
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
	if(process.platform !== "win32") assert.equal((await stat(path.join(dir, ".cursor/mcp.json"))).mode & 0o077, 0, "token files are private")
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
	const result = await configureMcp(AGENTS.find((agent) => agent.id === "claude-code"), { url, token }, { home: "/nowhere", env: {}, platform: "linux", which: async (name) => name === "claude", run })
	assert.equal(result.status, "configured")
	assert.deepEqual(calls, [["claude", "mcp", "add-json", "--scope", "user", "webscrapingapi", "-"]])
	assert.equal(calls.flat().some((arg) => arg.includes(token)), false)
	assert.deepEqual(JSON.parse(inputs[0]), { type: "http", url, headers: { Authorization: `Bearer ${token}` } })
	const claude = AGENTS.find((agent) => agent.id === "claude-code")
	// An existing entry is replaced: removed only once Claude says it exists, then added again.
	const replacedCalls = []
	let present = true
	const existing = async (command, args) => {
		replacedCalls.push(args[1])
		if(args[1] === "remove") { present = false; return { code: 0 } }
		return present ? { code: 1, stdout: "MCP server webscrapingapi already exists in user config" } : { code: 0 }
	}
	assert.equal((await configureMcp(claude, { url, token }, { home: "/nowhere", platform: "linux", env: {}, which: async () => true, run: existing })).status, "configured")
	assert.deepEqual(replacedCalls, ["add-json", "remove", "add-json"])
	// Inside a session, keep both types of credential off the command line.
	for(const [secret, env, stderr] of [
		[token, { CLAUDECODE: "1" }, ""],
		["cpm_" + "a".repeat(48), {}, "Reading the JSON from stdin is refused inside a Claude Code session."],
	]) {
		const attempts = []
		const refusing = async (command, args) => {
			attempts.push([command, ...args])
			return { code: 1, stderr }
		}
		const skipped = await configureMcp(claude, { url, token: secret }, { home: "/nowhere", platform: "linux", env, which: async () => true, run: refusing })
		assert.equal(skipped.status, "skipped")
		assert.match(skipped.message, /setup mcp --agent claude-code/u)
		assert.equal(skipped.message.includes(secret), false)
		assert.deepEqual(attempts, [["claude", "mcp", "add-json", "--scope", "user", "webscrapingapi", "-"]])
	}
	// Anywhere else a failure is reported and nothing is removed.
	const failedCalls = []
	const failing = async (command, args) => {
		failedCalls.push(args[1])
		return { code: 1 }
	}
	const failed = await configureMcp(claude, { url, token }, { home: "/nowhere", platform: "linux", env: {}, which: async () => true, run: failing })
	assert.equal(failed.status, "failed")
	assert.deepEqual(failedCalls, ["add-json"])
	assert.match(failed.message, /claude mcp login webscrapingapi/u)
	// Windows runs claude through a .cmd shim that needs a shell: we print the commands instead.
	const windows = await configureMcp(claude, { url, token }, { home: "/nowhere", platform: "win32", env: {}, which: async () => true, run: async () => { throw new Error("must not run") } })
	assert.equal(windows.status, "skipped")
	assert.match(windows.message, /claude mcp add --transport http webscrapingapi/u)
	const missing = await configureMcp(AGENTS.find((agent) => agent.id === "claude-code"), { url, token }, { home: "/nowhere", env: {}, platform: "linux", which: async () => false, run })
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

const apiKey = `cpm_${"e".repeat(48)}`
const byId = (id) => AGENTS.find((agent) => agent.id === id)

test("OpenCode, Amp and Kiro get remote entries; a shared API key works as the bearer", async () => {
	const dir = await home()
	const context = { home: dir, platform: "linux", env: {}, which: async () => false }
	for(const id of ["opencode", "amp", "kiro"]) {
		assert.equal((await configureMcp(byId(id), { url, token: apiKey }, context)).status, "configured", id)
	}
	const headers = { Authorization: `Bearer ${apiKey}` }
	const opencode = JSON.parse(await readFile(path.join(dir, ".config/opencode/opencode.json"), "utf8"))
	assert.deepEqual(opencode.mcp.servers.webscrapingapi, { type: "remote", url, headers })
	const amp = JSON.parse(await readFile(path.join(dir, ".config/amp/settings.json"), "utf8"))
	assert.deepEqual(amp["amp.mcpServers"].webscrapingapi, { url, headers }, "Amp's key is the literal dotted name")
	const kiro = JSON.parse(await readFile(path.join(dir, ".kiro/settings/mcp.json"), "utf8"))
	assert.deepEqual(kiro.mcpServers.webscrapingapi, { url, headers })
})

test("an OpenCode config in the older format keeps it, with enabled: true", async () => {
	const dir = await home()
	await mkdir(path.join(dir, "xdg/opencode"), { recursive: true })
	await writeFile(path.join(dir, "xdg/opencode/opencode.json"), JSON.stringify({ theme: "x", mcp: { local: { type: "local", command: ["x"] } } }))
	const result = await configureMcp(byId("opencode"), { url, token }, { home: dir, platform: "linux", env: { XDG_CONFIG_HOME: path.join(dir, "xdg") } })
	assert.equal(result.status, "configured")
	const config = JSON.parse(await readFile(path.join(dir, "xdg/opencode/opencode.json"), "utf8"))
	assert.equal(config.theme, "x")
	assert.deepEqual(Object.keys(config.mcp), ["local", "webscrapingapi"])
	assert.deepEqual(config.mcp.webscrapingapi, { type: "remote", url, headers: { Authorization: `Bearer ${token}` }, enabled: true })
})

test("Grok Build gets a TOML table under GROK_HOME with a headers inline table", async () => {
	const dir = await home()
	const grokHome = path.join(dir, "grok")
	await mkdir(grokHome)
	await writeFile(path.join(grokHome, "config.toml"), "model = \"grok-4\"\n")
	const result = await configureMcp(byId("grok"), { url, token }, { home: dir, platform: "linux", env: { GROK_HOME: grokHome } })
	assert.equal(result.status, "configured")
	assert.equal(await readFile(path.join(grokHome, "config.toml"), "utf8"),
		`model = "grok-4"\n\n[mcp_servers.webscrapingapi]\nurl = "${url}"\nheaders = { Authorization = "Bearer ${token}" }\n`)
	assert.equal(byId("grok").skillsDir, null)
})

test("project configs hold the URL only, are readable, and skip agents without one", async () => {
	const cwd = await home()
	const context = { home: "/nowhere", platform: "linux", env: {}, cwd }
	for(const id of ["claude-code", "codex", "gemini-cli", "cursor", "vscode"]) {
		assert.equal((await configureProjectMcp(byId(id), { url }, context)).status, "configured", id)
	}
	assert.deepEqual(JSON.parse(await readFile(path.join(cwd, ".mcp.json"), "utf8")), { mcpServers: { webscrapingapi: { type: "http", url } } })
	assert.equal(await readFile(path.join(cwd, ".codex/config.toml"), "utf8"), `[mcp_servers.webscrapingapi]\nurl = "${url}"\n`)
	assert.deepEqual(JSON.parse(await readFile(path.join(cwd, ".gemini/settings.json"), "utf8")).mcpServers.webscrapingapi, { httpUrl: url, timeout: 90000 })
	assert.deepEqual(JSON.parse(await readFile(path.join(cwd, ".cursor/mcp.json"), "utf8")).mcpServers.webscrapingapi, { url })
	assert.deepEqual(JSON.parse(await readFile(path.join(cwd, ".vscode/mcp.json"), "utf8")).servers.webscrapingapi, { type: "http", url })
	if(process.platform !== "win32") assert.equal((await stat(path.join(cwd, ".mcp.json"))).mode & 0o777, 0o644)
	assert.equal((await configureProjectMcp(byId("windsurf"), { url }, context)).status, "skipped")
	// An existing private file stays private.
	await chmod(path.join(cwd, ".cursor/mcp.json"), 0o600)
	await configureProjectMcp(byId("cursor"), { url }, context)
	if(process.platform !== "win32") assert.equal((await stat(path.join(cwd, ".cursor/mcp.json"))).mode & 0o777, 0o600)
	// From the home folder, project paths are the user-level configs: refused.
	await assert.rejects(configureProjectMcp(byId("cursor"), { url }, { ...context, home: cwd }), /home folder/u)
	await assert.rejects(configureProjectMcp(byId("cursor"), { url: "https://x\"y/mcp" }, context), /Invalid MCP URL/u)
})

test("Zed: the server goes into context_servers of a commented settings.json, comments kept, file made private", async () => {
	const dir = await home()
	await mkdir(path.join(dir, ".config/zed"), { recursive: true })
	const file = path.join(dir, ".config/zed/settings.json")
	await writeFile(file, [
		"// Zed settings",
		"//",
		"// For information on how to configure Zed, see the Zed docs.",
		"{",
		"  \"theme\": \"One Dark\", // my theme",
		"  \"context_servers\": {",
		"    \"other\": { \"url\": \"https://other.example/mcp\" }, // mine",
		"  },",
		"}",
		"",
	].join("\n"))
	const result = await configureMcp(byId("zed"), { url, token }, { home: dir, platform: "darwin", env: {} })
	assert.equal(result.status, "configured")
	const text = await readFile(file, "utf8")
	assert.match(text, /^\/\/ Zed settings\n/u)
	assert.match(text, /"theme": "One Dark", \/\/ my theme/u)
	// A neighbouring entry keeps its own line and its trailing comment.
	assert.match(text, /\n {4}"other": \{ "url": "https:\/\/other\.example\/mcp" \}, \/\/ mine\n/u)
	const { default: jsonc } = await import("jsonc-parser")
	const parsed = jsonc.parse(text, [], { allowTrailingComma: true })
	assert.equal(parsed.theme, "One Dark")
	assert.deepEqual(parsed.context_servers, { other: { url: "https://other.example/mcp" }, webscrapingapi: { url, headers: { Authorization: `Bearer ${token}` } } })
	if(process.platform !== "win32") assert.equal((await stat(file)).mode & 0o777, 0o600)
	// Running again replaces our entry instead of adding a second one.
	await configureMcp(byId("zed"), { url, token: apiKey }, { home: dir, platform: "darwin", env: {} })
	assert.equal((await readFile(file, "utf8")).match(/webscrapingapi/gu).length, 1)
	// Linux follows XDG_CONFIG_HOME; a missing file is created.
	const linux = await home()
	await configureMcp(byId("zed"), { url, token }, { home: linux, platform: "linux", env: { XDG_CONFIG_HOME: path.join(linux, "xdg") } })
	assert.deepEqual(JSON.parse(await readFile(path.join(linux, "xdg/zed/settings.json"), "utf8")), { context_servers: { webscrapingapi: { url, headers: { Authorization: `Bearer ${token}` } } } })
	// Something we can't parse is left alone.
	await writeFile(file, "{ \"context_servers\": [ }")
	assert.equal((await configureMcp(byId("zed"), { url, token }, { home: dir, platform: "darwin", env: {} })).status, "skipped")
	assert.equal(await readFile(file, "utf8"), "{ \"context_servers\": [ }")
})

test("Antigravity: ~/.gemini/config/mcp_config.json gets a serverUrl entry; skills go to ~/.gemini/config/skills", async () => {
	const dir = await home()
	assert.equal((await configureMcp(byId("antigravity"), { url, token }, { home: dir, platform: "darwin", env: {} })).status, "configured")
	assert.deepEqual(JSON.parse(await readFile(path.join(dir, ".gemini/config/mcp_config.json"), "utf8")), { mcpServers: { webscrapingapi: { serverUrl: url, headers: { Authorization: `Bearer ${token}` } } } })
	assert.equal(byId("antigravity").skillsDir({ home: dir }), path.join(dir, ".gemini/config/skills"))
	await mkdir(path.join(dir, ".gemini/antigravity"), { recursive: true })
	const found = await detectAgents({ home: dir, platform: "darwin", env: {}, which: async () => false })
	assert.ok(found.some((agent) => agent.id === "antigravity"))
})

test("Hermes Agent: config.yaml references the token by name, comments kept; the token goes in its private .env", async () => {
	const dir = await home()
	const hermes = path.join(dir, ".hermes")
	await mkdir(hermes)
	await writeFile(path.join(hermes, "config.yaml"), "# Hermes config\nmodel:\n  default: hermes-4 # pinned\nmcp_servers:\n  other:\n    url: https://other.example/mcp\n")
	await writeFile(path.join(hermes, ".env"), "OPENROUTER_API_KEY=keep-me\nWEBSCRAPINGAPI_MCP_BEARER=old\n")
	const context = { home: dir, platform: "linux", env: {} }
	assert.equal((await configureMcp(byId("hermes"), { url, token }, context)).status, "configured")
	const yaml = await readFile(path.join(hermes, "config.yaml"), "utf8")
	assert.equal(yaml, [
		"# Hermes config",
		"model:",
		"  default: hermes-4 # pinned",
		"mcp_servers:",
		"  other:",
		"    url: https://other.example/mcp",
		"  webscrapingapi:",
		`    url: ${url}`,
		"    headers:",
		"      Authorization: Bearer ${WEBSCRAPINGAPI_MCP_BEARER}",
		"    timeout: 90",
		"",
	].join("\n"))
	assert.equal(yaml.includes(token), false, "no secret in config.yaml")
	assert.equal(await readFile(path.join(hermes, ".env"), "utf8"), `OPENROUTER_API_KEY=keep-me\nWEBSCRAPINGAPI_MCP_BEARER=${token}\n`)
	if(process.platform !== "win32") assert.equal((await stat(path.join(hermes, ".env"))).mode & 0o777, 0o600)
	// Running again replaces our entry.
	await configureMcp(byId("hermes"), { url, token }, context)
	assert.equal((await readFile(path.join(hermes, "config.yaml"), "utf8")).match(/webscrapingapi:/gu).length, 1)
	assert.equal(byId("hermes").skillsDir(context), path.join(hermes, "skills"))
	// Other settings survive exactly, even integers beyond 2^53; a CRLF .env keeps CRLF.
	await writeFile(path.join(hermes, "config.yaml"), "seed: 12345678901234567890\nmcp_servers:\n")
	await writeFile(path.join(hermes, ".env"), "A=1\r\nB=2\r\n")
	await configureMcp(byId("hermes"), { url, token }, context)
	assert.match(await readFile(path.join(hermes, "config.yaml"), "utf8"), /^seed: 12345678901234567890\n/u)
	assert.equal(await readFile(path.join(hermes, ".env"), "utf8"), `A=1\r\nB=2\r\nWEBSCRAPINGAPI_MCP_BEARER=${token}\r\n`)
})

test("Hermes Agent: an empty or flow-style mcp_servers, a new file and HERMES_HOME all work; a list is left alone", async () => {
	for(const original of ["mcp_servers:\n", "mcp_servers: {}\n", ""]) {
		const dir = await home()
		const hermes = path.join(dir, "hermes-home")
		await mkdir(hermes)
		if(original) await writeFile(path.join(hermes, "config.yaml"), original)
		const result = await configureMcp(byId("hermes"), { url, token }, { home: dir, platform: "linux", env: { HERMES_HOME: hermes } })
		assert.equal(result.status, "configured", JSON.stringify(original))
		assert.match(await readFile(path.join(hermes, "config.yaml"), "utf8"), /^mcp_servers:\n {2}webscrapingapi:\n {4}url: /u, JSON.stringify(original))
	}
	const dir = await home()
	await mkdir(path.join(dir, ".hermes"))
	await writeFile(path.join(dir, ".hermes/config.yaml"), "mcp_servers:\n  - nope\n")
	assert.equal((await configureMcp(byId("hermes"), { url, token }, { home: dir, platform: "linux", env: {} })).status, "skipped")
	assert.equal(await readFile(path.join(dir, ".hermes/config.yaml"), "utf8"), "mcp_servers:\n  - nope\n")
})

test("OpenClaw: the token goes in its .env and openclaw mcp set gets only a reference, never the token", async () => {
	const dir = await home()
	const calls = []
	const run = async (command, args) => { calls.push([command, ...args]); return { code: 0 } }
	const context = { home: dir, platform: "linux", env: {}, which: async (name) => name === "openclaw", run }
	assert.equal((await configureMcp(byId("openclaw"), { url, token }, context)).status, "configured")
	assert.equal(calls.length, 1)
	assert.deepEqual(calls[0].slice(0, 4), ["openclaw", "mcp", "set", "webscrapingapi"])
	assert.deepEqual(JSON.parse(calls[0][4]), { url, transport: "streamable-http", headers: { Authorization: "Bearer ${WEBSCRAPINGAPI_MCP_BEARER}" }, requestTimeoutMs: 90000 })
	assert.equal(calls.flat().some((arg) => arg.includes(token)), false)
	assert.equal(await readFile(path.join(dir, ".openclaw/.env"), "utf8"), `WEBSCRAPINGAPI_MCP_BEARER=${token}\n`)
	if(process.platform !== "win32") assert.equal((await stat(path.join(dir, ".openclaw/.env"))).mode & 0o777, 0o600)
	// OPENCLAW_STATE_DIR moves both the .env and the skills.
	const state = path.join(dir, "state")
	await configureMcp(byId("openclaw"), { url, token }, { ...context, env: { OPENCLAW_STATE_DIR: state } })
	assert.match(await readFile(path.join(state, ".env"), "utf8"), /WEBSCRAPINGAPI_MCP_BEARER=/u)
	assert.equal(byId("openclaw").skillsDir({ home: dir, env: { OPENCLAW_STATE_DIR: state } }), path.join(state, "skills"))
	// Without the command, nothing is written.
	const missing = await home()
	assert.equal((await configureMcp(byId("openclaw"), { url, token }, { home: missing, platform: "linux", env: {}, which: async () => false, run })).status, "skipped")
	await assert.rejects(readFile(path.join(missing, ".openclaw/.env")))
	const failing = await configureMcp(byId("openclaw"), { url, token }, { ...context, run: async () => ({ code: 1 }) })
	assert.equal(failing.status, "failed")
	assert.equal(failing.message.includes(token), false)
})

test("Claude Code follows CLAUDE_CONFIG_DIR for detection and skills", async () => {
	const dir = await home()
	const config = path.join(dir, "claude-config")
	await mkdir(config)
	const context = { home: dir, platform: "linux", env: { CLAUDE_CONFIG_DIR: config }, which: async () => false }
	assert.deepEqual((await detectAgents(context)).map((agent) => agent.id), ["claude-code"])
	assert.equal(byId("claude-code").skillsDir(context), path.join(config, "skills"))
	assert.equal(byId("claude-code").skillsDir({ home: dir, env: {} }), path.join(dir, ".claude/skills"))
})

test("agent connections accept shared keys only for their MCP environment", async () => {
	const context = { home: await home(), platform: "linux", env: {} }
	const production = "https://mcp.webscrapingapi.com/mcp"
	const development = "https://mcp.example.test/mcp"
	for(const [prefix, url, other] of [["sk-wsa-", production, development], ["sk-wsa-test-", development, production]]) {
		const token = prefix + "7".repeat(48)
		assert.equal((await configureMcp(byId("cursor"), { url, token }, context)).status, "configured")
		await assert.rejects(configureMcp(byId("cursor"), { url: other, token }, context), /Invalid MCP token/u)
		const stored = JSON.parse(await readFile(path.join(context.home, ".cursor/mcp.json"), "utf8"))
		assert.deepEqual(stored.mcpServers.webscrapingapi, { url, headers: { Authorization: `Bearer ${token}` } })
	}
})
