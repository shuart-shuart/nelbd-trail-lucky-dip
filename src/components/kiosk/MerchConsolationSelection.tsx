import React,{useEffect,useState} from 'react';
type Scenario='17_fresh'|'17_returning';
type Item={id:string;name:string;remaining:number};
export function MerchConsolationSelection({scenario,mobile,site,onDone}:{scenario:Scenario;mobile:string;site:'PDD'|'PS';onDone?:()=>void}){
 const [items,setItems]=useState<Item[]>([]),[selected,setSelected]=useState<string[]>([]);
 const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[done,setDone]=useState(false);
 const [error,setError]=useState('');
 const reload=async()=>{
  setLoading(true);setError('');
  try{
   const res=await fetch('/api/kiosk/quest-rewards/merchandise?site='+site,{cache:'no-store'});
   const data=await res.json();
   if(!res.ok)throw new Error(data.error||'Unable to load merchandise');
   setItems(data.items||[]);
  }catch(e){setError(e instanceof Error?e.message:'Merchandise inventory unavailable')}
  finally{setLoading(false);}
 };
 useEffect(()=>{void reload();},[site]);
 const toggle=(id:string)=>{
  setError('');
  setSelected(prev=>prev.includes(id)?prev.filter(x=>x!==id):prev.length<2?[...prev,id]:prev);
 };
 const confirm=async()=>{
  if(busy||selected.length<1||selected.length>2||done)return;
  const names=selected.map(id=>items.find(item=>item.id===id)?.name||id);
  if(!window.confirm('Staff: confirm '+names.join(' + ')+' physically handed over? This records the 17-stamp redemption and deducts '+selected.length+' merchandise item(s).'))return;
  setBusy(true);setError('');
  try{
   const response=await fetch('/api/kiosk/quest-rewards/redeem-consolation',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({scenario,mobileNumber:mobile,site,items:selected,handoverConfirmed:true})
   });
   const data=await response.json().catch(()=>({}));
   if(!response.ok||!data.recorded)throw new Error(data.error||'Unable to record consolation');
   setDone(true);onDone?.();
  }catch(e){
   const reason=e instanceof Error?e.message:'Unable to record consolation';
   setError(reason==='ALREADY_REDEEMED'?'This number has already redeemed a 17-stamp reward.':
    reason==='OUT_OF_STOCK'?'An item is no longer available. Refresh and choose another.':
    reason==='LUCKY_DIP_NOT_CLAIMED'?'The Lucky Dip has not been completed. Ask staff for help.':reason);
   void reload();
  }finally{setBusy(false);}
 };
 if(done)return null;
 return <section className="w-full bg-nel-pink text-nel-violet rounded-3xl p-5 sm:p-6 space-y-4" aria-label="Loose NELBD merchandise selection">
  <p className="text-xs font-bold uppercase tracking-wider">17-stamp reward · Step 2</p>
  <h2 className="font-nel text-2xl sm:text-3xl font-semibold">Goodie Bags — Fully Redeemed</h2>
  <p className="font-dm text-base font-semibold">As consolation, booth staff may select up to 2 loose NELBD merchandise items.</p>
  <p className="text-sm">Staff: verify the 17 stamps in the booklet and tick the items being handed over. Maximum 2 different items per participant.</p>
  {loading?<p>Checking merchandise availability…</p>:
   <div className="space-y-2" role="group" aria-label="Choose up to two merchandise items">
    {items.map(item=>{
     const checked=selected.includes(item.id);
     const disabled=item.remaining<1||(!checked&&selected.length>=2);
     return <label key={item.id} className={'flex items-center gap-3 border-2 rounded-xl p-4 font-dm '+(checked?'border-nel-violet bg-white':'border-nel-violet/30')+(item.remaining<1?' opacity-50':'')}>
      <input type="checkbox" className="h-5 w-5 accent-[#270342] shrink-0" checked={checked} disabled={disabled||busy} onChange={()=>toggle(item.id)}/>
      <span className="min-w-0 flex-1 font-semibold">{item.name}</span>
      <span className="text-xs">{item.remaining<1?'Fully redeemed':item.remaining+' left'}</span>
     </label>;
    })}
   </div>}
  <p className="text-sm font-bold" aria-live="polite">{selected.length} of 2 selected</p>
  {items.length>0&&!items.some(item=>item.remaining>0)&&<p role="alert" className="font-semibold text-sm">No loose merchandise remains at this hub. Please ask an administrator.</p>}
  {error&&<p role="alert" className="text-sm font-bold">{error}</p>}
  <button type="button" onClick={()=>void confirm()} disabled={busy||loading||selected.length===0}
   className="w-full min-h-14 bg-nel-violet text-nel-pink rounded-xl p-3 font-bold text-lg disabled:opacity-50">
   {busy?'RECORDING…':'CONFIRM MERCHANDISE HANDOVER'}
  </button>
  <p className="text-xs">Only the selected loose merchandise is deducted from inventory. Goodie Bags remain fully redeemed.</p>
 </section>;
}
