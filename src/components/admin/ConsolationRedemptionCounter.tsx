import React,{useEffect,useState} from 'react';

type Counts={
 total:number;pdd:number;ps:number;firstTime:number;returning:number;grab10Allocated:number;
};

type DailyCounts=Counts&{date:string};
type Totals=Counts&{daily?:DailyCounts[]};

export function ConsolationRedemptionCounter(){
 const [totals,setTotals]=useState<Totals|null>(null);
 const [error,setError]=useState('');
 const [lastUpdated,setLastUpdated]=useState<Date|null>(null);
 useEffect(()=>{
  let active=true;
  const refresh=async()=>{
   try{
    const response=await fetch('/api/admin/goodie-bag/consolation-summary',{
     credentials:'same-origin',cache:'no-store'
    });
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw Error(data.error||'Cannot load 17-stamp consolation totals');
    if(active){setTotals(data as Totals);setError('');setLastUpdated(new Date());}
   }catch(e){
    if(active)setError(e instanceof Error?e.message:'Cannot load totals');
   }
  };
  void refresh();
  const interval=window.setInterval(()=>void refresh(),15000);
  const onFocus=()=>void refresh();
  window.addEventListener('focus',onFocus);
  return()=>{active=false;window.clearInterval(interval);window.removeEventListener('focus',onFocus);};
 },[]);
 const counts=[
  {label:'Total 17-stamp consolations',value:totals?.total},
  {label:'PDD',value:totals?.pdd},
  {label:'PS',value:totals?.ps},
  {label:'S$10 Grab vouchers allocated',value:totals?.grab10Allocated}
 ];
 return <section className="mb-5 rounded-2xl border border-[#DDD2E8] bg-white p-4 sm:p-6 text-[#270342]" aria-label="Post-Goodie Bag 17-stamp redemption totals">
  <h2 className="text-xl font-bold">Post-Goodie Bag · 17-stamp redemptions</h2>
  <p className="mt-1 text-sm">All-time confirmed consolation redemptions, including S$10 Grab-only redemptions.</p>
  <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
   {counts.map(item=><div key={item.label} className="rounded-xl border border-[#DDD2E8] bg-[#F6F0FB] p-3">
    <p className="text-2xl font-bold tabular-nums">{item.value??'—'}</p>
    <p className="text-xs font-semibold">{item.label}</p>
   </div>)}
  </div>
  <p className="mt-3 text-xs text-[#756782]">
   {totals?`First-time: ${totals.firstTime} · Returning: ${totals.returning} · Updated ${lastUpdated?.toLocaleTimeString('en-SG',{timeZone:'Asia/Singapore'})||''}`:'Loading totals…'}
  </p>
  <h3 className="mt-5 font-bold">Daily breakdown (Singapore time)</h3>
  {totals?.daily?.length?(
   <div className="mt-2 overflow-x-auto">
    <table className="w-full text-sm tabular-nums" aria-label="Daily post-Goodie Bag redemptions">
     <thead className="border-b border-[#DDD2E8]">
      <tr className="text-right">
       <th scope="col" className="px-2 py-2 text-left">Date</th>
       {['PDD','PS','Total','First-time','Returning','S$10 Grab allocated'].map(label=>
        <th key={label} scope="col" className="px-2 py-2">{label}</th>)}
      </tr>
     </thead>
     <tbody>
      {totals.daily.map(day=><tr key={day.date} className="border-b border-[#DDD2E8] text-right">
       <th scope="row" className="whitespace-nowrap px-2 py-2 text-left font-medium">
        <time dateTime={day.date}>{day.date}</time>
       </th>
       {[day.pdd,day.ps,day.total,day.firstTime,day.returning,day.grab10Allocated].map((count,index)=>
        <td key={index} className="px-2 py-2">{count}</td>)}
      </tr>)}
     </tbody>
    </table>
   </div>
  ):totals?.daily&&<p className="mt-2 text-sm">No post-Goodie Bag redemptions recorded yet.</p>}
  <p className="mt-1 text-xs text-[#756782]">Grab allocation means a S$10 award was recorded/queued; it does not confirm email delivery.</p>
  {error&&<p role="alert" className="mt-2 text-sm text-red-700">{error}. {totals?'Showing last successful counts.':''}</p>}
 </section>;
}
