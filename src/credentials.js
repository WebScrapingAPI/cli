import { chmod, mkdir, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

import { readText, writePrivateFile } from "./files.js"

export const DEFAULT_MCP_URL = "https://mcp.webscrapingapi.com/mcp"
const TOKEN = /^wsa_mcp_[a-f0-9]{64}$/u

export function validateMcpUrl(value) {
	if(typeof value !== "string" || /["\\\s]/u.test(value)) throw new Error("Invalid MCP URL.")
	let url
	try { url = new URL(value) } catch { throw new Error("Invalid MCP URL.") }
	const loopback = url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
	if((url.protocol !== "https:" && !loopback) || url.username || url.password || url.search || url.hash) {
		throw new Error("WEBSCRAPINGAPI_MCP_URL must be an HTTPS URL (HTTP only on this computer).")
	}
	return url.href
}

export function isSharedApiKey(value, mcpUrl = DEFAULT_MCP_URL) {
	if(typeof value !== "string") return false
	if(/^cpm_[a-f0-9]{48}$/u.test(value)) return true
	return new URL(mcpUrl).origin === new URL(DEFAULT_MCP_URL).origin
		? /^sk-wsa-[a-f0-9]{48}$/u.test(value)
		: /^sk-wsa-test-[a-f0-9]{48}$/u.test(value)
}

export function credentialsPath({ env = process.env, platform = process.platform, home = os.homedir() } = {}) {
	if(platform === "win32") return path.join(env.APPDATA || path.join(home, "AppData", "Roaming"), "webscrapingapi-cli", "credentials.json")
	return path.join(env.XDG_CONFIG_HOME || path.join(home, ".config"), "webscrapingapi-cli", "credentials.json")
}

/** A browser sign-in stores an MCP token (and the shared API key when there is one); `login --api-key` may store a key alone. */
export async function readCredentials(options) {
	try {
		const parsed = JSON.parse(await readText(credentialsPath(options)) ?? "null")
		if(!parsed || typeof parsed.mcpUrl !== "string") return null
		const mcpUrl = validateMcpUrl(parsed.mcpUrl)
		const mcpToken = isMcpToken(parsed.mcpToken) ? parsed.mcpToken : null
		const apiKey = isSharedApiKey(parsed.apiKey, mcpUrl) ? parsed.apiKey : null
		if(!mcpToken && !apiKey) return null
		return { mcpUrl, mcpToken, apiKey }
	} catch {
		return null
	}
}

export async function saveCredentials({ mcpUrl, mcpToken, apiKey }, options) {
	mcpUrl = validateMcpUrl(mcpUrl)
	if(mcpToken != null && !isMcpToken(mcpToken)) throw new Error("Invalid MCP token.")
	if(apiKey != null && !isSharedApiKey(apiKey, mcpUrl)) throw new Error("Invalid API key for this MCP server.")
	const file = credentialsPath(options)
	await mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
	await chmod(path.dirname(file), 0o700)
	await writePrivateFile(file, `${JSON.stringify({ mcpUrl, mcpToken: mcpToken ?? null, apiKey: apiKey ?? null }, null, 2)}\n`)
}

/** What the CLI sends to the MCP server: the MCP token, else the shared API key (also accepted as a bearer). */
export function bearerOf(credentials) {
	return credentials?.mcpToken ?? credentials?.apiKey ?? null
}

export async function clearCredentials(options) {
	await rm(credentialsPath(options), { force: true })
}

export function isMcpToken(value) {
	return typeof value === "string" && TOKEN.test(value)
}
