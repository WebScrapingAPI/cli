// `setup defaults`: turn off an agent's own web fetch and search so web work goes through WebScrapingAPI.
// What we change is recorded next to the saved sign-in, so --undo reverses only our changes.
import os from "node:os"
import path from "node:path"

import { readJsonConfig } from "./agents.js"
import { credentialsPath } from "./credentials.js"
import { readText, writeFileAtomic } from "./files.js"

const CLAUDE_TOOLS = Object.freeze(["WebFetch", "WebSearch"])
const CODEX_LINE = 'web_search = "disabled"'

function statePath(context) {
	return path.join(path.dirname(credentialsPath(context)), "web-defaults.json")
}

async function readState(context) {
	const state = await readJsonConfig(statePath(context)).catch(() => null)
	return state ?? {}
}

// Each profile has its own settings file. Only undo changes made to that file.
async function saveState(context, file, value) {
	const { [file]: _previous, ...others } = await readState(context)
	const next = value === undefined ? others : { ...others, [file]: value }
	await writeFileAtomic(statePath(context), `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 })
}

function claudeSettings({ home, env }) {
	return path.resolve(env?.CLAUDE_CONFIG_DIR || path.join(home, ".claude"), "settings.json")
}

async function writeClaudeDeny(file, config, permissions, deny) {
	const { deny: _deny, ...otherPermissions } = permissions
	const updated = { ...config, permissions: { ...otherPermissions, ...(deny.length ? { deny } : {}) } }
	await writeFileAtomic(file, `${JSON.stringify(updated, null, 2)}\n`, { mode: 0o600 })
}

/** Claude Code: deny its WebFetch and WebSearch tools in user settings (permissions.deny). */
async function claudeDefaults(context, undo) {
	const file = claudeSettings(context)
	const config = await readJsonConfig(file)
	if(config === null) return { status: "skipped", message: `could not read ${file} (it is not plain JSON).` }
	const permissions = config.permissions && typeof config.permissions === "object" && !Array.isArray(config.permissions) ? config.permissions : {}
	const deny = Array.isArray(permissions.deny) ? permissions.deny : []
	const recorded = (await readState(context))[file]
	const ours = Array.isArray(recorded?.added) ? recorded.added.filter((rule) => CLAUDE_TOOLS.includes(rule)) : []
	if(undo) {
		// Rules the user had before setup stay.
		const next = deny.filter((rule) => !ours.includes(rule))
		if(next.length !== deny.length) await writeClaudeDeny(file, config, permissions, next)
		if(recorded) await saveState(context, file, undefined)
		return { status: next.length === deny.length ? "unchanged" : "configured", message: file }
	}
	const added = CLAUDE_TOOLS.filter((rule) => !deny.includes(rule))
	if(!added.length) return { status: "unchanged", message: file }
	await writeClaudeDeny(file, config, permissions, [...deny, ...added])
	await saveState(context, file, { added: [...new Set([...ours, ...added])] })
	return { status: "configured", message: file }
}

/** The root-level web_search line (before the first table) of a Codex config: its index, or -1. */
function codexLineIndex(lines) {
	const firstTable = lines.findIndex((line) => /^\s*\[/u.test(line))
	const rootEnd = firstTable === -1 ? lines.length : firstTable
	return lines.slice(0, rootEnd).findIndex((line) => /^\s*web_search\s*=/u.test(line))
}

/** Sets `web_search = "disabled"` at the root; returns the new text and the line it replaced (or null). */
export function disableCodexWebSearch(text) {
	const lines = text.split("\n")
	const index = codexLineIndex(lines)
	if(index === -1) return { text: text.trim() ? `${CODEX_LINE}\n${text}` : `${CODEX_LINE}\n`, previous: null }
	if(lines[index].trim() === CODEX_LINE) return { text, previous: lines[index] }
	return { text: lines.map((line, at) => (at === index ? CODEX_LINE : line)).join("\n"), previous: lines[index] }
}

/** Puts back the line setup replaced, or removes ours; a value the user has since changed is kept. */
export function restoreCodexWebSearch(text, previous) {
	const lines = text.split("\n")
	const index = codexLineIndex(lines)
	if(index === -1 || lines[index].trim() !== CODEX_LINE) return text
	if(typeof previous === "string") return lines.map((line, at) => (at === index ? previous : line)).join("\n")
	return lines.filter((_, at) => at !== index).join("\n")
}

async function codexDefaults(context, undo) {
	const { home, env } = context
	const file = path.resolve(env?.CODEX_HOME || path.join(home, ".codex"), "config.toml")
	const text = (await readText(file)) ?? ""
	const recorded = (await readState(context))[file]
	if(undo) {
		if(!recorded) return { status: "unchanged", message: file }
		const restored = restoreCodexWebSearch(text, recorded.previous)
		if(restored !== text) await writeFileAtomic(file, restored, { mode: 0o600 })
		await saveState(context, file, undefined)
		return { status: restored === text ? "unchanged" : "configured", message: file }
	}
	const { text: updated, previous } = disableCodexWebSearch(text)
	if(updated === text) return { status: "unchanged", message: file }
	await writeFileAtomic(file, updated, { mode: 0o600 })
	// Running setup twice keeps the first record: that is the user's own setting.
	if(!recorded) await saveState(context, file, { previous })
	return { status: "configured", message: file }
}

/** Turns an agent's native web tools off (or back on with undo). Agents without such a setting are skipped. */
export async function setWebDefaults(agent, { undo = false } = {}, context = {}) {
	const resolved = { home: os.homedir(), env: process.env, platform: process.platform, ...context }
	if(agent.id === "claude-code") return claudeDefaults(resolved, undo)
	if(agent.id === "codex") return codexDefaults(resolved, undo)
	return { status: "skipped", message: "has no setting to turn off its own web tools." }
}
