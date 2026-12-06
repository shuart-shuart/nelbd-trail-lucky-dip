import React, { useEffect, useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import nelbdLogo from '../../assets/img/nelbd-logo.png';
import { useKiosk } from '../../context/KioskContext';
import { EzlinkCompletion, type StampRewardCompletion } from '../../components/kiosk/EzlinkCompletion';
import { GoodieBagSuccess } from '../../components/kiosk/GoodieBagSuccess';
import { db } from '../../firebase/config';
import { collection, query, where, getDocs, doc, getDoc } from 'firebase/firestore';

export const ResultPage: React.FC = () => {
  const navigate = useNavigate();
  const { session, resetSession } = useKiosk();
  const [countdown, setCountdown] = useState(180);
  const [goodieBagCompleted,setGoodieBagCompleted]=useState<StampRewardCompletion|null>(null);
  const [grabEmail,setGrabEmail]=useState('');
  const [grabMessage,setGrabMessage]=useState('');
  const [isEmailRecorded,setIsEmailRecorded]=useState(false);
  const [isSubmittingEmail,setIsSubmittingEmail]=useState(false);
  const [isConsolationMode,setIsConsolationMode]=useState(false);
  const [rewardModeLoading,setRewardModeLoading]=useState(session.scenario==='17_fresh');
  const [rewardModeError,setRewardModeError]=useState(false);
  const [showStaffStep,setShowStaffStep]=useState(false);
  useEffect(()=>{
    if(session.scenario!=='17_fresh')return;
    let active=true;
    fetch('/api/kiosk/quest-rewards/status',{cache:'no-store'})
      .then(r=>{if(!r.ok)throw new Error('Reward status unavailable');return r.json();})
      .then(data=>{if(active)setIsConsolationMode(data.goodieBagFullyRedeemed===true);})
      .catch(()=>{if(active)setRewardModeError(true);})
      .finally(()=>{if(active)setRewardModeLoading(false);});
    return()=>{active=false;};
  },[session.scenario]);
  const resetSessionRef = useRef(resetSession);

  useEffect(() => {
    resetSessionRef.current = resetSession;
  }, [resetSession]);

  const drawResult = session.drawResult;
  const prizeName = drawResult?.prize?.name || 'Exclusive Trail Reward';
  const prizeLabel = prizeName.trim().replace(/[!?.]+$/, '');
  const lowerPrizeLabel = prizeLabel.toLowerCase();
  const prizeWinnerMessage = lowerPrizeLabel.startsWith('pick a merch')
    ? "You've won your choice of merchandise!"
    : lowerPrizeLabel === 'plaza singapura vouchers' || /\bvouchers$/.test(lowerPrizeLabel)
      ? `You've won ${prizeLabel}!`
      : `You've won ${/^(nelbd\b|ez[- ]?link\b|[aeiou])/i.test(prizeLabel) ? 'an' : 'a'} ${prizeLabel}!`;
  const ticketNumber = drawResult?.ticketNumber || session.ticketNumber;

  const [prizeImageUrl, setPrizeImageUrl] = useState<string | undefined>(
    drawResult?.prize?.imageUrl
  );

  useEffect(() => {
    if (drawResult?.prize?.imageUrl) {
      setPrizeImageUrl(drawResult.prize.imageUrl);
      return;
    }
    // If not in drawResult, attempt to find matching prize in Firestore by ID or name
    if (drawResult?.prize?.id) {
      getDoc(doc(db, 'prizes', drawResult.prize.id))
        .then((snap) => {
          if (snap.exists()) {
            const data = snap.data();
            if (data?.imageUrl) {
              setPrizeImageUrl(data.imageUrl);
            }
          }
        })
        .catch(() => {});
    } else if (drawResult?.prize?.name) {
      const q = query(collection(db, 'prizes'), where('name', '==', drawResult.prize.name));
      getDocs(q)
        .then((snap) => {
          if (!snap.empty) {
            const data = snap.docs[0].data();
            if (data?.imageUrl) {
              setPrizeImageUrl(data.imageUrl);
            }
          }
        })
        .catch(() => {});
    }
  }, [drawResult]);

  // The visitor can move on early via Next. A 17-stamp participant
  // continues to the staff reward handover; an 8-stamp participant finishes.
  // Never skip a required Grab recipient email or an unverified reward mode.
  const isFirstTime=session.scenario==='17_fresh';
  const grabEmailRequired=Boolean(drawResult?.voucherClaimToken&&!isEmailRecorded);
  const canContinue=!isSubmittingEmail&&(!isFirstTime||
    (!grabEmailRequired&&!rewardModeLoading&&!rewardModeError));
  const staffHandoverActive=isFirstTime&&(showStaffStep||goodieBagCompleted);
  const goNext=()=>{
    if(!canContinue)return;
    if(isFirstTime)setShowStaffStep(true);
    else{
      resetSessionRef.current();
      navigate('/',{replace:true});
    }
  };
  const countdownDeadlineRef=useRef<number|null>(null);
  useEffect(() => {
    if(staffHandoverActive)return;
    if(countdownDeadlineRef.current===null){
      countdownDeadlineRef.current=Date.now()+180_000;
    }
    let finished=false;
    const tick=()=>{
      const remaining=Math.max(0,Math.ceil((countdownDeadlineRef.current!-Date.now())/1000));
      setCountdown(remaining);
      if(remaining===0&&!finished){
        if(isFirstTime){
          if(canContinue){
            finished=true;
            setShowStaffStep(true);
          }
          // An unfinished Grab email or reward-status check must not be
          // bypassed by the timer; Next remains available afterwards.
        }else{
          finished=true;
          resetSessionRef.current();
          navigate('/',{replace:true});
        }
      }
    };
    tick();
    const timer=window.setInterval(tick,1000);
    return()=>window.clearInterval(timer);
  },[navigate,staffHandoverActive,isFirstTime,canContinue]);

  const submitGrabEmail = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!drawResult?.voucherClaimToken || isSubmittingEmail || isEmailRecorded) return;
    setIsSubmittingEmail(true);
    setGrabMessage('');
    try {
      const response = await fetch('/api/grab/submit-email', {
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({claimToken:drawResult.voucherClaimToken,email:grabEmail}),
      });
      const data = await response.json();
      if (!response.ok || !data.accepted) {
        setGrabMessage(data.error || 'Email could not be recorded. Please try again.');
        return;
      }
      setIsEmailRecorded(true);
      setGrabMessage(data.message || 'Email recorded. Your voucher is being prepared for delivery.');
    } catch {
      setGrabMessage('Unable to submit your email. Please try again or ask booth staff for help.');
    } finally {
      setIsSubmittingEmail(false);
    }
  };

  if(session.scenario==='17_fresh'&&goodieBagCompleted)return <GoodieBagSuccess reward={goodieBagCompleted}/>;
  // The visitor sees the Lucky Dip result until Next or the 180-second
  // timeout. Only then show the standalone staff consolation/handover screen.
  if(isFirstTime&&showStaffStep){
    return <div className="w-full min-h-0 flex-1 flex flex-col justify-center">
      <EzlinkCompletion scenario="17_fresh" mobile={session.mobileNumber}
       site={session.site} onDone={setGoodieBagCompleted}/>
    </div>;
  }

  return (
    <div className="kiosk-result w-full min-h-0 flex-1 flex flex-col items-center justify-center text-center">
      <div className="kiosk-result-card kiosk-primary-panel kiosk-inset-frame relative w-full bg-nel-pink text-nel-violet rounded-3xl sm:rounded-[32px] shadow-none flex flex-col items-center">

        <div className="kiosk-result-brand w-full flex justify-center items-center">
          <img
            src={nelbdLogo}
            alt="New Everyday Life, By Design"
            className="block w-auto max-w-[min(68%,270px)] h-full object-contain"
          />
        </div>

        {/* The prize comes first; artwork enlarges to fill its violet frame. */}
        <section className="kiosk-result-prize w-full min-h-0 flex flex-col items-center justify-center">
          {prizeImageUrl && (
            <div className="kiosk-prize-frame shrink-0 rounded-2xl overflow-hidden bg-nel-pink border-[3px] border-nel-violet">
              <img
                src={prizeImageUrl}
                alt={prizeName}
                className="kiosk-prize-art block w-full h-full object-cover"
              />
            </div>
          )}
          <h1 className="kiosk-result-title font-nel font-semibold text-nel-violet tracking-tight leading-[1.08] text-center text-balance">
            {prizeWinnerMessage}
          </h1>
        </section>

        {drawResult?.voucherClaimToken && (
          <div className="kiosk-result-fulfilment w-full max-w-md rounded-xl border-2 border-nel-violet">
            {isEmailRecorded ? (
              <div role="status" className="kiosk-result-success flex items-center justify-center gap-2 text-center">
                <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
                <p>{grabMessage}</p>
              </div>
            ) : (
              <form onSubmit={submitGrabEmail} className="kiosk-result-email-form flex flex-col items-center">
                <label htmlFor="grab-email" className="font-bold">Email for your Grab voucher</label>
                <input
                  id="grab-email"
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  required
                  maxLength={254}
                  value={grabEmail}
                  onChange={event=>setGrabEmail(event.target.value)}
                  className="w-full rounded-lg border-2 border-nel-violet bg-nel-pink text-nel-violet text-base focus:outline-none focus:ring-0"
                />
                <button
                  type="submit"
                  disabled={isSubmittingEmail}
                  className="kiosk-result-submit rounded-lg bg-nel-violet text-white font-bold disabled:opacity-60"
                >
                  {isSubmittingEmail ? 'Sending…' : 'Submit email'}
                </button>
                {grabMessage && <p role="alert" className="kiosk-result-email-error text-center">{grabMessage}</p>}
              </form>
            )}
          </div>
        )}

        <div className="kiosk-result-instructions w-full max-w-lg rounded-xl bg-nel-violet/10 border-2 border-nel-violet text-center">
          <p className="font-dm font-normal text-nel-violet leading-snug">
            Show this screen and your Design Trail booklet to our booth crew.
          </p>
          {ticketNumber && <p className="font-dm font-medium text-nel-violet/80">Ticket: {ticketNumber}</p>}
        </div>

        {isFirstTime&&grabEmailRequired&&
          <p className="bg-nel-pink text-nel-violet rounded-lg p-3 text-sm font-bold">
            Please submit your Grab voucher recipient email above before continuing.
          </p>}
        {isFirstTime&&rewardModeError&&
          <p role="alert" className="text-sm font-bold text-nel-violet">
            Cannot verify 17-stamp reward availability. Please ask booth staff.
          </p>}
        {session.scenario!=='17_fresh'&&<p className="kiosk-result-disclaimer font-dm text-nel-violet">
          Prizes are subject to availability. Limited to one redemption per person.
        </p>}
        <button type="button" disabled={!canContinue} onClick={goNext}
          className="w-full max-w-md min-h-14 rounded-xl bg-nel-violet px-6 py-3 font-nel text-xl font-semibold text-nel-pink disabled:opacity-50">
          Next
        </button>
        <p className="kiosk-result-countdown text-nel-violet/75 font-medium font-dm" aria-live="off">
          {isFirstTime
            ?(countdown>0?`Continuing in ${countdown}s`:'Press Next to continue')
            :`Resetting in ${countdown}s`}
        </p>
      </div>
    </div>
  );
};
