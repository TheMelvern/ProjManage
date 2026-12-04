import type { ComponentPropsWithoutRef } from 'react';
import './ActionButton.css';

type Props = ComponentPropsWithoutRef<'button'> & { size?: 'compact'; variant?: 'primary' | 'secondary' | 'danger' };

export function ActionButton({ variant = 'secondary', size, type = 'button', className = '', ...props }: Props) {
  return <button {...props} type={type} data-variant={variant} data-size={size} className={('portal-action ' + className).trim()} />;
}
