import React,{useEffect,useState} from 'react';
type Pending={drawId:string;ticketNumber:string;site:string;createdAt:string};
async function request<T>(path:string,options?:RequestInit):Promise<T>{
 const result=await fetch('/api/admin/outlook-centre'+path,{
  ...options,credentials:'same-origin',cache:'no-store',
  headers:{'Content-Type':'application/json',...options?.headers}
 });
 const data=await result.json().catch(()=>({error:'Request failed'}));
 if(!result.ok)throw Error(data.error||'Request failed');
 return data as T;
}
export function GrabAwaitingEmailRecovery({onRecovered}:{onRecovered?:()=>void}){
 const [rows,setRows]=useState<Pending[]>([]);
 const [selected,setSelected]=useState<Pending|null>(null);
 const [voucherAmount,setVoucherAmount]=useState('');
 const [email,setEmail]=useState('');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const refresh=async()=>{
  try{setRows(await request<Pending[]>('/awaiting-email'));setError('');}
  catch(e){setError(e instanceof Error?e.message:'Cannot refresh awaiting email claims');}
 };
 useEffect(()=>{void refresh();},[]);
 const recover=async(e:React.FormEvent)=>{
  e.preventDefault();
  if(!selected||busy||!['5','10','50'].includes(voucherAmount)||
   !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))return;
  if(!window.confirm('Confirm original ticket '+selected.ticketNumber+
   ', voucher value SGD '+voucherAmount+' and email '+email.trim().toLowerCase()+
   '? This queues its existing voucher without allocating new codes.'))return;
  setBusy(true);setError('');setNotice('');
  try{
   await request('/'+encodeURIComponent(selected.drawId)+'/recover-email',{
    method:'POST',body:JSON.stringify({
     ticketNumber:selected.ticketNumber,voucherAmount:Number(voucherAmount),
     email:email.trim(),confirmed:true
    })
   });
   setNotice('Existing voucher for '+selected.ticketNumber+' queued. No new award issued.');
   setSelected(null);setVoucherAmount('');setEmail('');
   await refresh();onRecovered?.();
  }catch(err){setError(err instanceof Error?err.message:'Recovery failed');}
  finally{setBusy(false);}
 };
 return <section className="mb-4 rounded-xl border border-[#DDD2E8] p-3 sm:p-4">
  <div className="flex flex-wrap items-center justify-between gap-2">
   <h3 className="font-bold">Recover vouchers awaiting recipient email ({rows.length}{rows.length===1000?'+':''})</h3>
   <button type="button" onClick={()=>void refresh()} className="rounded-lg border px-3 py-2 text-sm">Refresh</button>
  </div>
  <p className="mt-2 text-sm">Super-admin only. Confirm the original Lucky Dip ticket and declare the voucher value. The server checks the declared value against the award already recorded. Recovery queues the SAME reserved codes with no stock deduction. Expired or incomplete bundles require reconciliation.</p>
  {rows.length===0&&<p className="mt-2 text-sm text-[#645574]">No eligible outstanding Lucky Dip recipient emails are listed.</p>}
  <div className="max-h-56 overflow-auto mt-3 space-y-2">
   {rows.map(row=><div key={row.drawId} className="flex justify-between items-center gap-3 rounded-lg bg-[#F6F0FB] p-2">
    <div className="text-sm"><strong>{row.ticketNumber}</strong><span className="ml-2 text-xs">{row.site}</span>
     <span className="block text-xs text-[#645574]">{new Date(row.createdAt).toLocaleString('en-SG',{timeZone:'Asia/Singapore'})}</span>
    </div>
    <button type="button" disabled={busy} onClick={()=>{setSelected(row);setVoucherAmount('');setEmail('');setError('');}}
     className="rounded-lg border border-[#270342] px-3 py-2 text-sm font-semibold disabled:opacity-40">Recover email</button>
   </div>)}
  </div>
  {selected&&<form onSubmit={e=>void recover(e)} className="mt-4 space-y-3 rounded-lg border border-[#270342] p-3">
   <p className="font-bold text-sm">Verify original award · {selected.ticketNumber}</p>
   <label className="block text-sm font-semibold">Declared original Grab voucher value
    <select value={voucherAmount} required onChange={e=>setVoucherAmount(e.target.value)}
     className="mt-1 block w-full rounded-lg border p-3">
     <option value="" disabled>Select the original value</option>
     <option value={5}>SGD 5</option>
     <option value={10}>SGD 10</option>
     <option value={50}>SGD 50</option>
    </select>
   </label>
   <label className="block text-sm font-semibold">Verified recipient email
    <input type="email" required maxLength={254} autoComplete="off" value={email}
     onChange={e=>setEmail(e.target.value)} className="mt-1 block w-full rounded-lg border p-3"/>
   </label>
   <div className="flex gap-2">
    <button type="submit" disabled={busy||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())}
     className="rounded-lg bg-[#270342] px-4 py-3 text-white font-bold disabled:opacity-40">
     {busy?'Saving…':'Verify and queue existing voucher'}
    </button>
    <button type="button" disabled={busy} className="rounded-lg border px-4 py-3" onClick={()=>setSelected(null)}>Cancel</button>
   </div>
  </form>}
  {error&&<p role="alert" className="mt-2 text-sm font-semibold text-red-700">{error}</p>}
  {notice&&<p role="status" className="mt-2 text-sm font-semibold text-green-800">{notice}</p>}
 </section>;
}
