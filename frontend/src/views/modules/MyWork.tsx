import { InlineNotice, LoadingState } from '../../components/Feedback';
import { reviewArea, reviewPath } from '../../utils/reviewNavigation';
import { useWorkRequests } from './useWorkRequests';

type ReviewScope = 'CHECK' | 'MINE';

function label(value: string) {
  return value.toLowerCase().replaceAll('_', ' ').replace(/^./, char => char.toUpperCase());
}

export function MyWork({ userId, resolveLink }: { userId?: string; resolveLink: (path: string, scope: ReviewScope) => string }) {
  const { checking, returned, waiting, completed, loading, error, refresh } = useWorkRequests(userId);
  const queues = [
    { title: 'Needs my review', items: checking, empty: 'No requests need your review.', scope: 'CHECK' },
    { title: 'Returned to me', items: returned, empty: 'No requests have been sent back to you.', scope: 'MINE' },
    { title: 'Waiting for approval', items: waiting, empty: 'You have no pending requests.', scope: 'MINE' },
    { title: 'My requests', items: completed, empty: 'Completed requests will appear here.', scope: 'MINE' },
  ] as const;

  return (
    <main className="operational-page personal-work">
      <header className="operational-heading">
        <div>
          <h1>My work</h1>
          <p>Track what you submitted and find requests you can review.</p>
        </div>
        <button type="button" className="pmo-control quiet" disabled={loading} onClick={refresh}>Refresh</button>
      </header>
      {loading && <LoadingState label="Loading your work…" />}
      {error && <InlineNotice tone="danger">Could not refresh your requests. Try again.</InlineNotice>}
      <div className="personal-queues">
        {queues.map(queue => (
          <section key={queue.title} className="review-card personal-queue">
            <h2>{queue.title}</h2>
            {!loading && !error && queue.items.length === 0 && <p>{queue.empty}</p>}
            <ul className="personal-list">
              {queue.items.map(item => (
                <li key={item.id}>
                  <a href={resolveLink(reviewPath(item), queue.scope)}>
                    <strong>{item.summary}</strong>
                    <span className="record-state" data-state={item.status}>{label(item.status)}</span>
                  </a>
                  <small>{label(reviewArea(item.kind))} · {new Date(item.createdAt).toLocaleDateString()}</small>
                  {item.approvalDueAt&&<small style={item.approvalOverdue?{color:'var(--pmo-danger)',fontWeight:600}:undefined}>{item.approvalOverdue?'SLA overdue':'Review due'} · {new Date(item.approvalDueAt).toLocaleDateString()}</small>}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </main>
  );
}
