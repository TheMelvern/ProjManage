import { Icon } from '../../../components/Icon';
import { ActionButton } from '../../../components/ActionButton';
import { InlineNotice, LoadingState } from '../../../components/Feedback';
import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from 'react';
import { isAxiosError } from 'axios';
import api from '../../../api/axiosConfig';
import { applyAppearance, saveAppearance, APPEARANCE_MODES, ACCENT_COLORS } from '../../../utils/appearance';
import './ProfileManagementModal.css';
import { MfaSettings } from './MfaSettings';

export interface Profile {
  id?: string; name?: string; email?: string; avatarDataUrl?: string; organization?: string; role?: string; roleName?: string; permissions?: string[];
  department?: string; createdAt?: string; emailVerifiedAt?: string; organizationId?: string;
  themeMode?: string; accentColor?: string;
}
interface Props { onClose: () => void; onUpdated: (profile: Profile) => void; onPasswordChanged: () => void }
type PasswordField = 'current' | 'new' | 'confirm';
interface PasswordIssue { field: PasswordField | null; message: string }
const defaults = { themeMode: 'system', accentColor: 'blue' };
const sections = ['Profile', 'Appearance', 'Security'] as const;
const modes = [
  { value: 'system', label: 'System', icon: 'devices' }, { value: 'light', label: 'Light', icon: 'light_mode' },
  { value: 'dark', label: 'Dark', icon: 'dark_mode' },
].filter(item => APPEARANCE_MODES.includes(item.value));
const accents = ACCENT_COLORS.map(value => ({ value, label: value[0].toUpperCase() + value.slice(1) }));
const formatRole = (value?: string) => (value || 'MEMBER').replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, char => char.toUpperCase());

function describe(error: unknown) {
  const message = isAxiosError<{ message?: string | string[] }>(error) ? error.response?.data?.message : undefined;
  return (Array.isArray(message) ? message.join(', ') : message) ||
    (error instanceof Error ? error.message : 'Unable to update profile');
}

async function resizeAvatar(file: File) {
  const image = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 320 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Image processing unavailable');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    let result = canvas.toDataURL('image/jpeg', .78);
    if (result.length > 200000) result = canvas.toDataURL('image/jpeg', .5);
    if (result.length > 200000) throw new Error('Image is still too large. Choose a smaller picture.');
    return result;
  } finally {
    image.close();
  }
}

export function ProfileManagementModal({ onClose, onUpdated, onPasswordChanged }: Props) {
  const dialog = useRef<HTMLElement>(null);
  const savedAppearance = useRef(defaults);
  const previewing = useRef(false);
  const pending = useRef(false);
  const [section, setSection] = useState<typeof sections[number]>('Profile');
  const [profile, setProfile] = useState<Profile>({});
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordIssue, setPasswordIssue] = useState<PasswordIssue | null>(null);
  const pendingPasswordFocus = useRef<PasswordField | null>(null);
  const [appearance, setAppearance] = useState(defaults);
  const [recoveryPending,setRecoveryPending]=useState(false);
  const appearanceDirty = appearance.themeMode !== savedAppearance.current.themeMode || appearance.accentColor !== savedAppearance.current.accentColor;
  const initials = (name || profile.email || 'PM').split(/[\s@.]+/).slice(0, 2).map(part => part.slice(0, 1).toUpperCase()).join('');

  useLayoutEffect(() => {
    const field = pendingPasswordFocus.current;
    if (!field) return;
    pendingPasswordFocus.current = null;
    dialog.current?.querySelector<HTMLInputElement>('#profile-' + field + '-password')?.focus();
  });

  useLayoutEffect(() => {
    const previous = document.activeElement;
    dialog.current?.focus();
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void api.get<{ data: Profile }>('/profile', { signal }).then(({ data }) => {
      if (signal.aborted) return;
      setProfile(data.data);
      setName(data.data.name || '');
      savedAppearance.current = applyAppearance(data.data);
      setAppearance(savedAppearance.current);
    }).catch(failure => { if (!signal.aborted) setError(describe(failure)); })
      .finally(() => { if (!signal.aborted) setLoading(false); });
    return () => {
      controller.abort();
      if (previewing.current) applyAppearance(savedAppearance.current);
    };
  }, []);

  function close() {
    if (!pending.current&&!recoveryPending) onClose();
  }

  function handleKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      close();
      return;
    }
    if (event.key !== 'Tab' || !dialog.current) return;
    const controls = [...dialog.current.querySelectorAll<HTMLElement>('button,input,textarea,a[href]')]
      .filter(node => !node.matches(':disabled') && node.getClientRects().length);
    const first = controls[0];
    const last = controls.at(-1);
    if (document.activeElement === dialog.current || document.activeElement === (event.shiftKey ? first : last)) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  }

  async function perform(action: () => Promise<void>, onFailure?: (failure: unknown) => void) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    setPasswordIssue(null);
    setNotice('');
    try {
      await action();
    } catch (failure) {
      if (onFailure) onFailure(failure);
      else setError(describe(failure));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function chooseAppearance(key: keyof typeof defaults, value: string) {
    const next = { ...appearance, [key]: value };
    previewing.current = true;
    setAppearance(next);
    applyAppearance(next);
  }

  function updated(profile: Profile, message: string) {
    setProfile(current => ({ ...current, ...profile }));
    setNotice(message);
    onUpdated(profile);
  }

  function saveAppearancePreferences() {
    void perform(async () => {
      const { data } = await api.patch<{ data: Profile }>('/profile/appearance', appearance);
      savedAppearance.current = saveAppearance(profile.id, data.data);
      previewing.current = false;
      setAppearance(savedAppearance.current);
      updated(data.data, 'Appearance preferences saved.');
    });
  }

  function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.trim().length < 2) return;
    void perform(async () => {
      const { data } = await api.patch<{ data: Profile }>('/profile', { name: name.trim() });
      setName(data.data.name || name.trim());
      updated(data.data, 'Profile updated successfully.');
    });
  }

  function uploadAvatar(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    input.value = '';
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setNotice('');
      setError('Choose a PNG, JPEG or WebP smaller than 5 MB.');
      return;
    }
    void perform(async () => {
      const dataUrl = await resizeAvatar(file);
      const { data } = await api.post<{ data: Profile }>('/profile/avatar', { dataUrl });
      updated(data.data, 'Profile picture updated.');
    });
  }

  function passwordFailure(field: PasswordField | null, message: string) {
    setPasswordIssue({ field, message });
    pendingPasswordFocus.current = field;
  }

  function clearPasswordIssue(field: PasswordField) {
    if (passwordIssue && (!passwordIssue.field || passwordIssue.field === field ||
      (passwordIssue.field === 'confirm' && field === 'new') ||
      (passwordIssue.field === 'new' && field === 'current' && passwordIssue.message === 'New password must differ from your current password'))) setPasswordIssue(null);
  }

  function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    setNotice('');
    setError('');
    if (newPassword !== confirmPassword || newPassword.length < 12) {
      passwordFailure(newPassword !== confirmPassword ? 'confirm' : 'new',
        newPassword !== confirmPassword ? 'New passwords do not match.' : 'Password must have at least 12 characters.');
      return;
    }
    void perform(async () => {
      setPasswordBusy(true);
      try {
        await api.post('/profile/change-password', { currentPassword, newPassword });
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        onPasswordChanged();
      } finally {
        setPasswordBusy(false);
      }
    }, failure => {
      const message = describe(failure);
      const field = message === 'Current password is incorrect' ? 'current' :
        message === 'New password must differ from your current password' ||
        message === 'Password must not exceed 72 UTF-8 bytes' ? 'new' : null;
      passwordFailure(field, message);
    });
  }

  return (
  <div className="profile-overlay" onMouseDown={event => { if (event.target === event.currentTarget) close(); }} onKeyDown={handleKey}>
    <section ref={dialog} className="profile-modal" role="dialog" aria-modal="true"
      aria-labelledby="profile-modal-heading" aria-busy={busy} tabIndex={-1}>
      <header className="profile-head">
        <div className="profile-title">
          <span className="profile-avatar">{profile.avatarDataUrl ? <img src={profile.avatarDataUrl} alt="Profile picture" /> : initials}</span>
          <div><p className="profile-eyebrow">ACCOUNT / PERSONAL SETTINGS</p>
            <h2 id="profile-modal-heading">Profile management</h2>
            <p>Manage your account information and credentials.</p></div>
        </div>
        <ActionButton variant="tertiary" className="close-modal" data-icon-only="true" aria-label="Close profile management" disabled={busy||recoveryPending} onClick={close}>
          <Icon name="close" purpose="action"/>
        </ActionButton>
      </header>
      <div className="profile-content">
        {error && <InlineNotice tone="danger">{error}</InlineNotice>}
        {notice && <InlineNotice tone="success">{notice}</InlineNotice>}
        {loading ? <LoadingState label="Loading profile…"/> : <>
          <div className="work-actions profile-navigation" role="group" aria-label="Account settings section">
            {sections.map(item => <ActionButton key={item} variant="tertiary" aria-pressed={section === item} disabled={busy||recoveryPending} onClick={() => setSection(item)}>{item}</ActionButton>)}
          </div>
          <section hidden={section !== "Profile"} className="profile-section avatar-section">
            <div className="section-heading"><h3>Profile photo</h3><p>Use a square, clear photo for your workspace identity.</p></div>
            <label htmlFor="profile-photo">Upload profile picture (PNG, JPEG or WebP)</label>
            <input id="profile-photo" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={uploadAvatar} />
            <p className="profile-hint">The image is optimized before uploading. Maximum stored size: 150 KB.</p>
          </section>
          <form hidden={section !== "Profile"} id="save-profile-form" className="profile-section" onSubmit={saveProfile}>
            <div className="section-heading"><h3>Personal information</h3><p>Your name appears throughout the PMO workspace.</p></div>
            <label htmlFor="profile-name">Full name</label>
            <input id="profile-name" value={name} onChange={event => setName(event.target.value)} minLength={2} maxLength={140} autoComplete="name" required/>
            <label htmlFor="profile-email">Email address</label>
            <input id="profile-email" value={profile.email ?? ""} type="email" disabled />
            <p className="profile-hint">Email address changes require a separate verification workflow.</p>
            <div className="profile-grid">
              <div><span>Organization</span><strong>{profile.organization || '—'}</strong></div>
              <div><span>Workspace role</span><strong>{profile.roleName || formatRole(profile.role)}</strong></div>
              <div><span>Department</span><strong>{profile.department || 'Not assigned'}</strong></div>
              <div><span>Account created</span><strong>{profile.createdAt ? new Date(profile.createdAt).toLocaleDateString() : '—'}</strong></div>
              <div><span>Email verification</span><strong>{profile.emailVerifiedAt ? 'Verified' : 'Pending'}</strong></div>
              <div><span>Organization ID</span><strong className="long-value">{profile.organizationId || '—'}</strong></div>
            </div>
          </form>
          <section hidden={section !== "Appearance"} className="profile-section appearance-section">
            <div className="section-heading"><h3>Appearance</h3><p>Your theme follows you across modules and devices after sign-in.</p></div>
            <fieldset className="appearance-fieldset"><legend>Display mode</legend>
              <div className="appearance-options">
                {modes.map(mode => <ActionButton key={mode.value} disabled={busy} aria-pressed={appearance.themeMode === mode.value} onClick={() => chooseAppearance("themeMode", mode.value)}>
                  <Icon name={mode.icon} selected={appearance.themeMode === mode.value} />{mode.label}
                </ActionButton>)}
              </div>
            </fieldset>
            <fieldset className="appearance-fieldset"><legend>Accent color</legend>
              <div className="accent-options">
                {accents.map(accent => <button key={accent.value} type="button" disabled={busy} aria-pressed={appearance.accentColor === accent.value} aria-label={accent.label} title={accent.label} onClick={() => chooseAppearance("accentColor", accent.value)}>
                  <span className="accent-swatch" style={{ backgroundColor: 'var(--pmo-swatch-' + accent.value + ')' }}>{appearance.accentColor === accent.value && <Icon name="check" />}</span>
                  <small>{accent.label}</small>
                </button>)}
              </div>
            </fieldset>
            <p className="profile-hint">Changes preview instantly. Save to keep them on your account.</p>
          </section>
          <form hidden={section !== "Security"||recoveryPending} id="change-password-form" className="profile-section" aria-busy={busy} aria-describedby={passwordIssue ? "profile-password-error" : undefined} onSubmit={changePassword}>
            <div className="section-heading"><h3>Change password</h3><p>For security, changing your password signs out other sessions and this device.</p></div>
            {passwordIssue && <div id="profile-password-error"><InlineNotice tone="danger">{passwordIssue.message}</InlineNotice></div>}
            <label htmlFor="profile-current-password">Current password</label>
            <input id="profile-current-password" value={currentPassword} aria-invalid={passwordIssue?.field === 'current' || undefined} aria-describedby={passwordIssue?.field === 'current' ? "profile-password-error" : undefined} disabled={busy} onChange={event => { setCurrentPassword(event.target.value); clearPasswordIssue('current'); }} type="password" autoComplete="current-password" required />
            <label htmlFor="profile-new-password">New password</label>
            <input id="profile-new-password" value={newPassword} aria-invalid={passwordIssue?.field === 'new' || undefined} aria-describedby={passwordIssue?.field === 'new' ? "profile-password-error" : undefined} disabled={busy} onChange={event => { setNewPassword(event.target.value); clearPasswordIssue('new'); }} type="password" autoComplete="new-password" minLength={12} maxLength={128} required />
            <label htmlFor="profile-confirm-password">Confirm new password</label>
            <input id="profile-confirm-password" value={confirmPassword} aria-invalid={passwordIssue?.field === 'confirm' || undefined} aria-describedby={passwordIssue?.field === 'confirm' ? "profile-password-error" : undefined} disabled={busy} onChange={event => { setConfirmPassword(event.target.value); clearPasswordIssue('confirm'); }} type="password" autoComplete="new-password" minLength={12} maxLength={128} required />
          </form>
          {section==="Security"&&<MfaSettings busy={busy} perform={perform} onRecoveryPending={setRecoveryPending} onSecurityChanged={onPasswordChanged}/>}
        </>}
      </div>
      <footer className="profile-foot">
        <ActionButton disabled={busy||recoveryPending} onClick={close}>Close</ActionButton>
        {!loading&&!recoveryPending && (section === "Profile" ?
          <ActionButton type="submit" form="save-profile-form" variant="primary" disabled={busy || name.trim().length < 2 || name.trim() === profile.name}>Save changes</ActionButton>
          : section === "Appearance" ? <ActionButton variant="primary" disabled={busy || !appearanceDirty} onClick={saveAppearancePreferences}>Save appearance</ActionButton>
          : <ActionButton type="submit" form="change-password-form" variant="primary" aria-label={passwordBusy ? "Updating password…" : "Update password"} aria-busy={passwordBusy || undefined} aria-describedby={passwordBusy ? "profile-password-progress" : undefined} disabled={busy || !currentPassword || newPassword.length<12 || !confirmPassword}>
              <span className="profile-password-labels" aria-hidden="true">
                <span data-visible={!passwordBusy}>Update password</span>
                <span data-visible={passwordBusy}><span className="pmo-loading-spinner" />Updating password…</span>
              </span>
            </ActionButton>
        )}
        <span id="profile-password-progress" className="profile-password-announcement" role="status" aria-live="polite" aria-atomic="true">{passwordBusy ? "Updating password…" : ""}</span>
      </footer>
    </section>
  </div>
  );
}
