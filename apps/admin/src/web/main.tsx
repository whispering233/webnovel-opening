import { StrictMode, useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import { StyleProvider } from '@ant-design/cssinjs';
import { App as AntdApp, ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';
import { App } from './App.tsx';
import { createAdminTheme } from './theme.ts';
import { ThemeModeProvider, useThemeMode } from './theme-mode.tsx';
import './styles/global.css';

dayjs.locale('zh-cn');

const container = document.getElementById('root');
if (!container) throw new Error('缺少 #root 容器');

const AdminRoot = () => {
  const { mode } = useThemeMode();
  const adminTheme = useMemo(() => createAdminTheme(mode), [mode]);
  return (
    <StyleProvider layer>
      <ConfigProvider theme={adminTheme} locale={zhCN} button={{ autoInsertSpace: false }}>
        <AntdApp>
          <App />
        </AntdApp>
      </ConfigProvider>
    </StyleProvider>
  );
};

createRoot(container).render(
  <StrictMode>
    <ThemeModeProvider>
      <AdminRoot />
    </ThemeModeProvider>
  </StrictMode>,
);
