const paths: Readonly<Partial<Record<string, string>>> = {
  person_outline: 'M15.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2',
  person_add: 'M13.5 7.4a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM15.5 3.5a4 4 0 0 1 0 7.8M2 21v-2a4 4 0 0 1 4-4h7M19 14.8v6.4m-3.2-3.2h6.4',
  side_panel: 'M4 4h16v16H4zM9 4v16',
  help_outline: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-12-2a3 3 0 1 1 5 2.2c-1.2.8-2 1.1-2 2.8m0 2v.1',
  add: 'M12 5v14M5 12h14',
  add_circle: 'M12 8v8m-4-4h8M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  add_task: 'M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h7m0-18 5 5m-5-5v5h5m0 4v8m-4-4h8',
  admin_panel_settings: 'M12 3 4.5 6v5.5c0 4.5 2.8 7.5 7.5 9.5 4.7-2 7.5-5 7.5-9.5V6L12 3Zm-2.5 9 1.7 1.7 3.3-3.4',
  arrow_back: 'M19 12H5m6-6-6 6 6 6',
  arrow_forward: 'M5 12h14m-6-6 6 6-6 6',
  assignment_ind: 'M9 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3M9 5V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1Zm0 11 2 2 4-4',
  badge: 'M8 5H5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3M9 5V3h6v2m-1 6h4m-4 4h4m-7-4a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm-5 6a3 3 0 0 1 6 0',
  calendar_month: 'M7 3v4m10-4v4M4 10h16M6 5h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm2 9h.01m3.99 0h.01m3.99 0h.01M8 17h.01m3.99 0h.01',
  delete: 'M4 7h16M9 7V4h6v3m3 0-.8 12a1 1 0 0 1-1 .9H7.8a1 1 0 0 1-1-.9L6 7m4 4v5m4-5v5',
  edit: 'm14.5 5.5 4 4M4 20l4.5-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20Z',
  check: 'm5 12 4 4L19 6',
  checklist: 'm3 6 2 2 4-4m3 3h9M3 16l2 2 4-4m3 3h9',
  chevron_left: 'm15 6-6 6 6 6',
  chevron_right: 'm9 6 6 6-6 6',
  close: 'm6 6 12 12M18 6 6 18',
  create_new_folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Zm9 3v6m-3-3h6',
  dark_mode: 'M20.5 14A8.5 8.5 0 0 1 10 3.5 8.7 8.7 0 1 0 20.5 14Z',
  dashboard: 'M4 6a2 2 0 0 1 2-2h4v7H4V6Zm10-2h4a2 2 0 0 1 2 2v5h-6V4ZM4 15h6v5H6a2 2 0 0 1-2-2v-3Zm10 0h6v3a2 2 0 0 1-2 2h-4v-5Z',
  delivery: 'M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm4 0v14m6-14v14M5.5 9h1m5 0h1m5 0h1',
  description: 'M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10l-7-7Zm0 0v7h7M8 14h8m-8 3h5',
  devices: 'M13 17H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2M8 21h4m-2-4v4m7-11h4a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1Z',
  download: 'M12 3v12m-4-4 4 4 4-4M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3',
  event_available: 'M7 3v4m10-4v4M4 10h16M6 5h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm3 10 2 2 4-4',
  event_note: 'M7 3v4m10-4v4M4 10h16M6 5h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm2 9h8m-8 3h5',
  expand_less: 'm6 15 6-6 6 6',
  expand_more: 'm6 9 6 6 6-6',
  fact_check: 'M9 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3M9 5V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1Zm-1 9 3 3 5-5',
  filter_list_off: 'M4 6h16M7 11h10m-7 5h4M3 3l18 18',
  flag: 'M4 22V3m0 1h8l2 2h6v10h-6l-2-2H4',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z',
  folder_open: 'M4 18V7a2 2 0 0 1 2-2h3l2 2h7a2 2 0 0 1 2 2v2M4 18l2.4-6a2 2 0 0 1 1.9-1.2H20a1 1 0 0 1 .9 1.4l-2.2 5.4a2 2 0 0 1-1.9 1.3H5a1 1 0 0 1-1-1Z',
  groups: 'M16 18v-1a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v1m16 0v-1a4 4 0 0 0-3-3.9M13 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm3-3a3 3 0 0 1 0 6',
  home: 'm3 11 9-7 9 7m-2-1.5V19H5V9.5m5 9.5v-6h4v6',
  hourglass_empty: 'M6 3h12M6 21h12M8 3v4c0 2 1 3 4 5 3-2 4-3 4-5V3M8 21v-4c0-2 1-3 4-5 3 2 4 3 4 5v4',
  info: 'M12 17v-5m0-4h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  light_mode: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19m0-14-1.4 1.4M6.4 17.6 5 19m11-7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  lock: 'M7 10V7a5 5 0 0 1 10 0v3m-5 5v2M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z',
  lock_open: 'M7 10V7a5 5 0 0 1 9.4-2.4M12 15v2M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z',
  lock_outline: 'M7 10V7a5 5 0 0 1 10 0v3m-5 5v2M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z',
  logout: 'M10 5H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h4m0-7h10m-4-4 4 4-4 4',
  mail: 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Zm0 1 9 6 9-6',
  menu: 'M4.5 7h15m-15 5h15m-15 5h10',
  monitoring: 'M4 4v15a1 1 0 0 0 1 1h15M8 16l4-5 3 2 5-6',
  notifications: 'M4.5 17.5h15l-1.5-2.2V10a6 6 0 0 0-12 0v5.3l-1.5 2.2ZM10 20a2 2 0 0 0 4 0',
  notifications_active: 'M5 17.5h14l-1.5-2.2V10a5.5 5.5 0 0 0-11 0v5.3L5 17.5ZM10 20a2 2 0 0 0 4 0M4 8l1-2m15 2-1-2',
  policy: 'M12 3 4.5 6v5.5c0 4.5 2.8 7.5 7.5 9.5 4.7-2 7.5-5 7.5-9.5V6L12 3Zm-2.5 7h5m-5 4h3',
  receipt_long: 'M6 4h12v17l-3-2-3 2-3-2-3 2V4Zm3 5h6m-6 4h6m-6 3h3',
  refresh: 'M20 12a8 8 0 1 1-2.4-5.7L20 9m0-5v5h-5',
  save: 'M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2ZM7 3v5h8V3M7 21v-8h10v8',
  schedule: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9-5v5l3 2',
  search: 'm19.5 19.5-4-4M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Z',
  shield_lock: 'M12 3 4.5 6v5.5c0 4.5 2.8 7.5 7.5 9.5 4.7-2 7.5-5 7.5-9.5V6L12 3Zm-2.5 9h5v4h-5v-4Zm1-1v-1a1.5 1.5 0 0 1 3 0v1',
  summarize: 'M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10l-7-7Zm0 0v7h7m-12 7v-3m4 3v-4m4 4v-2',
  task_alt: 'M20.5 11v1a8.5 8.5 0 1 1-4.5-7.5M8 12l3 3 9-9',
  tune: 'M4 6h5m4 0h7M4 12h10m4 0h2M4 18h2m4 0h10M9 4v4m5 2v4M6 16v4',
  verified_user: 'M12 3 4.5 6v5.5c0 4.5 2.8 7.5 7.5 9.5 4.7-2 7.5-5 7.5-9.5V6L12 3Zm-2.5 9 1.7 1.7 3.3-3.4',
  visibility: 'M2.5 12s3.4-6 9.5-6 9.5 6 9.5 6-3.4 6-9.5 6-9.5-6-9.5-6Zm12 0a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
  visibility_off: 'M3 3l18 18M10 6.2c.7-.1 1.3-.2 2-.2 6.1 0 9.5 6 9.5 6a15 15 0 0 1-3 3.5m-3 1.9A10 10 0 0 1 12 18c-6.1 0-9.5-6-9.5-6A15 15 0 0 1 6 8.2',
  warning_amber: 'M10.4 4.8a1.8 1.8 0 0 1 3.2 0l7 12.5a1.8 1.8 0 0 1-1.6 2.7H5a1.8 1.8 0 0 1-1.6-2.7l7-12.5ZM12 9v4m0 3h.01',
};

// Cutouts keep the selected silhouettes legible on both light and dark themes.
const filledPaths: Readonly<Partial<Record<string, string>>> = {
  home: 'M10.7 3.8a2 2 0 0 1 2.6 0l7 5.9a1.5 1.5 0 0 1 .5 1.1v7.5a2 2 0 0 1-2 2H5.2a2 2 0 0 1-2-2v-7.5a1.5 1.5 0 0 1 .5-1.1l7-5.9ZM10 20.3h4v-5.2a1 1 0 0 0-1-1h-2a1 1 0 0 0-1 1v5.2Z',
  assignment_ind: 'M9 3h6a1.5 1.5 0 0 1 1.5 1.5V5h2a2.5 2.5 0 0 1 2.5 2.5v11a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18.5v-11A2.5 2.5 0 0 1 5.5 5h2v-.5A1.5 1.5 0 0 1 9 3Zm.5 2v1h5V5h-5Zm4.9 5.8-3.6 3.6-1.6-1.6-1.3 1.3 2.9 2.9 4.9-4.9-1.3-1.3Z',
  delivery: 'M5.5 4h13A2.5 2.5 0 0 1 21 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-11A2.5 2.5 0 0 1 5.5 4ZM8 6v12h1.6V6H8Zm6.4 0v12H16V6h-1.6ZM5 9v2h2V9H5Zm5.8 0v2h2.4V9h-2.4ZM17 9v2h2V9h-2Z',
  groups: 'M13.5 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM4 19v-1a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v1a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1Zm12-14a3 3 0 0 1 0 6c.9-1.7.9-4.3 0-6Zm.8 8a4.5 4.5 0 0 1 4.2 4.5V19a1 1 0 0 1-1 1h-2.3c.6-2.5 0-5-1-7Z',
  admin_panel_settings: 'M11.4 3.2a1.6 1.6 0 0 1 1.2 0l6.7 2.6c.7.3 1.2 1 1.2 1.7v4.2c0 4.4-2.8 7.6-7.8 9.8a1.7 1.7 0 0 1-1.4 0C6.3 19.3 3.5 16.1 3.5 11.7V7.5c0-.7.5-1.4 1.2-1.7l6.7-2.6Zm3.5 5.8-3.7 3.7-1.7-1.7-1.3 1.3 3 3 5-5-1.3-1.3Z',
};

export function Icon({ name, className = '', selected = false }: { name: string; className?: string; selected?: boolean }) {
  const filled = selected ? filledPaths[name] : undefined;
  const outline = paths[name];
  return <span className={className ? 'pmo-icon ' + className : 'pmo-icon'} aria-hidden="true">
    {(filled || outline) && <svg viewBox="0 0 24 24" focusable="false" data-variant={filled ? 'filled' : 'outline'}>
      {filled ? <path d={filled} fill="currentColor" fillRule="evenodd" />
        : <path d={outline} fill="none" stroke="currentColor" strokeWidth={1.65} strokeLinecap="round" strokeLinejoin="round" />}
    </svg>}
  </span>;
}
