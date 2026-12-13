import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"

const name = "webscrapingapi-cli"
const temp = mkdtempSync(path.join(os.tmpdir(), "wsa-pack-"))
const destination = process.argv[2] ? path.resolve(process.argv[2]) : temp

function npm(args, cwd = process.cwd()) {
	return execFileSync(process.execPath, [process.env.npm_execpath, ...args, "--ignore-scripts"], { cwd, encoding: "utf8" })
}

try {
	const packed = JSON.parse(npm(["pack", "--json", "--pack-destination", destination]))
	// npm 12 keys the pack result by package name. Earlier versions return an array.
	const pkg = Array.isArray(packed) ? packed[0] : packed[name]
	assert.equal(pkg.name, name)
	const tarball = path.join(destination, pkg.filename)
	npm(["install", "--offline", "--no-audit", "--no-fund", "--no-save", "--prefix", temp, tarball], temp)
	const root = path.join(temp, "node_modules", name)
	const files = pkg.files.map((file) => file.path)
	for(const file of ["skills/webscrapingapi/SKILL.md", "skills/webscrapingapi-build/SKILL.md", "skills/webscrapingapi-build/references/browser-api.md"]) {
		assert.ok(files.includes(file), `Missing ${file}`)
	}
	for(const file of files) {
		assert.match(file, /^(?:LICENSE|README\.md|package\.json|bin\/webscrapingapi-cli\.js|src\/\w+\.js|skills\/.+\.md)$/u)
		assert.doesNotMatch(readFileSync(path.join(root, file), "utf8"), /https:\/\/mcp-[\w-]+\.webscrapingapi\.com/iu, file)
	}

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
