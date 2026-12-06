export function Loading({ children }: { children: string }) {
  return (
    <span className="loading">
      <span className="loading__bar" aria-hidden="true" />
      {children}
    </span>
  );
}

export function WarningList({ warnings, title }: { warnings: string[]; title?: string }) {
  if (!warnings.length) return null;
  return (
    <div className="notice notice--warn" role="note">
      {title && <strong>{title}</strong>}
      <ul>{warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
    </div>
  );
}
