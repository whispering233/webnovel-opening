import { theme as antdTheme, type ThemeConfig } from 'antd';

const ADMIN_CSS_VAR_KEY = 'wn-admin';

export type AdminThemeMode = 'light' | 'dark';

const sharedToken: ThemeConfig['token'] = {
  borderRadius: 8,
  borderRadiusLG: 8,
  borderRadiusSM: 8,
  fontFamily: 'var(--font-ui)',
  fontFamilyCode: 'var(--font-mono)',
  boxShadow: 'none',
  boxShadowSecondary: 'none',
  boxShadowTertiary: 'none',
};

const lightToken: ThemeConfig['token'] = {
  colorPrimary: '#111111',
  colorPrimaryBg: 'rgba(17, 17, 17, 0.06)',
  colorPrimaryBgHover: 'rgba(17, 17, 17, 0.10)',
  colorInfo: '#0b5394',
  colorLink: '#0b5394',
  colorSuccess: '#10b981',
  colorWarning: '#f59e0b',
  colorError: '#ef4444',
  colorTextBase: '#111111',
  colorBgBase: '#ffffff',
  colorBgLayout: '#f5f5f0',
  colorBorder: '#d4d4d0',
  colorBorderSecondary: '#d4d4d0',
  colorSplit: '#d4d4d0',
  colorText: '#111111',
  colorTextSecondary: '#6b6b66',
  colorTextTertiary: '#6b6b66',
};

const darkToken: ThemeConfig['token'] = {
  colorPrimary: '#f0f0eb',
  colorPrimaryBg: 'rgba(240, 240, 235, 0.08)',
  colorPrimaryBgHover: 'rgba(240, 240, 235, 0.12)',
  colorInfo: '#7fb2e5',
  colorLink: '#7fb2e5',
  colorSuccess: '#10b981',
  colorWarning: '#f59e0b',
  colorError: '#ef4444',
  colorTextBase: '#f0f0eb',
  colorBgBase: '#111110',
  colorBgLayout: '#111110',
  colorBgContainer: '#1b1b18',
  colorBgElevated: '#1b1b18',
  colorBorder: '#3a3a35',
  colorBorderSecondary: '#3a3a35',
  colorSplit: '#3a3a35',
  colorText: '#f0f0eb',
  colorTextSecondary: '#a6a69e',
  colorTextTertiary: '#a6a69e',
};

export const createAdminTheme = (mode: AdminThemeMode): ThemeConfig => ({
  cssVar: { key: ADMIN_CSS_VAR_KEY },
  algorithm: mode === 'dark' ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
  token: { ...sharedToken, ...(mode === 'dark' ? darkToken : lightToken) },
  components: {
    Button: {
      defaultShadow: 'none',
      primaryShadow: 'none',
      dangerShadow: 'none',
      ...(mode === 'dark' ? { primaryColor: '#111110', dangerColor: '#111110' } : {}),
    },
  },
});
