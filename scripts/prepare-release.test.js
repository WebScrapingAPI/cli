import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import test from "node:test"

import { needsPublish, releaseVersion } from "./prepare-release.js"

test("the first release uses the manifest, then merges bump patch unless the manifest is higher", () => {
	assert.equal(releaseVersion("0.1.0"), "0.1.0")
	assert.equal(releaseVersion("0.1.0", "0.1.0"), "0.1.1")
	assert.equal(releaseVersion("0.1.0", "0.1.9"), "0.1.10")
	assert.equal(releaseVersion("0.1.0", "1.0.0"), "1.0.1")
	assert.equal(releaseVersion("0.2.0", "0.1.11"), "0.2.0")
	assert.equal(releaseVersion("1.0.0", "0.9.9"), "1.0.0")
	assert.equal(releaseVersion("1.0.3", "1.0.1"), "1.0.3")
	assert.throws(() => releaseVersion("1.0.0-rc.1"), /stable/u)
})

test("reruns keep the existing version and skip npm only when the tarball matches", async () => {
	assert.equal(releaseVersion("0.1.0", "0.1.2", "0.1.2"), "0.1.2")
	const tarball = Buffer.from("tested package")
	const integrity = "sha512-" + createHash("sha512").update(tarball).digest("base64")
	const existing = async () => Response.json({ dist: { integrity } })
	assert.equal(await needsPublish("0.1.2", tarball, existing), false)
	await assert.rejects(needsPublish("0.1.2", Buffer.from("changed"), existing), /Different contents/u)
	assert.equal(await needsPublish("0.1.3", tarball, async () => new Response(null, { status: 404 })), true)
	await assert.rejects(needsPublish("0.1.3", tarball, async () => new Response(null, { status: 503 })), /503/u)
})
