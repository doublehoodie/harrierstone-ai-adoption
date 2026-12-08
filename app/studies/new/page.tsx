import { NewStudyForm } from "@/components/client"
import { todayISO } from "@/lib/dates"

export default function NewStudyPage() {
  return (
    <div className="shell py-10">
      <h1 className="screen-title">New rollout</h1>
      <p className="screen-note">Name the tool, choose what you are trying to learn, and open on the canvas. The starter picks the first metric and the value reading.</p>
      <div className="mt-8 max-w-3xl">
        <NewStudyForm defaultDate={todayISO()} />
      </div>
    </div>
  )
}
