import { execSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { parseCsv } from "../lib/csv"

const root = process.cwd()
const thesis = path.join(root, "OntologyThesis")

function read(relative: string) {
  return parseCsv(fs.readFileSync(path.join(thesis, relative), "utf8")).rows
}

function commit(): string {
  try {
    return execSync("git rev-parse HEAD", { cwd: thesis, encoding: "utf8" }).trim()
  } catch {
    return "unknown"
  }
}

interface TaskRecord {
  id: string
  text: string
  type: string
  activities: { id: string; name: string; iwaId: string; iwaName: string; gwaId: string; gwaName: string }[]
  skills: { id: string; name: string; kind: string }[]
  esco: { id: string; label: string; score: number; uri: string }[]
}

const occupations = new Map<string, { code: string; title: string; description: string; tasks: Map<string, TaskRecord>; titles: { title: string; shown: boolean }[] }>()

for (const row of read("data/interim/occupation_data_slice.csv")) {
  const code = row.o_net_soc_code
  if (!code) continue
  occupations.set(code, {
    code,
    title: row.title,
    description: row.description,
    tasks: new Map(),
    titles: [],
  })
}

for (const row of read("data/processed/task_skill_derived.csv")) {
  const code = row.o_net_soc_code
  const occ = occupations.get(code)
  if (!occ) continue
  let task = occ.tasks.get(row.task_id)
  if (!task) {
    task = { id: row.task_id, text: row.task, type: row.task_type, activities: [], skills: [], esco: [] }
    occ.tasks.set(row.task_id, task)
  }
  if (row.dwa_element_id && !task.activities.some((item) => item.id === row.dwa_element_id)) {
    task.activities.push({
      id: row.dwa_element_id,
      name: row.dwa_element_name,
      iwaId: row.iwa_element_id,
      iwaName: row.iwa_element_name,
      gwaId: row.gwa_element_id,
      gwaName: row.gwa_element_name,
    })
  }
  if (row.skill_element_id && !task.skills.some((item) => item.id === row.skill_element_id)) {
    task.skills.push({ id: row.skill_element_id, name: row.skill_name, kind: row.skill_kind })
  }
}

for (const row of read("data/processed/nesta_task_esco.csv")) {
  const occ = occupations.get(row.soc_code)
  const task = occ?.tasks.get(row.task_id)
  if (!task) continue
  const id = row.match_id || row.esco_uri
  if (!id || task.esco.some((item) => item.id === id)) continue
  task.esco.push({
    id,
    label: row.match_skill,
    score: Number(row.match_score) || 0,
    uri: row.esco_uri,
  })
}

for (const row of read("data/interim/sample_of_reported_titles_slice.csv")) {
  const occ = occupations.get(row.o_net_soc_code)
  if (!occ || !row.reported_job_title) continue
  occ.titles.push({ title: row.reported_job_title, shown: row.shown_in_my_next_move === "Y" })
}

const catalog = {
  version: commit(),
  owner: "Paul Zhou",
  permission: "HarrierStone uses this ontology with Paul Zhou's permission.",
  occupations: [...occupations.values()].map((occ) => ({
    code: occ.code,
    title: occ.title,
    description: occ.description,
    titles: occ.titles,
    tasks: [...occ.tasks.values()],
  })),
}

const out = path.join(root, "data", "ontology.json")
fs.mkdirSync(path.dirname(out), { recursive: true })
fs.writeFileSync(out, JSON.stringify(catalog))
console.log(`Wrote ${catalog.occupations.length} occupations from ${catalog.version} to ${out}`)
