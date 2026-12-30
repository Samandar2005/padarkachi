"use client";

import { createContext, use, useState, type ReactNode } from "react";

const BuilderTab = createContext<{
  tab: string | null;
  setTab: (tab: string) => void;
}>({ tab: null, setTab: () => {} });

/** The open tab of the set builder; the hints in the hero change it too. */
export function BuilderTabProvider({ children }: { children: ReactNode }) {
  const [tab, setTab] = useState<string | null>(null);
  return <BuilderTab value={{ tab, setTab }}>{children}</BuilderTab>;
}

export const useBuilderTab = () => use(BuilderTab);
