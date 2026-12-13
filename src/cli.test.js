import assert from "node:assert/strict"
import test from "node:test"

import { run } from "./cli.js"

const token = ["wsa", "mcp", "1".repeat(64)].join("_")
const apiKey = `cpm_${"2".repeat(48)}`

function deps(overrides = {}) {
	const calls = []
	const agents = [{ id: "claude-code", name: "Claude Code" }, { id: "cursor", name: "Cursor" }]
	let stored = overrides.stored ?? null
	return {
		calls,
		output: [],
		env: {},
		readCredentials: async () => stored,
		saveCredentials: async (value) => { calls.push(["save", value.mcpToken === token]); stored = value },
		clearCredentials: async () => { calls.push(["clear"]); stored = null },
		browserLogin: async ({ mcpUrl }) => { calls.push(["login", mcpUrl]); return { mcpToken: token, apiKey } },
		revokeToken: async () => { calls.push(["revoke"]); return true },
		detectAgents: async () => agents,
		configureMcp: async (agent, connection) => { calls.push(["mcp", agent.id, connection.token === token]); return { status: "configured", message: "" } },
		installSkill: async (agent, name) => { calls.push(["skill", agent.id, name]); return { status: "installed", message: "" } },
		writeEnvKey: async ({ apiKey: value }) => { calls.push(["env", value === apiKey]); return { file: ".env", gitignored: true } },
		confirm: async () => true,
		...overrides,
	}
}

function log(d) {
	return (line) => d.output.push(line)
}

test("init --all --browser signs in, connects MCP and adds the skill for every detected agent", async () => {
	const d = deps()
	const code = await run(["init", "--all", "--browser"], { ...d, log: log(d) })
	assert.equal(code, 0)
	assert.deepEqual(d.calls, [
		["login", "https://mcp.webscrapingapi.com/mcp"], ["save", true],
		["mcp", "claude-code", true], ["mcp", "cursor", true],
		["skill", "claude-code", "webscrapingapi"], ["skill", "cursor", "webscrapingapi"],
	])
	assert.equal(d.output.join("\n").includes(token), false, "never prints the token")
	assert.equal(d.output.join("\n").includes(apiKey), false, "never prints the key")
})

test("an existing sign-in is reused; --browser forces a new one and keeps the old token working for agents not reconfigured", async () => {
	const stored = { mcpUrl: "https://mcp.webscrapingapi.com/mcp", mcpToken: token, apiKey: null }
	const reuse = deps({ stored })
	await run(["init", "--all"], { ...reuse, log: log(reuse) })
	assert.equal(reuse.calls.some(([name]) => name === "login"), false)
	const fresh = deps({ stored: { ...stored, mcpToken: ["wsa", "mcp", "9".repeat(64)].join("_") } })
	await run(["init", "--all", "--browser"], { ...fresh, log: log(fresh) })
	assert.deepEqual(fresh.calls.slice(0, 2), [["login", "https://mcp.webscrapingapi.com/mcp"], ["save", true]])
	assert.equal(fresh.calls.some(([name]) => name === "revoke"), false)
})

test("setup build signs in and adds only the build skill", async () => {
	const d = deps()
	assert.equal(await run(["setup", "build", "--browser", "--yes"], { ...d, log: log(d) }), 0)
	assert.deepEqual(d.calls.filter(([name]) => name !== "save"), [
		["login", "https://mcp.webscrapingapi.com/mcp"],
		["skill", "claude-code", "webscrapingapi-build"], ["skill", "cursor", "webscrapingapi-build"],
	])
	assert.match(d.output.join("\n"), /webscrapingapi-cli env/u)
})

test("--agent limits the agents and unknown agents are an error", async () => {
	const d = deps()
	await run(["init", "--agent", "cursor", "--yes"], { ...d, log: log(d) })
	assert.deepEqual(d.calls.filter(([name]) => name === "mcp").map(([, id]) => id), ["cursor"])
	const bad = deps()
	assert.equal(await run(["init", "--agent", "nope", "--yes"], { ...bad, log: log(bad) }), 1)
})

test("without --all or --yes the user confirms each agent", async () => {
	const answers = [true, false]
	const d = deps({ confirm: async () => answers.shift() })
	await run(["init"], { ...d, log: log(d) })
	assert.deepEqual(d.calls.filter(([name]) => name === "mcp").map(([, id]) => id), ["claude-code"])
})

test("env writes the key when the account has a shared key, and explains otherwise", async () => {
	const withKey = deps({ stored: { mcpUrl: "https://mcp.webscrapingapi.com/mcp", mcpToken: token, apiKey } })
	assert.equal(await run(["env"], { ...withKey, log: log(withKey) }), 0)
	assert.deepEqual(withKey.calls, [["env", true]])
	const legacy = deps({ stored: { mcpUrl: "https://mcp.webscrapingapi.com/mcp", mcpToken: token, apiKey: null } })
	assert.equal(await run(["env"], { ...legacy, log: log(legacy) }), 1)
	assert.match(legacy.output.join("\n"), /dashboard/u)
})

test("status and env only use the selected MCP server's sign-in, even with a legacy key", async () => {
	const mcpUrl = "https://mcp.example.test/mcp"
	for(const key of [apiKey, "sk-wsa-test-" + "3".repeat(48)]) {
		const d = deps({ stored: { mcpUrl, mcpToken: token, apiKey: key } })
		assert.equal(await run(["status"], { ...d, log: log(d) }), 0)
		assert.match(d.output[0], /Not signed in/u)
		assert.equal(await run(["env"], { ...d, log: log(d) }), 1)
		assert.deepEqual(d.calls, [])
		d.env.WEBSCRAPINGAPI_MCP_URL = mcpUrl
		assert.equal(await run(["env"], { ...d, log: log(d) }), 0)
		assert.equal(d.calls[0][0], "env")
		assert(!d.output.join("\n").includes(key))
	}
})

test("logout revokes and forgets the token; status never prints secrets", async () => {
	const stored = { mcpUrl: "https://mcp.webscrapingapi.com/mcp", mcpToken: token, apiKey }
	const d = deps({ stored })
	await run(["status"], { ...d, log: log(d) })
	assert.match(d.output.join("\n"), /Signed in/u)
	assert.equal(d.output.join("\n").includes(token), false)
	await run(["logout"], { ...d, log: log(d) })
	assert.deepEqual(d.calls, [["revoke"], ["clear"]])
})

test("WEBSCRAPINGAPI_MCP_URL overrides the server for local testing, HTTPS or loopback only", async () => {
	const d = deps({ env: { WEBSCRAPINGAPI_MCP_URL: "http://127.0.0.1:3005/mcp" } })
	await run(["init", "--all", "--browser"], { ...d, log: log(d) })
	assert.deepEqual(d.calls[0], ["login", "http://127.0.0.1:3005/mcp"])
	const bad = deps({ env: { WEBSCRAPINGAPI_MCP_URL: "http://evil.example/mcp" } })
	assert.equal(await run(["init", "--all"], { ...bad, log: log(bad) }), 1)
})

test("help and unknown commands", async () => {
	const d = deps()
	assert.equal(await run(["--help"], { ...d, log: log(d) }), 0)
	assert.match(d.output.join("\n"), /init/u)
	assert.equal(await run(["launch-rockets"], { ...d, log: log(d) }), 1)
})
