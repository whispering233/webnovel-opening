import { Button } from 'antd';
import { MoonOutlined, SunOutlined } from '@ant-design/icons';
import { useThemeMode } from '../theme-mode.tsx';

export const ThemeToggle = () => {
  const { mode, toggleMode } = useThemeMode();
  const isDark = mode === 'dark';
  const label = isDark ? '切换到浅色模式' : '切换到暗色模式';
  return (
    <Button
      type="text"
      className="theme-toggle"
      aria-label={label}
      title={label}
      icon={isDark ? <SunOutlined /> : <MoonOutlined />}
      onClick={toggleMode}
    />
  );
};
