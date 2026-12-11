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
	assert.equal((await stat(path.join(fresh, ".env"))).mode & 0o077, 0)
	const injected = [key, "INJECT=1"].join("\n")
	await assert.rejects(writeEnvKey({ dir, apiKey: injected }), /Invalid API key/u)
})
