import { useState, useRef, useEffect, type FC } from 'react';
import {
  Mail,
  Phone,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Send,
  ShieldCheck,
  Loader2,
} from 'lucide-react';
import {
  sendEmailVerification,
  RecaptchaVerifier,
  linkWithPhoneNumber,
  type ConfirmationResult,
} from 'firebase/auth';
import { getMobileFirebaseClient } from '../../lib/firebase';
import type { VerificationStatusResult } from '../../lib/api';

export interface HostVerificationGateProps {
  status: VerificationStatusResult;
  onRefreshStatus: () => Promise<void>;
  refreshing?: boolean;
}

export function clearRecaptchaSafely(
  refObj: { current: { clear?: () => void } | null }
): void {
  if (!refObj.current) return;
  try {
    refObj.current.clear?.();
  } catch {
    // ignore cleanup errors
  }
  refObj.current = null;
}

export async function executePhoneOtpConfirmation(params: {
  confirmingRef: { current: boolean };
  confirmationResult: Pick<ConfirmationResult, 'confirm'> | null;
  code: string;
  recaptchaRef: { current: { clear?: () => void } | null };
  onSuccess: () => Promise<void>;
}): Promise<{ ok: boolean; error?: string }> {
  if (params.confirmingRef.current || !params.confirmationResult) {
    return { ok: false };
  }
  const trimmed = params.code.trim();
  if (!trimmed) {
    return { ok: false, error: 'Enter the 6-digit SMS verification code.' };
  }

  params.confirmingRef.current = true;
  try {
    await params.confirmationResult.confirm(trimmed);
    clearRecaptchaSafely(params.recaptchaRef);
    await params.onSuccess();
    return { ok: true };
  } catch (err: unknown) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid or expired verification code.',
    };
  } finally {
    params.confirmingRef.current = false;
  }
}

export const HostVerificationGate: FC<HostVerificationGateProps> = ({
  status,
  onRefreshStatus,
  refreshing = false,
}) => {
  const [emailSending, setEmailSending] = useState(false);
  const [emailMessage, setEmailMessage] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);

  const [phoneInput, setPhoneInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [phoneSending, setPhoneSending] = useState(false);
  const [otpConfirming, setOtpConfirming] = useState(false);
  const [confirmationResult, setConfirmationResult] = useState<ConfirmationResult | null>(null);
  const [phoneMessage, setPhoneMessage] = useState<string | null>(null);
  const [phoneError, setPhoneError] = useState<string | null>(null);

  const recaptchaRef = useRef<RecaptchaVerifier | null>(null);
  const confirmingOtpRef = useRef(false);

  const clearRecaptchaVerifier = () => {
    clearRecaptchaSafely(recaptchaRef);
  };

  useEffect(() => {
    return () => {
      clearRecaptchaVerifier();
    };
  }, []);

  const handleSendEmailVerification = async () => {
    setEmailSending(true);
    setEmailError(null);
    setEmailMessage(null);
    try {
      const { auth } = getMobileFirebaseClient();
      if (!auth?.currentUser) {
        throw new Error('Please sign in again to send a verification email.');
      }
      await sendEmailVerification(auth.currentUser);
      setEmailMessage('Verification email sent. Check your inbox and tap Refresh Status.');
    } catch (err: unknown) {
      setEmailError(
        err instanceof Error ? err.message : 'Unable to send verification email right now.'
      );
    } finally {
      setEmailSending(false);
    }
  };

  const handleRefresh = async () => {
    setEmailError(null);
    setPhoneError(null);
    try {
      const { auth } = getMobileFirebaseClient();
      if (auth?.currentUser) {
        await auth.currentUser.reload();
        await auth.currentUser.getIdToken(true);
      }
    } catch {
      // Backend getVerificationStatus checks Firebase Admin directly
    }
    await onRefreshStatus();
  };

  const handleSendPhoneCode = async () => {
    const trimmed = phoneInput.trim();
    if (!trimmed.startsWith('+') || trimmed.length < 8) {
      setPhoneError('Enter a valid phone number in international E.164 format (e.g. +15551234567).');
      return;
    }

    setPhoneSending(true);
    setPhoneError(null);
    setPhoneMessage(null);

    try {
      const { auth } = getMobileFirebaseClient();
      if (!auth?.currentUser) {
        throw new Error('Please sign in again before verifying your phone number.');
      }

      if (!recaptchaRef.current) {
        recaptchaRef.current = new RecaptchaVerifier(auth, 'host-phone-recaptcha', {
          size: 'invisible',
        });
      }

      const result = await linkWithPhoneNumber(auth.currentUser, trimmed, recaptchaRef.current);
      setConfirmationResult(result);
      setPhoneMessage('SMS verification code sent. Enter the 6-digit code below.');
    } catch (err: unknown) {
      clearRecaptchaVerifier();
      setPhoneError(
        err instanceof Error
          ? err.message
          : 'Unable to start phone verification on this device. You can also verify in Profile or on the web.'
      );
    } finally {
      setPhoneSending(false);
    }
  };

  const handleConfirmOtp = async () => {
    if (confirmingOtpRef.current || otpConfirming || !confirmationResult) return;
    setOtpConfirming(true);
    setPhoneError(null);
    const res = await executePhoneOtpConfirmation({
      confirmingRef: confirmingOtpRef,
      confirmationResult,
      code: otpInput,
      recaptchaRef,
      onSuccess: async () => {
        setConfirmationResult(null);
        setOtpInput('');
        setPhoneMessage('Phone number verified!');
        await handleRefresh();
      },
    });
    if (!res.ok && res.error) {
      setPhoneError(res.error);
    }
    setOtpConfirming(false);
  };

  const missingEmail = !status.emailVerified;
  const missingPhone = !status.phoneVerified;

  return (
    <section
      className="p-5 rounded-2xl bg-[#131127] border border-amber-500/30 space-y-4 shadow-xl"
      data-testid="host-verification-gate"
    >
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-300 shrink-0">
          <ShieldCheck className="w-5 h-5" />
        </div>
        <div className="space-y-1">
          <h2 className="text-base font-bold text-white">Host Verification Required</h2>
          <p className="text-xs text-slate-300 leading-relaxed">
            Both a verified email address and a verified phone number are required before creating events on QueueFlow.
          </p>
        </div>
      </div>

      {/* Email Verification Row */}
      <div
        className="p-3.5 rounded-xl bg-[#0B0A1A]/70 border border-white/10 space-y-2.5"
        data-testid="verification-email-card"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Mail className="w-4 h-4 text-cyan-400 shrink-0" />
            <span className="text-xs font-semibold text-white truncate">
              Email {status.email ? `(${status.email})` : ''}
            </span>
          </div>
          {status.emailVerified ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300 shrink-0">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Verified
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300 shrink-0">
              <AlertTriangle className="w-3.5 h-3.5" />
              Unverified
            </span>
          )}
        </div>

        {missingEmail && (
          <div className="space-y-2">
            <button
              type="button"
              disabled={emailSending}
              onClick={handleSendEmailVerification}
              data-testid="send-email-verification-btn"
              className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-2"
            >
              {emailSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              <span>Send Verification Email</span>
            </button>
            {emailMessage && <p className="text-[11px] text-emerald-300">{emailMessage}</p>}
            {emailError && <p className="text-[11px] text-rose-300">{emailError}</p>}
          </div>
        )}
      </div>

      {/* Phone Verification Row */}
      <div
        className="p-3.5 rounded-xl bg-[#0B0A1A]/70 border border-white/10 space-y-2.5"
        data-testid="verification-phone-card"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Phone className="w-4 h-4 text-cyan-400 shrink-0" />
            <span className="text-xs font-semibold text-white truncate">
              Phone {status.phoneNumber ? `(${status.phoneNumber})` : ''}
            </span>
          </div>
          {status.phoneVerified ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300 shrink-0">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Verified
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300 shrink-0">
              <AlertTriangle className="w-3.5 h-3.5" />
              Unverified
            </span>
          )}
        </div>

        {missingPhone && (
          <div className="space-y-2">
            <div className="flex gap-2">
              <input
                type="tel"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="+15551234567"
                aria-label="Phone number in E.164 format"
                className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-[#0B0A1A] border border-white/10 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
              />
              <button
                type="button"
                disabled={phoneSending}
                onClick={handleSendPhoneCode}
                data-testid="send-phone-otp-btn"
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-semibold shrink-0"
              >
                {phoneSending ? 'Sending...' : 'Send Code'}
              </button>
            </div>

            {confirmationResult && (
              <div className="flex gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value)}
                  placeholder="6-digit SMS code"
                  aria-label="SMS verification code"
                  className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-[#0B0A1A] border border-white/10 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                />
                <button
                  type="button"
                  disabled={otpConfirming}
                  onClick={handleConfirmOtp}
                  data-testid="confirm-phone-otp-btn"
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold shrink-0"
                >
                  {otpConfirming ? 'Verifying...' : 'Verify'}
                </button>
              </div>
            )}

            {phoneMessage && <p className="text-[11px] text-emerald-300">{phoneMessage}</p>}
            {phoneError && <p className="text-[11px] text-rose-300">{phoneError}</p>}
          </div>
        )}
      </div>

      <div id="host-phone-recaptcha" />

      <button
        type="button"
        disabled={refreshing}
        onClick={handleRefresh}
        data-testid="refresh-verification-btn"
        className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 text-xs font-semibold flex items-center justify-center gap-2"
      >
        <RefreshCw className={`w-4 h-4 text-cyan-400 ${refreshing ? 'animate-spin' : ''}`} />
        <span>{refreshing ? 'Checking Status...' : "I've Verified — Refresh Status"}</span>
      </button>
    </section>
  );
};

