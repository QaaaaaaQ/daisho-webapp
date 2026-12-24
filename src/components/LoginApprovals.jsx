import {useEffect,useState} from 'react';
import {WorkspaceNotice} from '../design-system/components.jsx';

const labels={pending:'承認待ち',employee:'一般スタッフ',admin:'管理者',blocked:'利用停止'};
export default function LoginApprovals({db,ownerId}) {
  const [users,setUsers]=useState([]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  async function refresh(user,next) {
    if(busy)return;
    if(user&&!window.confirm(user.email+' を「'+labels[next]+'」に変更しますか？'))return;
    setBusy(true);setError('');setMessage('');
    try {
      if(user){
        await db.setUserRole(user.user_id,next);
        setMessage(user.email+' を「'+labels[next]+'」に変更しました。');
      }
      setUsers(await db.listUsers());
    } catch(e){setError(e.message);}
    finally{setBusy(false);}
  }
  useEffect(()=>{refresh();},[]);
  return <section className="master-view" aria-label="ログイン承認">
    <div className="master-toolbar">
      <strong>承認待ち {users.filter(u=>u.role==='pending').length}件</strong>
      <button className="workspace-button" disabled={busy} onClick={()=>refresh()}>再読込</button>
    </div>
    <div className="master-filter-row">初回のGoogle認証後に表示されます。メールアドレスを確認してから承認してください。</div>
    {busy&&<WorkspaceNotice>確認中…</WorkspaceNotice>}
    {message&&<WorkspaceNotice tone="success">{message}</WorkspaceNotice>}
    {error&&<WorkspaceNotice tone="error">{error}</WorkspaceNotice>}
    <div className="master-scroll">
      {Object.entries(labels).map(([role,title])=>{
        const group=users.filter(u=>u.role===role);
        if(!group.length)return null;
        return <section key={role}>
          <h2 style={{margin:0,padding:'8px 16px',background:'var(--subtle)',fontSize:13}}>{title} · {group.length}</h2>
          {group.map(u=><div key={u.user_id} className="master-toolbar" style={{paddingBlock:12}}>
            <strong style={{overflowWrap:'anywhere',marginRight:'auto',fontSize:14}}>{u.email}</strong>
            {u.user_id===ownerId?<span>オーナー</span>:<>
              {role==='pending'||role==='blocked'?
                <button className="workspace-button is-primary" disabled={busy} onClick={()=>refresh(u,'employee')}>スタッフとして承認</button>:
                <select aria-label={u.email+' の権限'} className="workspace-input" disabled={busy} value={role} onChange={e=>refresh(u,e.target.value)}>
                  <option value="employee">一般スタッフ</option><option value="admin">管理者</option>
                </select>}
              {role!=='blocked'&&<button className="workspace-button is-danger" disabled={busy} onClick={()=>refresh(u,'blocked')}>{role==='pending'?'却下':'利用停止'}</button>}
            </>}
          </div>)}
        </section>;
      })}
    </div>
  </section>;
}
