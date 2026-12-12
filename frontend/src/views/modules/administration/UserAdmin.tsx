import { EmptyState } from '../../../components/EmptyState';
import { ActionButton } from '../../../components/ActionButton';
import { InlineNotice, LoadingState } from '../../../components/Feedback';
import { usePortalProfile } from '../../../App';
import { ModuleTabs } from '../ModuleTabs';
import { SearchField } from '../../../components/SearchField';
import { Icon } from '../../../components/Icon';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { isAxiosError } from 'axios';
import api from '../../../api/axiosConfig';
import { PremiumComposeDialog } from '../../../components/PremiumComposeDialog';
import { SmartSelect } from '../../../components/SmartSelect';
import { AccessStatus, type RoleDirectory } from './RolePermissions';
import { adminApprovalWorkflow, workplaceGroups, workplaceRootLinks } from '../../../workplaceNavigation';
import './UserAdmin.css';

const statusOptions = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'INACTIVE', label: 'Inactive' },
  { value: 'SUSPENDED', label: 'Suspended' },
] as const;
type MembershipStatus = typeof statusOptions[number]['value'];

interface Member {
  userId: string;
  membershipId: string;
  canInvite: boolean;
  name: string;
  email: string;
  permissions: string[];
  department: string | null;
  joinedAt: string;
  lastLoginAt: string | null;
  membershipStatus?: MembershipStatus;
  accessStatus: 'Active' | 'Inactive' | 'Suspended' | 'Unassigned';
}

function initials(name: string) {
  return (name?.trim() || '?').split(/\s+/).slice(0, 2).map(word => word.charAt(0).toUpperCase()).join('');
}

function describe(failure: unknown) {
  const message = isAxiosError<{ message?: string | string[] }>(failure) ? failure.response?.data?.message : undefined;
  return (Array.isArray(message) ? message.join(', ') : message) ||
    (failure instanceof Error ? failure.message : 'Request failed');
}

export function UserAdmin() {
  const profile = usePortalProfile();
  const canAdd = profile.permissions?.includes('users.create');
  const canEdit = profile.permissions?.includes('users.edit');
  const [action, setAction] = useState<{ kind: 'add' } | { kind: 'invite' | 'delete'; id: string; name: string; email: string } | null>(null);
  const [capabilities, setCapabilities] = useState<RoleDirectory['capabilities']>([]);
  const [people, setPeople] = useState<Member[] | null>(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState<(Member & { membershipStatus: MembershipStatus }) | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [membershipStatus, setMembershipStatus] = useState<MembershipStatus>('ACTIVE');
  const [reasonText, setReasonText] = useState('');
  const activeLoad = useRef<AbortController | null>(null);
  const submitting = useRef(false);
  const query = search.trim().toLowerCase();
  const [statusFilter, setStatusFilter] = useState('All');
  const [page, setPage] = useState(0);
  const editable = Boolean(editing);
  const changed = editing !== null && (membershipStatus !== editing.membershipStatus || permissions.length !== editing.permissions.length ||
    permissions.some(permission => !editing.permissions.includes(permission)));
  const availableStatuses = statusOptions.filter(option => option.value === editing?.membershipStatus ||
    option.value === (editing?.membershipStatus === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE'));
  const matching = people?.filter(person => (person.name + ' ' + person.email).toLowerCase().includes(query) &&
    (statusFilter === 'All' || person.accessStatus === statusFilter)) ?? [];
  const lastPage = Math.max(0, Math.ceil(matching.length / 10) - 1);
  const currentPage = Math.min(page, lastPage);
  const first = currentPage * 10;
  const visible = matching.slice(first, first + 10);

  const load = useCallback(async () => {
    activeLoad.current?.abort();
    const controller = new AbortController();
    activeLoad.current = controller;
    const { signal } = controller;
    setLoading(true);
    setError('');
    try {
      const [members, catalog] = await Promise.all([
        api.get<{ data: Member[] }>('/admin/users', { signal }),
        api.get<{ data: RoleDirectory['capabilities'] }>('/admin/users/capabilities', { signal }),
      ]);
      if (!signal.aborted) {
        setPeople(members.data.data);
        setCapabilities(catalog.data.data);
      }
    } catch (failure) {
      if (!signal.aborted) setError(describe(failure));
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    return () => activeLoad.current?.abort();
  }, [load]);

  function edit(person: Member) {
    const currentStatus = person.membershipStatus ??
      statusOptions.find(option => option.label === person.accessStatus)?.value ?? 'ACTIVE';
    setEditing({ ...person, membershipStatus: currentStatus });
    setPermissions(person.permissions);
    setMembershipStatus(currentStatus);
    setReasonText('');
    setError('');
  }

  function close() {
    if (!submitting.current) setEditing(null);
  }

  async function propose(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || submitting.current || !changed || !editable) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const configurable = new Set(capabilities.filter(item => item.configurable).map(item => item.key));
      await api.post('/admin/users/proposals', {
        membershipId: editing.membershipId,
        permissions: permissions.filter(key => configurable.has(key)),
        previousEffectivePermissions: editing.permissions,
        status: membershipStatus,
        previousStatus: editing.membershipStatus,
        reason: reasonText.trim().length >= 5 ? reasonText.trim() : reasonText.trim() ? 'Access change: ' + reasonText.trim() :
          membershipStatus !== editing.membershipStatus ? 'Update account status to ' + membershipStatus.toLowerCase() : 'Update workflow permissions',
      });
      setEditing(null);
      setNotice('Access changes submitted. A different administrator must approve it.');
      await load();
    } catch (failure) {
      setError(describe(failure));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  async function manage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action || submitting.current) return;
    const form = new FormData(event.currentTarget);
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      if (action.kind === 'add') {
        const name = String(form.get('name')).trim();
        const email = String(form.get('email')).trim();
        const result = await api.post('/admin/users', { name, email, department: String(form.get('department')).trim(), permissions: canEdit ? permissions : undefined });
        setAction({ kind: 'invite', id: result.data.data.membershipId, name, email });
        setNotice(result.data.data.reviewId ? 'Account created. Access changes submitted for approval.' : 'Account created.');
      } else {
        if (action.kind === 'invite') {
          await api.post('/admin/users/' + action.id + '/invite');
          setNotice('Invitation sent to ' + action.email + '.');
        } else {
          await api.delete('/admin/users/' + action.id);
          setNotice(action.name + ' was removed from the workspace.');
        }
        setAction(null);
      }
      await load();
    } catch (failure) { setError(describe(failure)); }
    finally { submitting.current = false; setBusy(false); }
  }

  function openAction(next: NonNullable<typeof action>) {
    setError('');
    setNotice('');
    if (next.kind === 'add') setPermissions(['home.view', 'mywork.view', 'portfolio.view']);
    setAction(next);
  }

  return (
    <main className="users-screen operational-page user-directory-page">
      <header className="page-head operational-heading"><div><h1>Users</h1></div>{canAdd && <button type="button" className="pmo-control primary" onClick={() => openAction({ kind: 'add' })}><Icon name="add" />Add user</button>}</header>
      <ModuleTabs />
      {error && !editing && !action && <InlineNotice tone="danger">{error}</InlineNotice>}
      {notice && <InlineNotice tone="success">{notice}</InlineNotice>}
      <section id="users-directory" aria-label="User directory">
        <div className="directory-toolbar">
          <SearchField id="user-search" aria-label="Search members" value={search} onChange={event => { setSearch(event.target.value); setPage(0); }} placeholder="Search name or work email" />
          <div className="directory-controls">
          <SmartSelect ariaLabel="Filter users by status" modelValue={statusFilter}
            options={['All', 'Active', 'Inactive', 'Suspended', 'Unassigned'].map(value => ({ value, label: value === 'All' ? 'All statuses' : value }))}
            onChange={value => { setStatusFilter(String(value)); setPage(0); }} />
            <ActionButton size="compact" data-icon-only="true" className="directory-refresh" aria-label="Refresh" title="Refresh directory" onClick={load}><Icon name="refresh" /></ActionButton>
          </div>
        </div>
        {loading ? <LoadingState label="Loading team members…"/> : error && !people ? <p>Use Refresh to try loading the directory again.</p> :
          <div className="scroll pmo-table-region" tabIndex={0} role="region" aria-label="Users table">
            <table className="pmo-data-table"><thead><tr>{['User', 'Department', 'Status', 'Last login', 'Actions'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
              <tbody>{visible.map(person => <tr key={person.membershipId}>
                <td><span className="person"><span className="avatar" aria-hidden="true">{initials(person.name)}</span>
                  <span className="member-identity"><strong>{person.name}</strong><small>{person.email}</small></span></span></td>
                <td>{person.department || '—'}</td>
                <td><AccessStatus status={person.accessStatus} /></td>
                <td>{person.lastLoginAt ? <time dateTime={person.lastLoginAt}>{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(person.lastLoginAt))}</time> : 'No login recorded'}</td>
                <td><div className="directory-row-actions">
                  {canAdd && person.canInvite && <ActionButton size="compact" data-icon-only="true" className="directory-edit" title="Invite user" aria-label={'Invite ' + person.name}
                    onClick={() => openAction({ kind: 'invite', id: person.membershipId, name: person.name, email: person.email })}><Icon name="mail" /></ActionButton>}
                  {canEdit && <ActionButton size="compact" data-icon-only="true" className="directory-edit" aria-label={'Edit access for ' + person.name} title="Edit access" onClick={() => edit(person)}><Icon name="edit" /></ActionButton>}
                  {canEdit && <ActionButton size="compact" data-icon-only="true" className="directory-edit" disabled={person.membershipStatus !== 'ACTIVE' || person.userId === profile.id}
                    title="Suspend user" aria-label={'Suspend ' + person.name} onClick={() => { edit(person); setMembershipStatus('SUSPENDED'); }}><Icon name="lock" /></ActionButton>}
                  {canEdit && profile.role === 'ADMIN' && <ActionButton size="compact" data-icon-only="true" className="directory-edit" disabled={person.userId === profile.id} title="Delete user" aria-label={'Delete ' + person.name}
                    onClick={() => openAction({ kind: 'delete', id: person.membershipId, name: person.name, email: person.email })}><Icon name="delete" /></ActionButton>}
                </div></td>
              </tr>)}{visible.length === 0 && <tr><td colSpan={5}><EmptyState icon="groups" title={people?.length ? 'No matching users' : 'No users yet'} description={people?.length ? 'Try another name, work email, or status.' : 'Add a user to invite them to this workspace.'}>
                {people?.length ? <button type="button" className="pmo-control quiet"
                onClick={() => { setSearch(''); setStatusFilter('All'); setPage(0); }}>Clear filters</button> : canAdd && <button type="button" className="pmo-control primary" onClick={() => openAction({ kind: 'add' })}>Add user</button>}
              </EmptyState></td></tr>}</tbody>
            </table></div>}
        {lastPage > 0 && <nav className="access-pagination" aria-label="User pages">
          <span aria-live="polite">{first + 1}–{first + visible.length} of {matching.length} users</span>
          <button type="button" className="pmo-control quiet" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
          <button type="button" className="pmo-control quiet" disabled={currentPage === lastPage} onClick={() => setPage(currentPage + 1)}>Next</button>
        </nav>}
      </section>
      {action && <PremiumComposeDialog open placement={action.kind === 'add' ? 'end' : 'center'} className={action.kind === 'add' ? 'user-access-dialog' : undefined} hideCloseButton={action.kind === 'add'} eyebrow="" title={action.kind === 'add' ? 'Add user' : action.kind === 'invite' ? 'Invite user' : 'Delete user'} error={error}
        onClose={() => { if (!submitting.current) { setAction(null); setError(''); } }}
        footer={<><button type="button" className="pmo-control quiet" disabled={busy} onClick={() => { setAction(null); setError(''); }}>Cancel</button>
          <button form="directory-action" type="submit" className="pmo-control primary" disabled={busy}>
            {busy ? 'Please wait…' : action.kind === 'add' ? 'Create user' : action.kind === 'invite' ? 'Invite user' : 'Delete user'}</button></>}>
        <form id="directory-action" onSubmit={manage}>
          {action.kind === 'add' ? <><div className="user-access-details">
            <label>Full name<input name="name" required maxLength={100} autoComplete="off" /></label>
            <label>Work email<input name="email" type="email" required maxLength={254} autoComplete="off" /></label>
            <label>Department (optional)<input name="department" maxLength={100} /></label>
          </div><section className="user-access-permissions"><h3>User permissions</h3>
            <WorkflowAccess capabilities={capabilities} permissions={permissions} onChange={setPermissions} disabled={busy || !canEdit} />
          </section></> : <p>{action.kind === 'invite' ? 'Send a one-time account setup link to ' + action.email + '?' : 'Delete ' + action.name + ' from this workspace? They will lose access immediately.'}</p>}
        </form>
      </PremiumComposeDialog>}
      {editing && <PremiumComposeDialog open placement="end" className="user-access-dialog" hideCloseButton eyebrow="" title="Edit user access"
        error={error} onClose={close}
        footer={<>
          <button type="button" className="pmo-control quiet" disabled={busy} onClick={close}>Cancel</button>
          <button type="submit" form="user-access-form" className="pmo-control primary"
            disabled={busy || !editable || !changed}>{busy ? 'Submitting\u2026' : 'Submit for approval'}</button>
        </>}>
        <form id="user-access-form" onSubmit={propose}>
          <dl className="user-access-details">
            <div><dt>Name</dt><dd>{editing.name}</dd></div>
            <div><dt>Work email</dt><dd>{editing.email}</dd></div>
            <div><dt>Department</dt><dd>{editing.department || 'Not provided'}</dd></div>
            <div><dt>Last login</dt><dd>{editing.lastLoginAt
              ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(editing.lastLoginAt))
              : 'No login recorded'}</dd></div>
            <div><dt>Account created</dt><dd>{editing.joinedAt && new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(editing.joinedAt))}</dd></div>
            <div>
              <dt><label htmlFor="user-membership-status">Status</label></dt>
              <dd className="user-access-status-value">
                <SmartSelect id="user-membership-status" modelValue={membershipStatus} options={availableStatuses}
                  disabled={busy} onChange={value => {
                    const next = availableStatuses.find(option => option.value === value);
                    if (next) setMembershipStatus(next.value);
                  }} />
              </dd>
            </div>
          </dl>
          <section className="user-access-permissions" aria-labelledby="user-access-permissions-heading">
            <h3 id="user-access-permissions-heading">User permissions</h3>
            <WorkflowAccess capabilities={capabilities} permissions={permissions} onChange={setPermissions}
              disabled={busy || !editable} />
          </section>
          {editable && <label className="user-access-field">Reason for change (optional)
            <textarea value={reasonText} onChange={event => setReasonText(event.target.value)} maxLength={300} rows={2} />
          </label>}
        </form>
      </PremiumComposeDialog>}
    </main>
  );
}

const sidebarWorkflows = [...workplaceRootLinks, ...workplaceGroups.flatMap(group => group.items), adminApprovalWorkflow];
const actions = ['View', 'Create', 'Edit', 'Approve', 'Import', 'Export'] as const;
type AccessAction = typeof actions[number];
type Capability = RoleDirectory['capabilities'][number];

function actionFor(name: string): AccessAction {
  if (name.startsWith('View ')) return 'View';
  if (name.startsWith('Import ')) return 'Import';
  if (name.startsWith('Export ')) return 'Export';
  if (name.startsWith('Approve ')) return 'Approve';
  if (/^(Update|Manage|Edit) /.test(name)) return 'Edit';
  return 'Create';
}

function WorkflowAccess({ capabilities, permissions, onChange, disabled }: {
  capabilities: Capability[];
  permissions: string[];
  onChange: (permissions: string[]) => void;
  disabled: boolean;
}) {
  const workflows = new Map<string, Capability[]>();
  for (const item of capabilities) {
    const workflow = workflows.get(item.group);
    if (workflow) workflow.push(item);
    else workflows.set(item.group, [item]);
  }
  const granted = new Set(permissions);
  const byKey = new Map(capabilities.map(item => [item.key, item]));
  const hasAccess = (item: Capability) => granted.has(item.key) || Boolean(item.impliedBy && granted.has(item.impliedBy));

  return <div className="user-access-workflow-scroll pmo-table-region" role="region" aria-label="Workflow access controls" tabIndex={0}>
    <table className="user-access-workflows pmo-data-table" aria-label="User permissions">
      <thead><tr><th scope="col">Workflow</th>{actions.map(action => <th key={action} scope="col">{action}</th>)}</tr></thead>
      <tbody>{sidebarWorkflows.map(({ to, label: name, icon }) => <tr key={to}>
        <th scope="row"><span className="user-access-workflow-name">
          <Icon name={icon} />
          <span className="user-access-workflow-text">{name}</span>
        </span></th>
        {actions.map(action => {
          const viewKey = to === '/workplace' ? 'home.view' : to === '/my-work' ? 'mywork.view' : undefined;
          const directKey = viewKey || (to === '/people/setup' ? 'hr.' + action.toLowerCase() : undefined);
          const direct = directKey && (!viewKey || action === 'View') ? byKey.get(directKey) : undefined;
          const matching = directKey ? (direct ? [direct] : []) :
            (workflows.get(name) ?? (to === '/projects' ? workflows.get('Projects & Tasks') : undefined) ?? []).filter(item => actionFor(item.name) === action);
          const adjustable = matching.filter(item => item.configurable);
          if (!matching.length) return <td key={action}><span aria-label="Not applicable">—</span></td>;
          const enabled = matching.length > 0 && matching.every(hasAccess);
          const status = enabled ? 'Active' : matching.some(hasAccess) ? 'Limited' : 'Disabled';
          const disablesApproval = enabled && adjustable.some(item => item.impliedBy && granted.has(item.impliedBy));
          function toggle() {
            const next = new Set(granted);
            for (const item of adjustable) {
              if (enabled) {
                next.delete(item.key);
                if (item.impliedBy) next.delete(item.impliedBy);
              } else next.add(item.key);
            }
            onChange([...next]);
          }
          return <td key={action}>
            <label className="user-access-workflow-status pmo-native-option">
              <input type="checkbox" role="switch" aria-label={name + ': ' + action} checked={enabled}
                title={disablesApproval ? 'Turning off viewing also turns off the associated approval access.' : undefined}
                disabled={disabled || !adjustable.length} onChange={toggle} />
              <span className="user-access-workflow-text">{status}</span>
            </label>
          </td>;
        })}
      </tr>)}</tbody>
    </table>
  </div>;
}
