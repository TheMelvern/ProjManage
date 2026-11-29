import type { ReactNode } from 'react';
import { Icon } from './Icon';

export function EmptyState({ icon, title, description, children }: {
  icon: string; title: string; description?: string; children?: ReactNode;
}) {
  return <section className="portal-empty">
    <div className="empty-illustration" aria-hidden="true">
      {[0, 1, 2].map(row => <span key={row}><Icon name={icon} /><i /><Icon name="chevron_right" /></span>)}
    </div>
    <h3>{title}</h3>
    {description && <p>{description}</p>}
    {children && <div className="empty-actions">{children}</div>}
  </section>;
}
