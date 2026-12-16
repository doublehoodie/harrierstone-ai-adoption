import "server-only"
import { randomUUID } from "crypto"
import { authAdmin } from "./supabase/server"

/*
 * Uploaded files, in a private Supabase Storage bucket. Only the server touches it, with the secret key,
 * and only after the action's role check. Each company has its own folder: <company id>/...
 * A file waits under <company id>/pending/ until it is saved or discarded.
 */

export const UPLOAD_BUCKET = "uploads"

function bucket() {
  return authAdmin().storage.from(UPLOAD_BUCKET)
}

function safeName(fileName: string): string {
  const cleaned = fileName.normalize("NFKD").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "")
  return (cleaned || "file").slice(-120)
}

export function pendingPath(companyId: string, fileName: string): string {
  return `${companyId}/pending/${randomUUID()}/${safeName(fileName)}`
}

/** True when the path is a waiting file in this company's folder. */
export function isPendingPath(companyId: string, path: string): boolean {
  return new RegExp(`^${companyId}/pending/[0-9a-f-]{36}/[A-Za-z0-9._-]+$`).test(path)
}

/** A one-time permission for the browser to put one file at this path. */
export async function uploadTarget(path: string): Promise<{ path: string; token: string } | null> {
  const { data, error } = await bucket().createSignedUploadUrl(path)
  if (error || !data) {
    console.error("Upload address not created", error)
    return null
  }
  return { path: data.path, token: data.token }
}

export async function readFile(path: string): Promise<Uint8Array | null> {
  const { data, error } = await bucket().download(path)
  if (error || !data) return null
  return new Uint8Array(await data.arrayBuffer())
}

export async function removeFiles(paths: string[]): Promise<void> {
  if (paths.length === 0) return
  const { error } = await bucket().remove(paths)
  if (error) console.error("Files not removed", error)
}

/** A link that downloads the original file for one minute. */
export async function downloadLink(path: string, fileName: string): Promise<string | null> {
  const { data, error } = await bucket().createSignedUrl(path, 60, { download: fileName })
  if (error || !data) return null
  return data.signedUrl
}

/** Every file in a company's folder, for deleting the company. */
export async function companyFiles(companyId: string): Promise<string[]> {
  const found: string[] = []
  async function walk(prefix: string, depth: number): Promise<void> {
    if (depth > 4) return
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await bucket().list(prefix, { limit: 1000, offset })
      if (error || !data) return
      for (const item of data) {
        const path = `${prefix}/${item.name}`
        if (item.id) found.push(path)
        else await walk(path, depth + 1)
      }
      if (data.length < 1000) return
    }
  }
  await walk(companyId, 0)
  return found
}

export async function removeCompanyFiles(companyId: string): Promise<void> {
  try {
    const files = await companyFiles(companyId)
    for (let start = 0; start < files.length; start += 1000) await removeFiles(files.slice(start, start + 1000))
  } catch (error) {
    console.error("Company files not removed", error)
  }
}
