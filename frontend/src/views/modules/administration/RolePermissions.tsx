import { SearchField } from '../../../components/SearchField';
import type { ComponentPropsWithoutRef } from 'react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { isAxiosError } from 'axios';
import api from '../../../api/axiosConfig';
import { Icon } from '../../../components/Icon';
import { PremiumComposeDialog } from '../../../components/PremiumComposeDialog';

interface Capability {
  key: string;
  group: string;
  name: string;
  configurable: boolean;
  impliedBy?: string;
}

export interface WorkspaceRole {
  id: string;
  name: string;
  system: boolean;
  suspended: boolean;
  description: string;
  permissions: string[];
}

export interface RoleDirectory {
  roles: WorkspaceRole[];
  capabilities: Capability[];
}

const permissionColumns = ['View', 'Create', 'Update', 'Approve', 'Manage'] as const;

function permissionColumn(name: string) {
  if (name.startsWith('View ')) return 'View';
  if (/^(Create|Add|Submit|Log|Request) /.test(name)) return 'Create';
  if (name.startsWith('Update ')) return 'Update';
  if (name.startsWith('Approve ')) return 'Approve';
  return 'Manage';
}

const pageSize = 8;

export function RolePermissions({ directory, onCreated, onUpdated, onDeleted }: {
  directory: RoleDirectory;
  onCreated: (role: WorkspaceRole) => void;
  onUpdated: (role: WorkspaceRole) => void;
  onDeleted: (role: WorkspaceRole) => void;
}) {
  const { roles, capabilities } = directory;
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [editingId, setEditingId] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editorError, setEditorError] = useState('');
  const editing = roles.find(role => role.id === editingId);
  const [drafts, setDrafts] = useState<Record<string, { before: string[]; after: string[] }>>({});
  const [updating, setUpdating] = useState('');
  const [feedback, setFeedback] = useState<{ error: boolean; message: string } | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [initialName, setInitialName] = useState('');
  const [initialDescription, setInitialDescription] = useState('');
  const [permissions, setPermissions] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const matching = roles.filter(role => role.name.toLowerCase().includes(search.trim().toLowerCase()));
  const lastPage = Math.max(0, Math.ceil(matching.length / pageSize) - 1);
  const currentPage = Math.min(page, lastPage);
  const first = currentPage * pageSize;
  const visible = matching.slice(first, first + pageSize);
  const normalizedName = name.normalize('NFKC').trim().replace(/\s+/g, ' ');
  const descriptionChanged = description.trim() !== initialDescription;
  const nameChanged = Boolean(editing && !editing.system && normalizedName !== initialName);


  useEffect(() => {
    if (!feedback || feedback.error) return;
    const timeout = window.setTimeout(() => setFeedback(null), 5500);
    return () => window.clearTimeout(timeout);
  }, [feedback]);

  function toggle(role: WorkspaceRole, key: string, checked: boolean) {
    const baseline = capabilities.filter(item => item.configurable && role.permissions.includes(item.key)).map(item => item.key);
    setDrafts(current => {
      const { before, after } = current[role.id] ?? { before: baseline, after: baseline };
      const next = checked ? [...after, key] : after.filter(permission => permission !== key);
      const result = { ...current };
      if (before.length === next.length && before.every(permission => next.includes(permission))) delete result[role.id];
      else result[role.id] = { before, after: next };
      return result;
    });
  }

  function discard(roleId: string) {
    setDrafts(current => {
      const next = { ...current };
      delete next[roleId];
      return next;
    });
  }

  async function save(role: WorkspaceRole) {
    const draft = drafts[role.id];
    if ((!draft && !descriptionChanged && !nameChanged) || (nameChanged && normalizedName.length < 2) || updating) return;
    const current = capabilities.filter(item => item.configurable && role.permissions.includes(item.key)).map(item => item.key);
    setUpdating(role.id);
    setEditorError('');
    try {
      const response = await api.patch<{ data: WorkspaceRole }>('/admin/roles/' + encodeURIComponent(role.id) + '/permissions', {
        permissions: draft?.after ?? current, previousPermissions: draft?.before ?? current,
        ...(descriptionChanged ? { description, previousDescription: initialDescription } : {}),
        ...(nameChanged ? { name: normalizedName, previousName: initialName } : {}),
      });
      onUpdated(response.data.data);
      if (nameChanged && search.trim() && !response.data.data.name.toLowerCase().includes(search.trim().toLowerCase())) {
        setSearch(response.data.data.name);
        setPage(0);
      }
      discard(role.id);
      setEditingId('');
      setFeedback({ error: false, message: (nameChanged ? 'Changes saved for ' : draft ? 'Permissions saved for ' : 'Description saved for ') + response.data.data.name + '.' });
    } catch (failure) {
      const message = isAxiosError<{ message?: string }>(failure) ? failure.response?.data?.message : undefined;
      setEditorError(typeof message === 'string' ? message : 'Unable to save permissions.');
    } finally {
      setUpdating('');
    }
  }

  function closeEditor() {
    if (updating) return;
    discard(editingId);
    setEditingId('');
    setConfirmDelete(false);
    setEditorError('');
  }

  async function changeStatus(role: WorkspaceRole) {
    if (updating) return;
    setUpdating(role.id);
    setFeedback(null);
    try {
      const response = await api.patch<{ data: WorkspaceRole }>('/admin/roles/' + encodeURIComponent(role.id) + '/status', {
        suspended: !role.suspended,
      });
      onUpdated(response.data.data);
      setFeedback({ error: false, message: role.name + (response.data.data.suspended ? ' was suspended.' : ' was resumed.') });
    } catch (failure) {
      const message = isAxiosError<{ message?: string }>(failure) ? failure.response?.data?.message : undefined;
      setFeedback({ error: true, message: typeof message === 'string' ? message : 'Unable to update the role status.' });
    } finally {
      setUpdating('');
    }
  }

  async function deleteRole(role: WorkspaceRole) {
    if (updating) return;
    setUpdating(role.id);
    setEditorError('');
    try {
      await api.delete('/admin/roles/' + encodeURIComponent(role.id));
      onDeleted(role);
      discard(role.id);
      setConfirmDelete(false);
      setEditingId('');
      setFeedback({ error: false, message: role.name + ' was deleted.' });
    } catch (failure) {
      const message = isAxiosError<{ message?: string }>(failure) ? failure.response?.data?.message : undefined;
      setEditorError(typeof message === 'string' ? message : 'Unable to delete the role.');
    } finally {
      setUpdating('');
    }
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || name.trim().length < 2) return;
    submitting.current = true;
    setSaving(true);
    setError('');
    try {
      const response = await api.post<{ data: WorkspaceRole }>('/admin/roles', { name, description, permissions });
      onCreated(response.data.data);
      setSearch(response.data.data.name);
      setPage(0);
      setCreating(false);
    } catch (failure) {
      const message = isAxiosError<{ message?: string | string[] }>(failure) ? failure.response?.data.message : undefined;
      setError(Array.isArray(message) ? message.join(' ') : message || 'Unable to create the role. Try again.');
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  function roleFields(role?: WorkspaceRole) {
    const busy = role ? Boolean(updating) : saving;
    const selected = role ? drafts[role.id]?.after ?? role.permissions : permissions;

    function setPermission(key: string, checked: boolean) {
      if (role) toggle(role, key, checked);
      else setPermissions(current => checked ? [...current, key] : current.filter(permission => permission !== key));
    }

    return (
      <div className="access-comparison">
    <label className="access-description-field">Role name <input value={name} maxLength={60}
      onChange={event => setName(event.target.value)} required minLength={2} placeholder="e.g. Delivery coordinator" readOnly={role?.system} disabled={busy} /></label>
    <label className="access-description-field">Description <textarea value={description} maxLength={240}
      rows={2} onChange={event => setDescription(event.target.value)} disabled={busy} /></label>
    <h3 className="access-permission-heading">Permissions</h3>
    {role && drafts[role.id] && <p className="access-impact" role="status">
      {drafts[role.id].after.filter(key => !drafts[role.id].before.includes(key)).length} permissions added ·{' '}
      {drafts[role.id].before.filter(key => !drafts[role.id].after.includes(key)).length} removed
    </p>}
    <RolePermissionMatrix capabilities={capabilities} permissions={role?.permissions ?? []} selected={selected}
      busy={busy} onChange={setPermission} />
  </div>
    );
  }

  return <section className="card access-card" id="roles-directory" tabIndex={-1} aria-labelledby="access-heading">
    <header className="access-header">
      <div><h2 id="access-heading">Roles &amp; permissions</h2><small>{roles.length} roles</small></div>
      <button type="button" className="pmo-control primary" onClick={() => {
        setName(''); setDescription(''); setPermissions([]); setError(''); setCreating(true);
      }}><Icon name="add" />Create role</button>
    </header>
    <div className="access-toolbar">
      <SearchField aria-label="Find roles" value={search} onChange={event => {
        setSearch(event.target.value); setPage(0);
      }} placeholder="Find roles" />
    </div>
    {visible.length === 0 ? <p className="access-feedback">No roles match your search.</p> :
      <div className="access-directory" tabIndex={0} role="region" aria-label="Role directory">
        <table aria-label="Workspace roles">
          <thead><tr><th scope="col">Role name</th><th scope="col">Description</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
          <tbody>{visible.map(role => <tr key={role.id}>
            <th scope="row">{role.name}</th>
            <td className="access-role-description">{role.description || <span aria-label="No description">–</span>}</td>
            <td><AccessStatus status={role.suspended ? 'Suspended' : 'Active'} /></td>
            <td><div className="access-row-actions">
              <button type="button" className="access-row-icon" aria-label={'Edit ' + role.name} title={'Edit ' + role.name}
                onClick={() => { setEditingId(role.id); setName(role.name); setInitialName(role.name); setDescription(role.description); setInitialDescription(role.description); setConfirmDelete(false); setEditorError(''); setFeedback(null); }}>
                <Icon name="edit" />
              </button>
              {role.id !== 'ADMIN' && <>
                <button type="button" className="access-row-icon" disabled={Boolean(updating)}
                  aria-label={(role.suspended ? 'Resume ' : 'Suspend ') + role.name}
                  title={role.suspended
                    ? 'Resume ' + role.name + ' and restore member access'
                    : 'Suspend ' + role.name + ' and end its members’ sessions'}
                  onClick={() => void changeStatus(role)}>
                  <Icon name={role.suspended ? 'lock_open' : 'lock'} />
                </button>
                <button type="button" className="access-row-icon access-danger"
                aria-label={'Delete ' + role.name} title={'Delete ' + role.name}
                onClick={() => { setEditingId(role.id); setConfirmDelete(true); setEditorError(''); setFeedback(null); }}>
                <Icon name="delete" />
                </button>
              </>}
            </div></td>
          </tr>)}</tbody>
        </table>
      </div>}
    <nav className="access-pagination" aria-label="Role pages">
        <span aria-live="polite">{matching.length ? `${first + 1}–${first + visible.length} of ${matching.length} roles` : '0 roles'}</span>
        <button type="button" className="pmo-control quiet" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
        <button type="button" className="pmo-control quiet" disabled={currentPage === lastPage} onClick={() => setPage(currentPage + 1)}>Next</button>
      </nav>
    {editing && <PremiumComposeDialog open placement={confirmDelete ? 'center' : 'end'} eyebrow=""
      title={confirmDelete ? 'Delete ' + editing.name + '?' : 'Edit role'}
      error={editorError} onClose={closeEditor}
      footer={confirmDelete ? <>
        <button type="button" className="pmo-control quiet" disabled={Boolean(updating)}
          onClick={closeEditor}>Cancel</button>
        <button type="button" className="pmo-control access-danger" disabled={Boolean(updating)}
          onClick={() => void deleteRole(editing)}>{updating ? 'Deleting…' : 'Delete role'}</button>
      </> : <>
        <button type="button" className="pmo-control quiet" disabled={Boolean(updating)} onClick={closeEditor}>Cancel</button>
        <button type="button" className="pmo-control primary" disabled={Boolean(updating) || (!drafts[editing.id] && !descriptionChanged && !nameChanged) || (nameChanged && normalizedName.length < 2)}
          onClick={() => void save(editing)}>{updating ? 'Saving…' : drafts[editing.id] && !descriptionChanged && !nameChanged ? 'Save permissions' : 'Save changes'}</button>
      </>}>
      {confirmDelete ? <p>This removes the role from your workspace. Assigned members and pending assignments must be cleared first.</p> :
        roleFields(editing)}
    </PremiumComposeDialog>}
    {creating && <PremiumComposeDialog open title="Create role" placement="end" eyebrow=""
      error={error} onClose={() => { if (!submitting.current) setCreating(false); }} footer={<>
        <button type="button" className="pmo-control quiet" disabled={saving} onClick={() => setCreating(false)}>Cancel</button>
        <button type="submit" form="new-workspace-role" className="pmo-control primary" disabled={saving || name.trim().length < 2}>{saving ? 'Creating…' : 'Create role'}</button>
      </>}>
      <form id="new-workspace-role" className="access-form" onSubmit={create}>
        {roleFields()}
      </form>
    </PremiumComposeDialog>}
    {feedback && <aside className="access-notice" data-error={feedback.error}>
      <span className="access-notice-mark" aria-hidden="true">{feedback.error ? '!' : <Icon name="check" />}</span>
      <span role={feedback.error ? 'alert' : 'status'}>{feedback.message}</span>
      <button type="button" className="access-notice-dismiss" aria-label="Dismiss role notification"
        onClick={() => setFeedback(null)}><Icon name="close" /></button>
    </aside>}
  </section>;
}

export function RolePermissionMatrix({ capabilities, permissions, selected = permissions, busy, label = 'Role permission matrix', onChange }: {
  capabilities: Capability[];
  permissions: string[];
  selected?: string[];
  busy?: boolean;
  label?: string;
  onChange?: (key: string, checked: boolean) => void;
}) {
  const groups = [...new Set(capabilities.map(item => item.group))];
  return (
    <table className="permission-grid" aria-label={label}>
      <thead><tr><th scope="col">Workflow</th>{permissionColumns.map(column => <th key={column} scope="col">{column}</th>)}</tr></thead>
      <tbody>{groups.map(group => <tr key={group}>
        <th scope="row">{group}</th>
        {permissionColumns.map(column => {
          const items = capabilities.filter(item => item.group === group && permissionColumn(item.name) === column);
          return <td key={column} data-column={column}>{items.length ? items.map(item => {
            const inherited = Boolean(item.impliedBy && selected.includes(item.impliedBy));
            const granted = inherited || (item.configurable ? selected : permissions).includes(item.key);
            return <label className="permission-grid-action" key={item.key}>
              <span>{item.name}</span>
              {inherited ? <span className="permission-included">Included</span> : item.configurable && onChange
                ? <PermissionToggle aria-label={item.name} checked={granted} disabled={busy}
                  onChange={event => onChange(item.key, event.target.checked)} />
                : <AccessMark granted={granted} />}
            </label>;
          }) : <span aria-label="Not applicable">—</span>}</td>;
        })}
      </tr>)}</tbody>
    </table>
  );
}

export function AccessStatus({ status }: { status: 'Active' | 'Inactive' | 'Suspended' | 'Unassigned' }) {
  return <span className="access-role-status" data-status={status}>
    {status === 'Unassigned' ? <span aria-hidden="true">–</span> : <Icon name={status === 'Suspended' ? 'lock' : 'check'} />}
    {status}
  </span>;
}

function PermissionToggle(props: Omit<ComponentPropsWithoutRef<'input'>, 'type' | 'className'>) {
  return <span className="permission-checkbox">
    <input {...props} type="checkbox" role="switch" />
  </span>;
}

function AccessMark({ granted }: { granted: boolean }) {
  const label = granted ? 'Granted' : 'No access';
  return <span className={'access-mark' + (granted ? ' granted' : '')}>
    <span aria-hidden="true">{granted ? <Icon name="check" /> : '–'}</span>
    <span className="access-hidden">{label}</span>
  </span>;
}
