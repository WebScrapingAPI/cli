import { chmod, mkdir, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

import { readText, writePrivateFile } from "./files.js"

const TOKEN = /^wsa_mcp_[a-f0-9]{64}$/u
const API_KEY = /^cpm_[a-f0-9]{48}$/u

export function credentialsPath({ env = process.env, platform = process.platform, home = os.homedir() } = {}) {
	if(platform === "win32") return path.join(env.APPDATA || path.join(home, "AppData", "Roaming"), "webscrapingapi-cli", "credentials.json")
	return path.join(env.XDG_CONFIG_HOME || path.join(home, ".config"), "webscrapingapi-cli", "credentials.json")
}

export async function readCredentials(options) {
	try {
		const parsed = JSON.parse(await readText(credentialsPath(options)) ?? "null")
		if(!parsed || typeof parsed.mcpUrl !== "string" || !TOKEN.test(parsed.mcpToken ?? "")) return null
		return { mcpUrl: parsed.mcpUrl, mcpToken: parsed.mcpToken, apiKey: API_KEY.test(parsed.apiKey ?? "") ? parsed.apiKey : null }
	} catch {
		return null
	}
}

export async function saveCredentials({ mcpUrl, mcpToken, apiKey }, options) {
	const file = credentialsPath(options)
	await mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
	await chmod(path.dirname(file), 0o700)
	await writePrivateFile(file, `${JSON.stringify({ mcpUrl, mcpToken, apiKey: apiKey ?? null }, null, 2)}\n`)
}

export async function clearCredentials(options) {
	await rm(credentialsPath(options), { force: true })
}

export function isMcpToken(value) {
	return TOKEN.test(value ?? "")
}
