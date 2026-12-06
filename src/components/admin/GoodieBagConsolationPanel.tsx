import React,{useEffect,useState} from 'react';
type Merch={id:string;name:string;site:'PDD'|'PS';remaining:number};
type Entry={id:string;mobileNumber:string;site:string;nickname:string;firstItem:string|null;secondItem:string|null;thirdItem:string|null;grabRecipientEmail:string|null;grabAwardDrawId:string|null;handedOverAt:string};
async function api<T>(path:string,body?:unknown):Promise<T>{
 const r=await fetch('/api/admin/goodie-bag-consolation'+path,{method:body===undefined?'GET':'POST',
  credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},
  ...(body===undefined?{}:{body:JSON.stringify(body)})});
 const j=await r.json().catch(()=>({error:'Request unavailable'}));
 if(!r.ok)throw Error(j.error||'Request unavailable');
 return j as T;
}
export function GoodieBagConsolationPanel(){
 const [items,setItems]=useState<Merch[]>([]),[history,setHistory]=useState<Entry[]>([]);
 const [site,setSite]=useState<'PDD'|'PS'>('PDD');
 const [scenario,setScenario]=useState<'17_fresh'|'17_returning'>('17_returning');
 const [phone,setPhone]=useState(''),[nickname,setNickname]=useState('');
 const [first,setFirst]=useState(''),[second,setSecond]=useState('');
 const [note,setNote]=useState('Goodie Bags exhausted; 2 NELBD merchandise items offered instead');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[success,setSuccess]=useState('');
 const refresh=async()=>{
  const [list,entries]=await Promise.all([api<Merch[]>('/merchandise'),api<Entry[]>('/history')]);
  setItems(list);setHistory(entries);
 };
 useEffect(()=>{void refresh().catch(e=>setError(e instanceof Error?e.message:'Unable to load consolation records'));},[]);
 const available=items.filter(x=>x.site===site);
 const firstQty=available.find(x=>x.id===first)?.remaining||0;
 const secondQty=available.find(x=>x.id===second)?.remaining||0;
 const valid=first!==''&&second!==''&&(first===second?firstQty>=2:firstQty>=1&&secondQty>=1);
 const submit=async(e:React.FormEvent)=>{
  e.preventDefault();if(busy||!valid||!/^[89]\d{7}$/.test(phone)||!note.trim())return;
  const a=available.find(x=>x.id===first)?.name,b=available.find(x=>x.id===second)?.name;
  if(!window.confirm('Confirm BOTH items physically handed over to +65'+phone+' at '+site+': '+a+' and '+b+'? This deducts merchandise inventory, NOT Goodie Bag stock.'))return;
  setBusy(true);setError('');setSuccess('');
  try{
   await api('/record',{site,scenario,mobileNumber:'+65'+phone,nickname,firstItem:first,secondItem:second,note,confirmed:true});
   setSuccess('Consolation saved. Two NELBD merchandise items deducted; Goodie Bag stock unchanged.');
   setPhone('');setNickname('');setFirst('');setSecond('');await refresh();
  }catch(e){setError(e instanceof Error?e.message:'Unable to save consolation');}
  finally{setBusy(false);}
 };
 return <details className="rounded-xl border border-[#DDD2E8] p-4 space-y-3">
  <summary className="cursor-pointer font-bold">Goodie Bag out-of-stock consolation · 2× NELBD merchandise</summary>
  <p className="text-sm mt-2">For 17-stamp participants who physically received two merchandise items instead of a Goodie Bag. This records the substitute fulfilment and deducts only the selected merchandise. Super-admin only.</p>
  <form onSubmit={e=>void submit(e)} className="mt-3 grid sm:grid-cols-2 gap-3">
   <label className="text-sm">Hub<select value={site} onChange={e=>{setSite(e.target.value as 'PDD'|'PS');setFirst('');setSecond('');}} className="block w-full border rounded-lg p-2"><option value="PDD">PDD</option><option value="PS">PS</option></select></label>
   <label className="text-sm">17-stamp path<select value={scenario} onChange={e=>setScenario(e.target.value as '17_fresh'|'17_returning')} className="block w-full border rounded-lg p-2"><option value="17_fresh">First redemption</option><option value="17_returning">Returning</option></select></label>
   <label className="text-sm">Participant mobile (+65)<input type="tel" inputMode="numeric" value={phone} onChange={e=>setPhone(e.target.value.replace(/\D/g,'').slice(0,8))} required maxLength={8} placeholder="81234567" className="block w-full border rounded-lg p-2"/></label>
   <label className="text-sm">Nickname (optional)<input value={nickname} onChange={e=>setNickname(e.target.value)} maxLength={64} className="block w-full border rounded-lg p-2"/></label>
   {[{name:'First merchandise',value:first,onChange:setFirst},{name:'Second merchandise',value:second,onChange:setSecond}].map((v,i)=>
    <label key={i} className="text-sm">{v.name}<select required value={v.value} onChange={e=>v.onChange(e.target.value)} className="block w-full border rounded-lg p-2">
     <option value="">Choose item</option>{available.map(x=><option key={x.id} value={x.id}>{x.name} — {x.remaining} available</option>)}
    </select></label>)}
   <label className="text-sm sm:col-span-2">Reason / audit note<textarea required maxLength={500} value={note} onChange={e=>setNote(e.target.value)} className="block w-full border rounded-lg p-2"/></label>
   <button disabled={busy||!valid||!/^[89]\d{7}$/.test(phone)||!note.trim()} className="sm:col-span-2 rounded-lg bg-[#270342] text-white p-3 disabled:opacity-50">Confirm consolation · deduct 2 merchandise</button>
  </form>
  {!valid&&(first||second)&&<p className="text-sm text-red-700">Choose two items with sufficient stock. Selecting the same item twice requires at least 2 units.</p>}
  {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
  {success&&<p role="status" className="text-sm text-green-800">{success}</p>}
  <details className="border-t pt-2"><summary className="cursor-pointer text-sm font-bold">Recent consolation records ({history.length})</summary>
   <div className="max-h-52 overflow-auto"><table className="w-full text-xs text-left"><thead><tr><th>Time</th><th>Hub</th><th>Phone</th><th>Item 1</th><th>Item 2</th><th>Item 3</th><th>Grab email</th></tr></thead>
    <tbody>{history.map(x=><tr key={x.id} className="border-t"><td>{new Date(x.handedOverAt).toLocaleString('en-SG',{timeZone:'Asia/Singapore'})}</td><td>{x.site}</td><td>{x.mobileNumber}</td><td>{x.firstItem||'—'}</td><td>{x.secondItem||'—'}</td><td>{x.thirdItem||'—'}</td><td>{x.grabRecipientEmail||'—'}</td></tr>)}</tbody>
   </table></div>
  </details>
 </details>;
}
