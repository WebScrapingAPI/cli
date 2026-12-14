import { cp, readFile, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { exists } from "./files.js"

export const SKILLS = Object.freeze(["webscrapingapi", "webscrapingapi-build"])

/** Resolve only the skills shipped in this package. */
export async function skillsRoot() {
	const root = fileURLToPath(new URL("../skills/", import.meta.url))
	if(!await exists(path.join(root, "webscrapingapi", "SKILL.md"))) throw new Error("The bundled skills are missing from this installation.")
	return root
}

/** Copies one bundled skill into an agent's skills directory (what `npx skills add` does). */
export async function installSkill(agent, name, context = {}) {
	if(!SKILLS.includes(name)) throw new Error(`Unknown skill: ${name}`)
	if(!agent.skillsDir) return { status: "skipped", message: "doesn't load skills from a folder." }
	const resolved = { home: os.homedir(), platform: process.platform, env: process.env, ...context }
	const target = path.join(agent.skillsDir(resolved), name)
	await rm(target, { recursive: true, force: true })
	await cp(path.join(await skillsRoot(), name), target, { recursive: true })
	return { status: "installed", message: target }
}

/** "missing", "current" or "outdated": whether an agent's copy of a skill matches this CLI's. */
export async function skillState(agent, name, context = {}) {
	if(!agent.skillsDir) return null
	const resolved = { home: os.homedir(), platform: process.platform, env: process.env, ...context }
	const read = (file) => readFile(file, "utf8").catch(() => null)
	const installed = await read(path.join(agent.skillsDir(resolved), name, "SKILL.md"))
	if(installed === null) return "missing"
	return installed === await read(path.join(await skillsRoot(), name, "SKILL.md")) ? "current" : "outdated"
}
