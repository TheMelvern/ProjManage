import { Icon as AstryxIcon, type IconType } from '@astryxdesign/core/Icon';
import {
  ArrowLeft, ArrowRight, Bell, BellRing, Bookmark, CalendarCheck,
  CalendarDays, ChartNoAxesCombined, Check, ChevronDown, ChevronLeft, ChevronRight,
  ChevronUp, Circle, CircleCheck, CircleHelp, CirclePlus, ClipboardCheck, Clock,
  Download, Eye, EyeOff, FileChartColumn, FilePlus2, FileText,
  FilterX, Flag, Folder, FolderOpen, FolderPlus, Hourglass,
  House, IdCard, Info, Kanban, LayoutDashboard, ListChecks,
  LockKeyhole, LockKeyholeOpen, LogOut, Mail, Maximize, Menu,
  Minimize, MonitorSmartphone, Moon, PanelLeft, Pencil, Plus,
  ReceiptText, RefreshCw, Save, Search, Shield, ShieldCheck,
  SlidersHorizontal, Sun, Trash2, TriangleAlert, UserRound, UserRoundPlus,
  UsersRound, X,
} from 'lucide-react';

/**
 * Canonical portal icon vocabulary. Astryx Neutral uses Lucide artwork; direct
 * component mode is Astryx's supported extension for application-specific names.
 * Keep glyph imports here so all routes share one renderer without eagerly
 * importing the full Neutral theme or registering a second global theme.
 */
const iconGlyphs = {
  person_outline: UserRound,
  person_add: UserRoundPlus,
  side_panel: PanelLeft,
  help_outline: CircleHelp,
  add: Plus,
  add_circle: CirclePlus,
  add_task: FilePlus2,
  admin_panel_settings: ShieldCheck,
  arrow_back: ArrowLeft,
  arrow_forward: ArrowRight,
  assignment_ind: ClipboardCheck,
  badge: IdCard,
  calendar_month: CalendarDays,
  delete: Trash2,
  edit: Pencil,
  check: Check,
  checklist: ListChecks,
  chevron_left: ChevronLeft,
  chevron_right: ChevronRight,
  close: X,
  create_new_folder: FolderPlus,
  dark_mode: Moon,
  dashboard: LayoutDashboard,
  delivery: Kanban,
  description: FileText,
  devices: MonitorSmartphone,
  download: Download,
  event_available: CalendarCheck,
  event_note: CalendarDays,
  expand_less: ChevronUp,
  expand_more: ChevronDown,
  fact_check: ClipboardCheck,
  filter_list_off: FilterX,
  flag: Flag,
  folder: Folder,
  folder_open: FolderOpen,
  groups: UsersRound,
  home: House,
  hourglass_empty: Hourglass,
  info: Info,
  light_mode: Sun,
  lock: LockKeyhole,
  lock_open: LockKeyholeOpen,
  lock_outline: LockKeyhole,
  logout: LogOut,
  mail: Mail,
  menu: Menu,
  monitoring: ChartNoAxesCombined,
  notifications: Bell,
  notifications_active: BellRing,
  policy: Shield,
  receipt_long: ReceiptText,
  refresh: RefreshCw,
  save: Save,
  schedule: Clock,
  search: Search,
  shield_lock: ShieldCheck,
  summarize: FileChartColumn,
  task_alt: CircleCheck,
  tune: SlidersHorizontal,
  verified_user: ShieldCheck,
  visibility: Eye,
  visibility_off: EyeOff,
  warning_amber: TriangleAlert,
  bookmark: Bookmark,
  fullscreen: Maximize,
  fullscreen_exit: Minimize,
  unread: Circle,
} satisfies Record<string, IconType>;

export const ICON_NAMES: readonly string[] = Object.freeze(Object.keys(iconGlyphs));

export function Icon({ name, className = '', selected = false }: { name: string; className?: string; selected?: boolean }) {
  const known = Object.prototype.hasOwnProperty.call(iconGlyphs, name);
  const glyph = known ? iconGlyphs[name as keyof typeof iconGlyphs] : CircleHelp;
  return <span className={className ? 'pmo-icon ' + className : 'pmo-icon'}
    aria-hidden="true" data-icon={name} data-icon-selected={selected || undefined}
    data-icon-missing={known ? undefined : name}>
    <AstryxIcon icon={glyph} color="inherit" focusable="false" strokeWidth={2}
      fill={name === 'unread' ? 'currentColor' : 'none'} data-icon-renderer="astryx" />
  </span>;
}
