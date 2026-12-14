import { execFile } from "node:child_process"
import { createHash, randomBytes } from "node:crypto"
import { once } from "node:events"
import { createServer } from "node:http"

import { isMcpToken, isSharedApiKey } from "./credentials.js"

export const CLIENT_ID = "webscrapingapi-cli"
const LOGIN_TIMEOUT_MS = 5 * 60 * 1000

async function getJson(url) {
	const response = await fetch(url, { headers: { Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(10_000) })
	if(!response.ok) throw new Error(`${url} answered ${response.status}.`)
	return response.json()
}

/** MCP authorization discovery: protected resource metadata, then RFC 8414 metadata. */
export async function discover(mcpUrl) {
	const resource = new URL(mcpUrl)
	const resourceMetadata = await getJson(new URL(`/.well-known/oauth-protected-resource${resource.pathname}`, resource))
	const issuer = resourceMetadata.authorization_servers?.[0]
	if(typeof issuer !== "string") throw new Error("The MCP server does not offer sign-in.")
	const issuerUrl = new URL(issuer)
	const path = issuerUrl.pathname === "/" ? "" : issuerUrl.pathname
	const metadata = await getJson(new URL(`/.well-known/oauth-authorization-server${path}`, issuerUrl))
	if(metadata.issuer !== issuer) throw new Error("The sign-in server's issuer does not match.")
	if(!metadata.code_challenge_methods_supported?.includes("S256")) throw new Error("The sign-in server does not support PKCE.")
	return metadata
}

export function openBrowser(url, { platform = process.platform } = {}) {
	const [command, args] = platform === "darwin" ? ["open", [url]]
		: platform === "win32" ? ["rundll32", ["url.dll,FileProtocolHandler", url]]
			: ["xdg-open", [url]]
	return new Promise((resolve) => {
		execFile(command, args, { windowsHide: true }, (error) => resolve(!error))
	})
}

function page(message) {
	return `<!doctype html><meta charset="utf-8"><title>WebScrapingAPI CLI</title><body style="font-family:system-ui;margin:3rem;color:#0a1b24"><h1 style="font-size:20px">${message}</h1><p>You can close this tab and return to your terminal.</p></body>`
}

async function waitForCode({ state, issuer, server }) {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error("Sign-in timed out. Run the command again.")), LOGIN_TIMEOUT_MS)
		timer.unref()
		server.on("request", (req, res) => {
			const url = new URL(req.url, "http://127.0.0.1")
			if(url.pathname !== "/callback") {
				res.writeHead(404).end()
				return
			}
			const params = url.searchParams
			const finish = (error, value) => {
				res.writeHead(error ? 400 : 200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" })
				res.end(page(error ? "Sign-in didn't complete." : "Signed in to WebScrapingAPI."))
				clearTimeout(timer)
				if(error) reject(error)
				else resolve(value)
			}
			// Not our sign-in (another page probing this port): answer and keep waiting.
			if(params.get("state") !== state) {
				res.writeHead(400, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" })
				res.end(page("Sign-in didn't complete."))
				return
			}
			// The server advertises RFC 9207, so the issuer must be present and match.
			if(params.get("iss") !== issuer) return finish(new Error("Sign-in failed: unexpected issuer."))
			if(params.get("error") === "access_denied") return finish(new Error("Sign-in was cancelled in the browser."))
			if(params.has("error")) return finish(new Error("Sign-in failed in the browser. Run the command again."))
			const code = params.get("code")
			if(!code) return finish(new Error("Sign-in failed: no authorization code."))
			finish(null, code)
		})
	})
}

/**
 * OAuth 2.1 authorization code + PKCE with a loopback redirect (RFC 8252).
 * Returns a long-lived MCP token for agent configs and, when the account has
 * one, the shared API key.
 */
export async function browserLogin({ mcpUrl, openBrowser: open = openBrowser, log = console.error, noBrowser = false }) {
	const metadata = await discover(mcpUrl)
	const server = createServer()
	server.listen(0, "127.0.0.1")
	await once(server, "listening")
	try {
		const redirectUri = `http://127.0.0.1:${server.address().port}/callback`
		const verifier = randomBytes(32).toString("base64url")
		const state = randomBytes(16).toString("base64url")
		const authorize = new URL(metadata.authorization_endpoint)
		for(const [key, value] of Object.entries({
			response_type: "code", client_id: CLIENT_ID, redirect_uri: redirectUri,
			code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
			state, resource: mcpUrl, scope: "mcp",
		})) authorize.searchParams.set(key, value)
		const codePromise = waitForCode({ state, issuer: metadata.issuer, server })
		codePromise.catch(() => {})
		if(noBrowser) {
			const port = server.address().port
			log(`If you are using SSH, first forward the callback port from your local computer with ssh -N -L 127.0.0.1:${port}:127.0.0.1:${port} user@host (replace user@host with your SSH destination).`)
			log(`Open this link in your browser to sign in:\n${authorize.href}\n`)
		} else {
			log(`Opening your browser to sign in. If it doesn't open, visit:\n${authorize.href}\n`)
			await open(authorize.href)
		}
		const code = await codePromise
		const response = await fetch(metadata.token_endpoint, {
			method: "POST",
			redirect: "error",
			headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
			body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: verifier, client_id: CLIENT_ID, resource: mcpUrl }),
			signal: AbortSignal.timeout(30_000),
		})
		const body = await response.json().catch(() => ({}))
		if(!response.ok) throw new Error("Sign-in failed: the token request was refused.")
		if(!isMcpToken(body.access_token)) throw new Error("Sign-in failed: unexpected token from the server.")
		return { mcpToken: body.access_token, apiKey: isSharedApiKey(body.api_key, mcpUrl) ? body.api_key : null }
	} finally {
		server.close()
		server.closeAllConnections?.()
	}
}

/** Best-effort RFC 7009 revocation of a previous CLI token. */
export async function revokeToken({ mcpUrl, token }) {
	try {
		const metadata = await discover(mcpUrl)
		if(!metadata.revocation_endpoint) return false
		const response = await fetch(metadata.revocation_endpoint, {
			method: "POST",
			redirect: "error",
			headers: { "Content-Type": "application/x-www-form-urlencoded" },
			body: new URLSearchParams({ token, client_id: CLIENT_ID }),
			signal: AbortSignal.timeout(10_000),
		})
		return response.ok
	} catch {
		return false
	}
}
