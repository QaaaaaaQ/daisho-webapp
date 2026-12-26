import {SortHeading,SortPicker,useSort,useCellFilters} from './WorkspaceTable.jsx';
import {sortDisplay} from '../lib/table-layout.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { inputEventLabels } from '../lib/input-events.js';
import {
  WorkspaceBadge, WorkspaceButton, WorkspaceEmpty, WorkspaceField, WorkspaceNotice, WorkspaceSection,
} from '../design-system/components.jsx';

const emptyFilter = {actorId:'',docType:'',from:'',to:''};
const labels={created_at:'日時',actor_email:'担当者',doc_type:'書類',event_type:'結果',issue_code:'理由',field_name:'項目',doc_no:'書類番号'};
const headings=Object.entries(labels);
const classes={created_at:'event-time',actor_email:'event-actor',event_type:'event-result',issue_code:'event-reason'};
function read(row,key){
  if(key==='created_at')return new Date(row.created_at).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'});
  if(key==='event_type')return row.event_type==='saved'?'保存':'エラー';
  if(key==='issue_code')return inputEventLabels[row.issue_code]||row.issue_code;
  return row[key];
}
const types = ['請求書','領収書','納品書','見積書','不明'];

export function InputEventsPanel({ db }) {
  const [users,setUsers] = useState([]);
  const [rows,setRows] = useState([]);
  const {order,sort}=useSort();
  const cells=useCellFilters(labels,read);
  const shown=sortDisplay(rows.filter(cells.matches),order,(row,key)=>key==='created_at'?Date.parse(row.created_at):read(row,key));
  const [filter,setFilter] = useState(emptyFilter);
  const [applied,setApplied] = useState(emptyFilter);
  const [error,setError] = useState('');
  const [usersError,setUsersError] = useState(false);
  const [busy,setBusy] = useState(true);
  const request = useRef(0);
  const requestedFilter = useRef(emptyFilter);

  const load = useCallback(async next=>{
    const sequence = ++request.current;
    requestedFilter.current = next;
    setBusy(true);
    setError('');
    try {
      const results = await db.listInputEvents(next);
      if (sequence!==request.current) return;
      setRows(results);
      setApplied(next);
    } catch (failure) {
      if (sequence===request.current) setError(failure.message||'通信エラー');
    } finally {
      if (sequence===request.current) setBusy(false);
    }
  },[db]);

  useEffect(()=>{
    let active = true;
    db.listUsers().then(result=>{if(active)setUsers(result);}).catch(()=>{if(active)setUsersError(true);});
    void load(emptyFilter);
    return ()=>{active=false;request.current++;};
  },[db,load]);

  const update = (key,value)=>setFilter(current=>({...current,[key]:value}));
  const filtered = Object.values(applied).some(Boolean);
  const reset = ()=>{
    cells.reset();sort('');setFilter(emptyFilter);
    void load(emptyFilter);
  };

  return <div className="workspace-page events-workspace">
    <WorkspaceSection title="入力・エラー記録" description="保存と保存時の確認エラーを記録します。入力内容そのものは保存しません。最新200件を表示します。">
      <form className="events-filters" onSubmit={event=>{event.preventDefault();cells.reset();void load(filter);}}>
        <WorkspaceField label="担当者">
          <select className="workspace-input" value={filter.actorId} onChange={event=>update('actorId',event.target.value)}>
            <option value="">全担当者</option>{users.map(user=><option key={user.user_id} value={user.user_id}>{user.email}</option>)}
          </select>
        </WorkspaceField>
        <WorkspaceField label="書類種別">
          <select className="workspace-input" value={filter.docType} onChange={event=>update('docType',event.target.value)}>
            <option value="">全書類</option>{types.map(type=><option key={type}>{type}</option>)}
          </select>
        </WorkspaceField>
        <WorkspaceField label="開始日"><input className="workspace-input" type="date" value={filter.from} onChange={event=>update('from',event.target.value)}/></WorkspaceField>
        <WorkspaceField label="終了日"><input className="workspace-input" type="date" value={filter.to} onChange={event=>update('to',event.target.value)}/></WorkspaceField>
        <div className="events-actions">
          <WorkspaceButton type="submit" variant="primary" disabled={busy}>{busy?'検索中…':'検索'}</WorkspaceButton>
          {(filtered||Object.values(filter).some(Boolean)||cells.chips||order.key)&&<WorkspaceButton disabled={busy} onClick={reset}>条件をクリア</WorkspaceButton>}
        </div>
      </form>
      {usersError&&<WorkspaceNotice tone="warning">担当者一覧を取得できませんでした。書類種別や日付で検索できます。</WorkspaceNotice>}
      {error&&<WorkspaceNotice tone="error">
        <span>記録を取得できませんでした。 {error}{rows.length>0&&' 前回の結果を表示しています。'}</span>
        <WorkspaceButton onClick={()=>load(requestedFilter.current)}>再読み込み</WorkspaceButton>
      </WorkspaceNotice>}
      {cells.chips}
      <SortPicker label="入力記録" columns={headings} order={order} sort={sort} standard/>
      <div className="events-results" aria-busy={busy}>
        {!error&&<p role="status" className="workspace-secondary-copy">{busy?'記録を読み込み中…':`${shown.length}件表示`}</p>}
        {!busy&&!rows.length&&!error&&<WorkspaceEmpty>{filtered?'条件に一致する記録がありません。':'記録はまだありません。'}</WorkspaceEmpty>}
        {rows.length>0&&<div className="events-table-scroll">
          <table className="master-table events-table" role="table" aria-label="入力・エラー記録の一覧">
            <thead role="rowgroup"><tr role="row">{headings.map(([key,label])=>
              <SortHeading key={key} column={key} label={label} sort={sort} order={order}/>)}</tr></thead>
            <tbody role="rowgroup">{shown.map(row=><tr role="row" key={row.id}>
              {headings.map(([key,label])=><td role="cell" key={key} className={classes[key]} data-label={label}>
                {key==='event_type'?<WorkspaceBadge tone={row.event_type==='saved'?'success':'error'}>
                  {cells.cell(row,key)}</WorkspaceBadge>:cells.cell(row,key)}
              </td>)}
            </tr>)}</tbody>
          </table>
        </div>}
      </div>
    </WorkspaceSection>
  </div>;
}
