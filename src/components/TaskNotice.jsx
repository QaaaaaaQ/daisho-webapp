import {useEffect} from 'react';
import {WorkspaceIcon,WorkspaceNotice} from '../design-system/components.jsx';

// Only ordinary successes expire. Recovery actions must stay available.
export function TaskNotice({notice,clear,children}) {
  useEffect(()=>{
    if(notice?.tone!=='success'||notice.persistent)return;
    const timer=setTimeout(()=>clear(null),5000);
    return ()=>clearTimeout(timer);
  },[notice,clear]);
  if(!notice)return null;
  return <WorkspaceNotice tone={notice.tone}>
    <div className="task-copy">
      <span>{notice.text}</span>
      {notice.detail&&<details><summary>詳細</summary>{notice.detail}</details>}
      {children}
    </div>
    {!notice.locked&&<button type="button" className="workspace-icon-button" aria-label="通知を閉じる"
      onClick={()=>clear(null)}><WorkspaceIcon name="close"/></button>}
  </WorkspaceNotice>;
}
