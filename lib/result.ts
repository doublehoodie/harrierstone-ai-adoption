export type ActionResult = { ok: true; warnings?: string[]; nodeId?: string } | { ok: false; error: string }
