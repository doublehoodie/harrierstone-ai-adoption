/** The check-in email's words. Kept apart from lib/mail.ts so tests can read them without sending anything. */

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char)
}

export interface CheckInEmail {
  to: string
  /** The name employees see, such as the study owner. */
  sender: string
  company: string
  link: string
  stopLink: string
  closesOn: string
  floor: number
  reminder: boolean
}

export function checkInMessage(input: CheckInEmail): { subject: string; text: string; html: string } {
  const subject = input.reminder ? `Reminder: a short check-in from ${input.company}` : `A short check-in from ${input.company}`
  const lines = [
    `${input.company} is learning how a new tool affects everyday work, and would like your view. It's 8 questions or fewer and takes about two minutes.`,
    `Your answers are combined with your group's. Nobody at ${input.company} sees who answered or what any one person said, and a group's results stay hidden until at least ${input.floor} people have answered.`,
    "Answering is voluntary. You can skip any question.",
    `Answer the check-in: ${input.link}`,
    `The check-in closes on ${input.closesOn}.`,
    `Stop these emails: ${input.stopLink}`,
  ]
  const html = [
    `<p>${escapeHtml(lines[0])}</p>`,
    `<p>${escapeHtml(lines[1])}</p>`,
    `<p>${escapeHtml(lines[2])}</p>`,
    `<p><a href="${escapeHtml(input.link)}">Answer the check-in</a></p>`,
    `<p style="color:#5f5f5f">${escapeHtml(lines[4])}</p>`,
    `<p style="color:#5f5f5f"><a href="${escapeHtml(input.stopLink)}">Stop these emails</a></p>`,
  ].join("")
  return { subject, text: lines.join("\n\n"), html }
}

