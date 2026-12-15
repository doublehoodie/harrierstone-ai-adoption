import { enableCalendarFeed } from "@/app/tool-actions"

export function CalendarShare({ token }: { token: string | null }) {
  if (token) return null
  return (
    <form action={enableCalendarFeed}>
      <button className="btn btn-ghost" type="submit">
        Add to my calendar
      </button>
      <p className="form-note">A private link for Google Calendar or Outlook. It lists the tool name and the date only.</p>
    </form>
  )
}
