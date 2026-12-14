import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { once } from "node:events"
import { createServer } from "node:http"
import test from "node:test"

import { browserLogin, discover } from "./auth.js"

const accessToken = ["wsa", "mcp", "c".repeat(64)].join("_")
const apiKey = `cpm_${"d".repeat(48)}`

async function fakeServer({ tokenResponse, issuerOverride } = {}) {
	const seen = { token: null, revoked: [] }
	const server = createServer(async (req, res) => {
		const origin = `http://127.0.0.1:${server.address().port}`
		const body = await new Promise((resolve) => {
			let text = ""
			req.on("data", (chunk) => (text += chunk)).on("end", () => resolve(text))
		})
		const json = (status, value) => {
			res.writeHead(status, { "Content-Type": "application/json" })
			res.end(JSON.stringify(value))
		}
		if(req.url === "/.well-known/oauth-protected-resource/mcp") return json(200, { resource: `${origin}/mcp`, authorization_servers: [origin] })
		if(req.url === "/.well-known/oauth-authorization-server") {
			return json(200, {
				issuer: issuerOverride ?? origin,
				authorization_endpoint: "http://dashboard.invalid/oauth/authorize",
				token_endpoint: `${origin}/oauth/token`,
				revocation_endpoint: `${origin}/oauth/revoke`,
				code_challenge_methods_supported: ["S256"],
			})
		}
		if(req.url === "/oauth/token") {
			seen.token = Object.fromEntries(new URLSearchParams(body))
			return json(200, tokenResponse ?? { access_token: accessToken, token_type: "Bearer", scope: "mcp", api_key: apiKey })
		}
		if(req.url === "/oauth/revoke") {
			seen.revoked.push(Object.fromEntries(new URLSearchParams(body)))
			return json(200, {})
		}
		json(404, {})
	})
	server.listen(0, "127.0.0.1")
	await once(server, "listening")
	const origin = `http://127.0.0.1:${server.address().port}`
	return { server, origin, mcpUrl: `${origin}/mcp`, seen }
}

// Plays the user's browser: approve on the consent screen, then follow the redirect.
function approvingBrowser(issuer, { strayFirst = false, omitIss = false, error } = {}) {
	const opened = []
	return {
		opened,
		open: async (url) => {
			opened.push(url)
			const request = new URL(url).searchParams
			const callback = new URL(request.get("redirect_uri"))
			if(strayFirst) {
				// Another page probing the port: answered, then ignored.
				const stray = new URL(callback)
				stray.searchParams.set("code", "stolen")
				stray.searchParams.set("state", "other")
				const response = await fetch(stray)
				assert.equal(response.status, 400)
			}
			if(error) callback.searchParams.set("error", error)
			else callback.searchParams.set("code", "code-123")
			callback.searchParams.set("state", request.get("state"))
			if(!omitIss) callback.searchParams.set("iss", issuer)
			const response = await fetch(callback)
			const failing = Boolean(error) || omitIss || issuer.includes("evil")
			assert.match(await response.text(), failing ? /didn't complete/u : /signed in/iu)
		},
	}
}

test("discovery follows protected resource metadata to the authorization server", async () => {
	const { server, origin, mcpUrl } = await fakeServer()
	try {
		const metadata = await discover(mcpUrl)
		assert.equal(metadata.issuer, origin)
		assert.equal(metadata.token_endpoint, `${origin}/oauth/token`)
	} finally {
		server.close()
	}
})

test("browser login uses PKCE S256, a loopback callback and the resource parameter", async () => {
	const { server, origin, mcpUrl, seen } = await fakeServer()
	try {
		const browser = approvingBrowser(origin)
		const result = await browserLogin({ mcpUrl, openBrowser: browser.open, log: () => {} })
		assert.deepEqual(result, { mcpToken: accessToken, apiKey })
		const authorize = new URL(browser.opened[0])
		assert.equal(authorize.origin + authorize.pathname, "http://dashboard.invalid/oauth/authorize")
		assert.equal(authorize.searchParams.get("client_id"), "webscrapingapi-cli")
		assert.equal(authorize.searchParams.get("code_challenge_method"), "S256")
		assert.equal(authorize.searchParams.get("resource"), mcpUrl)
		assert.match(authorize.searchParams.get("redirect_uri"), /^http:\/\/127\.0\.0\.1:\d+\/callback$/u)
		assert.equal(seen.token.grant_type, "authorization_code")
		assert.equal(seen.token.code, "code-123")
		assert.equal(seen.token.resource, mcpUrl)
		assert.equal(createHash("sha256").update(seen.token.code_verifier).digest("base64url"), authorize.searchParams.get("code_challenge"))
	} finally {
		server.close()
	}
})

test("callbacks with a wrong state are ignored; a wrong or missing issuer or a denial fails the login", async () => {
	const { server, origin, mcpUrl, seen } = await fakeServer()
	try {
		const result = await browserLogin({ mcpUrl, openBrowser: approvingBrowser(origin, { strayFirst: true }).open, log: () => {} })
		assert.equal(result.mcpToken, accessToken)
		assert.equal(seen.token.code, "code-123")
		await assert.rejects(browserLogin({ mcpUrl, openBrowser: approvingBrowser("http://evil.invalid").open, log: () => {} }), /issuer/u)
		await assert.rejects(browserLogin({ mcpUrl, openBrowser: approvingBrowser(origin, { omitIss: true }).open, log: () => {} }), /issuer/u)
		await assert.rejects(browserLogin({ mcpUrl, openBrowser: approvingBrowser(origin, { error: "access_denied" }).open, log: () => {} }), /cancelled/u)
	} finally {
		server.close()
	}
})

test("a local login keeps test keys and drops production or malformed keys", async () => {
	const testKey = "sk-wsa-test-" + "7".repeat(48)
	for(const value of [testKey, "sk-wsa-" + "8".repeat(48), testKey + "x", [testKey]]) {
		const { server, origin, mcpUrl } = await fakeServer({ tokenResponse: { access_token: accessToken, api_key: value } })
		try {
			const result = await browserLogin({ mcpUrl, openBrowser: approvingBrowser(origin).open, log: () => {} })
			assert.deepEqual(result, { mcpToken: accessToken, apiKey: value === testKey ? value : null })
		} finally {
			server.close()
		}
	}
})

test("a token response without a WebScrapingAPI MCP token is rejected", async () => {
	const { server, origin, mcpUrl } = await fakeServer({ tokenResponse: { access_token: "something-else", token_type: "Bearer" } })
	try {
		await assert.rejects(browserLogin({ mcpUrl, openBrowser: approvingBrowser(origin).open, log: () => {} }), /unexpected/u)
	} finally {
		server.close()
	}
})

test("metadata whose issuer does not match the server is refused", async () => {
	const { server, mcpUrl } = await fakeServer({ issuerOverride: "http://evil.invalid" })
	try {
		await assert.rejects(discover(mcpUrl), /issuer/u)
	} finally {
		server.close()
	}
})

test("--no-browser prints the sign-in link instead of opening a browser", async () => {
	const { server, origin, mcpUrl } = await fakeServer()
	try {
		const browser = approvingBrowser(origin)
		const messages = []
		const result = await browserLogin({
			mcpUrl, noBrowser: true,
			openBrowser: async () => { throw new Error("must not open a browser") },
			// The user opens the printed link themselves.
			log: (line) => { messages.push(line); const link = /http:\/\/dashboard\.invalid\S+/u.exec(line); if(link) browser.open(link[0]) },
		})
		assert.deepEqual(result, { mcpToken: accessToken, apiKey })
		assert.equal(browser.opened.length, 1)
		const redirect = new URL(new URL(browser.opened[0]).searchParams.get("redirect_uri"))
		assert.ok(messages.some((line) => line.includes(`-L 127.0.0.1:${redirect.port}:127.0.0.1:${redirect.port} user@host`)))
	} finally {
		server.close()
	}
})
