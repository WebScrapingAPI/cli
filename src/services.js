// Service commands: each calls a tool on the hosted MCP server with the saved sign-in.

export const SERVICE_COMMANDS = Object.freeze(["search", "read", "data", "ask", "job", "browse", "usage", "tools"])

const JOB_POLL_MS = 15_000
const JOB_TIMEOUT_MS = 10 * 60 * 1000

export class UsageError extends Error {}

/** `key=value` pairs into an object; repeated keys keep the last value. */
export function parseParams(list = []) {
	const params = {}
	for(const item of list) {
		const index = item.indexOf("=")
		if(index < 1) throw new UsageError(`--param expects key=value, got "${item}".`)
		params[item.slice(0, index)] = item.slice(index + 1)
	}
	return params
}

/** Inline JSON, or @path to read it from a file. */
async function jsonArgument(d, value, name) {
	const text = value.startsWith("@") ? await d.readFile(value.slice(1)) : value
	try {
		return JSON.parse(text)
	} catch {
		throw new UsageError(`${name} must be JSON (or @file containing JSON).`)
	}
}

/** Follows web_read_more cursors and returns the joined text of every chunk. */
async function readAllChunks(client, first, field, maxChunks) {
	let chunk = first
	let text = chunk[field] ?? ""
	let calls = 1
	while(chunk.truncated && chunk.next_cursor) {
		if(calls >= maxChunks) return { text, complete: false }
		chunk = (await client.callTool("web_read_more", { source_id: first.source_id, cursor: chunk.next_cursor })).payload
		text += chunk[field] ?? ""
		calls++
	}
	return { text, complete: true }
}

/** The data of a structured result, whether it came whole or as a capture. */
async function structuredData(client, payload, maxChunks) {
	if(payload?.kind !== "data") return payload?.data
	const { text, complete } = await readAllChunks(client, payload, "content", maxChunks)
	if(!complete) throw new Error(`The result is larger than --max-chunks ${maxChunks} allows. Raise it to read everything.`)
	return payload.format === "json" ? JSON.parse(text) : text
}

/** Polls job_status until the job finishes; returns the final payload. */
async function finishJob(d, client, payload, wait) {
	let current = payload
	const started = d.now()
	while(current?.job_id && current.status === "running") {
		if(!wait) return current
		if(d.now() - started > JOB_TIMEOUT_MS) throw new Error(`Still running after 10 minutes. Check later with: job ${current.job_id}`)
		d.log(`Waiting for ${current.job_id} …`)
		await d.sleep(JOB_POLL_MS)
		current = (await client.callTool("job_status", { job_id: current.job_id })).payload
	}
	return current
}

function pretty(value) {
	return `${JSON.stringify(value, null, 2)}\n`
}

const MICROS = 1_000_000n

/** Micros as credits, rounded down like the server: never shows a credit the account can't spend. */
function credits(micros) {
	if(typeof micros !== "string" || !/^\d+$/u.test(micros)) return null
	const value = BigInt(micros)
	const whole = value / MICROS
	const cents = (value % MICROS) / 10_000n
	return `${whole.toLocaleString("en-US")}${cents ? `.${String(cents).padStart(2, "0").replace(/0$/u, "")}` : ""}`
}

/** The balance line: the server's `credits` when it sends them, else the raw period in micros. */
function balance(account) {
	const period = account.usage?.period ?? {}
	if(typeof account.credits?.available === "number") {
		const { available, funded, renews_at: renews } = account.credits
		const format = (value) => value.toLocaleString("en-US", { maximumFractionDigits: 2, roundingMode: "trunc" })
		return { available: format(available), funded: typeof funded === "number" ? format(funded) : null, renews: renews ?? period.endsAt }
	}
	return { available: credits(period.availableMicros), funded: credits(period.fundedMicros), renews: period.endsAt }
}

/** One line per connected product: credits for package accounts, used/quota for the others. */
// A package covers every service: name it, rather than listing dozens of products.
function usageLabel(account) {
	const products = Array.isArray(account.products) ? account.products : []
	if(typeof account.service?.name === "string" && account.service.name && (account.credits || products.length > 3)) return account.service.name
	if(products.length > 3) return `${products.length} services`
	return products.join(", ") || "account"
}

export function formatUsage(payload) {
	const lines = []
	for(const account of payload?.accounts ?? []) {
		const label = usageLabel(account)
		if(account.error) {
			lines.push(`${label}: unavailable (${account.error.message})`)
			continue
		}
		const usage = account.usage ?? {}
		const { available, funded, renews } = balance(account)
		if(available !== null) {
			const renewal = renews ? `, renews ${String(renews).slice(0, 10)}` : ""
			lines.push(`${label}: ${available}${funded !== null ? ` of ${funded}` : ""} credits left${renewal}`)
		} else if(usage.remaining !== undefined || usage.used !== undefined) {
			const unit = usage.unit ? ` ${usage.unit}` : ""
			lines.push(`${label}: ${usage.remaining ?? "?"}${unit} left (${usage.used ?? "?"} used of ${usage.quota ?? "?"})`)
		} else {
			lines.push(`${label}: ${JSON.stringify(usage)}`)
		}
	}
	return lines.length ? `${lines.join("\n")}\n` : "No usage information.\n"
}

function formatSearch(payload) {
	return (payload.results ?? []).map((row) => `${row.rank}. ${row.title}\n   ${row.url}\n   ${row.snippet}`).join("\n\n") + "\n"
}

function formatAnswer(data) {
	const list = Array.isArray(data?.result) ? data.result : data
	const records = Array.isArray(list) ? list : [list]
	const parts = []
	for(const record of records) {
		if(typeof record?.answer_text !== "string") return pretty(data)
		const sources = [...(record.citations ?? []), ...(record.links_attached ?? [])]
			.map((item) => (typeof item === "string" ? item : item?.url))
			.filter(Boolean)
		parts.push(`${record.answer_text.trim()}${sources.length ? `\n\nSources:\n${[...new Set(sources)].map((url) => `- ${url}`).join("\n")}` : ""}`)
	}
	return `${parts.join("\n\n---\n\n")}\n`
}

async function emit(d, values, text) {
	if(values.output) {
		await d.writeFile(values.output, text)
		d.log(`Wrote ${values.output}.`)
	} else {
		d.out(text)
	}
}

function requireArg(value, message) {
	if(!value) throw new UsageError(message)
	return value
}

/** An engine outside the account's list fails schema validation: say which engines it has instead. */
function engineError(error, engine) {
	const options = /expected one of (.+?) at engine/u.exec(error?.message ?? "")?.[1]
	if(!options) return error
	const names = [...options.matchAll(/"([^"]+)"/gu)].map((match) => match[1])
	return new UsageError(`This account can't use the engine "${engine}". It can use: ${names.join(", ")}.`)
}

/** Calls a tool whose `engine` argument is checked against the account's engines. */
async function callEngineTool(client, tool, request) {
	try {
		return await client.callTool(tool, request)
	} catch(error) {
		throw engineError(error, request.engine)
	}
}

/** Runs one service command against a connected MCP client. Returns the exit code. */
export async function runService(d, client, name, args, values) {
	const maxChunks = Number(values["max-chunks"] ?? 100)
	if(!Number.isInteger(maxChunks) || maxChunks < 1) throw new UsageError("--max-chunks must be a positive integer.")
	const country = values.country
	const params = parseParams(values.param)
	const json = Boolean(values.json)

	if(name === "tools") {
		const tools = await client.listTools()
		await emit(d, values, json ? pretty(tools) : `${tools.map((tool) => `${tool.name.padEnd(18)} ${tool.title ?? ""}`).join("\n")}\n`)
		return 0
	}

	if(name === "usage") {
		const { payload } = await client.callTool("account_usage", {})
		await emit(d, values, json ? pretty(payload) : formatUsage(payload))
		return 0
	}

	if(name === "search") {
		const query = requireArg(args.join(" ").trim(), "Usage: search <query> [--engine bing] [--country us] [--limit 10]")
		const engine = values.engine ?? "google"
		if(engine === "google" && !Object.keys(params).length) {
			const limit = values.limit === undefined ? undefined : Number(values.limit)
			const { payload } = await client.callTool("web_search", { query, ...(country ? { country } : {}), ...(limit ? { limit } : {}) })
			await emit(d, values, json ? pretty(payload) : formatSearch(payload))
			return 0
		}
		const { payload } = await callEngineTool(client, "serp_search", { engine, query, ...(country ? { country } : {}), ...(Object.keys(params).length ? { params } : {}) })
		await emit(d, values, pretty(json ? { ...payload, data: await structuredData(client, payload, maxChunks) } : await structuredData(client, payload, maxChunks)))
		return 0
	}

	if(name === "read") {
		const url = requireArg(args[0], "Usage: read <url> [--render] [--backend browser-api] [--format markdown|html|links] [--extract <json>]")
		const request = {
			url,
			...(country ? { country } : {}),
			...(values.render ? { render_js: true } : {}),
			...(values.backend ? { backend: values.backend } : {}),
			...(values.format ? { format: values.format } : {}),
			...(values.extract ? { extract_rules: await jsonArgument(d, values.extract, "--extract") } : {}),
		}
		const { payload } = await client.callTool("web_read", request)
		if(request.extract_rules || (request.format && request.format !== "markdown")) {
			const data = await structuredData(client, payload, maxChunks)
			const text = typeof data === "string" && !json ? data
				: request.format === "links" && !json ? `${data.map((link) => `${link.url}\t${link.text}`).join("\n")}\n` : pretty(data)
			await emit(d, values, text)
			return 0
		}
		const { text, complete } = await readAllChunks(client, payload, "markdown", maxChunks)
		if(!complete) d.log(`Stopped after ${maxChunks} chunks; raise --max-chunks for the rest.`)
		const { markdown: _chunk, next_cursor: _cursor, truncated: _truncated, ...meta } = payload
		await emit(d, values, json ? pretty({ ...meta, complete, markdown: text })
			: `# ${payload.title || url}\n\nSource: ${payload.final_url ?? payload.requested_url}\n\n${text.trim()}\n`)
		if(payload.content_thin && !values.render && payload.backend === "web-scraping-api") d.log("The page looks thin. Try again with --render.")
		return 0
	}

	if(name === "data") {
		const engine = requireArg(args[0], "Usage: data <engine> [--type product] [--param product_id=B07G9MNF3Q] [--input <json>]")
		const inputs = values.input ? await jsonArgument(d, values.input, "--input") : undefined
		const request = {
			engine,
			...(values.type ? { type: values.type } : {}),
			...(Object.keys(params).length ? { params } : {}),
			...(inputs ? { inputs: Array.isArray(inputs) ? inputs : [inputs] } : {}),
		}
		const payload = await finishJob(d, client, (await callEngineTool(client, "data_fetch", request)).payload, !values["no-wait"])
		await emit(d, values, pretty(payload?.job_id ? payload : json ? { ...payload, data: await structuredData(client, payload, maxChunks) } : await structuredData(client, payload, maxChunks)))
		return 0
	}

	if(name === "ask") {
		const [engine, ...words] = args
		const prompt = words.join(" ").trim()
		if(!engine || !prompt) throw new UsageError("Usage: ask <chatgpt|gemini|perplexity|copilot|google_ai_mode> <prompt> [--country us]")
		const request = { engine, prompt, ...(country ? { country } : {}), ...(values["no-web-search"] ? { web_search: false } : {}) }
		const payload = await finishJob(d, client, (await callEngineTool(client, "ai_ask", request)).payload, !values["no-wait"])
		if(payload?.job_id) {
			await emit(d, values, json ? pretty(payload) : `Still running. Check later with: job ${payload.job_id}\n`)
			return 0
		}
		const data = await structuredData(client, payload, maxChunks)
		await emit(d, values, json ? pretty({ ...payload, data }) : formatAnswer(data))
		return 0
	}

	if(name === "job") {
		const jobId = requireArg(args[0], "Usage: job <job_id> [--wait]")
		const payload = await finishJob(d, client, (await client.callTool("job_status", { job_id: jobId })).payload, Boolean(values.wait))
		await emit(d, values, pretty(payload?.job_id ? payload : await structuredData(client, payload, maxChunks)))
		return 0
	}

	if(name === "browse") {
		const url = requireArg(args[0], "Usage: browse <url> [--action <json>]... [--wait-for-css <selector>] [--screenshot page.png]")
		const actions = [
			...(values.actions ? [].concat(await jsonArgument(d, values.actions, "--actions")) : []),
			...await Promise.all((values.action ?? []).map((action) => jsonArgument(d, action, "--action"))),
		]
		const waitFor = values["wait-for"] === undefined ? undefined : Number(values["wait-for"])
		const request = {
			url,
			...(country ? { country } : {}),
			...(actions.length ? { actions } : {}),
			...(values["wait-for-css"] ? { wait_for_css: values["wait-for-css"] } : {}),
			...(waitFor !== undefined ? { wait_for: waitFor } : {}),
			...(values.device ? { device: values.device } : {}),
			...(values.screenshot ? { screenshot: true } : {}),
			...(values["full-page"] ? { full_page: true } : {}),
		}
		const { payload, images } = await client.callTool("browser_interact", request)
		const { text } = await readAllChunks(client, payload, "markdown", maxChunks)
		if(values.screenshot) {
			if(!images.length) d.log("No screenshot came back.")
			for(const [index, image] of images.entries()) {
				const file = index === 0 ? values.screenshot : values.screenshot.replace(/(\.\w+)?$/u, (ext) => `-${index + 1}${ext || ".png"}`)
				await d.writeFile(file, Buffer.from(image.data, "base64"))
				d.log(`Saved screenshot ${file}.`)
			}
		}
		await emit(d, values, json ? pretty({ ...payload, markdown: text }) : `# ${payload.title || url}\n\nSource: ${payload.final_url ?? url}\n\n${text.trim()}\n`)
		return 0
	}

	throw new UsageError(`Unknown command: ${name}`)
}
