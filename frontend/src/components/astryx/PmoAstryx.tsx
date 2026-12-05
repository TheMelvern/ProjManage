import {
  useMemo, useSyncExternalStore,
  type ButtonHTMLAttributes, type CSSProperties, type ReactNode,
} from 'react';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { ThemeContext } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';
import { Icon } from '../Icon';
import '../ActionButton.css';
import './PmoAstryx.css';

/**
 * Pilot-only bridge to the existing PMO appearance owner. Keep this single map
 * in both the rendered scope and context; do not create a second palette.
 * Native top-layer dialogs/popovers remain descendants and inherit these vars.
 */
const pmoTokens = {
  '--color-accent': 'var(--pmo-accent)',
  '--color-accent-muted': 'var(--pmo-selection-fill)',
  '--color-on-accent': 'var(--pmo-on-accent)',
  '--color-neutral': 'var(--pmo-muted)',
  '--color-background-surface': 'var(--pmo-surface)',
  '--color-background-body': 'var(--pmo-canvas)',
  '--color-background-card': 'var(--pmo-panel)',
  '--color-background-popover': 'var(--pmo-panel)',
  '--color-background-muted': 'var(--pmo-surface-alt)',
  '--color-background-inverted': 'var(--pmo-text)',
  '--color-overlay': 'var(--pmo-scrim)',
  '--color-overlay-hover': 'var(--pmo-hover-fill)',
  '--color-overlay-pressed': 'var(--pmo-selection-strong)',
  '--color-text-primary': 'var(--pmo-text)',
  '--color-text-secondary': 'var(--pmo-muted)',
  '--color-text-disabled': 'var(--pmo-muted)',
  '--color-text-accent': 'var(--pmo-accent-ink)',
  '--color-icon-primary': 'var(--pmo-text)',
  '--color-icon-secondary': 'var(--pmo-muted)',
  '--color-icon-disabled': 'var(--pmo-muted)',
  '--color-icon-accent': 'var(--pmo-accent-ink)',
  '--color-border': 'var(--pmo-border)',
  '--color-border-emphasized': 'var(--pmo-text)',
  '--color-border-control': 'var(--pmo-control-border)',
  '--color-skeleton': 'var(--pmo-surface-alt)',
  '--color-track': 'var(--pmo-surface-alt)',
  '--color-tint-hover': 'var(--pmo-hover-fill)',
  '--color-info': 'var(--pmo-info)',
  '--color-info-muted': 'var(--pmo-info-soft)',
  '--color-on-info': 'var(--pmo-on-info)',
  '--color-on-info-muted': 'var(--pmo-info-ink)',
  '--color-text-info': 'var(--pmo-info-ink)',
  '--color-icon-info': 'var(--pmo-info-ink)',
  '--color-border-info': 'var(--pmo-info-border)',
  '--color-success': 'var(--pmo-success)',
  '--color-success-muted': 'var(--pmo-success-soft)',
  '--color-on-success': 'var(--pmo-on-success)',
  '--color-on-success-muted': 'var(--pmo-success-ink)',
  '--color-text-success': 'var(--pmo-success-ink)',
  '--color-icon-success': 'var(--pmo-success-ink)',
  '--color-border-success': 'var(--pmo-success-border)',
  '--color-warning': 'var(--pmo-warning)',
  '--color-warning-muted': 'var(--pmo-warning-soft)',
  '--color-on-warning': 'var(--pmo-on-warning)',
  '--color-on-warning-muted': 'var(--pmo-warning-ink)',
  '--color-text-warning': 'var(--pmo-warning-ink)',
  '--color-icon-warning': 'var(--pmo-warning-ink)',
  '--color-border-warning': 'var(--pmo-warning-border)',
  '--color-error': 'var(--pmo-danger)',
  '--color-error-muted': 'var(--pmo-danger-soft)',
  '--color-on-error': 'var(--pmo-on-danger)',
  '--color-on-error-muted': 'var(--pmo-danger-ink)',
  '--color-text-error': 'var(--pmo-danger-ink)',
  '--color-icon-error': 'var(--pmo-danger-ink)',
  '--color-border-error': 'var(--pmo-danger-border)',
  '--spacing-1': 'var(--pmo-space-1)',
  '--spacing-2': 'var(--pmo-space-2)',
  '--spacing-3': 'var(--pmo-space-3)',
  '--spacing-4': 'var(--pmo-space-4)',
  '--spacing-6': 'var(--pmo-space-6)',
  '--spacing-8': 'var(--pmo-space-8)',
  '--spacing-12': 'var(--pmo-space-12)',
  '--size-element-sm': 'var(--pmo-control-compact)',
  '--size-element-md': 'var(--pmo-control-medium)',
  '--size-element-lg': 'var(--pmo-control-size)',
  '--radius-inner': 'var(--pmo-radius-status)',
  '--radius-element': 'var(--pmo-radius-control)',
  '--radius-container': 'var(--pmo-radius-card)',
  '--radius-page': 'var(--pmo-radius-dialog)',
  '--focus-outline-width': 'var(--pmo-keyboard-ring-width)',
  '--focus-outline-style': 'solid',
  '--focus-outline-color': 'var(--pmo-focus-color)',
  '--focus-outline-offset': 'var(--pmo-keyboard-ring-offset)',
  '--shadow-low': 'none',
  '--shadow-med': 'var(--pmo-overlay-shadow)',
  '--shadow-high': 'var(--pmo-overlay-shadow)',
  '--font-family-body': 'var(--pmo-font-body)',
  '--font-family-heading': 'var(--pmo-font-body)',
  '--font-size-base': 'var(--pmo-type-body)',
  '--font-weight-normal': 'var(--pmo-weight-normal)',
  '--font-weight-medium': 'var(--pmo-weight-medium)',
  '--font-weight-semibold': 'var(--pmo-weight-semibold)',
  '--font-weight-bold': 'var(--pmo-weight-bold)',
  '--text-body-size': 'var(--pmo-type-body)',
  '--text-body-leading': 'var(--pmo-line-body)',
  '--text-body-weight': 'var(--pmo-weight-normal)',
  '--text-label-size': 'var(--pmo-type-label)',
  '--text-label-leading': 'var(--pmo-line-body)',
  '--text-label-weight': 'var(--pmo-weight-semibold)',
  '--text-supporting-size': 'var(--pmo-type-caption)',
  '--text-supporting-leading': 'var(--pmo-line-body)',
  '--text-supporting-weight': 'var(--pmo-weight-normal)',
  '--text-heading-1-size': 'var(--pmo-type-page)',
  '--text-heading-2-size': 'var(--pmo-type-section)',
  '--text-heading-3-size': 'var(--pmo-type-subsection)',
  '--text-heading-1-leading': 'var(--pmo-line-heading)',
  '--text-heading-2-leading': 'var(--pmo-line-heading)',
  '--text-heading-3-leading': 'var(--pmo-line-heading)',
  '--text-heading-1-weight': 'var(--pmo-weight-bold)',
  '--text-heading-2-weight': 'var(--pmo-weight-bold)',
  '--text-heading-3-weight': 'var(--pmo-weight-bold)',
} as const;

const pmoTheme = { ...neutralTheme, tokens: { ...neutralTheme.tokens, ...pmoTokens } };

function readAppearanceMode(): 'light' | 'dark' {
  const mode = document.documentElement.dataset.theme;
  if (mode === 'light' || mode === 'dark') return mode;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
function subscribeAppearance(onChange: () => void) {
  const media = matchMedia('(prefers-color-scheme: dark)');
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  media.addEventListener('change', onChange);
  return () => { observer.disconnect(); media.removeEventListener('change', onChange); };
}

export function PmoAstryxProvider({ children }: { children: ReactNode }) {
  const mode = useSyncExternalStore(subscribeAppearance, readAppearanceMode, () => 'light' as const);
  const context = useMemo(() => ({ theme: pmoTheme, mode }), [mode]);
  return <ThemeContext.Provider value={context}>
    <div className="pmo-astryx-scope" data-pmo-astryx="pilot" data-astryx-theme="neutral"
      style={{ ...pmoTokens, colorScheme: mode } as CSSProperties}>{children}</div>
  </ThemeContext.Provider>;
}

interface PmoAstryxButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  label: string;
  variant?: 'primary' | 'secondary' | 'tertiary' | 'danger';
  size?: 'standard' | 'medium' | 'compact';
  loading?: boolean;
  icon?: ReactNode;
  isIconOnly?: boolean;
}
const variants = { primary: 'primary', secondary: 'secondary', tertiary: 'ghost', danger: 'destructive' } as const;
const sizes = { standard: 'lg', medium: 'md', compact: 'sm' } as const;

export function PmoAstryxButton({
  label, variant = 'secondary', size = 'standard', disabled = false, loading = false,
  className = '', icon, isIconOnly = false, ...rest
}: PmoAstryxButtonProps) {
  // Astryx's isDisabled keeps a tab stop. PMO requires the native contract.
  const native = { ...rest, disabled: disabled || loading, 'aria-busy': loading || rest['aria-busy'] };
  return <Button {...native} label={label} variant={variants[variant]} size={sizes[size]}
    className={'portal-action pmo-astryx-button ' + className} data-pmo-variant={variant}
    data-pmo-size={size} data-icon-only={isIconOnly || undefined}
    isDisabled={disabled && !loading} isLoading={loading}
    icon={icon} isIconOnly={isIconOnly} tooltip={isIconOnly ? label : undefined} />;
}

interface PmoAstryxTextInputProps {
  id?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: 'text' | 'search' | 'email' | 'password' | 'tel' | 'url';
  isLabelHidden?: boolean;
  disabled?: boolean;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  error?: string;
}
export function PmoAstryxTextInput({
  disabled = false, required = false, error, id, placeholder, minLength, maxLength, ...props
}: PmoAstryxTextInputProps) {
  const native = { id, placeholder, disabled, required, minLength, maxLength };
  return <TextInput {...props} {...native} size="lg" isDisabled={disabled} isRequired={required}
    startIcon={props.type === 'search' ? <Icon name="search" /> : undefined}
    containerClassName="pmo-astryx-field" controlClassName="pmo-astryx-control"
    status={error ? { type: 'error', message: error } : undefined} statusVariant="detached" />;
}

interface PmoAstryxSelectorProps {
  id?: string;
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  disabled?: boolean;
  isLabelHidden?: boolean;
  error?: string;
}
export function PmoAstryxSelector({ disabled = false, error, ...props }: PmoAstryxSelectorProps) {
  const native = { disabled };
  return <Selector {...props} {...native} size="lg" isDisabled={disabled}
    containerClassName="pmo-astryx-field" controlClassName="pmo-astryx-control"
    status={error ? { type: 'error', message: error } : undefined} statusVariant="detached" />;
}

interface PmoAstryxDialogProps {
  open: boolean;
  title: string;
  description?: string;
  error?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  busy?: boolean;
  purpose?: 'form' | 'info';
}
export function PmoAstryxDialog({
  open, title, description, error, onClose, children, footer, busy = false, purpose = 'form',
}: PmoAstryxDialogProps) {
  return <Dialog isOpen={open} onOpenChange={next => { if (!next && !busy) onClose(); }}
    purpose={busy ? 'required' : purpose} width="48rem" maxHeight="calc(100dvh - var(--pmo-space-8))"
    padding={0} className="pmo-astryx-dialog" data-pmo-astryx="dialog" data-astryx-theme="neutral"
    style={pmoTokens as CSSProperties} aria-busy={busy || undefined}>
    <DialogHeader title={title} subtitle={description} hasDivider className="pmo-astryx-dialog-header"
      endContent={<PmoAstryxButton label="Close dialog" variant="tertiary" disabled={busy}
        isIconOnly icon={<Icon name="close" />} onClick={onClose} />} />
    <div className="pmo-astryx-dialog-body">
      {error && <p className="pmo-astryx-error" role="alert">{error}</p>}
      {children}
    </div>
    {footer && <footer className="pmo-astryx-dialog-footer">{footer}</footer>}
  </Dialog>;
}
