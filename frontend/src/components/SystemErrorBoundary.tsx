import { useEffect } from 'react';
import { isRouteErrorResponse, useRouteError } from 'react-router';
import { ErrorPromptDialog } from './ErrorPromptDialog';
import { Icon } from './Icon';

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
    <main>
      <ErrorPromptDialog pageHeading title="We couldn’t load this page"
        message="Something interrupted this part of the workspace. Try again, or return to the workspace and continue from there."
        actions={<>
          <button type="button" className="pmo-control primary" onClick={reload}><Icon name="refresh" />Try again</button>
          <button type="button" className="pmo-control quiet" onClick={returnToWorkspace}>Return to workspace</button>
        </>}>
        {import.meta.env.DEV && <details className="error-prompt-details">
          <summary>Technical details</summary>
          <code>{details}</code>
        </details>}
      </ErrorPromptDialog>
    </main>
  );
}
