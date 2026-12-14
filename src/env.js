import path from "node:path"

import { isSharedApiKey } from "./credentials.js"
import { readText, writePrivateFile } from "./files.js"

export const ENV_NAME = "WEBSCRAPINGAPI_API_KEY"

/** Sets WEBSCRAPINGAPI_API_KEY in <dir>/.env, keeping every other line. */
export async function writeEnvKey({ dir = process.cwd(), apiKey, mcpUrl }) {
	if(!isSharedApiKey(apiKey, mcpUrl)) throw new Error("Invalid API key.")
	const file = path.join(dir, ".env")
	const lines = ((await readText(file)) ?? "").split("\n").filter((line, index, all) => line || index < all.length - 1)
	const kept = lines.filter((line) => !new RegExp(`^\\s*(export\\s+)?${ENV_NAME}\\s*=`, "u").test(line))
	await writePrivateFile(file, `${[...kept, `${ENV_NAME}=${apiKey}`].join("\n")}\n`)
	const ignore = (await readText(path.join(dir, ".gitignore"))) ?? ""
	const gitignored = ignore.split("\n").map((line) => line.trim()).some((line) => [".env", ".env*", "*.env", "/.env"].includes(line))
	return { file, gitignored }
}
