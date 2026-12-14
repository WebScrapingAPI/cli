import assert from "node:assert/strict"
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test from "node:test"

import { AGENTS } from "./agents.js"
import { installSkill, skillState, skillsRoot } from "./skills.js"

test("bundled skills are found and each has a matching name in its frontmatter", async () => {
	const root = await skillsRoot()
	for(const name of ["webscrapingapi", "webscrapingapi-build"]) {
		const text = await readFile(path.join(root, name, "SKILL.md"), "utf8")
		assert.match(text, new RegExp(`^---\\nname: ${name}\\ndescription: .{40,1024}\\n`, "u"), name)
	}
})

test("a skill is copied into the agent's skills directory, replacing an older copy", async () => {
	const home = await mkdtemp(path.join(os.tmpdir(), "wsa-cli-skill-"))
	const claude = AGENTS.find((agent) => agent.id === "claude-code")
	const target = path.join(home, ".claude/skills/webscrapingapi")
	await mkdir(target, { recursive: true })
	await writeFile(path.join(target, "stale.md"), "old")
	const result = await installSkill(claude, "webscrapingapi", { home, platform: "linux", env: {} })
	assert.equal(result.status, "installed")
	assert.match(await readFile(path.join(target, "SKILL.md"), "utf8"), /name: webscrapingapi/u)
	await assert.rejects(readFile(path.join(target, "stale.md")))
	await assert.rejects(installSkill(claude, "../escape", { home, platform: "linux", env: {} }), /Unknown skill/u)
})

test("skillState tells missing, current and outdated copies apart; agents without a skills folder are skipped", async () => {
	const home = await mkdtemp(path.join(os.tmpdir(), "wsa-cli-skill-"))
	const claude = AGENTS.find((agent) => agent.id === "claude-code")
	const context = { home, platform: "linux", env: {} }
	assert.equal(await skillState(claude, "webscrapingapi", context), "missing")
	await installSkill(claude, "webscrapingapi", context)
	assert.equal(await skillState(claude, "webscrapingapi", context), "current")
	await writeFile(path.join(home, ".claude/skills/webscrapingapi/SKILL.md"), "old")
	assert.equal(await skillState(claude, "webscrapingapi", context), "outdated")
	const grok = AGENTS.find((agent) => agent.id === "grok")
	assert.equal(await skillState(grok, "webscrapingapi", context), null)
	assert.equal((await installSkill(grok, "webscrapingapi", context)).status, "skipped")
})
