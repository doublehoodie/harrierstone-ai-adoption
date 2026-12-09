import { buildDemoWorkspace } from "./always-on-demo"
import { buildAppDemos } from "./synthetic"
import type { Study } from "./types"
import type { Workspace } from "./workspace"

const DAY = 24 * 60 * 60 * 1000

interface DB {
  version: number
  studies: Study[]
  workspace?: Workspace
}

type Box = { at: number; db: DB }

const guests = new Map<string, Box>()

function fresh(): DB {
  const studies = buildAppDemos()
  return { version: 15, studies, workspace: buildDemoWorkspace(undefined, studies) }
}

/** A guest's private sample. Rebuilt 24 hours after it was opened. Never written to the shared demo file. */
export function loadGuest(sid: string, now = Date.now()): DB {
  const box = guests.get(sid)
  if (box && now - box.at < DAY) return box.db
  const db = fresh()
  guests.set(sid, { at: now, db })
  return db
}

export function saveGuest(sid: string, db: DB, now = Date.now()): void {
  const box = guests.get(sid)
  if (box && now - box.at < DAY) {
    box.db = db
    return
  }
  guests.set(sid, { at: now, db })
}

export function resetGuest(sid: string, now = Date.now()): DB {
  const db = fresh()
  guests.set(sid, { at: now, db })
  return db
}
