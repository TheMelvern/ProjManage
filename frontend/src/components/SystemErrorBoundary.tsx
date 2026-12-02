import { useEffect, useId } from 'react';
import { isRouteErrorResponse, useRouteError } from 'react-router';
import { Icon } from './Icon';
import './SystemErrorBoundary.css';

function describeRouteError(error: unknown) {
  if (isRouteErrorResponse(error)) {
    const detail = typeof error.data === 'string' ? error.data : error.statusText;
    return [String(error.status), detail].filter(Boolean).join(' · ');
  }
  if (error instanceof Error) return error.message;
  return 'An unexpected application error occurred.';
}

export function SystemErrorBoundary() {
  const error = useRouteError();
  const heading = useId();
  const details = describeRouteError(error);

  useEffect(() => {
    console.error('PMO Portal route error', error);
  }, [error]);

  const reload = () => window.location.reload();
  const returnToWorkspace = () => {
    const base = window.location.href.split('#')[0];
    window.location.assign(base + '#/workplace');
  };

  return (
    <main className="system-error-screen">
      <section className="system-error-dialog" role="alertdialog" aria-modal="true" aria-labelledby={heading}>
        <div className="system-error-icon" aria-hidden="true"><Icon name="warning_amber" /></div>
        <div className="system-error-copy">
          <p className="system-error-eyebrow">PMO PORTAL</p>
          <h1 id={heading}>We couldn’t load this page</h1>
          <p>Something interrupted this part of the workspace. Try again, or return to the workspace and continue from there.</p>
        </div>
        <div className="system-error-actions">
          <button type="button" className="pmo-control primary" onClick={reload}><Icon name="refresh" />Try again</button>
          <button type="button" className="pmo-control quiet" onClick={returnToWorkspace}>Return to workspace</button>
        </div>
        {import.meta.env.DEV && <details className="system-error-details">
          <summary>Technical details</summary>
          <code>{details}</code>
        </details>}
      </section>
    </main>
  );
}
