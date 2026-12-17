import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { AdminThemeMode } from './theme.ts';

export const THEME_STORAGE_KEY = 'wn-admin-theme';

type ThemeModeContextValue = {
  mode: AdminThemeMode;
  toggleMode: () => void;
};

const ThemeModeContext = createContext<ThemeModeContextValue | null>(null);

const readInitialMode = (): AdminThemeMode => {
  const fromDataset = document.documentElement.dataset.theme;
  if (fromDataset === 'dark' || fromDataset === 'light') return fromDataset;
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
};

export const ThemeModeProvider = ({ children }: { children: ReactNode }) => {
  const [mode, setMode] = useState<AdminThemeMode>(readInitialMode);

  useEffect(() => {
    document.documentElement.dataset.theme = mode;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, mode);
    } catch {
      return;
    }
  }, [mode]);

  const toggleMode = (): void => {
    setMode((current) => (current === 'dark' ? 'light' : 'dark'));
  };

  return <ThemeModeContext.Provider value={{ mode, toggleMode }}>{children}</ThemeModeContext.Provider>;
};

export const useThemeMode = (): ThemeModeContextValue => {
  const context = useContext(ThemeModeContext);
  if (context === null) throw new Error('缺少主题模式上下文');
  return context;
};
