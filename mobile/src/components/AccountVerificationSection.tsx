import type { FC } from 'react';
import {
  Mail,
  Phone,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Send,
  Loader2,
  Clock,
} from 'lucide-react';
import { useAccountVerification, type VerificationNotice } from '../lib/verification';
import type { VerificationStatusResult } from '../lib/api';

export interface AccountVerificationSectionProps {
  status: VerificationStatusResult;
  onRefreshStatus: () => Promise<VerificationStatusResult | void>;
  refreshing?: boolean;
  recaptchaContainerId: string;
  variant?: 'profile' | 'host-gate';
  currentUid?: string | null;
  isAnonymous?: boolean;
  reloadUser?: () => Promise<unknown>;
}

function NoticeBanner({
  notice,
  testId,
}: {
  notice: VerificationNotice;
  testId: string;
}) {
  const styles =
    notice.type === 'success'
      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
      : notice.type === 'error'
      ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
      : 'bg-cyan-500/10 border-cyan-500/30 text-cyan-200';

  return (
    <p
      role={notice.type === 'error' ? 'alert' : 'status'}
      data-testid={testId}
      className={`p-2 rounded-lg border text-[11px] leading-relaxed ${styles}`}
    >
      {notice.message}
    </p>
  );
}

export const AccountVerificationSection: FC<AccountVerificationSectionProps> = ({
  status,
  onRefreshStatus,
  refreshing = false,
  recaptchaContainerId,
  variant = 'profile',
  currentUid,
  isAnonymous,
  reloadUser,
}) => {
  const {
    emailSending,
    emailSent,
    emailCooldownSeconds,
    emailNotice,
    phoneInput,
    setPhoneInput,
    otpInput,
    setOtpInput,
    phoneSending,
    otpConfirming,
    phoneCooldownSeconds,
    confirmationResult,
    phoneNotice,
    internalRefreshing,
    handleSendEmailVerification,
    handleRefreshStatus,
    handleSendPhoneCode,
    handleConfirmPhoneOtp,
    handleCancelPhoneOtp,
  } = useAccountVerification({
    status,
    recaptchaContainerId,
    onRefreshStatus,
    currentUid,
    isAnonymous,
    reloadUser,
  });

  const missingEmail = !status.emailVerified;
  const missingPhone = !status.phoneVerified;
  const showRefreshAction = variant === 'host-gate' || missingEmail || missingPhone;
  const isRefreshing = Boolean(refreshing || internalRefreshing);

  return (
    <div className="space-y-3">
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
            <span
              data-testid="email-verified-badge"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300 shrink-0"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Verified
            </span>
          ) : (
            <span
              data-testid="email-unverified-badge"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300 shrink-0"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              Unverified
            </span>
          )}
        </div>

        {missingEmail && (
          <div className="space-y-2">
            <button
              type="button"
              disabled={emailSending || emailCooldownSeconds > 0}
              onClick={() => void handleSendEmailVerification()}
              data-testid="send-email-verification-btn"
              className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-2"
            >
              {emailSending ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Sending...</span>
                </>
              ) : emailCooldownSeconds > 0 ? (
                <>
                  <Clock className="w-3.5 h-3.5" />
                  <span>Resend in {emailCooldownSeconds}s</span>
                </>
              ) : emailSent ? (
                <>
                  <Send className="w-3.5 h-3.5" />
                  <span>Resend Verification Email</span>
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" />
                  <span>Send Verification Email</span>
                </>
              )}
            </button>
          </div>
        )}

        {emailNotice && (
          <NoticeBanner notice={emailNotice} testId="email-verification-notice" />
        )}
      </div>

      {/* Phone Verification Row (Auth Verified Phone — separate from editable Contact Phone) */}
      <div
        className="p-3.5 rounded-xl bg-[#0B0A1A]/70 border border-white/10 space-y-2.5"
        data-testid="verification-phone-card"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Phone className="w-4 h-4 text-cyan-400 shrink-0" />
            <span className="text-xs font-semibold text-white truncate">
              Verified Phone {status.phoneVerified && status.phoneNumber ? `(${status.phoneNumber})` : ''}
            </span>
          </div>
          {status.phoneVerified ? (
            <span
              data-testid="phone-verified-badge"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300 shrink-0"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Verified
            </span>
          ) : (
            <span
              data-testid="phone-unverified-badge"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300 shrink-0"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              Unverified
            </span>
          )}
        </div>

        {status.phoneVerified ? (
          <p className="text-[11px] text-slate-400" data-testid="phone-verified-summary">
            Phone number verified via SMS OTP and locked for host eligibility.
          </p>
        ) : (
          <div className="space-y-2">
            {!confirmationResult ? (
              <div className="flex gap-2">
                <input
                  type="tel"
                  data-testid="verification-phone-input"
                  value={phoneInput}
                  disabled={phoneSending || phoneCooldownSeconds > 0}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="+15551234567"
                  aria-label="Phone number in E.164 format"
                  className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-[#0B0A1A] border border-white/10 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400 disabled:opacity-50"
                />
                <button
                  type="button"
                  disabled={phoneSending || phoneCooldownSeconds > 0}
                  onClick={() => void handleSendPhoneCode()}
                  data-testid="send-phone-otp-btn"
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-semibold shrink-0 flex items-center gap-1.5"
                >
                  {phoneSending ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Sending...</span>
                    </>
                  ) : phoneCooldownSeconds > 0 ? (
                    <span>Resend in {phoneCooldownSeconds}s</span>
                  ) : (
                    <span>Send Code</span>
                  )}
                </button>
              </div>
            ) : (
              <div className="space-y-2" data-testid="phone-otp-entry">
                <div className="flex gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    data-testid="verification-otp-input"
                    value={otpInput}
                    disabled={otpConfirming}
                    onChange={(e) => setOtpInput(e.target.value)}
                    placeholder="6-digit SMS code"
                    aria-label="SMS verification code"
                    className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-[#0B0A1A] border border-white/10 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400 tracking-widest font-mono disabled:opacity-50"
                  />
                  <button
                    type="button"
                    disabled={otpConfirming}
                    onClick={() => void handleConfirmPhoneOtp()}
                    data-testid="confirm-phone-otp-btn"
                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold shrink-0"
                  >
                    {otpConfirming ? 'Verifying...' : 'Verify'}
                  </button>
                </div>
                <div className="flex items-center justify-between text-[11px]">
                  <button
                    type="button"
                    disabled={otpConfirming}
                    onClick={handleCancelPhoneOtp}
                    data-testid="cancel-phone-otp-btn"
                    className="text-slate-400 hover:text-white underline disabled:opacity-50"
                  >
                    Change Number
                  </button>
                  {phoneCooldownSeconds > 0 ? (
                    <span className="text-slate-400">Resend in {phoneCooldownSeconds}s</span>
                  ) : (
                    <button
                      type="button"
                      disabled={phoneSending || otpConfirming}
                      onClick={() => void handleSendPhoneCode()}
                      data-testid="resend-phone-otp-btn"
                      className="text-cyan-300 hover:text-cyan-200 font-semibold disabled:opacity-50"
                    >
                      Resend Code
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {phoneNotice && (
          <NoticeBanner notice={phoneNotice} testId="phone-verification-notice" />
        )}
      </div>

      <div id={recaptchaContainerId} className="hidden" aria-hidden="true" />

      {showRefreshAction && (
        <button
          type="button"
          disabled={isRefreshing}
          onClick={() => void handleRefreshStatus()}
          data-testid="refresh-verification-btn"
          className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 text-cyan-400 ${isRefreshing ? 'animate-spin' : ''}`} />
          <span>
            {isRefreshing
              ? 'Checking Status...'
              : variant === 'host-gate'
              ? "I've Verified — Refresh Status"
              : 'Check Verification Status'}
          </span>
        </button>
      )}
    </div>
  );
};
