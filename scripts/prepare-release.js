import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { appendFileSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u

// The manifest sets the minimum version. Tags record what actually shipped.
export function releaseVersion(minimum, latest, current) {
	if(!stable.test(minimum)) throw new Error("Expected a stable package version.")
	if(current) return current
	if(!latest) return minimum
	const [major, minor, patch] = latest.split(".").map(Number)
	const [a, b, c] = minimum.split(".").map(Number)
	if(a > major || (a === major && (b > minor || (b === minor && c > patch)))) return minimum
	return `${major}.${minor}.${patch + 1}`
}

function latestTag(...filters) {
	const tags = execFileSync("git", ["tag", "--sort=-version:refname", ...filters, "--list", "v*"], { encoding: "utf8" })
	return tags.split("\n").map((tag) => tag.slice(1)).find((version) => stable.test(version))
}

// If npm succeeded but creating the GitHub release failed, resume only for identical bytes.
export async function needsPublish(version, tarball, request = fetch) {
	const response = await request(`https://registry.npmjs.org/webscrapingapi-cli/${version}`, {
		redirect: "error", signal: AbortSignal.timeout(15_000),
	})
	if(response.status === 404) return true
	if(!response.ok) throw new Error(`The npm registry returned HTTP ${response.status}.`)
	const published = await response.json()
	const integrity = "sha512-" + createHash("sha512").update(tarball).digest("base64")
	if(published.dist?.integrity !== integrity) throw new Error(`Different contents already published for ${version}.`)
	return false
}

if(process.argv[1] === fileURLToPath(import.meta.url)) {
	const pkg = JSON.parse(readFileSync("package.json", "utf8"))
	const current = latestTag("--points-at", "HEAD")
	const version = releaseVersion(pkg.version, latestTag("--merged", "HEAD"), current)
	if(!current && execFileSync("git", ["tag", "--list", `v${version}`], { encoding: "utf8" }).trim()) {
		throw new Error(`v${version} already points to another commit.`)
	}
	writeFileSync("package.json", JSON.stringify({ ...pkg, version }, null, 2) + "\n")
	const dir = process.env.RUNNER_TEMP
	execFileSync("npm", ["run", "test:package", "--", dir], { stdio: "inherit" })
	const tarball = path.join(dir, `webscrapingapi-cli-${version}.tgz`)
	const bytes = readFileSync(tarball)
	const publish = await needsPublish(version, bytes)
	const checksum = createHash("sha512").update(bytes).digest("hex")
	appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\ntarball=${tarball}\npublish=${publish}\nchecksum=${checksum}\n`)
}
