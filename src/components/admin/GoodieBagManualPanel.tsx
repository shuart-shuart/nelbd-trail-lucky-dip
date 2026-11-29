import React,{useEffect,useState} from 'react';
type Entry={id:string;site:'PDD'|'PS';scenario:string;redeemedAt:string;issuedBy:string;recordSource:'manual'|'kiosk';recordType:'offline'|'participant';mobileNumber:string|null;phoneLast4:string;nickname:string;note:string|null;contactEmail:string|null};
type Audit={id:number;oldMobile:string;newMobile:string;changedBy:string;reason:string;changedAt:string};
async function call<T>(path:string,body?:unknown){
 const response=await fetch('/api/admin/goodie-bag'+path,{
  method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',
  headers:{'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const result=await response.json().catch(()=>({error:'Request failed'}));
 if(!response.ok)throw Error(result.error||'Request failed');
 return result as T;
}
const pretty=(date:string)=>new Date(date).toLocaleString('en-SG',{timeZone:'Asia/Singapore'});
const mobile=(value:string)=>'+65'+value.replace(/\D/g,'').replace(/^65/,'').slice(0,8);
export function GoodieBagManualPanel({onChanged}:{onChanged:()=>Promise<void>}){
 const [entries,setEntries]=useState<Entry[]>([]),[audits,setAudits]=useState<Audit[]>([]);
 const [site,setSite]=useState<'PDD'|'PS'>('PDD');
 const [scenario,setScenario]=useState<'17_fresh'|'17_returning'>('17_returning');
 const [nickname,setNickname]=useState(''),[phone,setPhone]=useState(''),[note,setNote]=useState('');
 const [handoverAt,setHandoverAt]=useState(()=>{const d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);});
 const [editing,setEditing]=useState<Entry|null>(null),[newPhone,setNewPhone]=useState(''),[reason,setReason]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const refresh=async()=>{
  const [history,audit]=await Promise.all([call<Entry[]>('/history'),call<Audit[]>('/phone-audit')]);
  setEntries(history);setAudits(audit);
 };
 useEffect(()=>{void refresh().catch(()=>{});},[]);
 const add=async(e:React.FormEvent)=>{
  e.preventDefault();if(busy||!/^[89]\d{7}$/.test(phone))return;
  if(!window.confirm('Record ONE Goodie Bag physically handed over at '+site+' to +65'+phone+'? This deducts one bag and cannot be undone automatically.'))return;
  setBusy(true);setError('');setNotice('');
  try{
   const result=await call<{recordType:string}>('/manual-handover',{site,scenario,nickname,
    mobileNumber:mobile(phone),note,handoverAt:new Date(handoverAt).toISOString(),confirmed:true});
   setNotice('Offline handover saved ('+result.recordType+'). One Goodie Bag deducted.');
   setPhone('');setNickname('');setNote('');await refresh();await onChanged();
  }catch(e){setError(e instanceof Error?e.message:'Unable to save handover');}
  finally{setBusy(false);}
 };
 const correct=async(e:React.FormEvent)=>{
  e.preventDefault();if(!editing||busy||!/^[89]\d{7}$/.test(newPhone)||!reason.trim())return;
  if(!window.confirm('Correct phone for '+editing.site+' handover from '+editing.mobileNumber+' to +65'+newPhone+'? An audit record will be kept.'))return;
  setBusy(true);setError('');setNotice('');
  try{
   await call('/correct-phone',{recordType:editing.recordType,recordId:editing.id,
    oldMobile:editing.mobileNumber,newMobile:mobile(newPhone),reason,confirmed:true});
   setNotice('Phone number corrected and audit recorded. Stock unchanged.');
   setEditing(null);setNewPhone('');setReason('');await refresh();
  }catch(e){setError(e instanceof Error?e.message:'Phone correction failed');}
  finally{setBusy(false);}
 };
 const [bulkText,setBulkText]=useState(''),[bulkSite,setBulkSite]=useState<'PDD'|'PS'>('PDD');
 const [bulkScenario,setBulkScenario]=useState<'17_fresh'|'17_returning'>('17_returning');
 const [bulkNote,setBulkNote]=useState(''),[preview,setPreview]=useState<null|{rows:Array<{row:number;name:string;phone:string;email:string|null;date:string;match:string;issue:string|null}>;remaining:number;canCommit:boolean}>(null);
 // Staff can paste four tab-separated columns from Excel/Sheets, or comma-separated lines.
 // Require ISO date/time in Singapore time to avoid ambiguous US/SG date parsing.
 const bulkRows=()=>{
  const lines=bulkText.trim().split(/\r?\n/).filter(Boolean);
  const parsed=lines.map((line,i)=>{
   const cells=line.includes('\t')?line.split('\t'):line.split(',');
   if(cells.length!==4)throw Error('Row '+(i+1)+': expected Name, Phone, Date, Email (leave email blank if unknown)');
   const [name,phone,date,email]=cells.map(v=>v.trim().replace(/^"|"$/g,''));
   if(i===0&&name.toLowerCase()==='name')return null;
   // YYYY-MM-DD HH:mm Singapore time, without allowing timezone ambiguity.
   if(!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}$/.test(date))throw Error('Row '+(i+1)+': date must be YYYY-MM-DD HH:mm');
   return {name,phone,date:date.replace(' ','T')+':00+08:00',email};
  }).filter((x):x is {name:string;phone:string;date:string;email:string}=>x!==null);
  if(!parsed.length||parsed.length>100)throw Error('Enter between 1 and 100 records');
  return parsed;
 };
 const previewBulk=async()=>{
  setBusy(true);setError('');setNotice('');setPreview(null);
  try{setPreview(await call('/bulk-preview',{site:bulkSite,scenario:bulkScenario,rows:bulkRows()}));}
  catch(e){setError(e instanceof Error?e.message:'Preview failed');}finally{setBusy(false);}
 };
 const commitBulk=async()=>{
  if(!preview?.canCommit||busy||!bulkNote.trim())return;
  if(!window.confirm('Record '+preview.rows.length+' missed Goodie Bag handovers for '+bulkSite+'? This will deduct '+preview.rows.length+' physical bags. All entries will be committed together.'))return;
  setBusy(true);setError('');setNotice('');
  try{
   const result=await call<{recorded:number;remaining:number}>('/bulk-commit',{
    site:bulkSite,scenario:bulkScenario,rows:bulkRows(),note:bulkNote,confirmed:true});
   setNotice(result.recorded+' Goodie Bag handovers saved; '+result.remaining+' remain at '+bulkSite+'.');
   setBulkText('');setBulkNote('');setPreview(null);await refresh();await onChanged();
  }catch(e){setError(e instanceof Error?e.message:'No rows saved. Refresh preview');setPreview(null);}
  finally{setBusy(false);}
 };
 return <div className="space-y-4 border-t pt-4">
  <h3 className="font-bold text-lg">Missed Goodie Bag handovers &amp; phone corrections</h3>
  <p className="text-sm">For bags already physically handed over but missing from the web app. Admin-only; each entry deducts one from the selected hub and records who entered it.</p>
  <form onSubmit={e=>void add(e)} className="grid sm:grid-cols-2 gap-3 rounded-xl bg-[#F6F0FB] p-4">
   <label className="text-sm">Handover hub<select className="block w-full border rounded-lg p-2 bg-white" value={site} onChange={e=>setSite(e.target.value as 'PDD'|'PS')}><option>PDD</option><option>PS</option></select></label>
   <label className="text-sm">Redemption path<select className="block w-full border rounded-lg p-2 bg-white" value={scenario} onChange={e=>setScenario(e.target.value as '17_fresh'|'17_returning')}><option value="17_fresh">First redemption (17 stamps)</option><option value="17_returning">Returning (17 stamps)</option></select></label>
   <label className="text-sm">Singapore handphone (+65)<input className="block w-full border rounded-lg p-2 bg-white" type="tel" inputMode="numeric" required placeholder="81234567" maxLength={8} value={phone} onChange={e=>setPhone(e.target.value.replace(/\D/g,'').slice(0,8))}/></label>
   <label className="text-sm">Participant nickname (optional)<input className="block w-full border rounded-lg p-2 bg-white" maxLength={64} value={nickname} onChange={e=>setNickname(e.target.value)}/></label>
   <label className="text-sm">When was it handed over? (local time)<input type="datetime-local" required className="block w-full border rounded-lg p-2 bg-white" value={handoverAt} onChange={e=>setHandoverAt(e.target.value)}/></label>
   <label className="text-sm sm:col-span-2">Reason / reference (required)<textarea className="block w-full border rounded-lg p-2 bg-white" maxLength={500} required placeholder="e.g. Kiosk offline, staff log / booklet verified" value={note} onChange={e=>setNote(e.target.value)}/></label>
   <button disabled={busy||!/^[89]\d{7}$/.test(phone)||!note.trim()} className="sm:col-span-2 rounded-lg bg-[#270342] text-white p-3 disabled:opacity-50">Record missed handover · deduct 1 bag</button>
  </form>
  <details className="border rounded-xl p-3 space-y-3">
   <summary className="cursor-pointer font-bold">Bulk entry · missed Goodie Bag handovers</summary>
   <p className="text-sm mt-2">Paste up to 100 rows from a spreadsheet. Columns: Name, Phone, Date (Singapore time), Email. Email is optional and stored for reference only; this action sends no emails.</p>
   <div className="grid sm:grid-cols-2 gap-3 mt-3">
    <label className="text-sm">Handover hub<select className="block w-full rounded-lg border p-2" value={bulkSite} onChange={e=>{setBulkSite(e.target.value as 'PDD'|'PS');setPreview(null);}}><option>PDD</option><option>PS</option></select></label>
    <label className="text-sm">Redemption path<select className="block w-full rounded-lg border p-2" value={bulkScenario} onChange={e=>{setBulkScenario(e.target.value as '17_fresh'|'17_returning');setPreview(null);}}><option value="17_fresh">First-time</option><option value="17_returning">Returning</option></select></label>
   </div>
   <label className="block text-sm mt-3">Paste rows (tab-separated or comma-separated)<textarea rows={7} value={bulkText}
    placeholder={'Name,Phone,Date,Email\\nExample Name,81234567,2026-11-29 14:30,parent@example.com'}
    onChange={e=>{setBulkText(e.target.value);setPreview(null);}}
    className="block mt-1 w-full rounded-lg border p-3 font-mono text-xs"/></label>
   <label className="block text-sm">Audit reason (required)<textarea value={bulkNote} maxLength={500} onChange={e=>{setBulkNote(e.target.value);setPreview(null);}}
    placeholder="Handovers recorded on staff sheet when kiosk unavailable" className="block mt-1 w-full rounded-lg border p-2"/></label>
   <button type="button" onClick={()=>void previewBulk()} disabled={busy||!bulkText.trim()} className="rounded-lg border border-[#270342] p-3 font-bold disabled:opacity-50">Preview &amp; check duplicates</button>
   {preview&&<div className="space-y-2 mt-3">
    <p className="text-sm font-semibold">{preview.rows.length} entries · {preview.remaining} bags available at {bulkSite}</p>
    <div className="max-h-64 overflow-auto"><table className="w-full text-xs text-left">
     <thead><tr><th className="p-2">Row</th><th className="p-2">Name</th><th className="p-2">Phone</th><th className="p-2">Matched</th><th className="p-2">Check</th></tr></thead>
     <tbody>{preview.rows.map(row=><tr key={row.row} className="border-t">
      <td className="p-2">{row.row}</td><td className="p-2">{row.name}</td><td className="p-2">{row.phone}</td>
      <td className="p-2">{row.match}</td><td className={'p-2 '+(row.issue?'text-red-700':'text-green-800')}>{row.issue||'Ready'}</td>
     </tr>)}</tbody></table></div>
    <button type="button" disabled={busy||!preview.canCommit||!bulkNote.trim()} onClick={()=>void commitBulk()}
     className="w-full rounded-lg bg-[#270342] text-white p-3 font-bold disabled:opacity-50">Confirm bulk handovers · deduct {preview.rows.length} bags</button>
    {!preview.canCommit&&<p className="text-sm text-red-700">Resolve flagged entries or insufficient inventory before confirming. Nothing has been deducted.</p>}
   </div>}
  </details>
  <details className="border rounded-xl p-3"><summary className="cursor-pointer font-bold">View / correct phone numbers ({entries.length} latest handovers)</summary>
   <div className="overflow-auto max-h-80 mt-3"><table className="text-sm w-full text-left"><thead><tr><th className="p-2">When</th><th className="p-2">Hub</th><th className="p-2">Phone</th><th className="p-2">Email</th><th className="p-2">Source</th><th className="p-2">Action</th></tr></thead><tbody>
    {entries.map(row=><tr className="border-t" key={row.id}><td className="p-2 whitespace-nowrap">{pretty(row.redeemedAt)}</td><td className="p-2">{row.site}</td><td className="p-2 whitespace-nowrap">{row.mobileNumber||'••••'+row.phoneLast4}</td><td className="p-2">{row.contactEmail||'—'}</td><td className="p-2">{row.recordSource}</td><td className="p-2"><button type="button" className="underline" onClick={()=>{setEditing(row);setNewPhone('');setReason('');setError('');}}>Correct phone</button></td></tr>)}
   </tbody></table></div>
  </details>
  {editing&&<form onSubmit={e=>void correct(e)} className="rounded-xl border-2 border-[#270342] p-4 space-y-2">
   <h4 className="font-bold">Correct phone for {editing.site} · {pretty(editing.redeemedAt)}</h4>
   <p className="text-sm">Current: <strong>{editing.mobileNumber}</strong>. A correction updates the original participant record if the handover is linked to a Lucky Dip.</p>
   <label className="block text-sm">Correct phone (+65)<input type="tel" required maxLength={8} value={newPhone} onChange={e=>setNewPhone(e.target.value.replace(/\D/g,'').slice(0,8))} className="block w-full border rounded-lg p-2"/></label>
   <label className="block text-sm">Reason (required)<textarea required maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} className="block w-full border rounded-lg p-2"/></label>
   <div className="flex gap-2"><button disabled={busy||!/^[89]\d{7}$/.test(newPhone)||!reason.trim()} className="bg-[#270342] text-white rounded-lg p-3 disabled:opacity-50">Save correction</button><button type="button" onClick={()=>setEditing(null)} className="border rounded-lg p-3">Cancel</button></div>
  </form>}
  <details><summary className="cursor-pointer font-semibold">Phone correction audit ({audits.length})</summary>
   <div className="overflow-auto max-h-56"><table className="w-full text-xs text-left"><thead><tr><th className="p-2">When</th><th className="p-2">Previous → New</th><th className="p-2">Reason</th><th className="p-2">Admin</th></tr></thead><tbody>{audits.map(a=><tr className="border-t" key={a.id}><td className="p-2">{pretty(a.changedAt)}</td><td className="p-2">{a.oldMobile} → {a.newMobile}</td><td className="p-2">{a.reason}</td><td className="p-2">{a.changedBy}</td></tr>)}</tbody></table></div>
  </details>
  {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
  {notice&&<p role="status" className="text-sm rounded-lg bg-[#F6F0FB] p-3">{notice}</p>}
 </div>;
}
