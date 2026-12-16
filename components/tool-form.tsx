"use client"

import { startTransition, useActionState, useMemo, useState } from "react"
import Link from "next/link"
import { saveTool } from "@/app/tool-actions"
import { ConfirmDialog } from "@/components/confirm-dialog"
import { Icon } from "@/components/icon"
import { NamePicker } from "@/components/name-picker"
import { toolSuggestions } from "@/lib/connectors"
import { shortDate } from "@/lib/dates"
import { formatMoney } from "@/lib/format"
import { annualCost, cancelBy } from "@/lib/renewals"
import type { ActionResult } from "@/lib/result"
import { FUNCTION_LABEL } from "@/lib/templates"
import type { FunctionId, InvestmentKind } from "@/lib/types"
import type { BillingBasis, BillingPeriod, PortfolioInvestment } from "@/lib/workspace"

const empty: ActionResult | null = null

const KINDS: { id: InvestmentKind; label: string }[] = [
  { id: "seats", label: "Seats" },
  { id: "agent", label: "Agent" },
  { id: "training", label: "Training" },
  { id: "mixed", label: "Mixed" },
]

function repeatChoice(months: number | null | undefined): string {
  if (months == null) return "none"
  if (months === 1 || months === 3 || months === 12) return String(months)
  return "custom"
}

export function ToolForm({
  investment = null,
  renewalDate,
  returnTo,
  closeHref,
}: {
  investment?: PortfolioInvestment | null
  renewalDate: string
  returnTo: string
  closeHref: string
}) {
  const [state, action, pending] = useActionState(saveTool, empty)
  const suggestions = useMemo(() => toolSuggestions(), [])
  const [tool, setTool] = useState(investment?.tool ?? "")
  const [vendor, setVendor] = useState(investment?.vendor ?? "")
  const [seats, setSeats] = useState(String(investment?.seats ?? ""))
  const [amount, setAmount] = useState(investment ? String(investment.billing.amount) : "")
  const [basis, setBasis] = useState<BillingBasis>(investment?.billing.basis ?? "total")
  const [period, setPeriod] = useState<BillingPeriod>(investment?.billing.period ?? "year")
  const [renewal, setRenewal] = useState(investment?.renewalDate || renewalDate)
  const [repeat, setRepeat] = useState(repeatChoice(investment ? investment.renewsEveryMonths : 12))
  const [repeatMonths, setRepeatMonths] = useState(
    investment?.renewsEveryMonths && repeatChoice(investment.renewsEveryMonths) === "custom" ? String(investment.renewsEveryMonths) : "6",
  )
  const [notice, setNotice] = useState(investment?.noticeDays == null ? "" : String(investment.noticeDays))
  const editing = Boolean(investment)
  const [confirming, setConfirming] = useState<"stop" | "remove" | null>(null)

  function runIntent(intent: "stop" | "remove", typed = "") {
    if (!investment) return
    const data = new FormData()
    data.set("intent", intent)
    data.set("id", investment.id)
    data.set("returnTo", returnTo)
    if (intent === "remove") data.set("confirm", typed)
    startTransition(() => action(data))
  }

  const annual = annualCost(
    { amount: Number(amount) || 0, basis, period },
    Number(seats) || 0,
  )
  const noticeDays = notice.trim() === "" ? null : Number(notice)
  const cancel = renewal && noticeDays != null && Number.isInteger(noticeDays) && noticeDays >= 0 ? cancelBy(renewal, noticeDays) : null
  const costLine = period === "once" ? `${formatMoney(annual)} once` : `${formatMoney(annual)} a year`

  return (
    <div className="tool-panel-root">
      <Link className="tool-panel-backdrop" href={closeHref} aria-label="Close" />
      <aside className="tool-panel" role="dialog" aria-labelledby="tool-panel-title">
        <div className="tool-panel-head">
          <h2 id="tool-panel-title" className="font-semibold">
            {editing ? "Edit tool" : "Add tool"}
          </h2>
          <Link className="btn btn-ghost btn-icon" href={closeHref} aria-label="Close" title="Close">
            <Icon name="close" size={16} />
          </Link>
        </div>
        <form action={action} className="tool-panel-body stack">
          <input type="hidden" name="returnTo" value={returnTo} />
          {investment && <input type="hidden" name="id" value={investment.id} />}
          <label className="field">
            <span>Tool name</span>
            <NamePicker
              name="tool"
              required
              value={tool}
              disabled={pending}
              options={suggestions.map((item) => item.name)}
              onChange={(value) => {
                setTool(value)
                const match = suggestions.find((item) => item.name.toLowerCase() === value.trim().toLowerCase())
                if (match?.vendor) setVendor(match.vendor)
              }}
            />
          </label>
          <label className="field">
            <span>Vendor</span>
            <input className="input" name="vendor" required value={vendor} disabled={pending} onChange={(event) => setVendor(event.target.value)} />
          </label>
          <label className="field">
            <span>Type</span>
            <select className="input" name="kind" defaultValue={investment?.kind ?? "seats"} disabled={pending}>
              {KINDS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Function</span>
            <select className="input" name="functionId" defaultValue={investment?.functionId ?? "engineering"} disabled={pending} required>
              {(Object.entries(FUNCTION_LABEL) as [FunctionId, string][]).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Owner</span>
            <input className="input" name="owner" required defaultValue={investment?.owner ?? ""} disabled={pending} />
          </label>
          <label className="field">
            <span>Seats</span>
            <input className="input" name="seats" type="number" min={0} step={1} value={seats} disabled={pending} onChange={(event) => setSeats(event.target.value)} />
          </label>
          <div className="grid-2">
            <label className="field">
              <span>Billing amount</span>
              <input
                className="input"
                name="amount"
                type="number"
                min={0}
                step="0.01"
                required
                value={amount}
                disabled={pending}
                onChange={(event) => setAmount(event.target.value)}
              />
            </label>
            <label className="field">
              <span>Amount is</span>
              <select className="input" name="basis" value={basis} disabled={pending} onChange={(event) => setBasis(event.target.value as BillingBasis)}>
                <option value="total">The total</option>
                <option value="seat">Per seat</option>
              </select>
            </label>
          </div>
          <label className="field">
            <span>Billed</span>
            <select className="input" name="period" value={period} disabled={pending} onChange={(event) => setPeriod(event.target.value as BillingPeriod)}>
              <option value="month">Per month</option>
              <option value="year">Per year</option>
              <option value="once">Once</option>
            </select>
          </label>
          <p className="form-note">{costLine}</p>
          <label className="field">
            <span>Next renewal date</span>
            <input className="input" name="renewalDate" type="date" required value={renewal} disabled={pending} onChange={(event) => setRenewal(event.target.value)} />
          </label>
          <label className="field">
            <span>Repeats</span>
            <select className="input" name="repeat" value={repeat} disabled={pending} onChange={(event) => setRepeat(event.target.value)}>
              <option value="1">Every month</option>
              <option value="3">Every 3 months</option>
              <option value="12">Every year</option>
              <option value="custom">Every number of months</option>
              <option value="none">Doesn't repeat</option>
            </select>
          </label>
          {repeat === "custom" && (
            <label className="field">
              <span>Months between renewals</span>
              <input
                className="input"
                name="repeatMonths"
                type="number"
                min={1}
                max={120}
                step={1}
                required
                value={repeatMonths}
                disabled={pending}
                onChange={(event) => setRepeatMonths(event.target.value)}
              />
            </label>
          )}
          <label className="field">
            <span>Notice period in days</span>
            <input
              className="input"
              name="noticeDays"
              type="number"
              min={0}
              max={365}
              step={1}
              value={notice}
              disabled={pending}
              onChange={(event) => setNotice(event.target.value)}
            />
          </label>
          {cancel && <p className="form-note">Cancel by {shortDate(cancel)}</p>}
          <label className="check-line">
            <input type="checkbox" name="autoRenews" value="yes" defaultChecked={investment ? investment.autoRenews : true} disabled={pending} />
            <span>Auto-renews</span>
          </label>
          {investment?.endsOn && <p className="form-note">Renewals stop after {shortDate(investment.endsOn)}.</p>}
          {state && !state.ok && <p className="form-error">{state.error}</p>}
          <div className="row">
            <button className="btn" type="submit" name="intent" value="save" disabled={pending}>
              {editing ? "Save tool" : "Add tool"}
            </button>
            {editing && !investment?.endsOn && (
              <button className="btn btn-ghost" type="button" disabled={pending} onClick={() => setConfirming("stop")}>
                Stop renewals
              </button>
            )}
            {editing && investment?.endsOn && (
              <button className="btn btn-ghost" type="submit" name="intent" value="resume" disabled={pending}>
                Resume renewals
              </button>
            )}
            {editing && (
              <button className="btn btn-ghost btn-ghost-danger" type="button" disabled={pending} onClick={() => setConfirming("remove")}>
                Remove tool
              </button>
            )}
          </div>
        </form>
        {investment && confirming === "stop" && (
          <ConfirmDialog
            title={`Stop renewals for ${investment.tool}?`}
            confirmLabel="Stop renewals"
            pending={pending}
            error={state && !state.ok ? state.error : null}
            onCancel={() => setConfirming(null)}
            onConfirm={() => runIntent("stop")}
          >
            <p>Renewals after today come off the portfolio, the renewal calendar and the calendar feed. The tool and its history stay.</p>
            <p className="text-muted">You can resume renewals later from this panel.</p>
          </ConfirmDialog>
        )}
        {investment && confirming === "remove" && (
          <ConfirmDialog
            title={`Remove ${investment.tool}?`}
            confirmLabel="Remove tool"
            phrase={investment.tool}
            pending={pending}
            error={state && !state.ok ? state.error : null}
            onCancel={() => setConfirming(null)}
            onConfirm={(typed) => runIntent("remove", typed)}
          >
            <p>{investment.tool} comes off the portfolio, the renewal calendar and the calendar feed, with its cost and renewal details. A study that measured it keeps its results.</p>
            <p className="text-muted">This cannot be undone.</p>
          </ConfirmDialog>
        )}
      </aside>
    </div>
  )
}
