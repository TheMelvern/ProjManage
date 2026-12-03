import type { ComponentPropsWithoutRef } from 'react';
import './ActionButton.css';

type Props = ComponentPropsWithoutRef<'button'> & { variant?: 'primary' | 'secondary' | 'danger' };

export function ActionButton({ variant = 'secondary', type = 'button', className = '', ...props }: Props) {
  return <button {...props} type={type} data-variant={variant} className={('portal-action ' + className).trim()} />;
}
