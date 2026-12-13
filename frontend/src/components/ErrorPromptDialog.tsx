import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { Icon } from './Icon';
import './ErrorPromptDialog.css';

interface Props {
  title: string;
  message: string;
  items?: readonly string[];
  actions: ReactNode;
  onDismiss?: () => void;
  pageHeading?: boolean;
  children?: ReactNode;
}

export function ErrorPromptDialog({ title, message, items, actions, onDismiss, pageHeading, children }: Props) {
  const headingId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const Heading = pageHeading ? 'h1' : 'h2';

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog ref={dialogRef} className="error-prompt-dialog" role="alertdialog" aria-modal="true"
      aria-labelledby={headingId} aria-describedby={descriptionId}
      onCancel={event => { event.preventDefault(); onDismiss?.(); }}>
      <div className="error-prompt-icon" aria-hidden="true"><Icon name="warning_amber" purpose="status" /></div>
      <div className="error-prompt-copy">
        <Heading id={headingId}>{title}</Heading>
        <div id={descriptionId} className="error-prompt-description">
          <p>{message}</p>
          {items?.length ? <ul>{items.map(item => <li key={item}>{item}</li>)}</ul> : null}
        </div>
      </div>
      <div className="error-prompt-actions">{actions}</div>
      {children}
    </dialog>
  );
}
