import { NoticeBody } from "@/components/notice"
import { PrintButton } from "@/components/client"
import { getWorkspace } from "@/lib/store"

export default async function NoticePage() {
  const company = (await getWorkspace()).company
  return (
    <div className="shell py-10">
      <div className="row no-print justify-between">
        <p className="kicker">Employee notice</p>
        <PrintButton />
      </div>
      <h1 className="page-title mt-2">What this study does with your work</h1>
      <p className="lede">Template</p>
      <div className="mt-8">
        <NoticeBody company={company} />
      </div>
    </div>
  )
}
