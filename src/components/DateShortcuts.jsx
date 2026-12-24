import {dateRange} from '../lib/date-ranges.js';
import {WorkspaceButton} from '../design-system/components.jsx';

export function DateShortcuts({months=false,from,to,onChange}) {
  const periods=[['today','今日'],['yesterday','昨日'],['current','今月'],['previous','先月']];
  const range=key=>{
    const dates=dateRange(key);
    return months?{from:dates.from.slice(0,7),to:dates.to.slice(0,7)}:dates;
  };
  return <div className="date-shortcuts" role="group" aria-label={months?'PCA出力期間':'書類日付'}>
    {periods.slice(months?2:0).map(([key,label])=>{
      const dates=range(key);
      return <WorkspaceButton key={key} aria-pressed={from===dates.from&&to===dates.to}
        onClick={()=>onChange(range(key))}>{label}</WorkspaceButton>;
    })}
  </div>;
}
