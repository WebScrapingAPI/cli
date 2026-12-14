import { readFileSync } from "node:fs"
import { readFile, writeFile } from "node:fs/promises"
import { createInterface } from "node:readline/promises"
import { parseArgs } from "node:util"

import { AGENTS, configureMcp, configureProjectMcp, detectAgents } from "./agents.js"
import { browserLogin, revokeToken } from "./auth.js"
import { DEFAULT_MCP_URL, bearerOf, clearCredentials, isMcpToken, isSharedApiKey, readCredentials, saveCredentials, validateMcpUrl } from "./credentials.js"
import { setWebDefaults } from "./defaults.js"
import { ENV_NAME, writeEnvKey } from "./env.js"
import { connectMcp } from "./mcpClient.js"
import { formatUsage, runService, SERVICE_COMMANDS, UsageError } from "./services.js"
import { installSkill, skillState } from "./skills.js"

export { DEFAULT_MCP_URL }
export const VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version
const RUN = "npx -y webscrapingapi-cli"

const HELP = `webscrapingapi-cli ${VERSION}: connect your AI agents to WebScrapingAPI, and use it from the terminal

Usage:
  ${RUN} init --all --browser
      Sign in, connect the WebScrapingAPI MCP server to every AI agent on this
      computer and add the webscrapingapi skill.
  ${RUN} read https://example.com
      Read a page as Markdown with your account.

Set up agents:
  init                 Sign in, connect MCP and add the webscrapingapi skill
  setup mcp            Connect MCP only
  setup skill          Add (or update) the webscrapingapi skill only
  setup build          Add the webscrapingapi-build skill (signs in first)
  setup defaults       Turn off Claude Code's and Codex's own web tools so they use WebScrapingAPI (--undo reverses it)
  env                  Write ${ENV_NAME} to ./.env for code you build

Use the APIs:
  search <query>       Web search (--engine bing|duckduckgo|yandex|google_maps|google_trends|…, --param key=value)
  read <url>           A page as Markdown (--render, --backend browser-api, --format html|links, --extract <json>)
  data <engine>        Structured data: amazon, ebay, walmart_spreetail, target_async, … (--type, --param, --input)
  ask <model> <prompt> Ask chatgpt, gemini, perplexity, copilot or google_ai_mode; prints the answer and sources
  job <job_id>         Result of a data or ask job that was still running (--wait)
  browse <url>         Real browser: --action '{"action":"click","selector":"a"}', --wait-for-css, --screenshot page.png
  usage                Credits left and this period's usage
  tools                The tools your account can use

Account:
  login                Sign in through the browser (--no-browser prints the link; --api-key - reads a key from stdin, for CI)
  logout               Clear the saved CLI sign-in and request revocation for browser sign-ins
  status               Sign-in, credits, detected agents and skill versions
  version              Print the version

Options:
  --all                Use every detected agent without asking
  --agent <id>         Use only this agent (repeatable): ${AGENTS.map((agent) => agent.id).join(", ")}
  --project            setup mcp / init: write the server (URL only, no token) into this folder's agent config
  --skip-mcp, --skip-skills   init: leave out a step
  --browser            Sign in through the browser now, even if already signed in
  -o, --output <file>  Write the result to a file
  --json               Print the full JSON result
  -y, --yes            Don't ask for confirmation
  -h, --help           Show this help

Environment:
  WEBSCRAPINGAPI_API_KEY     A shared API key (sk-wsa-… or cpm_…) to use instead of a saved sign-in
  WEBSCRAPINGAPI_MCP_TOKEN   An MCP token from the dashboard, for accounts without a shared key
  WEBSCRAPINGAPI_MCP_URL     MCP server (default ${DEFAULT_MCP_URL})`

const OPTIONS = {
	all: { type: "boolean" }, browser: { type: "boolean" }, yes: { type: "boolean", short: "y" },
	agent: { type: "string", multiple: true }, help: { type: "boolean", short: "h" }, version: { type: "boolean", short: "V" },
	project: { type: "boolean" }, undo: { type: "boolean" }, "skip-mcp": { type: "boolean" }, "skip-skills": { type: "boolean" },
	"api-key": { type: "string" }, "no-browser": { type: "boolean" },
	output: { type: "string", short: "o" }, json: { type: "boolean" }, "max-chunks": { type: "string" },
	engine: { type: "string" }, country: { type: "string" }, limit: { type: "string" }, param: { type: "string", multiple: true },
	type: { type: "string" }, input: { type: "string" }, wait: { type: "boolean" }, "no-wait": { type: "boolean" },
	render: { type: "boolean" }, backend: { type: "string" }, format: { type: "string" }, extract: { type: "string" },
	action: { type: "string", multiple: true }, actions: { type: "string" }, "wait-for-css": { type: "string" },
	"wait-for": { type: "string" }, device: { type: "string" }, screenshot: { type: "string" }, "full-page": { type: "boolean" },
	"no-web-search": { type: "boolean" },
}

function mcpUrlFrom(env) {
	return validateMcpUrl(env.WEBSCRAPINGAPI_MCP_URL?.trim() || DEFAULT_MCP_URL)
}

async function defaultConfirm(question) {
	const rl = createInterface({ input: process.stdin, output: process.stderr })
	try {
		return /^y(es)?$/iu.test((await rl.question(`${question} [y/N] `)).trim())
	} finally {
		rl.close()
	}
}

async function readStdin() {
	const chunks = []
	for await (const chunk of process.stdin) chunks.push(chunk)
	return Buffer.concat(chunks).toString("utf8")
}

/** A key or token given on the command line, from stdin (-) or the environment. */
function credentialsFromSecret(secret, mcpUrl) {
	const value = secret?.trim()
	if(isSharedApiKey(value, mcpUrl)) return { mcpUrl, mcpToken: null, apiKey: value }
	// Never silently replace a mismatched shared key with another account's sign-in.
	if(/^(?:sk-wsa|cpm_)/iu.test(value)) throw new Error("The shared API key does not match this MCP server. Check WEBSCRAPINGAPI_MCP_URL.")
	if(isMcpToken(value)) return { mcpUrl, mcpToken: value, apiKey: null }
	return null
}

function environmentCredentials(d, mcpUrl) {
	for(const name of ["WEBSCRAPINGAPI_MCP_TOKEN", "WEBSCRAPINGAPI_API_KEY"]) {
		const value = d.env[name]?.trim()
		if(!value) continue
		const credentials = credentialsFromSecret(value, mcpUrl)
		if(credentials) return { ...credentials, source: name }
		// A per-product key in the environment belongs to the user's own code; the MCP server can't use it.
		d.log(`Ignoring ${name}: it is not a shared API key (sk-wsa-… or cpm_…) or an MCP token.`)
	}
	return null
}

async function credentialsFor(d, mcpUrl) {
	const stored = await d.readCredentials()
	return stored?.mcpUrl === mcpUrl ? stored : null
}

async function signIn(d, { mcpUrl, force, apiKey, noBrowser }) {
	if(apiKey !== undefined) {
		if(apiKey !== "-") d.log("Note: a key on the command line stays in your shell history. Prefer `--api-key -` (stdin) or WEBSCRAPINGAPI_API_KEY.")
		const secret = apiKey === "-" ? await d.readStdin() : apiKey
		const credentials = credentialsFromSecret(secret, mcpUrl)
		if(!credentials) throw new Error("--api-key takes a shared API key (sk-wsa-… or cpm_…) or an MCP token (wsa_mcp_…) from the dashboard.")
		const client = await d.connectMcp({ url: mcpUrl, token: bearerOf(credentials), clientInfo: { name: "webscrapingapi-cli", version: VERSION } })
		await client.close()
		await d.saveCredentials(credentials)
		d.log("Signed in to WebScrapingAPI with the key.")
		return credentials
	}
	const stored = force ? null : await credentialsFor(d, mcpUrl)
	if(stored) {
		d.log("Using your saved WebScrapingAPI sign-in.")
		return stored
	}
	const { mcpToken, apiKey: sharedKey } = await d.browserLogin({ mcpUrl, log: d.log, noBrowser })
	// The previous token stays valid: agents this run doesn't reconfigure still use it.
	// The server keeps a bounded number of CLI sign-ins and retires the oldest.
	const credentials = { mcpUrl, mcpToken, apiKey: sharedKey }
	await d.saveCredentials(credentials)
	d.log("Signed in to WebScrapingAPI.")
	return credentials
}

async function chooseAgents(d, values) {
	const detected = await d.detectAgents()
	if(values.agent?.length) {
		const unknown = values.agent.filter((id) => !AGENTS.some((agent) => agent.id === id))
		if(unknown.length) throw new Error(`Unknown agent: ${unknown.join(", ")}. Choose from ${AGENTS.map((agent) => agent.id).join(", ")}.`)
		return AGENTS.filter((agent) => values.agent.includes(agent.id))
	}
	if(!detected.length) {
		d.log("No supported AI agents found on this computer.")
		return []
	}
	if(values.all || values.yes) return detected
	const chosen = []
	for(const agent of detected) if(await d.confirm(`Connect ${agent.name}?`)) chosen.push(agent)
	return chosen
}

const DONE = new Set(["configured", "installed", "unchanged"])

function report(d, label, agent, result) {
	const ok = DONE.has(result.status)
	d.log(`  ${ok ? "✓" : "–"} ${agent.name}: ${label}${ok ? (result.status === "unchanged" ? " (already set)" : "") : ` skipped (${result.message})`}`)
}

async function eachAgent(d, agents, heading, label, action) {
	if(!agents.length) return
	d.log(heading)
	for(const agent of agents) {
		try {
			report(d, label, agent, await action(agent))
		} catch(error) {
			report(d, label, agent, { status: "failed", message: error.message })
		}
	}
}

async function connectAgents(d, agents, credentials, { project, mcpUrl }) {
	if(project) {
		await eachAgent(d, agents, "Adding the WebScrapingAPI MCP server to this folder (no token is written):", "MCP",
			(agent) => d.configureProjectMcp(agent, { url: mcpUrl }))
		d.log("Each agent asks you to sign in to WebScrapingAPI the first time it uses the server (Codex: codex mcp login webscrapingapi).")
		return
	}
	await eachAgent(d, agents, "Connecting the WebScrapingAPI MCP server:", "MCP",
		(agent) => d.configureMcp(agent, { url: credentials.mcpUrl, token: bearerOf(credentials) }))
}

async function addSkill(d, agents, name) {
	await eachAgent(d, agents, `Adding the ${name} skill:`, name, (agent) => d.installSkill(agent, name))
}

/** The credentials service commands use: environment first, then the saved sign-in. */
async function activeCredentials(d, mcpUrl) {
	const fromEnv = environmentCredentials(d, mcpUrl)
	if(fromEnv) return fromEnv
	const stored = await credentialsFor(d, mcpUrl)
	return stored ? { ...stored, source: "saved" } : null
}

async function withClient(d, mcpUrl, action) {
	const credentials = await activeCredentials(d, mcpUrl)
	if(!credentials) throw new Error(`Not signed in. Run \`${RUN} login\` first, or set WEBSCRAPINGAPI_API_KEY.`)
	const client = await d.connectMcp({ url: credentials.mcpUrl, token: bearerOf(credentials), clientInfo: { name: "webscrapingapi-cli", version: VERSION } })
	try {
		return await action(client, credentials)
	} finally {
		await client.close()
	}
}

async function setupCommand(d, name, sub, values, mcpUrl) {
	const wantsMcp = name === "init" ? !values["skip-mcp"] : sub === "mcp"
	const wantsSkill = name === "init" ? !values["skip-skills"] : sub === "skill"
	// A project config carries no token, and a skill needs no account: neither signs in.
	const needsSignIn = (wantsMcp && !values.project) || sub === "build"
	const credentials = needsSignIn ? await signIn(d, { mcpUrl, force: values.browser, apiKey: values["api-key"], noBrowser: values["no-browser"] }) : null
	const agents = await chooseAgents(d, values)
	if(wantsMcp) await connectAgents(d, agents, credentials, { project: values.project, mcpUrl })
	if(wantsSkill) await addSkill(d, agents, "webscrapingapi")
	if(sub === "build") {
		await addSkill(d, agents, "webscrapingapi-build")
		d.log(`\nIn your project, run \`${RUN} env\` to put ${ENV_NAME} in .env.`)
	}
	if(name === "init" && agents.length) d.log("\nDone. Restart your agents, then try: \"Use WebScrapingAPI to search the web for …\"")
	return 0
}

async function statusCommand(d, mcpUrl) {
	const credentials = await activeCredentials(d, mcpUrl)
	if(credentials) {
		const via = credentials.source === "saved" ? "" : ` with ${credentials.source}`
		d.log(`Signed in${via} (${credentials.mcpUrl}).${credentials.apiKey ? " API key saved." : ""}`)
		try {
			const usage = await withClient(d, mcpUrl, async (client) => {
				const tools = await client.listTools()
				return tools.some((tool) => tool.name === "account_usage") ? (await client.callTool("account_usage", {})).payload : null
			})
			if(usage) d.log(`Credits:\n${formatUsage(usage).trimEnd().split("\n").map((line) => `  ${line}`).join("\n")}`)
		} catch(error) {
			d.log(`Credits: unavailable (${error.message})`)
		}
	} else {
		d.log(`Not signed in. Run \`${RUN} login\`.`)
	}
	const agents = await d.detectAgents()
	d.log(`Agents found: ${agents.length ? agents.map((agent) => agent.name).join(", ") : "none"}`)
	const outdated = []
	for(const agent of agents) {
		if((await d.skillState(agent, "webscrapingapi")) === "outdated") outdated.push(agent.name)
	}
	if(outdated.length) d.log(`The webscrapingapi skill is out of date for ${outdated.join(", ")}. Update it with \`${RUN} setup skill --all\`.`)
	return 0
}

async function command(d, positionals, values) {
	const [name, sub, ...rest] = positionals
	const mcpUrl = mcpUrlFrom(d.env)
	if(name === "version") {
		d.out(`${VERSION}\n`)
		return 0
	}
	if(name === "init" || (name === "setup" && ["mcp", "skill", "build"].includes(sub))) {
		return setupCommand(d, name, sub, values, mcpUrl)
	}
	if(name === "setup" && sub === "defaults") {
		const agents = await chooseAgents(d, values)
		await eachAgent(d, agents, values.undo ? "Turning the agents' own web tools back on:" : "Turning off the agents' own web fetch and search:", "web tools",
			(agent) => d.setWebDefaults(agent, { undo: values.undo }))
		return 0
	}
	if(name === "login") {
		await signIn(d, { mcpUrl, force: true, apiKey: values["api-key"], noBrowser: values["no-browser"] })
		return 0
	}
	if(name === "logout") {
		const stored = await d.readCredentials()
		const requested = stored?.mcpToken && await d.revokeToken({ mcpUrl: stored.mcpUrl, token: stored.mcpToken })
		await d.clearCredentials()
		d.log("Cleared the saved CLI sign-in. Agent configurations and environment variables are unchanged.")
		if(stored?.mcpToken) d.log(requested
			? "Requested revocation of the CLI browser sign-in."
			: "Could not confirm revocation. Check your connections on the dashboard MCP page.")
		d.log("Shared API keys and dashboard tokens remain valid. Rotate or revoke them separately in the dashboard.")
		return 0
	}
	if(name === "status") return statusCommand(d, mcpUrl)
	if(name === "env") {
		const stored = await credentialsFor(d, mcpUrl)
		if(!stored) throw new Error(`Not signed in. Run \`${RUN} login\` first.`)
		if(!stored.apiKey) {
			d.log(`Your account has no shared API key yet. Copy the key for your product from the dashboard (https://app.webscrapingapi.com) and set ${ENV_NAME} yourself.`)
			return 1
		}
		if(!isSharedApiKey(stored.apiKey, mcpUrl)) {
			throw new Error("The saved key is for another environment. Set WEBSCRAPINGAPI_MCP_URL to the server used for login.")
		}
		const { file, gitignored } = await d.writeEnvKey({ apiKey: stored.apiKey, mcpUrl })
		d.log(`Wrote ${ENV_NAME} to ${file}.`)
		if(!gitignored) d.log("Warning: .env is not in .gitignore. Add it so the key is never committed.")
		return 0
	}
	if(SERVICE_COMMANDS.includes(name)) {
		return withClient(d, mcpUrl, (client) => runService(d, client, name, [sub, ...rest].filter((value) => value !== undefined), values))
	}
	d.log(`Unknown command: ${positionals.join(" ") || "(none)"}\n\n${HELP}`)
	return 1
}

/** Entry point. Dependencies are injectable for tests. */
export async function run(argv, overrides = {}) {
	const d = {
		env: process.env,
		log: (line) => process.stderr.write(`${line}\n`),
		out: (text) => process.stdout.write(text),
		readCredentials, saveCredentials, clearCredentials,
		browserLogin, revokeToken, detectAgents, configureMcp, configureProjectMcp, installSkill, skillState, setWebDefaults, writeEnvKey,
		connectMcp,
		confirm: defaultConfirm,
		readStdin,
		readFile: (file) => readFile(file, "utf8"),
		writeFile: (file, data) => writeFile(file, data),
		sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
		now: () => Date.now(),
		...overrides,
	}
	let parsed
	try {
		parsed = parseArgs({ args: argv, allowPositionals: true, options: OPTIONS })
	} catch(error) {
		d.log(`${error.message}\n\n${HELP}`)
		return 1
	}
	if(parsed.values.version) {
		d.out(`${VERSION}\n`)
		return 0
	}
	if(parsed.values.help || !parsed.positionals.length) {
		d.log(HELP)
		return parsed.values.help ? 0 : 1
	}
	try {
		return await command(d, parsed.positionals, parsed.values)
	} catch(error) {
		d.log(error instanceof UsageError ? error.message : `Error: ${error.message}`)
		return error instanceof UsageError ? 2 : 1
	}
}
