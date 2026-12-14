import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { parse } from "yaml"

const workflow = parse(readFileSync(new URL("../.github/workflows/release.yml", import.meta.url), "utf8"))
const { verify, release } = workflow.jobs

test("only owner-authored and owner-merged production PRs from this repository qualify", () => {
	assert.deepEqual(workflow.on, { pull_request: { branches: ["production"], types: ["closed"] } })
	assert.deepEqual(verify.if.split(/\s*&&\s*/u), [
		"github.event.pull_request.merged == true",
		"github.ref == 'refs/heads/production'",
		"github.event.repository.id == 1492860901",
		"github.event.pull_request.head.repo.id == 1492860901",
		"github.event.pull_request.user.id == 1799877",
		"github.event.pull_request.merged_by.id == 1799877",
		"github.actor_id == '1799877'",
		"github.triggering_actor == 'suciudan'",
	])
	assert.equal(release.if, "github.triggering_actor == 'suciudan' && github.actor_id == '1799877'")
})

test("only the production job gets publish permissions and it uses the verified artifact", () => {
	assert.deepEqual(workflow.permissions, {})
	assert.deepEqual(verify.permissions, { contents: "read" })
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
