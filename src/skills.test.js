import assert from "node:assert/strict"
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test from "node:test"

import { AGENTS } from "./agents.js"
import { installSkill, skillsRoot } from "./skills.js"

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
	const result = await installSkill(claude, "webscrapingapi", { home, platform: "linux" })
	assert.equal(result.status, "installed")
	assert.match(await readFile(path.join(target, "SKILL.md"), "utf8"), /name: webscrapingapi/u)
	await assert.rejects(readFile(path.join(target, "stale.md")))
	await assert.rejects(installSkill(claude, "../escape", { home, platform: "linux" }), /Unknown skill/u)
})
