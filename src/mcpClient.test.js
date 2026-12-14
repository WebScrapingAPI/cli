import assert from "node:assert/strict"
import test from "node:test"

import { connectMcp, McpError, parseReply } from "./mcpClient.js"

const url = "https://mcp.example.test/mcp"
const token = ["wsa", "mcp", "3".repeat(64)].join("_")

function reply(body, { status = 200, type = "application/json", session } = {}) {
	return new Response(typeof body === "string" ? body : JSON.stringify(body), {
		status, headers: { "content-type": type, ...(session ? { "mcp-session-id": session } : {}) },
	})
}

/** A scripted server: `handle(message)` returns the Response for each POST. */
function server(handle) {
	const requests = []
	const fetchImpl = async (target, init) => {
		const message = init.body ? JSON.parse(init.body) : null
		requests.push({ method: init.method, headers: init.headers, message })
		if(init.method === "DELETE") return reply("", { status: 204 })
		if(message.method === "initialize") return reply({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: "2025-06-18", serverInfo: { name: "wsa" } } }, { session: "s-1" })
		if(message.method === "notifications/initialized") return reply("", { status: 202 })
		return handle(message)
	}
	return { requests, fetchImpl }
}

test("parseReply reads JSON bodies and SSE streams, and surfaces JSON-RPC errors", () => {
	assert.deepEqual(parseReply("application/json", JSON.stringify({ jsonrpc: "2.0", id: 2, result: { ok: 1 } }), 2), { ok: 1 })
	const sse = `event: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\n\nevent: message\ndata: {"jsonrpc":"2.0","id":4,"result":{"ok":2}}\n\n`
	assert.deepEqual(parseReply("text/event-stream; charset=utf-8", sse, 4), { ok: 2 })
	assert.throws(() => parseReply("application/json", JSON.stringify({ jsonrpc: "2.0", id: 1, error: { message: "nope" } }), 1), /nope/u)
	assert.throws(() => parseReply("application/json", JSON.stringify({ jsonrpc: "2.0", id: 1, error: { message: "MCP error -32602: Input validation error" } }), 1), (error) => error.message === "Input validation error")
	assert.throws(() => parseReply("application/json", "<html>", 1), McpError)
	assert.throws(() => parseReply("text/event-stream", "data: {}\n\n", 1), /no reply/u)
})

test("connects with the bearer, keeps the session id, parses tool payloads and images, and closes the session", async () => {
	const { requests, fetchImpl } = server((message) => {
		if(message.method === "tools/list") return reply({ jsonrpc: "2.0", id: message.id, result: { tools: [{ name: "web_read" }] } })
		return reply(`data: ${JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { content: [{ type: "text", text: "{\"title\":\"Hi\"}" }, { type: "image", data: "aGk=", mimeType: "image/png" }] } })}\n\n`, { type: "text/event-stream" })
	})
	const client = await connectMcp({ url, token, fetchImpl })
	assert.deepEqual(client.server, { name: "wsa" })
	assert.deepEqual(await client.listTools(), [{ name: "web_read" }])
	const { payload, images } = await client.callTool("browser_interact", { url: "https://example.com" })
	assert.deepEqual(payload, { title: "Hi" })
	assert.deepEqual(images, [{ type: "image", data: "aGk=", mimeType: "image/png" }])
	await client.close()
	assert.equal(requests[0].headers.Authorization, `Bearer ${token}`)
	assert.equal(requests[0].headers["Mcp-Session-Id"], undefined)
	assert.ok(requests.slice(1).every((request) => request.headers["Mcp-Session-Id"] === "s-1"))
	assert.deepEqual(requests.map((request) => request.method === "DELETE" ? "DELETE" : request.message.method),
		["initialize", "notifications/initialized", "tools/list", "tools/call", "DELETE"])
	assert.deepEqual(requests[3].message.params, { name: "browser_interact", arguments: { url: "https://example.com" } })
})

test("tool errors carry the server's code and message", async () => {
	const { fetchImpl } = server((message) => reply({ jsonrpc: "2.0", id: message.id, result: { isError: true, content: [{ type: "text", text: JSON.stringify({ error: { code: "INVALID_INPUT", message: "Bad engine" } }) }] } }))
	const client = await connectMcp({ url, token, fetchImpl })
	await assert.rejects(client.callTool("data_fetch", {}), (error) => error instanceof McpError && error.code === "INVALID_INPUT" && error.message === "Bad engine")
})

test("HTTP failures become readable errors that never echo the token", async () => {
	for(const [status, code, pattern] of [[401, "AUTHENTICATION_FAILED", /login/u], [403, "ACCESS_DENIED", /no WebScrapingAPI services/u], [429, "RATE_LIMITED", /Too many/u], [502, "MCP_ERROR", /502/u]]) {
		const fetchImpl = async () => reply("", { status })
		await assert.rejects(connectMcp({ url, token, fetchImpl }), (error) => error.code === code && pattern.test(error.message) && !error.message.includes(token), String(status))
	}
	const withMessage = async () => reply({ error: { message: "Account suspended" } }, { status: 403 })
	await assert.rejects(connectMcp({ url, token, fetchImpl: withMessage }), /Account suspended/u)
})
