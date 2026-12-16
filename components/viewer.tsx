"use client"

import { createContext, useContext, type ReactNode } from "react"
import type { Capability } from "@/lib/permissions"

/** What the person looking at the page may do. For hiding controls only: every action checks again on the server. */
const ViewerContext = createContext<{ guest: boolean; capabilities: readonly Capability[] }>({ guest: false, capabilities: [] })

export function ViewerProvider({ guest, capabilities, children }: { guest: boolean; capabilities: readonly Capability[]; children: ReactNode }) {
  return <ViewerContext.Provider value={{ guest, capabilities }}>{children}</ViewerContext.Provider>
}

export function useGuest(): boolean {
  return useContext(ViewerContext).guest
}

export function useCan(capability: Capability): boolean {
  return useContext(ViewerContext).capabilities.includes(capability)
}
