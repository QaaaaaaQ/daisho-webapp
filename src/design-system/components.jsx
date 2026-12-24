import { useId } from 'react';

const paths = {
  home: 'M3 10l9-7 9 7v10H3z M9 20v-6h6v6',
  chat: 'M4 4h16v12H9l-5 4z M8 8h8 M8 12h5',
  history: 'M6 3h9l3 3v15H6z M14 3v4h4 M9 11h6 M9 15h6',
  products: 'M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 4 9-4 M12 11v10',
  approvals: 'M12 3l8 3v6c0 4-4 8-8 10-4-2-8-6-8-10V6z M8 12l3 3 5-6',
  stocktake: 'M9 5H5v16h14V5h-4 M9 3h6v4H9z M8 13l3 3 5-6',
  operations: 'M3 8h17l-4-4 M21 16H4l4 4',
  masters: 'M4 6h16 M4 12h16 M4 18h16 M8 3v6 M16 9v6 M10 15v6',
  menu: 'M4 6h16 M4 12h16 M4 18h16',
  close: 'M6 6l12 12 M18 6L6 18',
  filter: 'M4 7h16 M7 12h10 M10 17h4',
  download: 'M12 3v12 M8 11l4 4 4-4 M4 16v4h16v-4',
  check: 'M4 5h16v14H4z M8 12l3 3 5-6',
  arrow: 'M5 12h14 M13 6l6 6-6 6',
};

export function WorkspaceIcon({ name }) {
  return <svg className="workspace-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={paths[name]}/>
  </svg>;
}

export function WorkspaceNotice({ tone = 'info', children }) {
  return <div className={`workspace-notice is-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>{children}</div>;
}

export function WorkspaceButton({ type = 'button', variant = 'secondary', className = '', ...props }) {
  return <button {...props} type={type} className={`workspace-button is-${variant} ${className}`.trim()}/>;
}

export function WorkspaceField({ label, children, className = '' }) {
  return <label className={`workspace-field ${className}`.trim()}>
    <span>{label}</span>{children}
  </label>;
}

export function WorkspaceSection({ title, description, actions, children }) {
  const titleId = useId();
  return <section className="workspace-section" aria-labelledby={titleId}>
    <header className="workspace-section-header">
      <div>
        <h2 id={titleId}>{title}</h2>
        {description&&<p>{description}</p>}
      </div>
      {actions}
    </header>
    {children}
  </section>;
}

export function WorkspaceBadge({ tone = 'neutral', children }) {
  return <span className={`workspace-badge is-${tone}`}>{children}</span>;
}

export function WorkspaceEmpty({ children, actions }) {
  return <div className="workspace-empty">
    <p role="status">{children}</p>
    {actions}
  </div>;
}
