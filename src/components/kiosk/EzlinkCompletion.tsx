import React,{useEffect,useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {MerchConsolationSelection} from './MerchConsolationSelection';
export type StampRewardCompletion='physical'|'merch'|'grab-only';
type Scenario='17_fresh'|'17_returning';
export function EzlinkCompletion({scenario,mobile,site,onDone}:{scenario:Scenario;mobile:string;site:'PDD'|'PS';onDone?:(reward:StampRewardCompletion)=>void}){
 const navigate=useNavigate();
 const [rewardName,setRewardName]=useState('17-stamp reward');
 const [pinRequired,setPinRequired]=useState(true);
 const [consolation,setConsolation]=useState(false),[checkingMode,setCheckingMode]=useState(true),[modeError,setModeError]=useState('');
 const [handedToStaff,setHandedToStaff]=useState(false);
 const [consolationEmail,setConsolationEmail]=useState('');
 useEffect(()=>{let active=true;fetch('/api/kiosk/quest-rewards/status',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error('Reward status unavailable');return r.json()}).then(d=>{if(active){if(typeof d.rewardName==='string')setRewardName(d.rewardName);if(typeof d.staffPinRequired==='boolean')setPinRequired(d.staffPinRequired);setConsolation(d.goodieBagFullyRedeemed===true);}}).catch(()=>{if(active)setModeError('Unable to verify reward mode. Ask booth staff for assistance.')}).finally(()=>{if(active)setCheckingMode(false)});return()=>{active=false}},[]);
 const [pin,setPin]=useState(''),[busy,setBusy]=useState(false),[done,setDone]=useState(false),[error,setError]=useState('');
 const complete=async()=>{
  if(busy||done||(pinRequired&&!/^\d{6,12}$/.test(pin)))return;
  // The Goodie Bag button is the staff's final confirmation: do not ask twice.
  // Legacy ez-link card handovers retain their existing PIN and confirmation dialog.
  if(pinRequired&&!window.confirm('Staff: Confirm the '+rewardName+' was handed over and the second hole punch was applied?'))return;
  setBusy(true);setError('');
  try{
   const res=await fetch('/api/kiosk/quest-rewards/redeem',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({scenario,mobileNumber:mobile,site,...(pinRequired?{staffPin:pin}:{handoverConfirmed:true})})});
   const data=await res.json();
   if(!res.ok||!data.recorded)throw new Error(data.error||'Unable to record redemption');
   setDone(true);setPin('');onDone?.('physical');
  }catch(e){setError(e instanceof Error?e.message:'Please ask staff for assistance');}
  finally{setBusy(false);}
 };
 if(checkingMode)return <section className="rounded-2xl bg-nel-pink text-nel-violet p-5">Loading 17-stamp reward options…</section>;
 if(modeError)return <section role="alert" className="rounded-2xl bg-nel-pink text-nel-violet p-5 font-bold">{modeError}</section>;
 if(consolation){
  if(!handedToStaff)return <section className="w-full flex-1 flex flex-col justify-center my-auto rounded-3xl bg-nel-pink text-nel-violet p-6 sm:p-10 gap-6 text-center" aria-label="17-stamp consolation">
   <p className="font-dm text-sm font-bold uppercase tracking-wider">17-stamp reward</p>
   <h1 className="font-nel text-3xl sm:text-4xl font-semibold leading-tight">Goodie Bags — Fully Redeemed</h1>
   <p className="font-dm text-xl sm:text-2xl font-semibold leading-snug">Your reward includes up to 3 NELBD merchandise items, subject to availability.</p>
   <p className="font-dm text-base">You will also receive a S$10 Grab voucher by email. Enter the recipient email address below.</p>
   <label htmlFor="consolation-grab-email" className="w-full text-left font-dm font-bold text-sm">
    Email for your S$10 Grab voucher
    <input id="consolation-grab-email" type="email" required autoComplete="email" inputMode="email" maxLength={254}
     value={consolationEmail} onChange={e=>setConsolationEmail(e.target.value)}
     placeholder="name@example.com"
     className="mt-2 w-full min-h-14 border-2 border-nel-violet rounded-xl bg-white text-nel-violet p-3 text-lg font-dm"/>
   </label>
   <p className="font-dm text-base">Please show your Design Trail booklet to our booth crew.</p>
   <button type="button" disabled={!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(consolationEmail.trim())}
     onClick={()=>setHandedToStaff(true)}
     className="w-full min-h-14 rounded-xl bg-nel-violet text-nel-pink p-4 font-nel text-xl sm:text-2xl font-semibold disabled:opacity-50">
     Hand to Staff
   </button>
  </section>;
  return <MerchConsolationSelection scenario={scenario} mobile={mobile} site={site}
    email={consolationEmail.trim().toLowerCase()} onDone={grabOnly=>onDone?.(grabOnly?'grab-only':'merch')} onBack={()=>setHandedToStaff(false)}/>;
 }
 // The parent replaces its whole page with the unified Goodie Bag success screen.
 if(done&&onDone)return null;
 if(done)return <section className="rounded-2xl bg-nel-pink text-nel-violet p-5 space-y-3 text-center" role="status">
  <h2 className="font-nel text-2xl font-semibold">{rewardName} collected!</h2>
  <button onClick={()=>navigate('/',{replace:true})} className="w-full bg-nel-violet text-nel-pink rounded-xl p-3 font-bold">Finish</button>
 </section>;
 return <section className="rounded-2xl bg-nel-pink text-nel-violet p-4 sm:p-5 space-y-3">
  <h2 className="font-nel text-xl sm:text-2xl font-semibold">Staff: {rewardName} Handover</h2>
  <p className="text-sm">Check the booklet for 17 stamps before handover. Pressing Confirm Handover records the collection and deducts one {rewardName} from this hub.</p>
  {pinRequired&&<>
  <label className="block text-sm font-bold">Staff-only PIN
   <input type="password" autoComplete="off" inputMode="numeric" maxLength={12} value={pin} onChange={e=>setPin(e.target.value.replace(/\D/g,'').slice(0,12))}
    className="mt-1 block w-full rounded-lg border-2 border-nel-violet bg-nel-pink p-3 text-nel-violet" placeholder="Enter staff PIN"/>
  </label>
  </>}
  {error&&<p role="alert" className="text-sm font-bold">{error==='ALREADY_REDEEMED'?'This phone number has already redeemed the 17-stamp reward.':error==='OUT_OF_STOCK'?'No '+rewardName+' units remain. Ask an administrator.':error}</p>}
  <button disabled={busy||(pinRequired&&pin.length<6)} onClick={()=>void complete()}
   className="w-full bg-nel-violet text-nel-pink p-3 rounded-xl font-bold disabled:opacity-50">
   {busy?'RECORDING…':'CONFIRM HANDOVER'}
  </button>
  {error&&<p className="text-xs">If handover occurred, ask an administrator to check redemption history before retrying.</p>}
 </section>;
}