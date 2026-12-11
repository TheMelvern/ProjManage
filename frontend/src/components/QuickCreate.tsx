import { Icon } from './Icon';
import { useRef, useState } from 'react';

interface Props {
  permissions?: string[];
  role: string;
  projectId?: string;
  link: (path: string) => string;
}

export function QuickCreate({ permissions, role, projectId, link }: Props) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const can = (key: string, fallback = true) => permissions?.includes(key) ?? fallback;
  const editor = ['ADMIN', 'PMO', 'PROJECT_MANAGER', 'PMO_MAKER'].includes(role);
  const options = [
    ...(can('projects.create', editor)
      ? [{ path: '/projects/new', icon: 'create_new_folder', label: 'Create project' }] : []),
    ...(can('leave.submit') ? [{ path: '/leave?request=1', icon: 'event_available', label: 'Request leave' }] : []),
    ...(can('claims.submit') ? [{ path: '/claims?request=1', icon: 'receipt_long', label: 'Submit expense claim' }] : []),
  ];
  if (projectId) {
    const id = encodeURIComponent(projectId);
    options.push(
      ...(can('tasks.create', editor) ? [{ path: `/projects/${id}/workspace?view=backlog&create=1`, icon: 'add_task', label: 'Add work item' }] : []),
      ...(can('timesheets.submit') ? [{ path: `/timesheets?projectId=${id}&create=1`, icon: 'schedule', label: 'Log time' }] : []),
    );
  }

  if (!options.length) return null;

  return (
    <div className="quick-create"
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
      onKeyDown={event => {
        if (event.key !== 'Escape' || !open) return;
        event.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      }}>
      <button ref={trigger} type="button" className="create-trigger" aria-label="Create"
        aria-controls="quick-create-options" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="add" purpose="action" />
        <span className="create-label">Create</span>
        <Icon name="expand_more" purpose="disclosure" selected={open} className="create-chevron" />
      </button>
      <div id="quick-create-options" className="quick-create-options pmo-popover" role="group" aria-label="Create options" hidden={!open}>
        {options.map(option => (
          <a key={option.path} href={link(option.path)} onClick={() => setOpen(false)}>
            <Icon name={option.icon} />{option.label}
          </a>
        ))}
      </div>
    </div>
  );
}
