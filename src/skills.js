import { cp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { exists } from "./files.js"

export const SKILLS = Object.freeze(["webscrapingapi", "webscrapingapi-build"])

/** The packaged copy (apps/cli/skills, made by prepack) or the monorepo source (agent-skills/skills). */
export async function skillsRoot() {
	const here = path.dirname(fileURLToPath(import.meta.url))
	for(const candidate of [path.join(here, "..", "skills"), path.join(here, "..", "..", "..", "agent-skills", "skills")]) {
		if(await exists(path.join(candidate, "webscrapingapi", "SKILL.md"))) return candidate
	}
	throw new Error("The bundled skills are missing from this installation.")
}

/** Copies one bundled skill into an agent's skills directory (what `npx skills add` does). */
export async function installSkill(agent, name, context = {}) {
	if(!SKILLS.includes(name)) throw new Error(`Unknown skill: ${name}`)
	const resolved = { home: os.homedir(), platform: process.platform, env: process.env, ...context }
	const target = path.join(agent.skillsDir(resolved), name)
	await rm(target, { recursive: true, force: true })
	await cp(path.join(await skillsRoot(), name), target, { recursive: true })
	return { status: "installed", message: target }
}
