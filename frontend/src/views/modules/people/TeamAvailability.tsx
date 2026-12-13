import { InlineNotice, LoadingState, StatusBadge } from '../../../components/Feedback';
import { EmptyState } from '../../../components/EmptyState';
import { ModuleTabs } from '../ModuleTabs';
import { ActionButton } from '../../../components/ActionButton';
import { CalendarMonthView, useCalendarMonthView } from '../../../components/CalendarMonthView';
import { useEffect, useState } from 'react';
import { isAxiosError } from 'axios';
import api from '../../../api/axiosConfig';
import './TeamAvailability.css';

interface Absence {
  id: string;
  employeeId: string;
  employeeName: string;
  type: string;
  startDate: string;
  endDate: string;
  dayType?:'FULL'|'AM'|'PM';
  workingDates?:string[];
}

function initials(name: string) {
  return (name.trim() || '?').split(/\s+/).slice(0, 2).map(word => word[0].toUpperCase()).join('');
}

function absentOn(record:Absence,key:string){
  if(record.workingDates)return record.workingDates.includes(key);
  const weekday=new Date(key+'T00:00:00Z').getUTCDay();
  return weekday!==0&&weekday!==6&&record.startDate<=key&&record.endDate>=key;
}
function countConflicts(records: Absence[],dates:string[]) {
  let count = 0;
  for (const [index, first] of records.entries()) {
    for (let other = index + 1; other < records.length; other++) {
      const second = records[other];
      const opposite=(first.dayType==='AM'&&second.dayType==='PM')||(first.dayType==='PM'&&second.dayType==='AM');
      if(first.employeeId!==second.employeeId&&!opposite&&dates.some(day=>absentOn(first,day)&&absentOn(second,day)))count++;
    }
  }
  return count;
}
function session(item:Absence){return item.dayType==='AM'?' (AM)':item.dayType==='PM'?' (PM)':'';}

export function TeamAvailability() {
  const calendar = useCalendarMonthView();
  const [records, setRecords] = useState<Absence[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const monthDates = calendar.days.filter(day => !day.isOutside).map(day => day.iso);
  const start = monthDates[0];
  const end = monthDates[monthDates.length - 1];
  const monthly = records?.filter(item => item.startDate <= end && item.endDate >= start && monthDates.some(day => absentOn(item, day))) ?? [];

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setError('');
    async function load() {
      try {
        const response = await api.get<{ data: Absence[] }>('/leave/team', { signal });
        if (!signal.aborted) setRecords(response.data.data);
      } catch (failure) {
        if (signal.aborted) return;
        const message = isAxiosError<{ message?: string | string[] }>(failure) ? failure.response?.data?.message : undefined;
        setError((Array.isArray(message) ? message.join(', ') : message) ||
          (failure instanceof Error ? failure.message : 'Unable to load approved absences.'));
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [revision]);

  return (
    <main className="availability operational-page">
      <header className="head operational-heading"><div><h1>Team Leave Calendar</h1>
        <p>Approved absences across the organization, available to authorized project and people managers.</p></div>
      </header>
      <ModuleTabs />
      {error && <InlineNotice tone="danger">{error}</InlineNotice>}
      <section className="pmo-metrics calendar-summary" aria-label="Coverage summary">
        <article className="pmo-metric"><small>Approved leave records</small><strong>{records?.length ?? '\u2014'}</strong></article>
        <article className="pmo-metric"><small>People away this month</small><strong>{records ? new Set(monthly.map(item => item.employeeId)).size : '\u2014'}</strong></article>
        <article className="pmo-metric"><small>Team coverage conflicts</small><strong>{records ? countConflicts(monthly,monthDates) : '\u2014'}</strong></article>
      </section>
      <section className="card">
        <CalendarMonthView calendar={calendar} ariaLabel="Monthly team leave calendar" scrollClassName="calendar-scroll month-grid" showGrid={Boolean(records)}
          actions={<ActionButton disabled={loading} onClick={() => setRevision(current => current + 1)}>Refresh</ActionButton>}
          renderDay={day => {
            const events = monthly.filter(item => absentOn(item, day.iso));
            return <>
              {events.slice(0, 3).map(item => <span key={item.id} className="pmo-calendar-event" title={item.employeeName + ' · ' + item.type + session(item)}>
                <span className="pmo-calendar-event-avatar">{initials(item.employeeName)}</span>
                <span className="pmo-calendar-event-label">{item.employeeName}{session(item)}</span>
              </span>)}
              {events.length > 3 && <small className="pmo-calendar-event-more">+{events.length - 3} more</small>}
            </>;
          }}>
          {loading && <LoadingState label={records ? 'Refreshing approved absences…' : 'Loading approved absences…'}/>}
        </CalendarMonthView>
      </section>
      <section className="card calendar-agenda">
        <div className="calendar-agenda-heading"><h2><span className="agenda-name">Agenda {'\u00b7'} </span>Absences this month</h2>
          {records && <span>{monthly.length} {monthly.length === 1 ? 'record' : 'records'}</span>}
        </div>
        {records && monthly.length === 0 && !loading && !error && <EmptyState icon="calendar_month" title="No approved leave this month" />}
        {monthly.length > 0 && <div className="absence-list">{monthly.map(item => <article key={item.id}>
          <span className="avatar">{initials(item.employeeName)}</span>
          <div><strong>{item.employeeName}</strong><small>{item.type}{session(item)} {'\u00b7'} {item.startDate} to {item.endDate}</small></div>
          <StatusBadge tone="success" icon="task_alt">Approved</StatusBadge>
        </article>)}</div>}
      </section>
    </main>
  );
}
