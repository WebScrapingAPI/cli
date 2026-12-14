import assert from "node:assert/strict"
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test from "node:test"

import { AGENTS } from "./agents.js"
import { disableCodexWebSearch, restoreCodexWebSearch, setWebDefaults } from "./defaults.js"

const agent = (id) => AGENTS.find((item) => item.id === id)

async function home() {
	return mkdtemp(path.join(os.tmpdir(), "wsa-cli-defaults-"))
}

test("Claude Code: WebFetch and WebSearch are denied in user settings; undo removes only the rules setup added", async () => {
	const dir = await home()
	await mkdir(path.join(dir, ".claude"))
	const file = path.join(dir, ".claude/settings.json")
	await writeFile(file, JSON.stringify({ model: "opus", permissions: { allow: ["Bash(ls)"], deny: ["Read(.env)", "WebFetch"] } }))
	const context = { home: dir, env: {}, platform: "linux" }
	assert.equal((await setWebDefaults(agent("claude-code"), {}, context)).status, "configured")
	assert.deepEqual(JSON.parse(await readFile(file, "utf8")), { model: "opus", permissions: { allow: ["Bash(ls)"], deny: ["Read(.env)", "WebFetch", "WebSearch"] } })
	assert.equal((await setWebDefaults(agent("claude-code"), {}, context)).status, "unchanged")
	assert.equal((await setWebDefaults(agent("claude-code"), { undo: true }, context)).status, "configured")
	// The user denied WebFetch before setup: it stays.
	assert.deepEqual(JSON.parse(await readFile(file, "utf8")), { model: "opus", permissions: { allow: ["Bash(ls)"], deny: ["Read(.env)", "WebFetch"] } })
	assert.equal((await setWebDefaults(agent("claude-code"), { undo: true }, context)).status, "unchanged", "nothing left to undo")
})

test("Claude Code: CLAUDE_CONFIG_DIR is honoured, a missing file is created and JSONC is left alone", async () => {
	const dir = await home()
	const config = path.join(dir, "claude-config")
	const context = { home: dir, env: { CLAUDE_CONFIG_DIR: config }, platform: "linux" }
	assert.equal((await setWebDefaults(agent("claude-code"), {}, context)).status, "configured")
	assert.deepEqual(JSON.parse(await readFile(path.join(config, "settings.json"), "utf8")), { permissions: { deny: ["WebFetch", "WebSearch"] } })
	const original = "{ // mine\n}"
	await writeFile(path.join(config, "settings.json"), original)
	assert.equal((await setWebDefaults(agent("claude-code"), {}, context)).status, "skipped")
	assert.equal(await readFile(path.join(config, "settings.json"), "utf8"), original)
})

test("Codex: web_search is set at the root, before the first table, and restored exactly", () => {
	assert.deepEqual(disableCodexWebSearch(""), { text: 'web_search = "disabled"\n', previous: null })
	const text = 'model = "gpt-5"\n\n[mcp_servers.other]\nweb_search = "keep"\n'
	const { text: updated, previous } = disableCodexWebSearch(text)
	assert.equal(updated, `web_search = "disabled"\n${text}`)
	assert.equal(restoreCodexWebSearch(updated, previous), text)
	const live = disableCodexWebSearch('web_search = "live"\n[x]\n')
	assert.equal(live.text, 'web_search = "disabled"\n[x]\n')
	assert.equal(restoreCodexWebSearch(live.text, live.previous), 'web_search = "live"\n[x]\n')
	assert.equal(restoreCodexWebSearch('web_search = "cached"\n', null), 'web_search = "cached"\n', "a value changed since is kept")
})

test("Codex config under CODEX_HOME: undo brings back the user's own value; agents without a setting are skipped", async () => {
	const dir = await home()
	await mkdir(path.join(dir, "codex"))
	const file = path.join(dir, "codex/config.toml")
	await writeFile(file, 'web_search = "live"\nmodel = "gpt-5"\n')
	const context = { home: dir, env: { CODEX_HOME: path.join(dir, "codex") }, platform: "linux" }
	assert.equal((await setWebDefaults(agent("codex"), {}, context)).status, "configured")
	assert.equal(await readFile(file, "utf8"), 'web_search = "disabled"\nmodel = "gpt-5"\n')
	assert.equal((await setWebDefaults(agent("codex"), {}, context)).status, "unchanged")
	assert.equal((await setWebDefaults(agent("codex"), { undo: true }, context)).status, "configured")
	assert.equal(await readFile(file, "utf8"), 'web_search = "live"\nmodel = "gpt-5"\n')
	// A user who disabled web search themselves keeps it disabled after undo.
	await writeFile(file, 'web_search = "disabled"\n')
	assert.equal((await setWebDefaults(agent("codex"), {}, context)).status, "unchanged")
	assert.equal((await setWebDefaults(agent("codex"), { undo: true }, context)).status, "unchanged")
	assert.equal(await readFile(file, "utf8"), 'web_search = "disabled"\n')
	assert.equal((await setWebDefaults(agent("cursor"), {}, context)).status, "skipped")
})

test("undo restores each Claude Code and Codex profile independently", async () => {
	const dir = await home()
	const profiles = []
	for(const [id, deny, search] of [["work", "WebFetch", "live"], ["personal", "WebSearch", "cached"]]) {
		const folder = path.join(dir, id)
		await mkdir(folder)
		const context = { home: dir, env: { CLAUDE_CONFIG_DIR: folder, CODEX_HOME: folder }, platform: "linux" }
		const claude = path.join(folder, "settings.json")
		const codex = path.join(folder, "config.toml")
		const settings = { permissions: { deny: [deny] } }
		const config = 'web_search = "' + search + '"\n'
		await writeFile(claude, JSON.stringify(settings))
		await writeFile(codex, config)
		for(const name of ["claude-code", "codex"]) await setWebDefaults(agent(name), {}, context)
		profiles.push({ context, claude, codex, settings, config })
	}
	for(const { context, claude, codex, settings, config } of profiles.reverse()) {
		for(const name of ["claude-code", "codex"]) await setWebDefaults(agent(name), { undo: true }, context)
		assert.deepEqual(JSON.parse(await readFile(claude, "utf8")), settings)
		assert.equal(await readFile(codex, "utf8"), config)
	}
})
