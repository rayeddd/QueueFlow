import { useState, useRef, useEffect, useCallback } from 'react';
import {
  sendEmailVerification,
  RecaptchaVerifier,
  linkWithPhoneNumber,
  type ConfirmationResult,
  type ApplicationVerifier,
} from 'firebase/auth';
import { getMobileFirebaseClient } from './firebase';
import { formatAuthError } from '../context/AuthContext';
import type { VerificationStatusResult } from './api';

export const EMAIL_RESEND_COOLDOWN_SECONDS = 60;
export const PHONE_OTP_COOLDOWN_SECONDS = 60;
export const E164_PHONE_REGEX = /^\+[1-9]\d{6,14}$/;
export const SIX_DIGIT_OTP_REGEX = /^\d{6}$/;

export interface VerificationNotice {
  type: 'success' | 'info' | 'error';
  message: string;
}

export function isValidE164Phone(value: string): boolean {
  return E164_PHONE_REGEX.test(value.trim());
}

export function isValidSixDigitOtp(value: string): boolean {
  return SIX_DIGIT_OTP_REGEX.test(value.trim());
}

export function normalizeOtpInput(value: string): string {
  return value.replace(/\D/g, '').slice(0, 6);
}

export function clearRecaptchaSafely(
  refObj: { current: { clear?: () => void } | null }
): void {
  if (!refObj.current) return;
  try {
    refObj.current.clear?.();
  } catch {
    // ignore cleanup errors if WebView/DOM container is gone
  }
  refObj.current = null;
}

export function isExpiredVerificationError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code =
    'code' in err && typeof (err as { code: unknown }).code === 'string'
      ? (err as { code: string }).code
      : '';
  if (code === 'auth/code-expired' || code === 'auth/session-expired') {
    return true;
  }
  const message =
    'message' in err && typeof (err as { message: unknown }).message === 'string'
      ? (err as { message: string }).message.toLowerCase()
      : '';
  return message.includes('expired');
}

export function formatVerificationError(
  err: unknown,
  phase: 'email' | 'phone-send' | 'phone-confirm' | 'status'
): string {
  if (err && typeof err === 'object') {
    const code =
      'code' in err && typeof (err as { code: unknown }).code === 'string'
        ? (err as { code: string }).code
        : '';
    if (
      phase === 'phone-send' &&
      (code === 'auth/unauthorized-domain' || code === 'auth/captcha-check-failed')
    ) {
      return formatAuthError(err);
    }
    if (code) {
      return formatAuthError(err);
    }
    if ('message' in err && typeof (err as { message: unknown }).message === 'string') {
      const msg = (err as { message: string }).message;
      const lower = msg.toLowerCase();
      if (
        phase === 'phone-send' &&
        (lower.includes('recaptcha') || lower.includes('grecaptcha') || lower.includes('document'))
      ) {
        return 'Phone verification reCAPTCHA is unavailable in this WebView session. Ensure internet access or verify your phone number on the web.';
      }
      if (msg.trim()) return msg;
    }
  }

  switch (phase) {
    case 'email':
      return 'Unable to send verification email right now.';
    case 'phone-send':
      return 'Unable to start phone verification on this device. You can retry or verify on the web.';
    case 'phone-confirm':
      return 'Invalid or expired verification code.';
    case 'status':
      return 'Unable to check verification status right now.';
  }
}

export async function executePhoneOtpConfirmation(params: {
  confirmingRef: { current: boolean };
  confirmationResult: Pick<ConfirmationResult, 'confirm'> | null;
  code: string;
  recaptchaRef: { current: { clear?: () => void } | null };
  onSuccess: () => Promise<void>;
}): Promise<{ ok: boolean; error?: string; expired?: boolean }> {
  if (params.confirmingRef.current || !params.confirmationResult) {
    return { ok: false };
  }
  const trimmed = params.code.trim();
  if (!SIX_DIGIT_OTP_REGEX.test(trimmed)) {
    return { ok: false, error: 'Enter the 6-digit SMS verification code.' };
  }

  params.confirmingRef.current = true;
  try {
    await params.confirmationResult.confirm(trimmed);
    clearRecaptchaSafely(params.recaptchaRef);
    await params.onSuccess();
    return { ok: true };
  } catch (err: unknown) {
    const expired = isExpiredVerificationError(err);
    if (expired) {
      clearRecaptchaSafely(params.recaptchaRef);
    }
    return {
      ok: false,
      expired,
      error: formatVerificationError(err, 'phone-confirm'),
    };
  } finally {
    params.confirmingRef.current = false;
  }
}

export interface UseAccountVerificationOptions {
  status: VerificationStatusResult | null;
  recaptchaContainerId: string;
  onRefreshStatus: () => Promise<VerificationStatusResult | void>;
  currentUid?: string | null;
  isAnonymous?: boolean;
  reloadUser?: () => Promise<unknown>;
}

export function useAccountVerification({
  status,
  recaptchaContainerId,
  onRefreshStatus,
  currentUid: currentUidProp,
  isAnonymous: isAnonymousProp,
  reloadUser: reloadUserProp,
}: UseAccountVerificationOptions) {
  const fallbackUser =
    currentUidProp === undefined ? getMobileFirebaseClient().auth?.currentUser ?? null : null;
  const currentUid = currentUidProp !== undefined ? currentUidProp : fallbackUser?.uid ?? null;
  const isAnonymous =
    isAnonymousProp !== undefined
      ? isAnonymousProp
      : Boolean(status?.isAnonymous ?? fallbackUser?.isAnonymous);

  const [emailSending, setEmailSending] = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const [emailCooldownSeconds, setEmailCooldownSeconds] = useState(0);
  const [emailNotice, setEmailNotice] = useState<VerificationNotice | null>(null);

  const [phoneInput, setPhoneInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [phoneSending, setPhoneSending] = useState(false);
  const [otpConfirming, setOtpConfirming] = useState(false);
  const [phoneCooldownSeconds, setPhoneCooldownSeconds] = useState(0);
  const [confirmationResult, setConfirmationResult] = useState<ConfirmationResult | null>(null);
  const [confirmationUid, setConfirmationUid] = useState<string | null>(null);
  const [phoneNotice, setPhoneNotice] = useState<VerificationNotice | null>(null);

  const [internalRefreshing, setInternalRefreshing] = useState(false);

  const recaptchaRef = useRef<{ clear?: () => void } | null>(null);
  const emailSendingRef = useRef(false);
  const phoneSendingRef = useRef(false);
  const confirmingOtpRef = useRef(false);
  const refreshingRef = useRef(false);
  const isMountedRef = useRef(true);
  const activeUidRef = useRef<string | null>(currentUid);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      clearRecaptchaSafely(recaptchaRef);
    };
  }, []);

  // Reset confirmation session, inputs, cooldowns, and reCAPTCHA when account changes
  useEffect(() => {
    activeUidRef.current = currentUid;
    clearRecaptchaSafely(recaptchaRef);
    setConfirmationResult(null);
    setConfirmationUid(null);
    setPhoneInput('');
    setOtpInput('');
    setEmailSent(false);
    setEmailCooldownSeconds(0);
    setPhoneCooldownSeconds(0);
    setEmailNotice(null);
    setPhoneNotice(null);
  }, [currentUid, isAnonymous]);

  useEffect(() => {
    if (emailCooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      setEmailCooldownSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [emailCooldownSeconds]);

  useEffect(() => {
    if (phoneCooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      setPhoneCooldownSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [phoneCooldownSeconds]);

  const reloadAuthAndToken = useCallback(async (): Promise<void> => {
    if (typeof reloadUserProp === 'function') {
      try {
        await reloadUserProp();
        return;
      } catch {
        // Backend getVerificationStatus checks Firebase Admin directly
        return;
      }
    }

    try {
      const { auth } = getMobileFirebaseClient();
      if (auth?.currentUser) {
        if (typeof auth.currentUser.reload === 'function') {
          await auth.currentUser.reload();
        }
        if (typeof auth.currentUser.getIdToken === 'function') {
          await auth.currentUser.getIdToken(true);
        }
      }
    } catch {
      // Backend getVerificationStatus checks Firebase Admin directly
    }
  }, [reloadUserProp]);

  const handleRefreshStatus = useCallback(async () => {
    if (refreshingRef.current || isAnonymous || !currentUid) return;
    refreshingRef.current = true;
    setInternalRefreshing(true);
    setEmailNotice(null);
    setPhoneNotice(null);

    try {
      await reloadAuthAndToken();
      if (!isMountedRef.current || activeUidRef.current !== currentUid) return;
      const latest = await onRefreshStatus();
      if (!isMountedRef.current || activeUidRef.current !== currentUid) return;

      if (latest && typeof latest === 'object' && 'emailVerified' in latest) {
        if (!status?.emailVerified && latest.emailVerified) {
          setEmailNotice({
            type: 'success',
            message: 'Email verified successfully!',
          });
        } else if (!latest.emailVerified) {
          setEmailNotice({
            type: 'info',
            message:
              'Email is not verified yet. If you just clicked the link, please wait a moment and check again.',
          });
        }
      }
    } catch (err: unknown) {
      if (!isMountedRef.current || activeUidRef.current !== currentUid) return;
      setEmailNotice({
        type: 'error',
        message: formatVerificationError(err, 'status'),
      });
    } finally {
      refreshingRef.current = false;
      if (isMountedRef.current) {
        setInternalRefreshing(false);
      }
    }
  }, [isAnonymous, currentUid, reloadAuthAndToken, onRefreshStatus, status?.emailVerified]);

  const handleSendEmailVerification = useCallback(async () => {
    if (
      emailSendingRef.current ||
      emailSending ||
      emailCooldownSeconds > 0 ||
      isAnonymous ||
      !currentUid
    ) {
      return;
    }

    const { auth } = getMobileFirebaseClient();
    const user = auth?.currentUser;
    if (!user || user.isAnonymous) {
      setEmailNotice({
        type: 'error',
        message: 'Please sign in with a registered account to verify your email.',
      });
      return;
    }
    if (user.emailVerified || status?.emailVerified) {
      return;
    }

    emailSendingRef.current = true;
    setEmailSending(true);
    setEmailNotice(null);

    try {
      await sendEmailVerification(user);
      if (!isMountedRef.current || activeUidRef.current !== currentUid) return;
      setEmailSent(true);
      setEmailCooldownSeconds(EMAIL_RESEND_COOLDOWN_SECONDS);
      setEmailNotice({
        type: 'info',
        message:
          'Verification email sent. Check your inbox and tap Check Verification Status once confirmed.',
      });
    } catch (err: unknown) {
      if (!isMountedRef.current || activeUidRef.current !== currentUid) return;
      setEmailNotice({
        type: 'error',
        message: formatVerificationError(err, 'email'),
      });
    } finally {
      emailSendingRef.current = false;
      if (isMountedRef.current) {
        setEmailSending(false);
      }
    }
  }, [emailSending, emailCooldownSeconds, isAnonymous, currentUid, status?.emailVerified]);

  const handleSendPhoneCode = useCallback(async () => {
    if (
      phoneSendingRef.current ||
      phoneSending ||
      phoneCooldownSeconds > 0 ||
      isAnonymous ||
      !currentUid ||
      status?.phoneVerified
    ) {
      return;
    }

    const trimmed = phoneInput.trim();
    if (!isValidE164Phone(trimmed)) {
      setPhoneNotice({
        type: 'error',
        message:
          'Enter a valid phone number in international E.164 format (e.g. +15551234567).',
      });
      return;
    }

    const { auth } = getMobileFirebaseClient();
    const user = auth?.currentUser;
    if (!user || user.isAnonymous || user.uid !== currentUid) {
      setPhoneNotice({
        type: 'error',
        message: 'Please sign in again before verifying your phone number.',
      });
      return;
    }
    if (user.phoneNumber && user.phoneNumber.trim().length > 0) {
      setPhoneNotice({
        type: 'error',
        message: 'A verified phone number is already linked to this account.',
      });
      return;
    }

    phoneSendingRef.current = true;
    setPhoneSending(true);
    setPhoneNotice(null);

    try {
      if (!recaptchaRef.current) {
        recaptchaRef.current = new RecaptchaVerifier(auth, recaptchaContainerId, {
          size: 'invisible',
        });
      }

      const result = await linkWithPhoneNumber(
        user,
        trimmed,
        recaptchaRef.current as unknown as ApplicationVerifier
      );
      if (!isMountedRef.current || activeUidRef.current !== currentUid) {
        clearRecaptchaSafely(recaptchaRef);
        return;
      }

      setConfirmationResult(result);
      setConfirmationUid(currentUid);
      setOtpInput('');
      setPhoneCooldownSeconds(PHONE_OTP_COOLDOWN_SECONDS);
      setPhoneNotice({
        type: 'info',
        message: `SMS verification code sent to ${trimmed}. Enter the 6-digit code below.`,
      });
    } catch (err: unknown) {
      clearRecaptchaSafely(recaptchaRef);
      if (!isMountedRef.current || activeUidRef.current !== currentUid) return;
      setPhoneNotice({
        type: 'error',
        message: formatVerificationError(err, 'phone-send'),
      });
    } finally {
      phoneSendingRef.current = false;
      if (isMountedRef.current) {
        setPhoneSending(false);
      }
    }
  }, [
    phoneSending,
    phoneCooldownSeconds,
    isAnonymous,
    currentUid,
    status?.phoneVerified,
    phoneInput,
    recaptchaContainerId,
  ]);

  const handleConfirmPhoneOtp = useCallback(async () => {
    if (
      confirmingOtpRef.current ||
      otpConfirming ||
      !confirmationResult ||
      confirmationUid !== currentUid ||
      isAnonymous ||
      !currentUid
    ) {
      return;
    }

    setOtpConfirming(true);
    setPhoneNotice(null);

    const expectedUid = currentUid;
    const res = await executePhoneOtpConfirmation({
      confirmingRef: confirmingOtpRef,
      confirmationResult,
      code: otpInput,
      recaptchaRef,
      onSuccess: async () => {
        if (!isMountedRef.current || activeUidRef.current !== expectedUid) return;
        setConfirmationResult(null);
        setConfirmationUid(null);
        setOtpInput('');
        setPhoneCooldownSeconds(0);
        setPhoneNotice({
          type: 'success',
          message: 'Phone number verified and linked!',
        });
        await reloadAuthAndToken();
        if (!isMountedRef.current || activeUidRef.current !== expectedUid) return;
        await onRefreshStatus();
      },
    });

    if (!isMountedRef.current || activeUidRef.current !== expectedUid) return;

    if (!res.ok) {
      if (res.expired) {
        setConfirmationResult(null);
        setConfirmationUid(null);
        setOtpInput('');
      }
      if (res.error) {
        setPhoneNotice({
          type: 'error',
          message: res.error,
        });
      }
    }
    setOtpConfirming(false);
  }, [
    otpConfirming,
    confirmationResult,
    confirmationUid,
    currentUid,
    isAnonymous,
    otpInput,
    reloadAuthAndToken,
    onRefreshStatus,
  ]);

  const handleCancelPhoneOtp = useCallback(() => {
    clearRecaptchaSafely(recaptchaRef);
    setConfirmationResult(null);
    setConfirmationUid(null);
    setOtpInput('');
    setPhoneNotice(null);
  }, []);

  const activeConfirmation =
    confirmationResult && confirmationUid === currentUid ? confirmationResult : null;

  return {
    emailSending,
    emailSent,
    emailCooldownSeconds,
    emailNotice,
    phoneInput,
    setPhoneInput,
    otpInput,
    setOtpInput: (val: string) => setOtpInput(normalizeOtpInput(val)),
    phoneSending,
    otpConfirming,
    phoneCooldownSeconds,
    confirmationResult: activeConfirmation,
    phoneNotice,
    internalRefreshing,
    handleSendEmailVerification,
    handleRefreshStatus,
    handleSendPhoneCode,
    handleConfirmPhoneOtp,
    handleCancelPhoneOtp,
  };
}
