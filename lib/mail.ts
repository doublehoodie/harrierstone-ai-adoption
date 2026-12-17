import "server-only"
import { checkInMessage, type CheckInEmail } from "./checkin-email"

export type { CheckInEmail }

/**
 * Product email (invitations). Sent through Resend when RESEND_API_KEY and MAIL_FROM are set.
 * Without them nothing is sent, and the caller shows the link so it can be passed on by hand.
 * Sign-in links are sent by Supabase Auth, through the SMTP settings in the Supabase dashboard.
 */
export function mailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim() && process.env.MAIL_FROM?.trim())
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char)
}

export async function sendInvitationEmail(input: { to: string; company: string; role: string; invitedBy: string; link: string; days: number }): Promise<boolean> {
  if (!mailConfigured()) return false
  const subject = `Join ${input.company} on HarrierStone`
  const lines = [
    `${input.invitedBy} invited you to join ${input.company} on HarrierStone as ${input.role}.`,
    `Accept the invitation: ${input.link}`,
    `The link works for ${input.days} days. If you weren't expecting this, you can ignore it.`,
  ]
  const html = `<p>${escapeHtml(lines[0])}</p><p><a href="${escapeHtml(input.link)}">Accept the invitation</a></p><p style="color:#5f5f5f">${escapeHtml(lines[2])}</p>`
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.MAIL_FROM, to: [input.to], subject, text: lines.join("\n\n"), html }),
    })
    if (!response.ok) console.error("Invitation email not sent", response.status, await response.text())
    return response.ok
  } catch (error) {
    console.error("Invitation email not sent", error)
    return false
  }
}

/** The sender line: the chosen name, sent from HarrierStone's own address. */
function fromLine(sender: string): string {
  const configured = process.env.MAIL_FROM?.trim() ?? ""
  const address = configured.match(/<([^>]+)>/)?.[1] ?? configured
  const name = sender.replace(/["<>\r\n]/g, "").trim().slice(0, 60)
  return name ? `"${name} via HarrierStone" <${address}>` : configured
}

/**
 * Check-in emails through Resend's batch endpoint, 100 at a time. Returns the addresses Resend accepted.
 * A failed batch is logged and its people are left for the next run.
 */
export async function sendCheckInEmails(messages: CheckInEmail[]): Promise<Set<string>> {
  const sent = new Set<string>()
  if (!mailConfigured() || messages.length === 0) return sent
  for (let start = 0; start < messages.length; start += 100) {
    const chunk = messages.slice(start, start + 100)
    const body = chunk.map((message) => {
      const { subject, text, html } = checkInMessage(message)
      return {
        from: fromLine(message.sender),
        to: [message.to],
        subject,
        text,
        html,
        headers: { "List-Unsubscribe": `<${message.stopLink}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      }
    })
    try {
      const response = await fetch("https://api.resend.com/emails/batch", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      if (response.ok) for (const message of chunk) sent.add(message.to)
      else console.error("Check-in emails not sent", response.status, await response.text())
    } catch (error) {
      console.error("Check-in emails not sent", error)
    }
  }
  return sent
}
