import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto"

/*
 * Connection keys and tokens are encrypted in the app before they reach the database, with AES-256-GCM and a
 * key kept only in the environment (CONNECTOR_ENCRYPTION_KEY, 64 hex characters). A database copy alone opens nothing.
 * Stored form: v1.<iv>.<tag>.<ciphertext>, each part base64url. The version lets the key be rotated later.
 */

const VERSION = "v1"

export class MissingKeyError extends Error {
  constructor() {
    super("CONNECTOR_ENCRYPTION_KEY is not set, or is not 64 hex characters.")
  }
}

/** The encryption key from the environment. Throws when it is missing or malformed, so nothing is stored unencrypted. */
export function connectorKey(env: Record<string, string | undefined> = process.env): Buffer {
  const value = env.CONNECTOR_ENCRYPTION_KEY?.trim() ?? ""
  if (!/^[0-9a-fA-F]{64}$/.test(value)) throw new MissingKeyError()
  return Buffer.from(value, "hex")
}

export function hasConnectorKey(env: Record<string, string | undefined> = process.env): boolean {
  try {
    connectorKey(env)
    return true
  } catch {
    return false
  }
}

export function seal(plain: string, key: Buffer): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key, iv)
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()])
  return [VERSION, iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), body.toString("base64url")].join(".")
}

/** Opens a sealed value. Throws when the key is wrong or the value was changed. */
export function open(sealed: string, key: Buffer): string {
  const [version, iv, tag, body] = sealed.split(".")
  if (version !== VERSION || !iv || !tag || body === undefined) throw new Error("This stored key is in an unknown format.")
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"))
  decipher.setAuthTag(Buffer.from(tag, "base64url"))
  return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8")
}

/** The last four characters, to tell keys apart on screen. */
export function keyHint(secret: string): string {
  return secret.trim().slice(-4)
}
