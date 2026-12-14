// A minimal MCP Streamable HTTP client: initialize, call tools, close. No dependencies.

const PROTOCOL_VERSION = "2025-06-18"
const CALL_TIMEOUT_MS = 150_000

export class McpError extends Error {
	constructor(message, { code = "MCP_ERROR", status } = {}) {
		super(message)
		this.name = "McpError"
		this.code = code
		this.status = status
	}
}

/** Reads the JSON-RPC reply with `id` from a JSON body or an SSE stream. */
export function parseReply(contentType, text, id) {
	const messages = []
	if(/text\/event-stream/iu.test(contentType ?? "")) {
		for(const event of text.split(/\r?\n\r?\n/u)) {
			const data = event.split(/\r?\n/u).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trimStart()).join("\n")
			if(!data) continue
			try { messages.push(JSON.parse(data)) } catch { /* not JSON: ignore */ }
		}
	} else if(text.trim()) {
		try {
			const parsed = JSON.parse(text)
			messages.push(...(Array.isArray(parsed) ? parsed : [parsed]))
		} catch {
			throw new McpError("The MCP server sent an unreadable reply.")
		}
	}
	const reply = messages.find((message) => message && message.id === id)
	if(!reply) throw new McpError("The MCP server sent no reply.")
	// The SDK prefixes protocol errors with "MCP error -32602: "; the rest is the readable part.
	if(reply.error) throw new McpError(String(reply.error.message || "The MCP request failed.").replace(/^MCP error -?\d+:\s*/u, ""), { code: "MCP_ERROR" })
	return reply.result
}

function httpError(status, text) {
	let message = ""
	try { message = JSON.parse(text)?.error?.message ?? "" } catch { /* plain text */ }
	if(status === 401) return new McpError("Your sign-in was refused. Run `login` again.", { code: "AUTHENTICATION_FAILED", status })
	if(status === 403) return new McpError(message || "This account has no WebScrapingAPI services the MCP server can use.", { code: "ACCESS_DENIED", status })
	if(status === 429) return new McpError(message || "Too many requests. Try again shortly.", { code: "RATE_LIMITED", status })
	return new McpError(message || `The MCP server answered ${status}.`, { status })
}

export async function connectMcp({ url, token, fetchImpl = fetch, clientInfo = { name: "webscrapingapi-cli", version: "0" } }) {
	let sessionId = null
	let protocolVersion = PROTOCOL_VERSION
	let nextId = 1

	async function post(message, { timeoutMs = 30_000 } = {}) {
		const response = await fetchImpl(url, {
			method: "POST",
			headers: {
				Authorization: `Bearer ${token}`,
				"Content-Type": "application/json",
				Accept: "application/json, text/event-stream",
				"MCP-Protocol-Version": protocolVersion,
				...(sessionId ? { "Mcp-Session-Id": sessionId } : {}),
			},
			body: JSON.stringify(message),
			redirect: "error",
			signal: AbortSignal.timeout(timeoutMs),
		})
		const text = await response.text()
		if(!response.ok) throw httpError(response.status, text)
		return { response, text }
	}

	async function request(method, params, options) {
		const id = nextId++
		const { response, text } = await post({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) }, options)
		return { response, result: parseReply(response.headers.get("content-type"), text, id) }
	}

	const init = await request("initialize", { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo })
	sessionId = init.response.headers.get("mcp-session-id")
	protocolVersion = init.result?.protocolVersion ?? PROTOCOL_VERSION
	await post({ jsonrpc: "2.0", method: "notifications/initialized" })

	return {
		server: init.result?.serverInfo ?? null,
		async listTools() {
			return (await request("tools/list")).result?.tools ?? []
		},
		/** Returns the parsed JSON payload of the first text block and any images; throws on tool errors. */
		async callTool(name, args = {}) {
			const { result } = await request("tools/call", { name, arguments: args }, { timeoutMs: CALL_TIMEOUT_MS })
			const content = Array.isArray(result?.content) ? result.content : []
			const textBlock = content.find((block) => block.type === "text")
			let payload = null
			try { payload = textBlock ? JSON.parse(textBlock.text) : null } catch { payload = textBlock?.text ?? null }
			if(result?.isError) {
				const error = payload?.error
				throw new McpError(error?.message ?? (typeof payload === "string" ? payload : "The tool failed."), { code: error?.code ?? "TOOL_ERROR" })
			}
			return { payload, images: content.filter((block) => block.type === "image") }
		},
		async close() {
			if(!sessionId) return
			try {
				await fetchImpl(url, { method: "DELETE", headers: { Authorization: `Bearer ${token}`, "Mcp-Session-Id": sessionId, "MCP-Protocol-Version": protocolVersion }, redirect: "error", signal: AbortSignal.timeout(5_000) })
			} catch { /* best effort */ }
		},
	}
}
