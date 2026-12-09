"use client"

import { useEffect, useRef } from "react"
import { redeemInvite } from "@/app/access/actions"

export function RedeemInvite({ token }: { token: string }) {
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    const form = new FormData()
    form.set("token", token)
    void redeemInvite(form)
  }, [token])
  return <p className="lede">Opening your visit.</p>
}
