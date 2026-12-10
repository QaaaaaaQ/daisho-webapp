import { useEffect, useId, useRef } from 'react';

const paths = {
  home: 'M3 10l9-7 9 7v10H3z M9 20v-6h6v6',
  chat: 'M4 4h16v12H9l-5 4z M8 8h8 M8 12h5',
  history: 'M6 3h9l3 3v15H6z M14 3v4h4 M9 11h6 M9 15h6',
  products: 'M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 4 9-4 M12 11v10',
  operations: 'M3 8h17l-4-4 M21 16H4l4 4',
  masters: 'M4 6h16 M4 12h16 M4 18h16 M8 3v6 M16 9v6 M10 15v6',
  menu: 'M4 6h16 M4 12h16 M4 18h16',
  close: 'M6 6l12 12 M18 6L6 18',
  filter: 'M4 7h16 M7 12h10 M10 17h4',
  download: 'M12 3v12 M8 11l4 4 4-4 M4 16v4h16v-4',
  check: 'M4 5h16v14H4z M8 12l3 3 5-6',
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

export function DetailPanel({ title, onClose, children, footer }) {
  const titleId = useId();
  const ref = useRef(null);
  useEffect(()=>{
    const dialog = ref.current;
    const trigger = document.activeElement;
    const media = window.matchMedia('(max-width: 760px)');
    const sync = ()=>{
      if (dialog.open) dialog.close();
      if (media.matches) dialog.showModal();
      else dialog.show();
    };
    sync();
    media.addEventListener('change',sync);
    return ()=>{
      media.removeEventListener('change',sync);
      if (dialog.open) dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({preventScroll:true});
    };
  },[]);
  return <dialog ref={ref} className="workspace-detail" aria-labelledby={titleId}
    onCancel={event=>{event.preventDefault();onClose();}}
    onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();onClose();}}}>
    <header className="workspace-detail-header">
      <div><span>書類詳細</span><h2 id={titleId}>{title}</h2></div>
      <button type="button" className="workspace-icon-button" aria-label="書類詳細を閉じる" onClick={onClose}>
        <WorkspaceIcon name="close"/>
      </button>
    </header>
    <div className="workspace-detail-content">{children}</div>
    {footer&&<footer className="workspace-detail-footer">{footer}</footer>}
  </dialog>;
}
