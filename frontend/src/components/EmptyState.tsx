import type { ReactNode } from 'react';
import { Icon } from './Icon';
import '../styles/shared/feedback.css';

export function EmptyState({ icon, title, description, children }: {
  icon: string; title: string; description?: string; children?: ReactNode;
}) {
  return <section className="portal-empty">
    <Icon name={icon} purpose="status" className="empty-state-symbol" />
    <h3>{title}</h3>
    {description && <p>{description}</p>}
    {children && <div className="empty-actions">{children}</div>}
  </section>;
}
