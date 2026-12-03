export function fieldErrorProps(fieldId: string, message?: string) {
  return {
    id: fieldId,
    'aria-invalid': message ? true : undefined,
    'aria-describedby': message ? fieldId + '-error' : undefined,
  };
}

export function FieldError({ fieldId, message }: { fieldId: string; message?: string }) {
  if (!message) return null;
  return <span className="pmo-field-error" id={fieldId + '-error'}>{message}</span>;
}
