import React,{useEffect,useState} from 'react';

type Totals={
 total:number;pdd:number;ps:number;firstTime:number;returning:number;grab10Allocated:number;
};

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
  <p className="mt-1 text-sm">All-time confirmed loose merchandise consolation handovers, excluding original Goodie Bag redemptions.</p>
  <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
   {counts.map(item=><div key={item.label} className="rounded-xl border border-[#DDD2E8] bg-[#F6F0FB] p-3">
    <p className="text-2xl font-bold tabular-nums">{item.value??'—'}</p>
    <p className="text-xs font-semibold">{item.label}</p>
   </div>)}
  </div>
  <p className="mt-3 text-xs text-[#756782]">
   {totals?`First-time: ${totals.firstTime} · Returning: ${totals.returning} · Updated ${lastUpdated?.toLocaleTimeString('en-SG',{timeZone:'Asia/Singapore'})||''}`:'Loading totals…'}
  </p>
  <p className="mt-1 text-xs text-[#756782]">Grab allocation means a S$10 award was recorded/queued; it does not confirm email delivery.</p>
  {error&&<p role="alert" className="mt-2 text-sm text-red-700">{error}. {totals?'Showing last successful count.':''}</p>}
 </section>;
}
