import assert from "node:assert/strict"
import { mkdtemp, readFile, stat, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test from "node:test"

import { writeEnvKey } from "./env.js"

const key = `cpm_${"e".repeat(48)}`

test(".env gets the key added or replaced, other lines kept, and a missing .gitignore entry is reported", async () => {
	const dir = await mkdtemp(path.join(os.tmpdir(), "wsa-cli-env-"))
	const file = path.join(dir, ".env")
	await writeFile(file, "OTHER=1\nWEBSCRAPINGAPI_API_KEY=old\n")
	await writeFile(path.join(dir, ".gitignore"), "node_modules\n")
	const result = await writeEnvKey({ dir, apiKey: key })
	assert.equal(await readFile(file, "utf8"), `OTHER=1\nWEBSCRAPINGAPI_API_KEY=${key}\n`)
	assert.equal(result.gitignored, false)
	await writeFile(path.join(dir, ".gitignore"), "node_modules\n.env*\n")
	assert.equal((await writeEnvKey({ dir, apiKey: key })).gitignored, true)
	const fresh = await mkdtemp(path.join(os.tmpdir(), "wsa-cli-env-"))
	await writeEnvKey({ dir: fresh, apiKey: key })
	if(process.platform !== "win32") assert.equal((await stat(path.join(fresh, ".env"))).mode & 0o077, 0)
	const injected = [key, "INJECT=1"].join("\n")
	await assert.rejects(writeEnvKey({ dir, apiKey: injected }), /Invalid API key/u)
})

test("env accepts production keys by default and test keys for explicit development servers", async () => {
	const dir = await mkdtemp(path.join(os.tmpdir(), "wsa-cli-env-"))
	const production = "sk-wsa-" + "a".repeat(48)
	const development = "sk-wsa-test-" + "b".repeat(48)
	const mcpUrl = "http://127.0.0.1:3005/mcp"
	await writeEnvKey({ dir, apiKey: production })
	for(const apiKey of [development, production.slice(0, -1), production + "0", [production]]) {
		await assert.rejects(writeEnvKey({ dir, apiKey }), /Invalid API key/u)
	}
	await assert.rejects(writeEnvKey({ dir, apiKey: production, mcpUrl }), /Invalid API key/u)
	assert.equal(await readFile(path.join(dir, ".env"), "utf8"), `WEBSCRAPINGAPI_API_KEY=${production}\n`)
	await writeEnvKey({ dir, apiKey: development, mcpUrl })
	assert.equal(await readFile(path.join(dir, ".env"), "utf8"), `WEBSCRAPINGAPI_API_KEY=${development}\n`)
})
