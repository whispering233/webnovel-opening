import type { ThemeConfig } from 'antd';

export const ADMIN_CSS_VAR_KEY = 'wn-admin';

export const adminTheme: ThemeConfig = {
  cssVar: { key: ADMIN_CSS_VAR_KEY },
  token: {
    colorPrimary: '#111111',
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
    borderRadius: 8,
    borderRadiusLG: 8,
    borderRadiusSM: 8,
    fontFamily: 'var(--font-ui)',
    fontFamilyCode: 'var(--font-mono)',
    boxShadow: 'none',
    boxShadowSecondary: 'none',
    boxShadowTertiary: 'none',
  },
  components: {
    Button: {
      defaultShadow: 'none',
      primaryShadow: 'none',
      dangerShadow: 'none',
    },
  },
};
