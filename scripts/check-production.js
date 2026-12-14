import assert from "node:assert/strict"

import { discover } from "../src/auth.js"
import { DEFAULT_MCP_URL } from "../src/cli.js"

// Use the CLI's actual discovery path. Never sign in or exchange credentials in CI.
const issuer = "https://mcp.webscrapingapi.com"
const consent = "https://app.webscrapingapi.com/oauth/authorize"
assert.equal(DEFAULT_MCP_URL, `${issuer}/mcp`)
const metadata = await discover(DEFAULT_MCP_URL)
assert.equal(metadata.issuer, issuer)
assert.equal(metadata.authorization_endpoint, consent)
assert.equal(metadata.registration_endpoint, `${issuer}/oauth/register`)
assert.equal(metadata.token_endpoint, `${issuer}/oauth/token`)
assert.equal(metadata.revocation_endpoint, `${issuer}/oauth/revoke`)

// A GET distinguishes a live POST-only endpoint from a proxy 404.
for(const endpoint of [metadata.registration_endpoint, metadata.token_endpoint, metadata.revocation_endpoint]) {
	const probe = await fetch(endpoint, { redirect: "error", signal: AbortSignal.timeout(10_000) })
	assert.equal(probe.status, 405, `${endpoint} is unavailable`)
	assert.equal((await probe.json()).error, "invalid_request")
}

const response = await fetch(consent, { redirect: "manual", signal: AbortSignal.timeout(10_000) })
assert.equal(response.status, 307, "The dashboard consent route is unavailable")
const target = new URL(response.headers.get("location"), consent)
assert.equal(target.origin + target.pathname, "https://app.webscrapingapi.com/api/oauth/authorize")
console.log("Production OAuth discovery and consent routing passed.")
