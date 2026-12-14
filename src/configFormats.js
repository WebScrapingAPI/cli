// Config formats beyond plain JSON and TOML: Zed's commented JSON, Hermes Agent's YAML,
// and the dotenv files Hermes Agent and OpenClaw read secrets from.
import { stat } from "node:fs/promises"

import jsonc from "jsonc-parser"
import { isMap, isScalar, parseDocument } from "yaml"

import { readText, writeFileAtomic, writePrivateFile } from "./files.js"

/** The variable that carries the token for agents whose config references secrets by name instead of holding them. */
export const TOKEN_ENV = "WEBSCRAPINGAPI_MCP_BEARER"
export const TOKEN_REFERENCE = `Bearer \${${TOKEN_ENV}}`

const skipped = (message) => ({ status: "skipped", message })

async function modeOf(file, fallback) {
	return stat(file).then((info) => info.mode & 0o777, () => fallback)
}

/** Sets NAME=value in a dotenv file, keeping every other line. */
export function withEnvLine(text, name, value) {
	const assignment = new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=`, "u")
	const eol = text?.includes("\r\n") ? "\r\n" : "\n"
	const kept = (text ?? "").split(/\r?\n/u).filter((line) => !assignment.test(line))
	while(kept.length && !kept[kept.length - 1].trim()) kept.pop()
	return `${[...kept, `${name}=${value}`].join(eol)}${eol}`
}

/** Puts the token in an agent's own .env (owner-only), so its config holds only ${WEBSCRAPINGAPI_MCP_BEARER}. */
export async function writeTokenEnv(file, token) {
	await writePrivateFile(file, withEnvLine(await readText(file), TOKEN_ENV, token))
}

/** Sets one key path in a JSON-with-comments file (Zed settings), keeping comments and formatting. */
export async function writeJsoncServer(file, keyPath, entry) {
	const text = (await readText(file)) ?? ""
	if(text.trim()) {
		const errors = []
		const root = jsonc.parse(text, errors, { allowTrailingComma: true })
		if(errors.length || !root || typeof root !== "object" || Array.isArray(root)) return skipped(`could not read ${file}. Add the server by hand.`)
		const parent = keyPath.slice(0, -1).reduce((node, key) => node?.[key], root)
		if(parent !== undefined && (!parent || typeof parent !== "object" || Array.isArray(parent))) return skipped(`${file} has a ${keyPath[0]} value we can't update. Add the server by hand.`)
	}
	// Inserted first in its object, so neighbouring entries and their trailing comments stay as they are.
	const edits = jsonc.modify(text, keyPath, entry, {
		formattingOptions: { insertSpaces: true, tabSize: 2, eol: text.includes("\r\n") ? "\r\n" : "\n" },
		getInsertionIndex: () => 0,
	})
	const next = jsonc.applyEdits(text, edits)
	// The entry holds the token: the file becomes owner-only.
	await writeFileAtomic(file, next.endsWith("\n") ? next : `${next}\n`, { mode: 0o600 })
	return { status: "configured", message: file }
}

/** Sets mcp_servers.<name> in a YAML file (Hermes Agent), keeping comments and every other setting. */
export async function writeYamlServer(file, keyPath, entry) {
	const text = (await readText(file)) ?? ""
	// intAsBigInt: integers beyond 2^53 elsewhere in the file are written back exactly.
	const doc = parseDocument(text, { version: "1.1", intAsBigInt: true })
	if(doc.errors.length || (doc.contents !== null && !isMap(doc.contents))) return skipped(`could not read ${file}. Add the server by hand.`)
	if(doc.contents === null) doc.contents = doc.createNode({})
	const parent = doc.getIn(keyPath.slice(0, -1), true)
	if(!isMap(parent)) {
		// Missing, or `mcp_servers:` with nothing under it (null): a plain map. Created here, because
		// the library's own intermediate collections are YAML 1.1 ordered maps (!!omap).
		if(parent != null && !(isScalar(parent) && parent.value === null)) return skipped(`${file} has a ${keyPath[0]} value we can't update. Add the server by hand.`)
		doc.setIn(keyPath.slice(0, -1), doc.createNode({}))
	}
	const servers = doc.getIn(keyPath.slice(0, -1), true)
	if(isMap(servers)) servers.flow = false
	doc.setIn(keyPath, doc.createNode(entry))
	await writeFileAtomic(file, doc.toString({ lineWidth: 0 }), { mode: await modeOf(file, 0o600) })
	return { status: "configured", message: file }
}
