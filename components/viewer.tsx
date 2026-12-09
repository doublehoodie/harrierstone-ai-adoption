"use client"

import { createContext, useContext, type ReactNode } from "react"

const ViewerContext = createContext({ guest: false })

export function ViewerProvider({ guest, children }: { guest: boolean; children: ReactNode }) {
  return <ViewerContext.Provider value={{ guest }}>{children}</ViewerContext.Provider>
}

export function useGuest(): boolean {
  return useContext(ViewerContext).guest
}
