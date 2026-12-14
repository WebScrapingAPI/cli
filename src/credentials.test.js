import assert from "node:assert/strict"
import { mkdtemp, readFile, stat, writeFile, mkdir } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test from "node:test"

import { clearCredentials, credentialsPath, readCredentials, saveCredentials } from "./credentials.js"

const token = ["wsa", "mcp", "a".repeat(64)].join("_")

test("credentials live in a private directory with a 0600 file and round-trip", async () => {
	const home = await mkdtemp(path.join(os.tmpdir(), "wsa-cli-cred-"))
	const env = { HOME: home }
	const file = credentialsPath({ env, platform: "linux", home })
	assert.equal(file, path.join(home, ".config/webscrapingapi-cli/credentials.json"))
	await saveCredentials({ mcpUrl: "https://mcp.example.test/mcp", mcpToken: token, apiKey: null }, { env, platform: "linux", home })
	if(process.platform !== "win32") {
		assert.equal((await stat(file)).mode & 0o777, 0o600)
		assert.equal((await stat(path.dirname(file))).mode & 0o777, 0o700)
	}
	assert.deepEqual(await readCredentials({ env, platform: "linux", home }), { mcpUrl: "https://mcp.example.test/mcp", mcpToken: token, apiKey: null })
	await clearCredentials({ env, platform: "linux", home })
	assert.equal(await readCredentials({ env, platform: "linux", home }), null)
})

test("shared keys must match the server even when loading an existing credentials file", async () => {
	const options = { home: await mkdtemp(path.join(os.tmpdir(), "wsa-cli-cred-")), env: {}, platform: "linux" }
	const production = "https://mcp.webscrapingapi.com/mcp"
	const other = "https://mcp.example.test/mcp"
	for(const [mcpUrl, mismatch, prefix] of [[production, other, "sk-wsa-"], [other, production, "sk-wsa-test-"]]) {
		const credentials = { mcpToken: token, mcpUrl, apiKey: prefix + "1".repeat(48) }
		await saveCredentials(credentials, options)
		assert.deepEqual(await readCredentials(options), credentials)
		const invalid = { ...credentials, mcpUrl: mismatch }
		await assert.rejects(saveCredentials(invalid, options), /Invalid API key/u)
		await writeFile(credentialsPath(options), JSON.stringify(invalid))
		assert.deepEqual(await readCredentials(options), { ...invalid, apiKey: null })
	}
})

test("XDG_CONFIG_HOME is honoured and malformed files read as signed out", async () => {
	const home = await mkdtemp(path.join(os.tmpdir(), "wsa-cli-cred-"))
	const env = { XDG_CONFIG_HOME: path.join(home, "xdg") }
	const file = credentialsPath({ env, platform: "linux", home })
	assert.equal(file, path.join(home, "xdg/webscrapingapi-cli/credentials.json"))
	await mkdir(path.dirname(file), { recursive: true })
	await writeFile(file, "not json")
	assert.equal(await readCredentials({ env, platform: "linux", home }), null)
	await writeFile(file, JSON.stringify({ mcpUrl: "https://x/mcp", mcpToken: "bad" }))
	assert.equal(await readCredentials({ env, platform: "linux", home }), null)
	assert.ok((await readFile(file, "utf8")).length)
})

test("key-only credentials round-trip and invalid saved connections cannot supply a bearer", async () => {
	const options = { env: {}, platform: "linux", home: await mkdtemp(path.join(os.tmpdir(), "wsa-cli-cred-")) }
	const mcpUrl = "https://mcp.webscrapingapi.com/mcp"
	const apiKey = "sk-wsa-" + "7".repeat(48)
	await saveCredentials({ mcpUrl, apiKey }, options)
	assert.deepEqual(await readCredentials(options), { mcpUrl, mcpToken: null, apiKey })
	for(const entry of [
		{ mcpUrl: "https://mcp.example.test/mcp", apiKey },
		{ mcpUrl: "http://example.test/mcp", mcpToken: token },
		{ mcpUrl, mcpToken: [token] },
	]) {
		await writeFile(credentialsPath(options), JSON.stringify(entry))
		assert.equal(await readCredentials(options), null)
	}
})
