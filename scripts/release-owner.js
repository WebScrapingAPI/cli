import { setTimeout as delay } from "node:timers/promises"
import { fileURLToPath } from "node:url"

const repositoryId = 1492860901
const ownerId = 1799877

export function isOwnerMerge(pr, sha) {
	return /^[a-f0-9]{40}$/u.test(sha) && pr?.merged === true && pr.merge_commit_sha === sha
		&& pr.base?.repo?.id === repositoryId && pr.base?.ref === "production"
		&& pr.head?.repo?.id === repositoryId
		&& pr.user?.id === ownerId && pr.merged_by?.id === ownerId
}

async function github(path) {
	const response = await fetch("https://api.github.com/repos/WebScrapingAPI/cli/" + path, {
		headers: { Authorization: "Bearer " + process.env.GH_TOKEN, Accept: "application/vnd.github+json" },
		signal: AbortSignal.timeout(10_000), redirect: "error",
	})
	if(!response.ok) throw new Error("Cannot verify the release PR. GitHub returned HTTP " + response.status)
	return response.json()
}

export async function verifyOwnerMerge(sha, get = github, wait = delay) {
	if(!/^[a-f0-9]{40}$/u.test(sha)) throw new Error("Expected the production commit SHA.")
	// The association can take a moment to appear immediately after a merge.
	for(const ms of [0, 3000, 7000]) {
		if(ms) await wait(ms)
		const pulls = await get(`commits/${sha}/pulls?per_page=100`)
		for(const candidate of pulls) {
			if(candidate.merge_commit_sha !== sha || candidate.base?.ref !== "production") continue
			const pr = await get(`pulls/${candidate.number}`)
			if(isOwnerMerge(pr, sha)) return candidate.number
		}
	}
	throw new Error("No matching owner-authored and owner-merged production PR. Refusing to publish.")
}

if(process.argv[1] === fileURLToPath(import.meta.url)) {
	const number = await verifyOwnerMerge(process.env.GITHUB_SHA)
	console.log("Verified production merge for PR #" + number)
}
