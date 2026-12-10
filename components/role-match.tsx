"use client"

import { useState } from "react"
import { matchForRole, type MatchTask, type RoleMatch } from "@/lib/ontology"
import { teamSlots } from "@/lib/org"
import { formatPct } from "@/lib/format"
import type { Role, Study } from "@/lib/types"

export function RoleMatchView({ role }: { role: Role }) {
  const match = matchForRole(role)
  const [taskId, setTaskId] = useState<string | null>(match?.tasks[0]?.id ?? null)
  if (role.custom) {
    return (
      <div className="stack">
        <p className="font-semibold">Your own role</p>
        <ul className="stack" style={{ gap: "0.25rem" }}>
          {role.tasks.map((task) => (
            <li key={task.name} className="text-sm">
              {task.name}
            </li>
          ))}
        </ul>
      </div>
    )
  }
  if (!match) return <p className="text-sm text-muted">No match yet</p>
  const selected = match.tasks.find((task) => task.id === taskId) ?? match.tasks[0]
  return <MatchChain match={match} selected={selected} onSelect={setTaskId} />
}

export function OntologyFullView({ study, onClose }: { study: Study; onClose: () => void }) {
  return (
    <div className="confirm-backdrop" role="presentation">
      <div className="confirm-dialog ontology-view stack" role="dialog" aria-modal="true" aria-labelledby="ontology-title">
        <div className="row justify-between">
          <h2 id="ontology-title" className="font-semibold">
            How titles matched
          </h2>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="stack">
          {study.teams.map((team) => (
            <section key={team.id} className="stack">
              <p className="kicker">{team.name}</p>
              {teamSlots(team).map((slot) => {
                const role = study.roles.find((item) => item.id === slot.roleId)
                if (!role) return null
                return <RoleMatchView key={slot.roleId} role={role} />
              })}
            </section>
          ))}
        </div>
        <p className="text-sm text-muted">Occupational ontology by Yan (Paul) Zhou.</p>
      </div>
    </div>
  )
}

function matchLabel(match: RoleMatch): string {
  if (match.how === "exact") return "Exact title"
  if (match.how === "alternate") return `Alternate title: ${match.matchedTitle}`
  return "Keyword rule"
}

function MatchChain({ match, selected, onSelect }: { match: RoleMatch; selected: MatchTask | undefined; onSelect: (id: string) => void }) {
  const source = match.source === "ontology" ? "HarrierStone ontology" : "O*NET"
  return (
    <div className="match-chain" aria-label="How it matched">
      <div className="match-col">
        <span className="kicker">Client title</span>
        <strong>{match.clientTitle}</strong>
      </div>
      <div className="match-col">
        <span className="kicker">Matched title</span>
        <strong>{match.exact ? match.matchedTitle : match.matchedTitle}</strong>
        <span className="text-sm text-muted">{matchLabel(match)}</span>
      </div>
      <div className="match-col">
        <span className="kicker">Occupation</span>
        <strong>{match.occupationTitle}</strong>
        <span className="text-sm">{match.code}</span>
        <span className="text-sm text-muted">
          {formatPct(match.confidence)} match
          <br />
          {source}
        </span>
      </div>
      <div className="match-col">
        <span className="kicker">Tasks</span>
        <ul className="match-tasks">
          {match.tasks.map((task) => (
            <li key={task.id}>
              <button type="button" className={task.id === selected?.id ? "match-task on" : "match-task"} onClick={() => onSelect(task.id)}>
                {task.text}
                {task.kind === "supplemental" ? " (supplemental)" : ""}
                {task.exposure ? `, ${task.exposure} AI exposure` : ""}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="match-col">
        <span className="kicker">Work activities</span>
        {selected && selected.activities.length > 0 && (
          <ul className="stack" style={{ gap: "0.25rem" }}>
            {selected.activities.map((activity) => (
              <li key={activity.id} className="text-sm">
                {activity.name}
              </li>
            ))}
          </ul>
        )}
        {selected && selected.skills.length > 0 && (
          <>
            <span className="kicker">Skills</span>
            <ul className="stack" style={{ gap: "0.25rem" }}>
              {selected.skills.map((skill) => (
                <li key={skill.id} className="text-sm">
                  {skill.name}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  )
}
