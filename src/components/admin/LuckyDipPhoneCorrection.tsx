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
 const [ticket,setTicket]=useState(''),[found,setFound]=useState<Found|null>(null);
 const [newPhone,setNewPhone]=useState(''),[reason,setReason]=useState('');
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
 const lookup=async()=>{
  setBusy(true);setError('');setMessage('');setFound(null);
  try{setFound(await api<Found>('/lookup',{ticketNumber:ticket}));}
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
   setFound(null);setTicket('');setNewPhone('');setReason('');
  }catch(e){setError(e instanceof Error?e.message:'Correction failed');}
  finally{setBusy(false);}
 };
 return <details className="rounded-2xl border border-[#DDD2E8] bg-white p-4 mb-4">
  <summary className="cursor-pointer font-bold text-[#270342]">Correct Lucky Dip participant phone · super-admin</summary>
  <p className="text-sm mt-2 text-[#645574]">Use the ticket to select the correct person. This updates the original participant phone, including any linked Goodie Bag eligibility, without drawing another prize.</p>
  <div className="flex flex-wrap gap-2 mt-3">
   <input aria-label="Lucky Dip ticket number" placeholder="NELBD-PDD-123456" value={ticket}
    onChange={e=>{setTicket(e.target.value.toUpperCase());setFound(null);}}
    className="min-w-[220px] flex-1 border rounded-lg p-3 uppercase font-mono"/>
   <button type="button" disabled={busy||!/^NELBD-(PDD|PS)-\d{6}$/.test(ticket)} onClick={()=>void lookup()}
    className="bg-[#270342] text-white rounded-lg px-4 disabled:opacity-50">Find participant</button>
  </div>
  {found&&<form className="mt-3 rounded-lg bg-[#F6F0FB] p-4 space-y-3" onSubmit={e=>void save(e)}>
   <div className="text-sm"><strong>{found.nickname}</strong> · {found.site} · {found.prizeName}<p>Current phone: <strong>{found.mobileNumber}</strong></p></div>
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
