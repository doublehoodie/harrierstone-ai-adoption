import { NewStudyForm } from "@/components/client"
import { todayISO } from "@/lib/dates"

export default function NewStudyPage() {
  return (
    <div className="shell py-10">
      <h1 className="screen-title">New rollout</h1>
      <p className="screen-note">About a minute: choose the question, describe the rollout, and open a starter chain. Fill company, owner and dates on the Investment node.</p>
      <div className="mt-8 max-w-3xl">
        <NewStudyForm defaultDate={todayISO()} />
      </div>
    </div>
  )
}
