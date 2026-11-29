import React,{useState} from 'react';
type Found={participantId:string;ticketNumber:string;nickname:string;mobileNumber:string;site:string;prizeName:string};
async function api<T>(path:string,body?:unknown):Promise<T>{
 const r=await fetch('/api/admin/lucky-dip-corrections'+path,{method:body===undefined?'GET':'POST',
  credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},
  ...(body===undefined?{}:{body:JSON.stringify(body)})});
 const j=await r.json().catch(()=>({error:'Request unavailable'}));
 if(!r.ok)throw Error(j.error||'Request unavailable');
 return j as T;
}
export function LuckyDipPhoneCorrection(){
 const [searchMode,setSearchMode]=useState<'phone'|'ticket'>('phone');
 const [search,setSearch]=useState(''),[found,setFound]=useState<Found|null>(null);
 const [newPhone,setNewPhone]=useState(''),[reason,setReason]=useState('');
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
 const lookup=async()=>{
  setBusy(true);setError('');setMessage('');setFound(null);
  try{setFound(await api<Found>('/lookup',searchMode==='phone'?{mobileNumber:search}:{ticketNumber:search}));}
  catch(e){setError(e instanceof Error?e.message:'Lookup failed');}
  finally{setBusy(false);}
 };
 const save=async(e:React.FormEvent)=>{
  e.preventDefault();if(!found||busy||!reason.trim()||!/^[89]\d{7}$/.test(newPhone))return;
  const full='+65'+newPhone;
  if(!window.confirm('Correct Lucky Dip phone for '+found.ticketNumber+' from '+found.mobileNumber+' to '+full+'? This updates the participant identity used for redemption checks.'))return;
  setBusy(true);setError('');setMessage('');
  try{
   await api('/correct-phone',{ticketNumber:found.ticketNumber,oldMobile:found.mobileNumber,
    newMobile:full,reason,confirmed:true});
   setMessage('Phone corrected for '+found.ticketNumber+'. Existing draw, prize and inventory unchanged.');
   setFound(null);setSearch('');setNewPhone('');setReason('');
  }catch(e){setError(e instanceof Error?e.message:'Correction failed');}
  finally{setBusy(false);}
 };
 return <details className="rounded-2xl border border-[#DDD2E8] bg-white p-4 mb-4">
  <summary className="cursor-pointer font-bold text-[#270342]">Correct Lucky Dip participant phone · super-admin</summary>
  <p className="text-sm mt-2 text-[#645574]">Look up a participant by their existing Singapore handphone number or Lucky Dip ticket. Verify their name, prize and ticket before correcting the registered number. No new prize is drawn.</p>
  <div className="flex flex-wrap gap-3 mt-3 text-sm">
   <label className="flex items-center gap-2"><input type="radio" name="correction-search" checked={searchMode==='phone'} onChange={()=>{setSearchMode('phone');setSearch('');setFound(null);setError('');}}/> Search by handphone</label>
   <label className="flex items-center gap-2"><input type="radio" name="correction-search" checked={searchMode==='ticket'} onChange={()=>{setSearchMode('ticket');setSearch('');setFound(null);setError('');}}/> Search by ticket</label>
  </div>
  <div className="flex flex-wrap gap-2 mt-3">
   <input aria-label={searchMode==='phone'?'Existing Singapore handphone number':'Lucky Dip ticket number'}
    type={searchMode==='phone'?'tel':'text'} inputMode={searchMode==='phone'?'tel':'text'}
    placeholder={searchMode==='phone'?'81234567 or +6581234567':'NELBD-PDD-123456'} value={search}
    onChange={e=>{setSearch(searchMode==='phone'?e.target.value.replace(/[^+\d\s()-]/g,''):e.target.value.toUpperCase());setFound(null);}}
    className="min-w-[220px] flex-1 border rounded-lg p-3 font-mono"/>
   <button type="button" disabled={busy||!(searchMode==='phone'?/^(?:\+?65)?[89]\d{7}$/.test(search.replace(/[\s()-]/g,'')):/^NELBD-(PDD|PS)-\d{6}$/.test(search))}
    onClick={()=>void lookup()} className="bg-[#270342] text-white rounded-lg px-4 disabled:opacity-50">Find participant</button>
  </div>
  {found&&<form className="mt-3 rounded-lg bg-[#F6F0FB] p-4 space-y-3" onSubmit={e=>void save(e)}>
   <div className="text-sm"><strong>{found.nickname}</strong> · {found.site} · {found.prizeName}<p>Ticket: <strong className="font-mono">{found.ticketNumber}</strong></p><p>Current phone: <strong>{found.mobileNumber}</strong></p></div>
   <label className="block text-sm">Correct mobile number (+65)
    <input type="tel" inputMode="numeric" required maxLength={8} value={newPhone}
     onChange={e=>setNewPhone(e.target.value.replace(/\D/g,'').slice(0,8))}
     placeholder="81234567" className="block w-full rounded-lg border p-3 mt-1 bg-white"/></label>
   <label className="block text-sm">Reason for correction (required)
    <textarea required maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}
     className="block w-full rounded-lg border p-3 mt-1 bg-white"/></label>
   <button disabled={busy||!reason.trim()||!/^[89]\d{7}$/.test(newPhone)}
    className="bg-[#270342] text-white rounded-lg p-3 disabled:opacity-50">Save phone correction</button>
  </form>}
  {message&&<p role="status" className="text-green-800 text-sm mt-2">{message}</p>}
  {error&&<p role="alert" className="text-red-700 text-sm mt-2">{error}</p>}
 </details>;
}
