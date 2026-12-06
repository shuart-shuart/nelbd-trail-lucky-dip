import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle } from 'lucide-react';
import { useKiosk } from '../../context/KioskContext';
import {
  isValidSingaporeMobile,
  normalizeSingaporeMobile,
  checkMobileHasDrawn,
} from '../../firebase/firestoreService';
import { DuplicateParticipantView } from '../../components/kiosk/DuplicateParticipantView';

export const DetailsPage: React.FC = () => {
  const navigate = useNavigate();
  const { session, setParticipantDetails, setTicketNumber, resetSession } = useKiosk();

  const [name, setName] = useState(session.nickname || '');
  const [mobileNumber, setMobileNumber] = useState(
    session.mobileNumber ? session.mobileNumber.replace('+65', '') : ''
  );

  const [nameError, setNameError] = useState<string | null>(null);
  const [mobileError, setMobileError] = useState<string | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [isDuplicate, setIsDuplicate] = useState(false);

  const handleFinishDuplicate = () => {
    resetSession();
    navigate('/');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setNameError(null);
    setMobileError(null);

    const cleanNick = name.trim();
    if (!cleanNick) {
      setNameError('Please enter your name.');
      return;
    }

    const cleanDigits = mobileNumber.replace(/\D/g, '');
    const formattedMobile = `+65${cleanDigits}`;

    if (!isValidSingaporeMobile(formattedMobile)) {
      setMobileError('Please enter an 8-digit Singapore number starting with 8 or 9.');
      return;
    }

    setIsChecking(true);

    try {
      // Check if this mobile has already drawn a prize
      const normalized = normalizeSingaporeMobile(formattedMobile);
      const alreadyDrawn = import.meta.env.VITE_DATA_BACKEND === 'postgres'
        ? await (async () => {
            const response = await fetch('/api/lucky-dip/check-mobile', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ mobileNumber: normalized }),
            });
            if (!response.ok) throw new Error('Duplicate verification unavailable');
            const data: { alreadyDrawn: boolean } = await response.json();
            return data.alreadyDrawn;
          })()
        : await checkMobileHasDrawn(normalized);

      if (alreadyDrawn) {
        setIsDuplicate(true);
        setIsChecking(false);
        return;
      }

      // Generate ticket number and store participant details
      const generatedTicket = `NELBD-${session.site}-${Math.floor(100000 + Math.random() * 900000)}`;
      setParticipantDetails(cleanNick, normalized);
      setTicketNumber(generatedTicket);

      navigate('/draw');
    } catch (err) {
      console.error('Mobile check error:', err);
      if (import.meta.env.VITE_DATA_BACKEND === 'postgres') {
        setMobileError('Unable to verify this number. Please try again or ask booth crew for assistance.');
        return;
      }
      // Firebase legacy fallback: the draw engine still verifies duplicates.
      const normalized = normalizeSingaporeMobile(formattedMobile);
      const generatedTicket = `NELBD-${session.site}-${Math.floor(100000 + Math.random() * 900000)}`;
      setParticipantDetails(cleanNick, normalized);
      setTicketNumber(generatedTicket);
      navigate('/draw');
    } finally {
      setIsChecking(false);
    }
  };

  // If duplicate participant was detected, render friendly standalone state
  if (isDuplicate) {
    return <DuplicateParticipantView onFinish={handleFinishDuplicate} />;
  }

  return (
    <div className="kiosk-details w-full flex flex-col justify-center my-auto py-1">
      <div className="kiosk-form-card kiosk-inset-frame kiosk-primary-panel w-full bg-nel-pink text-nel-violet rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-none">
        <div className="flex items-center justify-between gap-3">
          <span className="font-dm font-bold text-xs sm:text-sm uppercase tracking-wider text-nel-violet">
            Step 1 of 2
          </span>
          <span className="font-dm font-semibold text-[11px] sm:text-xs px-2.5 py-1 rounded-full bg-nel-pink text-nel-violet border border-nel-violet uppercase tracking-wide whitespace-nowrap">
            {session.site === 'PDD' ? 'Innovation Hub' : 'Impact Hub'}
          </span>
        </div>
        <h1 className="font-nel font-semibold text-[clamp(1.75rem,5vw,2rem)] text-nel-violet leading-tight mt-2">
          Your details
        </h1>
        <p className="mt-1 mb-3 text-sm font-dm text-nel-violet">
          One Lucky Dip per mobile number. {session.scenario==='17_fresh'?'For the 17-stamp reward, staff will confirm the available items and voucher at the booth.':''}
        </p>
        <form onSubmit={handleSubmit} noValidate className="w-full space-y-3 sm:space-y-4">
          {/* Name Field */}
          <div>
            <label
              htmlFor="name-input"
              className="block text-sm sm:text-base font-bold text-nel-violet mb-1.5 font-dm"
            >
              Name *
            </label>
            <input
              id="name-input"
              type="text"
              required
              maxLength={40}
              autoComplete="off"
              aria-invalid={!!nameError}
              aria-describedby={nameError ? "name-error" : undefined}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (nameError) setNameError(null);
              }}
              placeholder="e.g. Alex"
              className={`w-full min-h-[50px] px-4 py-3 rounded-xl bg-nel-pink border text-base sm:text-lg font-dm font-bold text-nel-violet placeholder-nel-violet/55 focus:outline-none focus:ring-0 ${
                nameError
                  ? 'border-nel-violet'
                  : 'border-nel-violet'
              }`}
            />
            {nameError && (
              <p
                id="name-error"
                role="alert"
                className="mt-1.5 text-xs sm:text-sm font-bold text-nel-violet flex items-center gap-1 font-dm"
              >
                <AlertCircle className="w-4 h-4 text-nel-violet shrink-0" aria-hidden="true" />
                <span>{nameError}</span>
              </p>
            )}
          </div>

          {/* Mobile Number Field */}
          <div>
            <label
              htmlFor="mobile-input"
              className="block text-sm sm:text-base font-bold text-nel-violet mb-1.5 font-dm"
            >
              Singapore Mobile Number *
            </label>
            <div
              className={`kiosk-phone-field flex items-center min-h-[50px] rounded-xl bg-nel-pink border overflow-hidden focus-within:ring-0 ${
                mobileError
                  ? 'border-nel-violet'
                  : 'border-nel-violet'
              }`}
            >
              <span
                className="pl-4 pr-3 py-3 text-base sm:text-lg font-bold text-nel-violet select-none font-dm"
                aria-hidden="true"
              >
                +65
              </span>
              <input
                id="mobile-input"
                type="tel"
                inputMode="numeric"
                aria-invalid={!!mobileError}
                aria-describedby={mobileError ? "mobile-error" : undefined}
                pattern="[0-9]*"
                autoComplete="tel-national"
                required
                maxLength={8}
                value={mobileNumber}
                onChange={(e) => {
                  const digits = e.target.value.replace(/\D/g, '').slice(0, 8);
                  setMobileNumber(digits);
                  if (mobileError) setMobileError(null);
                }}
                placeholder="81234567"
                className="w-full py-3 px-3 border-0 rounded-none bg-nel-pink text-base sm:text-lg font-bold text-nel-violet placeholder-nel-violet/55 focus:outline-none focus:ring-0 font-dm"
              />
            </div>
            {mobileError && (
              <p
                id="mobile-error"
                role="alert"
                className="mt-1.5 text-xs sm:text-sm font-bold text-nel-violet flex items-center gap-1 font-dm"
              >
                <AlertCircle className="w-4 h-4 text-nel-violet shrink-0" aria-hidden="true" />
                <span>{mobileError}</span>
              </p>
            )}
          </div>

          {/* Signage-style Action Button */}
          <div className="pt-2">
            <button
              type="submit"
              disabled={isChecking}
              className="kiosk-primary-action w-full min-h-[48px] py-2.5 px-6 rounded-2xl bg-nel-violet text-nel-pink font-nel font-semibold text-xl sm:text-2xl tracking-wide border-0 shadow-none flex items-center justify-center cursor-pointer disabled:opacity-60 focus-visible:outline-none"
            >
              <span>{isChecking ? 'VERIFYING...' : 'CONTINUE'}</span>
            </button>
          </div>
        </form>
        <p className="mt-3 text-xs font-dm text-nel-violet/85 text-center leading-snug">Your number is used to prevent repeat redemptions. Information shared will not be held after the event.</p>
      </div>
    </div>
  );
};
