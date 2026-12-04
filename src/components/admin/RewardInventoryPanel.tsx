import React,{useEffect,useState} from 'react';
import {EzlinkInventoryPanel} from './EzlinkInventoryPanel';
import {GoodieBagInventoryPanel} from './GoodieBagInventoryPanel';
import {ConsolationRedemptionCounter} from './ConsolationRedemptionCounter';
export function RewardInventoryPanel(){
 const [mode,setMode]=useState<'bag'|'card'|'error'|null>(null);
 useEffect(()=>{
  let active=true;
  fetch('/api/kiosk/quest-rewards/status',{cache:'no-store'})
   .then(r=>{if(!r.ok)throw Error('Reward status unavailable');return r.json()})
   .then(d=>{
    if(active)setMode(d.goodieBagFullyRedeemed===true||d.rewardName==='NELBD Goodie Bag'||d.rewardName==='NELBD merchandise consolation'
     ?'bag':d.rewardName==='ez-link Card'?'card':'error');
   }).catch(()=>{if(active)setMode('error')});
  return()=>{active=false};
 },[]);
 return <>
  <ConsolationRedemptionCounter/>
  {mode===null
   ?<p className="text-sm p-3">Loading guaranteed reward inventory…</p>
   :mode==='error'
    ?<p role="alert" className="text-sm p-3 text-red-700">Unable to confirm the active 17-stamp reward. Inventory is temporarily unavailable; no stock has been changed. The redemption counter above is independent of this check.</p>
    :mode==='bag'?<GoodieBagInventoryPanel/>:<EzlinkInventoryPanel/>}
 </>;
}
