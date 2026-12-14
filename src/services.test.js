import assert from "node:assert/strict"
import test from "node:test"

import { formatUsage, parseParams, runService, UsageError } from "./services.js"

/** A fake MCP client: `replies[name]` is a payload, a list of payloads (one per call) or a function of the arguments. */
function client(replies, { tools = [], images = [] } = {}) {
	const calls = []
	const counts = {}
	return {
		calls,
		async listTools() { return tools },
		async callTool(name, args) {
			calls.push([name, args])
			const reply = replies[name]
			const index = counts[name] = (counts[name] ?? -1) + 1
			const payload = typeof reply === "function" ? reply(args) : Array.isArray(reply) ? reply[Math.min(index, reply.length - 1)] : reply
			return { payload, images: name === "browser_interact" ? images : [] }
		},
	}
}

function deps(files = {}) {
	const d = { printed: "", logs: [], written: {}, slept: 0, time: 0 }
	return Object.assign(d, {
		out: (text) => { d.printed += text },
		log: (line) => d.logs.push(line),
		readFile: async (file) => files[file],
		writeFile: async (file, data) => { d.written[file] = data },
		sleep: async (ms) => { d.slept += ms; d.time += ms },
		now: () => d.time,
	})
}

test("parseParams splits on the first = and rejects pairs without a key", () => {
	assert.deepEqual(parseParams(["a=1", "url=https://x.test/?q=1", "a=2", "empty="]), { a: "2", url: "https://x.test/?q=1", empty: "" })
	assert.throws(() => parseParams(["=1"]), UsageError)
	assert.throws(() => parseParams(["flag"]), UsageError)
})

test("search: Google goes through web_search, other engines and params through serp_search", async () => {
	const d = deps()
	const c = client({
		web_search: { results: [{ rank: 1, title: "Result", url: "https://a.test", snippet: "Snip" }] },
		serp_search: { source: "serp:bing", data: { organic: [1] } },
	})
	await runService(d, c, "search", ["best", "pizza"], { country: "us", limit: "5" })
	await runService(d, c, "search", ["pizza"], { engine: "bing" })
	await runService(d, c, "search", ["pizza"], { param: ["hl=fr"] })
	assert.deepEqual(c.calls, [
		["web_search", { query: "best pizza", country: "us", limit: 5 }],
		["serp_search", { engine: "bing", query: "pizza" }],
		["serp_search", { engine: "google", query: "pizza", params: { hl: "fr" } }],
	])
	assert.match(d.printed, /1\. Result\n {3}https:\/\/a\.test\n {3}Snip/u)
	assert.match(d.printed, /"organic"/u)
	await assert.rejects(runService(d, c, "search", [], {}), UsageError)
})

test("read follows web_read_more until the page is complete, and stops at --max-chunks", async () => {
	const first = { source_id: "src", title: "Page", final_url: "https://a.test/", markdown: "one ", truncated: true, next_cursor: "c1" }
	const replies = { web_read: first, web_read_more: [{ markdown: "two ", truncated: true, next_cursor: "c2" }, { markdown: "three", truncated: false }] }
	const d = deps()
	const c = client(replies)
	await runService(d, c, "read", ["https://a.test"], {})
	assert.equal(d.printed, "# Page\n\nSource: https://a.test/\n\none two three\n")
	assert.deepEqual(c.calls.slice(1).map(([, args]) => args.cursor), ["c1", "c2"])
	const limited = deps()
	await runService(limited, client(replies), "read", ["https://a.test"], { "max-chunks": "2" })
	assert.match(limited.printed, /one two\n$/u)
	assert.match(limited.logs.join("\n"), /Stopped after 2 chunks/u)
	await assert.rejects(runService(deps(), client(replies), "read", ["https://a.test"], { "max-chunks": "0" }), UsageError)
})

test("read --format html prints raw HTML or JSON-encodes the full page with --json", async () => {
	const html = '<p title="test">Hello\nworld</p>'
	const raw = deps()
	await runService(raw, client({ web_read: { data: html } }), "read", ["https://a.test"], { format: "html" })
	assert.equal(raw.printed, html)
	const json = deps()
	const c = client({
		web_read: { kind: "data", format: "html", source_id: "x", content: html.slice(0, 10), truncated: true, next_cursor: "n" },
		web_read_more: { content: html.slice(10), truncated: false },
	})
	await runService(json, c, "read", ["https://a.test"], { format: "html", json: true })
	assert.equal(JSON.parse(json.printed), html)
})

test("read --format links and --extract return structured data, from a capture when it was too large", async () => {
	const d = deps({ "rules.json": '{"title":"h1"}' })
	const c = client({ web_read: (args) => args.extract_rules
		? { kind: "data", format: "json", source_id: "x", content: '{"title":', truncated: true, next_cursor: "n" }
		: { data: [{ url: "https://a.test/b", text: "B" }] },
	web_read_more: { content: '"Hello"}', truncated: false } })
	await runService(d, c, "read", ["https://a.test"], { format: "links" })
	assert.equal(d.printed, "https://a.test/b\tB\n")
	d.printed = ""
	await runService(d, c, "read", ["https://a.test"], { extract: "@rules.json" })
	assert.deepEqual(JSON.parse(d.printed), { title: "Hello" })
	assert.deepEqual(c.calls[1], ["web_read", { url: "https://a.test", extract_rules: { title: "h1" } }])
	await assert.rejects(runService(d, c, "read", ["https://a.test"], { extract: "{nope" }), /--extract must be JSON/u)
})

test("data waits for a running job, polling job_status, and --no-wait returns the job", async () => {
	const d = deps()
	const c = client({
		data_fetch: { job_id: "amazon:abc", status: "running" },
		job_status: [{ job_id: "amazon:abc", status: "running" }, { source: "data:amazon", data: [{ asin: "B0" }] }],
	})
	await runService(d, c, "data", ["amazon"], { type: "product", param: ["product_id=B0"] })
	assert.deepEqual(c.calls[0], ["data_fetch", { engine: "amazon", type: "product", params: { product_id: "B0" } }])
	assert.deepEqual(c.calls.slice(1).map(([name]) => name), ["job_status", "job_status"])
	assert.deepEqual(JSON.parse(d.printed), [{ asin: "B0" }])
	assert.equal(d.slept, 30_000)
	const quick = deps()
	await runService(quick, client({ data_fetch: { job_id: "amazon:abc", status: "running" } }), "data", ["amazon"], { "no-wait": true })
	assert.deepEqual(JSON.parse(quick.printed), { job_id: "amazon:abc", status: "running" })
	const inputs = deps()
	const batch = client({ data_fetch: { data: [] } })
	await runService(inputs, batch, "data", ["walmart_spreetail"], { input: '{"url":"https://w.test"}' })
	assert.deepEqual(batch.calls[0][1].inputs, [{ url: "https://w.test" }])
})

test("a job still running after 10 minutes stops with the job id to check later", async () => {
	const d = deps()
	const c = client({ job_status: { job_id: "amazon:slow", status: "running" } })
	await assert.rejects(runService(d, c, "job", ["amazon:slow"], { wait: true }), /job amazon:slow/u)
	assert.ok(d.slept > 10 * 60 * 1000)
})

test("ask prints the answer and its sources; --no-web-search is passed on", async () => {
	const d = deps()
	const c = client({ ai_ask: { source: "ai:chatgpt", data: [{ answer_text: " Paris. ", citations: [{ url: "https://w.test" }], links_attached: ["https://w.test", "https://x.test"] }] } })
	await runService(d, c, "ask", ["chatgpt", "capital", "of", "France?"], { "no-web-search": true, country: "fr" })
	assert.deepEqual(c.calls[0], ["ai_ask", { engine: "chatgpt", prompt: "capital of France?", country: "fr", web_search: false }])
	assert.equal(d.printed, "Paris.\n\nSources:\n- https://w.test\n- https://x.test\n")
	await assert.rejects(runService(d, c, "ask", ["chatgpt"], {}), UsageError)
	// The real job result wraps the answers in result[].
	const wrapped = deps()
	const real = client({ ai_ask: { source: "ai:chatgpt", data: { result: [{ answer_text: "Bucharest.", links_attached: [{ url: "https://r.test" }] }] } } })
	await runService(wrapped, real, "ask", ["chatgpt", "largest", "city"], {})
	assert.equal(wrapped.printed, "Bucharest.\n\nSources:\n- https://r.test\n")
})

test("browse sends actions and saves every screenshot", async () => {
	const d = deps()
	const images = [{ data: Buffer.from("one").toString("base64") }, { data: Buffer.from("two").toString("base64") }]
	const c = client({ browser_interact: { title: "Shop", final_url: "https://s.test/", markdown: "cart", truncated: false } }, { images })
	await runService(d, c, "browse", ["https://s.test"], { action: ['{"action":"click","selector":"a"}'], "wait-for-css": "#cart", "wait-for": "500", screenshot: "shot.png", "full-page": true })
	assert.deepEqual(c.calls[0][1], { url: "https://s.test", actions: [{ action: "click", selector: "a" }], wait_for_css: "#cart", wait_for: 500, screenshot: true, full_page: true })
	assert.deepEqual(Object.keys(d.written), ["shot.png", "shot-2.png"])
	assert.equal(d.written["shot-2.png"].toString(), "two")
	assert.match(d.printed, /^# Shop\n\nSource: https:\/\/s\.test\/\n\ncart\n$/u)
})

test("usage and tools print readably, -o writes a file and --json prints everything", async () => {
	const usage = { accounts: [
		{ products: ["serp-api"], usage: { used: 10, remaining: 990, quota: 1000, unit: "requests" } },
		{ products: ["data:amazon"], error: { message: "timed out" } },
	] }
	assert.equal(formatUsage(usage), "serp-api: 990 requests left (10 used of 1000)\ndata:amazon: unavailable (timed out)\n")
	assert.equal(formatUsage({ accounts: [] }), "No usage information.\n")
	const products = ["ai:chatgpt", "browser-api", "data:amazon", "serp-api", "web-scraping-api"]
	const pkg = { products, service: { id: "monthly-cpm", name: "Monthly package" }, credits: { available: 951.86, funded: 1000, renews_at: "2027-01-11T16:05:29.120Z" } }
	assert.equal(formatUsage({ accounts: [pkg] }), "Monthly package: 951.86 of 1,000 credits left, renews 2027-01-11\n")
	assert.equal(formatUsage({ accounts: [{ products, usage: { remaining: 5, used: 1, quota: 6 } }] }), "5 services: 5 left (1 used of 6)\n")
	// Credits round down, like the server: 0.999999 is 0.99, never "1".
	const micros = (availableMicros) => formatUsage({ accounts: [{ products: ["package"], usage: { period: { availableMicros } } }] })
	assert.equal(micros("999999"), "package: 0.99 credits left\n")
	assert.equal(micros("1234567890"), "package: 1,234.56 credits left\n")
	assert.equal(micros("1100000"), "package: 1.1 credits left\n")
	// The server's own credits field wins over the raw micros.
	const withCredits = { accounts: [{ products: ["package"], credits: { available: 1234.56, funded: 2000, renews_at: "2027-01-01T00:00:00Z" }, usage: { period: { availableMicros: "1" } } }] }
	assert.equal(formatUsage(withCredits), "package: 1,234.56 of 2,000 credits left, renews 2027-01-01\n")
	const d = deps()
	const c = client({ account_usage: usage }, { tools: [{ name: "web_read", title: "Read a page" }] })
	await runService(d, c, "usage", [], { output: "usage.txt" })
	assert.match(d.written["usage.txt"], /990 requests left/u)
	await runService(d, c, "tools", [], {})
	assert.match(d.printed, /^web_read\s+Read a page\n$/u)
	d.printed = ""
	await runService(d, c, "usage", [], { json: true })
	assert.deepEqual(JSON.parse(d.printed), usage)
})

test("an engine outside the account's list names the engines it can use", async () => {
	const failing = {
		async callTool() { throw new Error('Input validation error: Invalid arguments for tool data_fetch: Invalid option: expected one of "amazon"|"target_async" at engine') },
	}
	await assert.rejects(runService(deps(), failing, "data", ["ebay"], {}), (error) => error instanceof UsageError && error.message === 'This account can\'t use the engine "ebay". It can use: amazon, target_async.')
	const other = { async callTool() { throw new Error("Bad gateway") } }
	await assert.rejects(runService(deps(), other, "ask", ["chatgpt", "hi"], {}), /Bad gateway/u)
})
