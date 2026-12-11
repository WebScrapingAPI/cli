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
	assert.equal((await stat(file)).mode & 0o777, 0o600)
	assert.equal((await stat(path.dirname(file))).mode & 0o777, 0o700)
	assert.deepEqual(await readCredentials({ env, platform: "linux", home }), { mcpUrl: "https://mcp.example.test/mcp", mcpToken: token, apiKey: null })
	await clearCredentials({ env, platform: "linux", home })
	assert.equal(await readCredentials({ env, platform: "linux", home }), null)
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
