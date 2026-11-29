import type { FC } from 'react';
import { ShieldCheck } from 'lucide-react';
import { AccountVerificationSection } from '../AccountVerificationSection';
import { clearRecaptchaSafely, executePhoneOtpConfirmation } from '../../lib/verification';
import type { VerificationStatusResult } from '../../lib/api';

export { clearRecaptchaSafely, executePhoneOtpConfirmation };

export interface HostVerificationGateProps {
  status: VerificationStatusResult;
  onRefreshStatus: () => Promise<VerificationStatusResult | void>;
  refreshing?: boolean;
  currentUid?: string | null;
  isAnonymous?: boolean;
  reloadUser?: () => Promise<unknown>;
}

export const HostVerificationGate: FC<HostVerificationGateProps> = ({
  status,
  onRefreshStatus,
  refreshing = false,
  currentUid,
  isAnonymous,
  reloadUser,
}) => {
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

      <AccountVerificationSection
        status={status}
        onRefreshStatus={onRefreshStatus}
        refreshing={refreshing}
        recaptchaContainerId="host-phone-recaptcha"
        variant="host-gate"
        currentUid={currentUid}
        isAnonymous={isAnonymous}
        reloadUser={reloadUser}
      />
    </section>
  );
};
