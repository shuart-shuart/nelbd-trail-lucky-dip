import React,{useEffect,useState} from 'react';
type Scenario='17_fresh'|'17_returning';
type Item={id:string;name:string;remaining:number};
export function MerchConsolationSelection({scenario,mobile,site,email,onDone,onBack}:{scenario:Scenario;mobile:string;site:'PDD'|'PS';email:string;onDone?:(grabOnly:boolean)=>void;onBack?:()=>void}){
 const [items,setItems]=useState<Item[]>([]),[selected,setSelected]=useState<string[]>([]);
 const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[done,setDone]=useState(false);
 const [error,setError]=useState('');
 const reload=async()=>{
  setLoading(true);
  try{
   const res=await fetch('/api/kiosk/quest-rewards/merchandise?site='+site,{cache:'no-store'});
   const data=await res.json();
   if(!res.ok)throw new Error(data.error||'Unable to load merchandise');
   const available:Item[]=data.items||[];
   setItems(available);
   setSelected(previous=>previous.filter(id=>available.some(item=>item.id===id&&item.remaining>0)));
  }catch(e){setError(e instanceof Error?e.message:'Merchandise inventory unavailable')}
  finally{setLoading(false);}
 };
 useEffect(()=>{void reload();},[site]);
 const toggle=(id:string)=>{
  setError('');
  setSelected(prev=>prev.includes(id)?prev.filter(x=>x!==id):prev.length<3?[...prev,id]:prev);
 };
 const confirm=async()=>{
  if(busy||loading||selected.length>3||done)return;
  const names=selected.map(id=>items.find(item=>item.id===id)?.name||id);
  const grabOnly=selected.length===0;
  const confirmation=grabOnly
   ? 'Staff: confirm 17 stamps and queue the S$10 Grab voucher for '+email+'?'
   : 'Staff: confirm 17 stamps, handover of '+names.join(' + ')+', and S$10 Grab voucher for '+email+'?';
  if(!window.confirm(confirmation))return;
  setBusy(true);setError('');
  try{
   const response=await fetch('/api/kiosk/quest-rewards/redeem-consolation',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({scenario,mobileNumber:mobile,site,items:selected,email,handoverConfirmed:true})
   });
   const data=await response.json().catch(()=>({}));
   if(!response.ok||!data.recorded)throw new Error(data.error||'Unable to record consolation');
   setDone(true);onDone?.(grabOnly);
  }catch(e){
   const reason=e instanceof Error?e.message:'Unable to record consolation';
   setError(reason==='ALREADY_REDEEMED'?'This number has already redeemed a 17-stamp reward.':
    reason==='OUT_OF_STOCK'?'An item is no longer available. Choose available items or confirm the S$10 Grab voucher only.':
    reason==='NO_GRAB_STOCK'||reason==='NO_GRAB_CODES'?'S$10 Grab vouchers are currently unavailable. No redemption or merchandise deduction was recorded. Please ask a supervisor.':
    reason==='LUCKY_DIP_NOT_CLAIMED'?'The Lucky Dip has not been completed. Ask staff for help.':reason);
   if(reason==='OUT_OF_STOCK')void reload();
  }finally{setBusy(false);}
 };
 if(done)return null;
 return <section className="w-full bg-nel-pink text-nel-violet rounded-3xl p-5 sm:p-6 space-y-4" aria-label="17-stamp reward confirmation">
  <p className="text-xs font-bold uppercase tracking-wider">Staff redemption · Step 2</p>
  <h2 className="font-nel text-2xl sm:text-3xl font-semibold">Confirm 17-stamp Reward</h2>
  <p className="font-dm text-base font-semibold">Staff: verify the 17 stamps in the booklet. You can hand over up to 3 different merchandise items if available.</p>
  {loading?<p>Checking merchandise availability…</p>:
   <div className="space-y-2" role="group" aria-label="Choose up to three merchandise items">
    {items.map(item=>{
     const checked=selected.includes(item.id);
     const disabled=item.remaining<1||(!checked&&selected.length>=3);
     return <label key={item.id} className={'flex items-center gap-3 border-2 rounded-xl p-4 font-dm '+(checked?'border-nel-violet bg-white':'border-nel-violet/30')+(item.remaining<1?' opacity-50':'')}>
      <input type="checkbox" className="h-5 w-5 accent-[#270342] shrink-0" checked={checked} disabled={disabled||busy} onChange={()=>toggle(item.id)}/>
      <span className="min-w-0 flex-1 font-semibold">{item.name}</span>
      <span className="text-xs">{item.remaining<1?'Fully redeemed':item.remaining+' left'}</span>
     </label>;
    })}
   </div>}
  <p className="text-sm font-bold" aria-live="polite">{selected.length} of 3 selected</p>
  {!loading&&!error&&!items.some(item=>item.remaining>0)&&<p role="alert" className="font-semibold text-sm">No loose merchandise remains at this hub. You can still queue the S$10 Grab voucher.</p>}
  <p className="text-sm font-semibold">S$10 Grab voucher recipient: {email}</p>
  {onBack&&<button type="button" disabled={busy} onClick={onBack} className="text-sm underline font-semibold">Change email address</button>}
  {error&&<p role="alert" className="text-sm font-bold">{error}</p>}
  <button type="button" onClick={()=>void confirm()} disabled={busy||loading}
   className="w-full min-h-14 bg-nel-violet text-nel-pink rounded-xl p-3 font-bold text-lg disabled:opacity-50">
   {busy?'RECORDING…':selected.length===0?'CONFIRM S$10 GRAB VOUCHER ONLY':'CONFIRM MERCHANDISE AND S$10 GRAB VOUCHER'}
  </button>
  <p className="text-xs">Confirmation records the redemption and queues one S$10 Grab voucher. Only selected merchandise is deducted.</p>
 </section>;
}
