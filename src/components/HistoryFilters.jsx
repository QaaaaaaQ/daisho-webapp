import {DateShortcuts} from './DateShortcuts.jsx';
import {noFilters,filterError} from '../lib/sales-workspace.js';

export function HistoryFilters({extra,onChange,staff,fromMonth,toMonth}) {
  const bind=key=>({value:extra[key],onChange:e=>onChange({...extra,[key]:e.target.value}),className:'workspace-input'});
  const error=filterError(extra);
  return <div className="history-advanced" id="history-advanced">
    <DateShortcuts from={extra.from} to={extra.to} onChange={range=>onChange({...extra,...range})}/>
    <label>開始日<input type="date" {...bind('from')}/></label>
    <label>終了日<input type="date" {...bind('to')}/></label>
    <label>税込金額・下限<input type="number" min="0" placeholder="円" {...bind('min')}/></label>
    <label>税込金額・上限<input type="number" min="0" placeholder="円" {...bind('max')}/></label>
    <label>明細の税率<select {...bind('rate')}><option value="">全て</option><option value="8">8%</option><option value="10">10%</option></select></label>
    <label>作成者<select {...bind('staff')}><option value="">全て</option>{staff.map(name=><option key={name}>{name}</option>)}</select></label>
    <label>確認事項<select {...bind('issue')}>
      <option value="">全て</option><option value="review">税区分・金額要確認</option>
      <option value="pca">領収書 PCA出力対象外</option><option value="mismatch">領収金額不一致</option>
    </select></label>
    <button type="button" className="workspace-button" onClick={()=>onChange(noFilters)}>詳細条件を解除</button>
    <small>日付は書類日付。領収書のPCAチェックは出力期間（{fromMonth} ～ {toMonth}）が対象です。</small>
    {error&&<strong role="alert" className="history-warning">{error}</strong>}
  </div>;
}
