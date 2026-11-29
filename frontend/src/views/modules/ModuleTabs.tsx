import { createContext, useContext, type ReactNode } from 'react';

export const ModuleTabsContext = createContext<ReactNode>(null);

export function ModuleTabs() {
  return useContext(ModuleTabsContext);
}
