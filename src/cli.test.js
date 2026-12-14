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
		configureProjectMcp: async (agent, connection) => { calls.push(["project", agent.id, connection.url]); return { status: "configured", message: "" } },
		setWebDefaults: async (agent, options) => { calls.push(["defaults", agent.id, Boolean(options.undo)]); return { status: "configured", message: "" } },
		skillState: async () => "current",
		connectMcp: async ({ token: bearer }) => fakeClient(calls, bearer),
		readStdin: async () => "",
		out: () => {},
		confirm: async () => true,
		...overrides,
	}
}

function fakeClient(calls, bearer, { usage = null } = {}) {
	return {
		async listTools() { return [{ name: "web_read" }, ...(usage ? [{ name: "account_usage" }] : [])] },
		async callTool(name) { calls.push(["tool", name, bearer]); return { payload: usage, images: [] } },
		async close() { calls.push(["close"]) },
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
		assert.equal(await run(["usage"], { ...d, log: log(d) }), 1)
		assert.deepEqual(d.calls, [])
		d.env.WEBSCRAPINGAPI_MCP_URL = mcpUrl
		assert.equal(await run(["env"], { ...d, log: log(d) }), 0)
		assert.equal(d.calls[0][0], "env")
		assert(!d.output.join("\n").includes(key))
	}
})

test("logout requests token revocation and clears the saved sign-in; status never prints secrets", async () => {
	const stored = { mcpUrl: "https://mcp.webscrapingapi.com/mcp", mcpToken: token, apiKey }
	const d = deps({ stored })
	await run(["status"], { ...d, log: log(d) })
	assert.match(d.output.join("\n"), /Signed in/u)
	assert.equal(d.output.join("\n").includes(token), false)
	d.calls.length = 0
	await run(["logout"], { ...d, log: log(d) })
	assert.deepEqual(d.calls, [["revoke"], ["clear"]])
	assert.match(d.output.join("\n"), /requested revocation/iu)
	assert.match(d.output.join("\n"), /dashboard tokens remain valid/iu)
})

test("logout clears a shared key locally and reports a failed revocation without claiming success", async () => {
	const stored = { mcpUrl: "https://mcp.webscrapingapi.com/mcp", mcpToken: null, apiKey }
	const key = deps({ stored })
	assert.equal(await run(["logout"], { ...key, log: log(key) }), 0)
	assert.deepEqual(key.calls, [["clear"]])
	assert.match(key.output.join("\n"), /shared API keys and dashboard tokens remain valid/iu)
	assert.doesNotMatch(key.output.join("\n"), /revoked|requested revocation/iu)
	assert.equal(key.output.join("\n").includes(apiKey), false)
	const failed = deps({ stored: { ...stored, mcpToken: token }, revokeToken: async () => false })
	assert.equal(await run(["logout"], { ...failed, log: log(failed) }), 0)
	assert.equal(await failed.readCredentials(), null)
	assert.match(failed.output.join("\n"), /could not confirm revocation/iu)
	assert.equal(failed.output.join("\n").includes(token), false)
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

test("login --api-key verifies the key against the MCP server and saves it; - reads it from stdin", async () => {
	const d = deps()
	assert.equal(await run(["login", "--api-key", apiKey], { ...d, log: log(d) }), 0)
	assert.deepEqual(d.calls, [["close"], ["save", false]])
	assert.deepEqual(await d.readCredentials(), { mcpUrl: "https://mcp.webscrapingapi.com/mcp", mcpToken: null, apiKey })
	const piped = deps({ readStdin: async () => `${token}\n` })
	assert.equal(await run(["login", "--api-key", "-"], { ...piped, log: log(piped) }), 0)
	assert.deepEqual(piped.calls, [["close"], ["save", true]])
	const bad = deps()
	assert.equal(await run(["login", "--api-key", "sk-something"], { ...bad, log: log(bad) }), 1)
	assert.deepEqual(bad.calls, [])
	assert.equal(bad.output.join("\n").includes("sk-something"), false)
	const refused = deps({ connectMcp: async () => { throw new Error("Your sign-in was refused. Run `login` again.") } })
	assert.equal(await run(["login", "--api-key", apiKey], { ...refused, log: log(refused) }), 1)
	assert.equal(refused.calls.some(([name]) => name === "save"), false, "a refused key is not saved")
})

test("login --no-browser passes the flag through to the browser sign-in", async () => {
	let seen
	const d = deps({ browserLogin: async (options) => { seen = options.noBrowser; return { mcpToken: token, apiKey } } })
	assert.equal(await run(["login", "--no-browser"], { ...d, log: log(d) }), 0)
	assert.equal(seen, true)
})

test("service commands use the environment key first, then the saved sign-in", async () => {
	const stored = { mcpUrl: "https://mcp.webscrapingapi.com/mcp", mcpToken: token, apiKey: null }
	const fromEnv = deps({ stored, env: { WEBSCRAPINGAPI_API_KEY: apiKey } })
	assert.equal(await run(["usage"], { ...fromEnv, log: log(fromEnv) }), 0)
	assert.deepEqual(fromEnv.calls, [["tool", "account_usage", apiKey], ["close"]])
	const saved = deps({ stored })
	await run(["usage"], { ...saved, log: log(saved) })
	assert.deepEqual(saved.calls[0], ["tool", "account_usage", token])
	// A per-product key belongs to the user's own code: ignored with a message, never printed.
	const product = deps({ stored, env: { WEBSCRAPINGAPI_API_KEY: "a".repeat(32) } })
	await run(["usage"], { ...product, log: log(product) })
	assert.deepEqual(product.calls[0], ["tool", "account_usage", token])
	assert.match(product.output.join("\n"), /Ignoring WEBSCRAPINGAPI_API_KEY/u)
	assert.equal(product.output.join("\n").includes("a".repeat(32)), false)
	const none = deps()
	assert.equal(await run(["usage"], { ...none, log: log(none) }), 1)
	assert.match(none.output.join("\n"), /Not signed in/u)
})

test("init --project writes URL-only configs without signing in; --skip-mcp and --skip-skills leave steps out", async () => {
	const d = deps()
	assert.equal(await run(["init", "--all", "--project"], { ...d, log: log(d) }), 0)
	assert.deepEqual(d.calls, [
		["project", "claude-code", "https://mcp.webscrapingapi.com/mcp"], ["project", "cursor", "https://mcp.webscrapingapi.com/mcp"],
		["skill", "claude-code", "webscrapingapi"], ["skill", "cursor", "webscrapingapi"],
	])
	const skills = deps()
	await run(["init", "--all", "--skip-mcp"], { ...skills, log: log(skills) })
	assert.deepEqual(skills.calls, [["skill", "claude-code", "webscrapingapi"], ["skill", "cursor", "webscrapingapi"]], "no sign-in without MCP")
	const mcp = deps()
	await run(["init", "--all", "--skip-skills", "--browser"], { ...mcp, log: log(mcp) })
	assert.deepEqual(mcp.calls.map(([name]) => name), ["login", "save", "mcp", "mcp"])
})

test("setup defaults turns the agents' own web tools off, and --undo back on", async () => {
	const d = deps()
	assert.equal(await run(["setup", "defaults", "--agent", "claude-code"], { ...d, log: log(d) }), 0)
	assert.equal(await run(["setup", "defaults", "--agent", "codex", "--undo"], { ...d, log: log(d) }), 0)
	assert.deepEqual(d.calls, [["defaults", "claude-code", false], ["defaults", "codex", true]])
})

test("version and --version print the package version on stdout", async () => {
	for(const argv of [["version"], ["--version"], ["-V"]]) {
		let printed = ""
		const d = deps({ out: (text) => { printed += text } })
		assert.equal(await run(argv, { ...d, log: log(d) }), 0)
		assert.match(printed, /^\d+\.\d+\.\d+\n$/u)
	}
})

test("status shows credits when the account has them, and outdated skills", async () => {
	const stored = { mcpUrl: "https://mcp.webscrapingapi.com/mcp", mcpToken: token, apiKey }
	const usage = { accounts: [{ products: ["package"], usage: { period: { availableMicros: "1500000000", fundedMicros: "2000000000", endsAt: "2027-01-01T00:00:00Z" } } }] }
	const d = deps({
		stored,
		connectMcp: async ({ token: bearer }) => fakeClient([], bearer, { usage }),
		skillState: async (agent) => (agent.id === "cursor" ? "outdated" : "current"),
	})
	assert.equal(await run(["status"], { ...d, log: log(d) }), 0)
	const text = d.output.join("\n")
	assert.match(text, /package: 1,500 of 2,000 credits left, renews 2027-01-01/u)
	assert.match(text, /out of date for Cursor\./u)
	const offline = deps({ stored, connectMcp: async () => { throw new Error("offline") } })
	assert.equal(await run(["status"], { ...offline, log: log(offline) }), 0)
	assert.match(offline.output.join("\n"), /Credits: unavailable \(offline\)/u)
})

test("bad command-line usage of a service command exits 2", async () => {
	const d = deps({ stored: { mcpUrl: "https://mcp.webscrapingapi.com/mcp", mcpToken: token, apiKey: null } })
	assert.equal(await run(["search"], { ...d, log: log(d) }), 2)
	assert.match(d.output.join("\n"), /Usage: search/u)
	assert.equal(await run(["data", "amazon", "--param", "novalue"], { ...d, log: log(d) }), 2)
})

test("key-only login and services check the destination before sending shared keys", async () => {
	const production = "https://mcp.webscrapingapi.com/mcp"
	const development = "https://mcp.example.test/mcp"
	for(const [prefix, mcpUrl, other] of [["sk-wsa-", production, development], ["sk-wsa-test-", development, production]]) {
		const key = prefix + "7".repeat(48)
		const d = deps({ env: { WEBSCRAPINGAPI_MCP_URL: mcpUrl }, readStdin: async () => key })
		assert.equal(await run(["login", "--api-key", "-"], { ...d, log: log(d) }), 0)
		assert.deepEqual(await d.readCredentials(), { mcpUrl, mcpToken: null, apiKey: key })
		assert.equal(await run(["usage"], { ...d, log: log(d) }), 0)
		assert.deepEqual(d.calls.at(-2), ["tool", "account_usage", key])
		const wrong = deps({
			env: { WEBSCRAPINGAPI_MCP_URL: other, WEBSCRAPINGAPI_API_KEY: key },
			stored: { mcpUrl: other, mcpToken: token, apiKey: null },
		})
		assert.equal(await run(["login", "--api-key", key], { ...wrong, log: log(wrong) }), 1)
		assert.equal(await run(["usage"], { ...wrong, log: log(wrong) }), 1)
		assert.deepEqual(wrong.calls, [])
		assert(![...d.output, ...wrong.output].join("\n").includes(key))
	}
})
