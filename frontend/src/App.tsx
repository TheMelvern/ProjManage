import { notificationLink } from './utils/notificationLink';
import { Icon } from './components/Icon';
import { InlineNotice, LoadingState } from './components/Feedback';
import { Tooltip } from './components/Tooltip';
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { Navigate, Outlet, useHref, useLocation, useNavigate, useOutletContext, useParams } from 'react-router';
import api from './api/axiosConfig';
import { QuickCreate } from './components/QuickCreate';
import { WorkspaceSearch, matches } from './components/WorkspaceSearch';
import { ProfileManagementModal, type Profile } from './views/modules/administration/ProfileManagementModal';
import { applyStoredAppearance, resetAppearance } from './utils/appearance';
import { allowedWorkplaceGroups, canViewWorkflow, workplaceRootLinks } from './workplaceNavigation';


interface Inbox { unread: number; items: { id: string; title: string; body: string; createdAt: string; readAt?: string; link?: string | null }[] }
const emptyInbox: Inbox = { unread: 0, items: [] };
const compactQuery = '(max-width: 900px), (hover: none), (pointer: coarse)';

export function usePortalProfile() {
  return useOutletContext<Profile>();
}

export function usePortalLink() {
  const root = useHref('/');
  const prefix = root.slice(0, -1);
  return useCallback((path: string) => prefix + path, [prefix]);
}

function readStoredProfile(): Profile {
  try { return JSON.parse(localStorage.getItem('user') || '{}'); }
  catch { return {}; }
}


export function App() {
  const route = useLocation();
  const authenticated = Boolean(localStorage.getItem('access_token'));
  if (!authenticated) return <Navigate replace to={'/login?redirect=' + encodeURIComponent(route.pathname + route.search + route.hash)} />;
  return <WorkspaceShell />;
}

function WorkspaceShell() {
  const route = useLocation();
  const navigate = useNavigate();
  const params = useParams();
  const link = usePortalLink();
  const routeKey = route.pathname + route.search + route.hash;
  const [compact, setCompact] = useState(() => window.matchMedia(compactQuery).matches);
  const [searchTerm,setSearchTerm] = useState('');
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('pmo-sidebar-collapsed') === 'true');
  const [menuOpen, setMenuOpen] = useState(false);
  const [profile, setProfile] = useState(readStoredProfile);
  const [accountOpen, setAccountOpen] = useState(false);
  const accountAnchor = useRef<HTMLDivElement>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [inbox, setInbox] = useState<Inbox>(emptyInbox);
  const [notificationLoading, setNotificationLoading] = useState(false);
  const [notificationError, setNotificationError] = useState('');
  const sidebar = useRef<HTMLElement>(null);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const notificationAnchor = useRef<HTMLDivElement>(null);
  const lastPath = useRef(route.pathname);
  const contentRegion = useRef<HTMLDivElement>(null);
  const notificationDialog = useRef<HTMLElement>(null);
  const role = profile.role || 'MEMBER';
  const userName = profile.name || profile.email || 'Signed in';
  const userInitials = userName.trim().split(/[\s@.]+/).slice(0, 2).map(word => word.charAt(0).toUpperCase()).join('') || 'PM';
  const rootLinks = workplaceRootLinks.filter(item => canViewWorkflow(item.to, profile.permissions));
  const groups = allowedWorkplaceGroups(role, profile.permissions);
  const navigationGroups = [{ title: '', items: rootLinks }, ...groups];
  const projectId = route.pathname.endsWith('/workspace') ? params.id || route.pathname.match(/^\/projects\/([^/]+)\/workspace$/)?.[1] : undefined;

  const profileUpdated = useCallback((update: Profile) => {
    const next = { ...readStoredProfile(), ...update };
    localStorage.setItem('user', JSON.stringify(next));
    applyStoredAppearance(next);
    setProfile(next);
  }, []);

  useEffect(() => {
    const media = window.matchMedia(compactQuery);
    function changed(event: MediaQueryListEvent) {
      setCompact(event.matches);
      if (!event.matches) setMenuOpen(false);
    }
    media.addEventListener('change', changed);
    const controller = new AbortController();
    applyStoredAppearance(readStoredProfile());
    void api.get<{ data: Profile }>('/profile', { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) profileUpdated(data.data);
    }).catch(() => { /* Keep the cached profile if the API is unavailable. */ });
    return () => {
      controller.abort();
      media.removeEventListener('change', changed);
    };
  }, [profileUpdated]);

  useLayoutEffect(() => {
    if (menuOpen) (sidebar.current?.querySelector<HTMLElement>('[aria-current="page"]') ||
      sidebar.current?.querySelector<HTMLElement>('.sidebar-links a') ||
      sidebar.current?.querySelector<HTMLElement>('.drawer-close'))?.focus();
  }, [menuOpen]);

  useLayoutEffect(() => {
    if (notificationsOpen) notificationDialog.current?.focus({ preventScroll: true });
  }, [notificationsOpen]);

  // The hash belongs to React Router; skipping chrome must not change the URL.
  function focusContent(preventScroll = false) {
    const region = contentRegion.current;
    const target = region?.querySelector<HTMLElement>('main h1') || region?.querySelector<HTMLElement>('main, .permission-explainer') || region;
    if (target) {
      if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
      target.focus({ preventScroll });
    }
  }

  useLayoutEffect(() => {
    setMenuOpen(false);
    setNotificationsOpen(false);
    if (lastPath.current !== route.pathname) {
      lastPath.current = route.pathname;
      window.scrollTo(0, 0);
      if (!document.querySelector('[role="dialog"][aria-modal="true"]')) focusContent(true);
    }
  }, [routeKey, route.pathname]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void api.get<{ data: Inbox }>('/notifications', { signal }).then(({ data }) => {
      if (!signal.aborted) setInbox({ unread: data.data.unread, items: data.data.items.slice(0, 5) });
    }).catch(() => { if (!signal.aborted) setInbox(emptyInbox); });
    return () => controller.abort();
  }, [routeKey]);

  useEffect(() => {
    if (!notificationsOpen) return;
    const controller = new AbortController();
    const { signal } = controller;
    setNotificationLoading(true);
    setNotificationError('');
    void api.get<{ data: Inbox }>('/notifications', { signal }).then(({ data }) => {
      if (!signal.aborted) setInbox({ unread: data.data.unread, items: data.data.items.slice(0, 5) });
    }).catch(() => {
      if (signal.aborted) return;
      setInbox(emptyInbox);
      setNotificationError('Unable to load recent notifications.');
    }).finally(() => { if (!signal.aborted) setNotificationLoading(false); });
    return () => controller.abort();
  }, [notificationsOpen]);

  useEffect(() => {
    function outside(event: PointerEvent) {
      if (!(event.target instanceof Node)) return;
      if (!accountAnchor.current?.contains(event.target)) setAccountOpen(false);
      if (!notificationAnchor.current?.contains(event.target)) setNotificationsOpen(false);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, []);

  function resizeSidebar(next: boolean) {
    setCollapsed(next);
    localStorage.setItem('pmo-sidebar-collapsed', String(next));
    setAccountOpen(false);
  }

  function closeNavigation(restore = false) {
    setMenuOpen(false);
    if (restore) requestAnimationFrame(() => menuTrigger.current?.focus());
  }

  useEffect(() => {
    function escape(event: KeyboardEvent) {
      if (event.defaultPrevented || event.key !== 'Escape') return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (menuOpen) closeNavigation(true);
      else if (notificationsOpen) {
        setNotificationsOpen(false);
        notificationAnchor.current?.querySelector('button')?.focus();
      }
    }
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [menuOpen, notificationsOpen]);

  function active(to: string) {
    return route.pathname === to || route.pathname.startsWith(to + '/');
  }

  function clearSession() {
    ['access_token', 'auth_token', 'auth-token', 'user'].forEach(key => localStorage.removeItem(key));
    resetAppearance();
    setProfileOpen(false);
    void navigate('/login', { replace: true });
  }

  async function logout() {
    try { if (localStorage.getItem('access_token')) await api.post('/auth/logout'); }
    catch { /* Local sign-out is still available when the API is offline. */ }
    clearSession();
  }

  // Keep plain hash anchors usable as native links while routing ordinary clicks through the draft guard.
  function followLink(event: MouseEvent<HTMLDivElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (!(anchor instanceof HTMLAnchorElement) || anchor.target || anchor.hasAttribute('download') || !anchor.hash.startsWith('#/') ||
      anchor.origin !== window.location.origin || anchor.pathname !== window.location.pathname || anchor.search !== window.location.search) return;
    event.preventDefault();
    void navigate(anchor.hash.slice(1));
  }

  const pageLabel = navigationGroups.flatMap(group => group.items).find(item => active(item.to))?.label
    ?? (route.pathname.startsWith('/admin/approvals') ? 'Admin approvals' : route.pathname.startsWith('/notifications') ? 'Notifications' : route.pathname === '/demo' ? 'Workspace guide' : 'Workspace');
  const filteredGroups = navigationGroups.map(group=>({...group,items:group.items.filter(item=>matches(group.title+' '+item.label,searchTerm))})).filter(group=>group.items.length);
  const search = <WorkspaceSearch query={searchTerm} onChange={setSearchTerm} canSearchProjects={profile.permissions?.includes('projects.view') === true} link={link} onNavigate={() => { setSearchTerm(''); closeNavigation(); }} />;

  return <div className={compact ? 'app-shell navigation-drawer' : collapsed ? 'app-shell sidebar-collapsed' : 'app-shell'} onClick={followLink}>
    <button type="button" className="workspace-skip-link" inert={compact && menuOpen} onClick={() => focusContent()}>Skip to main content</button>
    <aside id="workspace-navigation" ref={sidebar} inert={compact && !menuOpen}
      onKeyDown={event => {
        if (!compact || !menuOpen || event.defaultPrevented || event.key !== 'Tab') return;
        const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('a[href], button:not(:disabled), input:not(:disabled), [tabindex="0"]'))
          .filter(el => el.tabIndex >= 0 && !el.closest('[hidden], [inert]') && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden');
        const first = controls[0], last = controls[controls.length - 1];
        if (!first || !last) return;
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }}
      onClickCapture={event => {
        // Keep the rail collapsed during navigation; expand for tools that need room.
        if (!compact && collapsed && event.target instanceof Element && event.target.closest('.account-trigger,.create-trigger')) resizeSidebar(false);
      }}
      onFocusCapture={event => {
        if (!compact && collapsed && event.target instanceof HTMLInputElement) resizeSidebar(false);
      }}
      className={menuOpen ? 'app-sidebar sidebar-open' : 'app-sidebar'} aria-label="Primary navigation">
      <div className="app-brand"><span className="brand-symbol">P</span><span>PMO Portal</span>
        {!compact && <button type="button" className="sidebar-resize" aria-controls="workspace-navigation" aria-expanded={!collapsed}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={() => resizeSidebar(!collapsed)}><Icon name="side_panel" purpose="utility" /></button>}
        {compact && <button className="drawer-close" type="button" aria-label="Close navigation" onClick={() => closeNavigation(true)}>
          <Icon name="close" purpose="utility" /></button>}
      </div>
      {(!compact || menuOpen) && search}
      <nav className="sidebar-links" aria-label="PMO modules">
        {!filteredGroups.length && <p role="status" className="nav-category">No matching modules</p>}
        {filteredGroups.map(group => <Fragment key={group.title}>
          {group.title && <p className="nav-category">{group.title}</p>}
          {group.items.map(item => <a key={item.to} href={link(item.to)} title={item.label} aria-label={item.label}
            aria-current={active(item.to) ? 'page' : undefined} onClick={() => { setSearchTerm(''); closeNavigation(compact && route.pathname === item.to); }}>
            <Icon name={item.icon} purpose="navigation" selected={active(item.to)} /><span className="sidebar-item-label">{item.label}</span>
          </a>)}
        </Fragment>)}
      </nav>
      <div className="sidebar-bottom">
        <QuickCreate key={'create-' + routeKey} permissions={profile.permissions} role={role} projectId={projectId} link={link} />
        <a className="sidebar-footer-link" href={link('/demo')} aria-label="Workspace guide" title="Workspace guide" aria-current={active('/demo') ? 'page' : undefined}>
          <Icon name="help_outline" purpose="navigation" selected={active('/demo')} /><span>Workspace guide</span>
        </a>
        <div className="sidebar-account" ref={accountAnchor}
          onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setAccountOpen(false); }}
          onKeyDown={event => {
            if (event.key === 'Escape' && accountOpen) {
              event.stopPropagation();
              setAccountOpen(false);
              accountAnchor.current?.querySelector('button')?.focus();
            }
          }}>
          <button type="button" className="account-trigger" aria-label={'Account menu for ' + userName}
            title={userName} aria-expanded={accountOpen} aria-controls="sidebar-account-options" onClick={() => setAccountOpen(open => !open)}>
            <span className="account-avatar">{profile.avatarDataUrl ? <img src={profile.avatarDataUrl} alt="" /> : userInitials}</span>
            <span className="account-identity"><strong>{userName}</strong><small>{profile.email}</small></span>
            <Icon name="expand_more" purpose="disclosure" selected={accountOpen} />
          </button>
          <div id="sidebar-account-options" className="account-options pmo-popover" hidden={!accountOpen} role="group" aria-label="Account options">
            <button type="button" onClick={() => { setAccountOpen(false); closeNavigation(); setProfileOpen(true); }}>
              <Icon name="badge" />Manage profile</button>
            <button type="button" onClick={logout}><Icon name="logout" />Sign out</button>
          </div>
        </div>
      </div>
    </aside>
    <div className="app-content" ref={contentRegion} tabIndex={-1} inert={compact && menuOpen}>
      <header className="app-topbar">
        <button type="button" ref={menuTrigger} className="menu-toggle" aria-controls="workspace-navigation" aria-expanded={menuOpen}
          aria-label="Toggle navigation" onClick={() => setMenuOpen(true)}>
          <Icon name="menu" purpose="utility" /></button>
        <nav className="workspace-crumb" aria-label="Breadcrumb">
          {canViewWorkflow('/workplace', profile.permissions) && pageLabel !== 'Home' && <><a href={link('/workplace')}><Icon name="home" />Home</a><span aria-hidden="true">/</span></>}
          <span aria-current="page">{pageLabel}</span>
        </nav>
        <div className="topbar-right">
          <Tooltip text="Open the workspace guide.">{props=><a {...props} className="topbar-icon" href={link('/demo')} aria-label="Workspace guide" aria-current={active('/demo') ? 'page' : undefined}><Icon name="help_outline" purpose="utility" selected={active('/demo')} /></a>}</Tooltip>

          <div className="notification-anchor" ref={notificationAnchor}
            onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setNotificationsOpen(false); }}>
            <button type="button" className="notification-shortcut" title="Recent notifications" aria-label="Recent notifications"
              aria-expanded={notificationsOpen} aria-haspopup="dialog" aria-controls={notificationsOpen ? 'workspace-notifications' : undefined}
              aria-describedby={inbox.unread > 0 ? 'workspace-notification-count' : undefined}
              onClick={() => setNotificationsOpen(current => !current)}>
              <Icon name="notifications" purpose="utility" selected={notificationsOpen} />
              {inbox.unread > 0 && <span id="workspace-notification-count" className="notification-count">{inbox.unread > 99 ? '99+' : inbox.unread} unread</span>}
            </button>
            {notificationsOpen && <section id="workspace-notifications" ref={notificationDialog} tabIndex={-1} className="notification-popover pmo-popover" role="dialog" aria-label="Recent notifications">
              <div className="notification-popover-head"><strong>Recent activity</strong><span>{inbox.unread} unread</span></div>
              {notificationError ? <div className="notification-popover-state"><InlineNotice tone="danger">{notificationError}</InlineNotice></div>
                : notificationLoading ? <div className="notification-popover-state"><LoadingState label="Loading updates…"/></div>
                : inbox.items.length === 0 ? <div className="notification-popover-state"><p>No notifications or activity yet.</p></div>
                : <div className="notification-popover-list">{inbox.items.map(item => <article key={item.id}
                  className={item.readAt ? 'notification-popover-item' : 'notification-popover-item unread'}>
                  <strong>{!item.readAt&&<span className="unread-marker" role="img" aria-label="Unread"><Icon name="unread" purpose="unread"/></span>}{notificationLink(item.link)
                    ? <a href={link(item.link)} onClick={() => setNotificationsOpen(false)}>{item.title}</a>
                    : item.title}</strong><p>{item.body}</p><small>{new Date(item.createdAt).toLocaleString()}</small>
                </article>)}</div>}
              <a className="notification-view-all" href={link('/notifications')} onClick={() => setNotificationsOpen(false)}>View details · Notification Center</a>
            </section>}
          </div>

        </div>
      </header>
      {canViewWorkflow(route.pathname, profile.permissions) ? <Outlet context={profile} /> :
        <section className="permission-explainer" role="status">{profile.permissions ? 'You do not have permission to view this workflow.' : 'Loading access…'}</section>}
    </div>
    {profileOpen && <ProfileManagementModal onClose={() => {
      setProfileOpen(false);
      if (compact) requestAnimationFrame(() => menuTrigger.current?.focus());
    }} onUpdated={profileUpdated} onPasswordChanged={clearSession} />}
    {compact && menuOpen && <div className="mobile-backdrop" aria-hidden="true" onClick={() => closeNavigation(true)} />}
  </div>;
}
