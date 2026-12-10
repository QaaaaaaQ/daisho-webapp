import { useEffect, useId, useRef } from 'react';

import { WorkspaceIcon } from '../design-system/components.jsx';
export { WorkspaceIcon, WorkspaceNotice } from '../design-system/components.jsx';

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
