import { createInterface } from "node:readline/promises"
import { parseArgs } from "node:util"

import { AGENTS, configureMcp, detectAgents } from "./agents.js"
import { browserLogin, revokeToken } from "./auth.js"
import { DEFAULT_MCP_URL, clearCredentials, readCredentials, saveCredentials } from "./credentials.js"
import { ENV_NAME, writeEnvKey } from "./env.js"
import { installSkill } from "./skills.js"

export { DEFAULT_MCP_URL }

const HELP = `webscrapingapi-cli: connect your AI agents to WebScrapingAPI

Usage:
  npx -y webscrapingapi-cli init --all --browser
      Sign in, connect the WebScrapingAPI MCP server to every AI agent on this
      computer and add the webscrapingapi skill.
  npx -y webscrapingapi-cli setup build --browser
      Sign in and add the webscrapingapi-build skill for coding agents.

Commands:
  init               Sign in, connect MCP and add the webscrapingapi skill
  setup mcp          Connect MCP only
  setup skill        Add the webscrapingapi skill only
  setup build        Add the webscrapingapi-build skill (signs in first)
  env                Write ${ENV_NAME} to ./.env for code you build
  login              Sign in through the browser
  logout             Sign out and revoke this computer's token
  status             Show sign-in state and detected agents

Options:
  --all              Use every detected agent without asking
  --agent <id>       Use only this agent (repeatable): ${AGENTS.map((agent) => agent.id).join(", ")}
  --browser          Sign in through the browser now, even if already signed in
  -y, --yes          Don't ask for confirmation
  -h, --help         Show this help

Environment:
  WEBSCRAPINGAPI_MCP_URL   MCP server (default ${DEFAULT_MCP_URL})`

function mcpUrlFrom(env) {
	const value = env.WEBSCRAPINGAPI_MCP_URL?.trim() || DEFAULT_MCP_URL
	const url = new URL(value)
	const loopback = url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
	if((url.protocol !== "https:" && !loopback) || url.username || url.password || url.search || url.hash) {
		throw new Error("WEBSCRAPINGAPI_MCP_URL must be an HTTPS URL (HTTP only on this computer).")
	}
	return url.href
}

async function defaultConfirm(question) {
	const rl = createInterface({ input: process.stdin, output: process.stderr })
	try {
		return /^y(es)?$/iu.test((await rl.question(`${question} [y/N] `)).trim())
	} finally {
		rl.close()
	}
}

async function credentialsFor(d, mcpUrl) {
	const stored = await d.readCredentials()
	return stored?.mcpUrl === mcpUrl ? stored : null
}

async function signIn(d, { mcpUrl, force }) {
	const stored = force ? null : await credentialsFor(d, mcpUrl)
	if(stored) {
		d.log("Using your saved WebScrapingAPI sign-in.")
		return stored
	}
	const { mcpToken, apiKey } = await d.browserLogin({ mcpUrl, log: d.log })
	// The previous token stays valid: agents this run doesn't reconfigure still use it.
	// The server keeps a bounded number of CLI sign-ins and retires the oldest.
	const credentials = { mcpUrl, mcpToken, apiKey }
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

function report(d, label, agent, result) {
	const mark = result.status === "configured" || result.status === "installed" ? "✓" : "–"
	d.log(`  ${mark} ${agent.name}: ${label}${result.status === "configured" || result.status === "installed" ? "" : ` skipped (${result.message})`}`)
}

async function connectMcp(d, agents, credentials) {
	if(!agents.length) return
	d.log("Connecting the WebScrapingAPI MCP server:")
	for(const agent of agents) {
		try {
			report(d, "MCP", agent, await d.configureMcp(agent, { url: credentials.mcpUrl, token: credentials.mcpToken }))
		} catch(error) {
			report(d, "MCP", agent, { status: "failed", message: error.message })
		}
	}
}

async function addSkill(d, agents, name) {
	if(!agents.length) return
	d.log(`Adding the ${name} skill:`)
	for(const agent of agents) {
		try {
			report(d, name, agent, await d.installSkill(agent, name))
		} catch(error) {
			report(d, name, agent, { status: "failed", message: error.message })
		}
	}
}

async function command(d, positionals, values) {
	const [name, sub] = positionals
	const mcpUrl = mcpUrlFrom(d.env)
	if(name === "init" || (name === "setup" && ["mcp", "skill", "build"].includes(sub))) {
		const credentials = name === "setup" && sub === "skill" ? null : await signIn(d, { mcpUrl, force: values.browser })
		const agents = await chooseAgents(d, values)
		if(name === "init" || sub === "mcp") await connectMcp(d, agents, credentials)
		if(name === "init" || sub === "skill") await addSkill(d, agents, "webscrapingapi")
		if(sub === "build") {
			await addSkill(d, agents, "webscrapingapi-build")
			d.log(`\nIn your project, run \`npx -y webscrapingapi-cli env\` to put ${ENV_NAME} in .env.`)
		}
		if(name === "init" && agents.length) d.log("\nDone. Restart your agents, then try: \"Use WebScrapingAPI to search the web for …\"")
		return 0
	}
	if(name === "login") {
		await signIn(d, { mcpUrl, force: true })
		return 0
	}
	if(name === "logout") {
		const stored = await d.readCredentials()
		if(stored) await d.revokeToken({ mcpUrl: stored.mcpUrl, token: stored.mcpToken })
		await d.clearCredentials()
		d.log("Signed out and revoked the token saved on this computer. Agents connected with it keep their configuration until you remove it.")
		return 0
	}
	if(name === "status") {
		const stored = await credentialsFor(d, mcpUrl)
		d.log(stored ? `Signed in (${stored.mcpUrl}).${stored.apiKey ? " API key saved." : ""}` : "Not signed in. Run `npx -y webscrapingapi-cli login`.")
		const agents = await d.detectAgents()
		d.log(`Agents found: ${agents.length ? agents.map((agent) => agent.name).join(", ") : "none"}`)
		return 0
	}
	if(name === "env") {
		const stored = await credentialsFor(d, mcpUrl)
		if(!stored) throw new Error("Not signed in. Run `npx -y webscrapingapi-cli login` first.")
		if(!stored.apiKey) {
			d.log(`Your account has no shared API key yet. Copy the key for your product from the dashboard (https://app.webscrapingapi.com) and set ${ENV_NAME} yourself.`)
			return 1
		}
		const { file, gitignored } = await d.writeEnvKey({ apiKey: stored.apiKey, mcpUrl })
		d.log(`Wrote ${ENV_NAME} to ${file}.`)
		if(!gitignored) d.log("Warning: .env is not in .gitignore. Add it so the key is never committed.")
		return 0
	}
	d.log(`Unknown command: ${positionals.join(" ") || "(none)"}\n\n${HELP}`)
	return 1
}

/** Entry point. Dependencies are injectable for tests. */
export async function run(argv, overrides = {}) {
	const d = {
		env: process.env,
		log: (line) => process.stderr.write(`${line}\n`),
		readCredentials, saveCredentials, clearCredentials,
		browserLogin, revokeToken, detectAgents, configureMcp, installSkill, writeEnvKey,
		confirm: defaultConfirm,
		...overrides,
	}
	let parsed
	try {
		parsed = parseArgs({
			args: argv,
			allowPositionals: true,
			options: {
				all: { type: "boolean" }, browser: { type: "boolean" }, yes: { type: "boolean", short: "y" },
				agent: { type: "string", multiple: true }, help: { type: "boolean", short: "h" },
			},
		})
	} catch(error) {
		d.log(`${error.message}\n\n${HELP}`)
		return 1
	}
	if(parsed.values.help || !parsed.positionals.length) {
		d.log(HELP)
		return parsed.values.help ? 0 : 1
	}
	try {
		return await command(d, parsed.positionals, parsed.values)
	} catch(error) {
		d.log(`Error: ${error.message}`)
		return 1
	}
}
