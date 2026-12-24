import {localDate} from './domain.js';

// Use local calendar dates, matching document creation. Never convert an ISO day to UTC.
export function dateRange(period,now=new Date()) {
  const y=now.getFullYear(),m=now.getMonth(),d=now.getDate();
  if(period==='today'||period==='yesterday'){
    const day=localDate(new Date(y,m,d-(period==='yesterday'?1:0)));
    return {from:day,to:day};
  }
  const month=m-(period==='previous'?1:0);
  return {from:localDate(new Date(y,month,1)),to:localDate(new Date(y,month+1,0))};
}
