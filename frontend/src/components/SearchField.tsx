import type { ComponentPropsWithoutRef } from 'react';
import { Icon } from './Icon';

export function SearchField(props: Omit<ComponentPropsWithoutRef<'input'>, 'type'>) {
  return <span className="search-field-shell">
    <Icon name="search" />
    <input {...props} type="search" />
  </span>;
}
