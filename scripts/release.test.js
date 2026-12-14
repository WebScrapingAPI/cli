import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { parse } from "yaml"
import { isOwnerMerge, verifyOwnerMerge } from "./release-owner.js"

const workflow = parse(readFileSync(new URL("../.github/workflows/release.yml", import.meta.url), "utf8"))
const { verify, release } = workflow.jobs

test("only owner-authored and owner-merged production PRs from this repository qualify", () => {
	assert.deepEqual(workflow.on, { push: { branches: ["production"] } })
	assert.deepEqual(verify.if.split(/\s*&&\s*/u), [
		"github.ref == 'refs/heads/production'",
		"github.event.repository.id == 1492860901",
		"github.actor_id == '1799877'",
		"github.triggering_actor == 'suciudan'",
	])
	assert.equal(release.if, "github.triggering_actor == 'suciudan' && github.actor_id == '1799877'")
})

test("only the production job gets publish permissions and it uses the verified artifact", () => {
	assert.deepEqual(workflow.permissions, {})
	assert.deepEqual(verify.permissions, { contents: "read", "pull-requests": "read" })
	const guard = verify.steps.findIndex(step => step.run === "node scripts/release-owner.js")
	assert.ok(guard >= 0 && guard < verify.steps.findIndex(step => step.run === "npm test"))
	assert.equal(release.needs, "verify")
	assert.equal(release.environment, "production")
	assert.equal(release.permissions["id-token"], "write")
	assert.ok(release.steps.every(step => !step.uses?.startsWith("actions/checkout")))
	const commands = release.steps.map(step => step.run)
	const checksum = commands.findIndex(command => command?.includes("sha512sum -c -"))
	const publish = commands.findIndex(command => command?.startsWith("npm publish "))
	assert.ok(checksum >= 0 && publish > checksum)
	assert.match(commands[publish], /--provenance --ignore-scripts/u)
})

test("the release commit must match a merged production PR owned on both sides", async () => {
	const sha = "a".repeat(40)
	const owner = { id: 1799877 }
	const repo = { id: 1492860901 }
	const pr = {
		number: 2, merged: true, merge_commit_sha: sha, user: owner, merged_by: owner,
		base: { repo, ref: "production" }, head: { repo },
	}
	assert.equal(isOwnerMerge(pr, sha), true)
	for(const invalid of [
		{ merged: false }, { merge_commit_sha: "b".repeat(40) }, { merged_by: { id: 5 } },
		{ user: { id: 5 } }, { base: { repo, ref: "main" } }, { head: { repo: { id: 6 } } },
		{ head: { repo: null } }, { base: { repo: { id: 1 }, ref: "production" } },
	]) assert.equal(isOwnerMerge({ ...pr, ...invalid }, sha), false)
	const wait = async () => {}
	await assert.rejects(verifyOwnerMerge(sha, async () => [], wait), /Refusing/u)
	let polls = 0
	const result = await verifyOwnerMerge(sha, async path => {
		if(path === "pulls/2") return pr
		assert.equal(path, "commits/" + sha + "/pulls?per_page=100")
		return polls++ === 0 ? [] : [{ ...pr, merged_by: undefined }]
	}, wait)
	assert.equal(result, 2)
})
