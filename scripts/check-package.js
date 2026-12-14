import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"

const name = "webscrapingapi-cli"
const temp = mkdtempSync(path.join(os.tmpdir(), "wsa-pack-"))
const destination = process.argv[2] ? path.resolve(process.argv[2]) : temp

function npm(args, cwd = process.cwd()) {
	return execFileSync(process.execPath, [process.env.npm_execpath, ...args, "--ignore-scripts"], { cwd, encoding: "utf8" })
}

// Load the installed modules, including their real MCP transport, but keep
// every request inside this process. No user credentials or live calls.
async function checkCommands(root) {
	const { run } = await import(pathToFileURL(path.join(root, "src/cli.js")))
	const { connectMcp } = await import(pathToFileURL(path.join(root, "src/mcpClient.js")))
	const commands = [
		[["tools"], "tools/list"],
		[["usage"], "account_usage"],
		[["search", "example"], "web_search"],
		[["search", "example", "--engine", "bing"], "serp_search"],
		[["read", "https://example.test/"], "web_read"],
		[["browse", "https://example.test/"], "browser_interact"],
		[["data", "amazon"], "data_fetch"],
		[["ask", "chatgpt", "example"], "ai_ask"],
		[["job", "example-id"], "job_status"],
	]
	for(const [args, tool] of commands) {
		const calls = []
		const fetchImpl = async (url, { body }) => {
			assert.equal(url, "https://mcp.webscrapingapi.com/mcp")
			const { id, method, params } = JSON.parse(body)
			if(method === "initialize") return Response.json({ id, result: { protocolVersion: "2025-06-18" } })
			if(method === "notifications/initialized") return new Response(null, { status: 202 })
			if(method === "tools/list") {
				calls.push(method)
				return Response.json({ id, result: { tools: [{ name: "web_read" }] } })
			}
			assert.equal(method, "tools/call")
			calls.push(params.name)
			const text = JSON.stringify({ data: { ok: true }, markdown: "Example", accounts: [] })
			return Response.json({ id, result: { content: [{ type: "text", text }] } })
		}
		let output = ""
		const status = await run([...args, "--json"], {
			env: { WEBSCRAPINGAPI_MCP_TOKEN: "wsa_mcp_" + "1".repeat(64) },
			readCredentials: () => assert.fail("Unexpected saved credential lookup"),
			connectMcp: options => connectMcp({ ...options, fetchImpl }),
			out: value => { output += value },
			log: message => assert.fail(message),
		})
		assert.equal(status, 0)
		assert.deepEqual(calls, [tool])
		assert.doesNotThrow(() => JSON.parse(output))
	}
}

try {
	const packed = JSON.parse(npm(["pack", "--json", "--pack-destination", destination]))
	// npm 12 keys the pack result by package name. Earlier versions return an array.
	const pkg = Array.isArray(packed) ? packed[0] : packed[name]
	assert.equal(pkg.name, name)
	const tarball = path.join(destination, pkg.filename)
	// A fresh npm ci caches tarballs, but not necessarily the registry's
	// manifests. Reuse the locked dependency versions in the clean consumer.
	const { dependencies } = JSON.parse(readFileSync("package.json", "utf8"))
	writeFileSync(path.join(temp, "package.json"), JSON.stringify({ private: true, dependencies }))
	copyFileSync("package-lock.json", path.join(temp, "package-lock.json"))
	npm(["install", "--offline", "--no-audit", "--no-fund", "--no-save", "--prefix", temp, tarball], temp)
	const root = path.join(temp, "node_modules", name)
	const files = pkg.files.map((file) => file.path)
	for(const file of [
		"skills/webscrapingapi/SKILL.md",
		...["connect", "security"].map(ref => `skills/webscrapingapi/rules/${ref}.md`),
		...["cli", "errors", "tools", "workflows"].map(ref => `skills/webscrapingapi/references/${ref}.md`),
		"skills/webscrapingapi-build/SKILL.md",
		...["browser-api", "data-api", "errors", "scraper-api", "serp-api"].map(ref => `skills/webscrapingapi-build/references/${ref}.md`),
	]) {
		assert.ok(files.includes(file), `Missing ${file}`)
	}
	for(const file of files) {
		assert.match(file, /^(?:LICENSE|README\.md|package\.json|bin\/webscrapingapi-cli\.js|src\/\w+\.js|skills\/.+\.md)$/u)
		const text = readFileSync(path.join(root, file), "utf8")
		assert.doesNotMatch(text, /https:\/\/mcp-[\w-]+\.webscrapingapi\.com|github:webscrapingapi\/cli|@repo\/|\bmonorepo\b/iu, file)
		assert.doesNotMatch(text, /wsa_mcp_[a-f0-9]{64}|(?:sk-wsa-(?:test-)?|cpm_)[a-f0-9]{40,}/iu, file)
	}
	await checkCommands(root)

	const bin = path.join("node_modules", ".bin", name)
	const options = { cwd: temp, encoding: "utf8" }
	const help = process.platform === "win32"
		? spawnSync("cmd.exe", ["/d", "/c", `${bin}.cmd`, "--help"], options)
		: spawnSync(bin, ["--help"], options)
	assert.equal(help.status, 0, help.error?.message ?? help.stderr)
	assert.match(help.stderr, /npx -y webscrapingapi-cli init/u)
	assert.ok(help.stderr.includes("default https://mcp.webscrapingapi.com/mcp"))
	console.log(`Verified ${pkg.filename} (${pkg.files.length} files, ${pkg.integrity})`)
} finally {
	rmSync(temp, { recursive: true, force: true })
}
