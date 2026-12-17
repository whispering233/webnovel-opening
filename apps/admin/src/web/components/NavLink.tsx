import { Button, Tooltip } from 'antd';
import type { MouseEvent, ReactNode } from 'react';
import { navigate } from '../router.ts';

type NavLinkProps = {
  to: string;
  children: ReactNode;
  className?: string;
  current?: boolean;
  onNavigate?: () => void;
};

type LinkButtonProps = {
  to: string;
  children: ReactNode;
  kind?: 'primary' | 'default';
  icon?: ReactNode;
  disabled?: boolean;
  onNavigate?: () => void;
};

type IconLinkButtonProps = {
  to: string;
  label: string;
  icon: ReactNode;
  kind?: 'primary' | 'default';
  disabled?: boolean;
  onNavigate?: () => void;
};

export const NavLink = ({ to, children, className, current, onNavigate }: NavLinkProps) => {
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(to);
    onNavigate?.();
  };
  return (
    <a href={to} className={className} onClick={handleClick} aria-current={current ? 'page' : undefined}>
      {children}
    </a>
  );
};

export const LinkButton = ({ to, children, kind = 'default', icon, disabled, onNavigate }: LinkButtonProps) => {
  const handleClick = (event: MouseEvent<HTMLElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(to);
    onNavigate?.();
  };
  return (
    <Button
      href={to}
      type={kind === 'primary' ? 'primary' : 'default'}
      size="small"
      icon={icon}
      disabled={disabled}
      onClick={handleClick}
    >
      {children}
    </Button>
  );
};

export const IconLinkButton = ({ to, label, icon, kind = 'default', disabled, onNavigate }: IconLinkButtonProps) => {
  const handleClick = (event: MouseEvent<HTMLElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(to);
    onNavigate?.();
  };
  return (
    <Tooltip title={label}>
      <Button
        href={to}
        type={kind === 'primary' ? 'primary' : 'default'}
        size="small"
        icon={icon}
        aria-label={label}
        disabled={disabled}
        onClick={handleClick}
      />
    </Tooltip>
  );
};
