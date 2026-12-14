import { randomUUID } from "node:crypto"
import { chmod, mkdir, open, readFile, realpath, rename, rm, stat } from "node:fs/promises"
import path from "node:path"

export async function exists(target) {
	try {
		await stat(target)
		return true
	} catch {
		return false
	}
}

export async function readText(file) {
	try {
		return await readFile(file, "utf8")
	} catch(error) {
		if(error?.code === "ENOENT") return null
		throw error
	}
}

/** Atomic write: temp file in the same directory, then rename. Files holding tokens are 0600. */
export async function writePrivateFile(target, text, { mode = 0o600 } = {}) {
	return writeFileAtomic(target, text, { mode })
}

export async function writeFileAtomic(target, text, { mode = 0o600 } = {}) {
	await mkdir(path.dirname(target), { recursive: true })
	// Write through symlinks (dotfile managers), so the link survives the rename.
	const file = await realpath(target).catch((error) => {
		if(error?.code === "ENOENT") return target
		throw error
	})
	const temporary = `${file}.${randomUUID()}.tmp`
	try {
		const handle = await open(temporary, "wx", mode)
		try {
			await handle.writeFile(text, "utf8")
			await handle.sync()
		} finally {
			await handle.close()
		}
		await chmod(temporary, mode)
		await rename(temporary, file)
	} finally {
		await rm(temporary, { force: true })
	}
}
