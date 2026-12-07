/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import QRCode from 'qrcode';
import {
  CheckCircle,
  ShieldAlert,
  Award,
  Loader2,
  Sparkles,
  Download,
  RefreshCw
} from 'lucide-react';
const DEFAULT_ABA_PAYMENT_LINK = 'https://link.payway.com.kh/ABAPAYAO565157n';
const DEFAULT_ABA_PAYMENT_LINK_6_MONTHS = 'https://link.payway.com.kh/ABAPAYtn565083i';
const DEFAULT_ABA_PAYMENT_LINK_12_MONTHS = 'https://link.payway.com.kh/ABAPAYVm5650844';
const DEFAULT_PAYWAY_TOKEN = '7b85fe735164ecb7288c00834c5b9062';

function clearAllActiveQrCache(uid: string) {
  try {
    sessionStorage.removeItem(`active_qr_${uid}`);
    sessionStorage.removeItem(`active_qr_${uid}_30`);
    sessionStorage.removeItem(`active_qr_${uid}_180`);
    sessionStorage.removeItem(`active_qr_${uid}_360`);
  } catch (_) {}
}

interface SubscriptionModalProps {
  userId: string;
  userEmail?: string;
  username: string;
  isExtending?: boolean;
  existingExpiresAt?: string;
  onActivated: (subInfo?: {
    status: 'active';
    expiresAt: string;
    timeLeftSeconds: number;
    alreadyActiveOnOpen?: boolean;
  }) => void;
  onClose: () => void;
}

const VIP_PLANS = [
  {
    id: '1m' as const,
    days: 30,
    defaultAmount: '1.99',
    defaultLink: DEFAULT_ABA_PAYMENT_LINK,
    titleKh: '១.៩៩ ដុល្លារ',
    durationKh: '៣០ ថ្ងៃ',
    badgeKh: '១ ខែ'
  },
  {
    id: '6m' as const,
    days: 180,
    defaultAmount: '9.99',
    defaultLink: DEFAULT_ABA_PAYMENT_LINK_6_MONTHS,
    titleKh: '៩.៩៩ ដុល្លារ',
    durationKh: '៦ × ៣០ ថ្ងៃ (១៨០ ថ្ងៃ)',
    badgeKh: '៦ ខែ'
  },
  {
    id: '12m' as const,
    days: 360,
    defaultAmount: '18.99',
    defaultLink: DEFAULT_ABA_PAYMENT_LINK_12_MONTHS,
    titleKh: '១៨.៩៩ ដុល្លារ',
    durationKh: '១២ × ៣០ ថ្ងៃ (៣៦០ ថ្ងៃ)',
    badgeKh: '១២ ខែ'
  }
];

export default function SubscriptionModal({
  userId,
  userEmail = '',
  username,
  isExtending = false,
  existingExpiresAt = '',
  onActivated,
  onClose
}: SubscriptionModalProps) {
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [selectedDays, setSelectedDays] = useState<30 | 180 | 360>(30);
  const baselineExpiresAtMsRef = useRef<number>(
    existingExpiresAt ? new Date(existingExpiresAt).getTime() || 0 : 0
  );
  const baselineLockedRef = useRef<boolean>(baselineExpiresAtMsRef.current > 0);

  // States for Dynamic ABA Bakong KHQR Code Generation
  const [qrLoading, setQrLoading] = useState(true);
  const [qrImage, setQrImage] = useState('');
  const [qrString, setQrString] = useState('');
  const [qrTranId, setQrTranId] = useState('');
  const [qrClientId, setQrClientId] = useState('');
  const [qrToken, setQrToken] = useState(DEFAULT_PAYWAY_TOKEN);
  const [qrAmount, setQrAmount] = useState('1.99');
  const [qrCurrency, setQrCurrency] = useState('USD');
  const [merchantName, setMerchantName] = useState('ENG POR');
  const [qrSimulated, setQrSimulated] = useState(false);
  const [abaPaymentLink, setAbaPaymentLink] = useState(DEFAULT_ABA_PAYMENT_LINK);

  // States for 3-minute QR pending timer and 3-second automatic polling
  const [countdown, setCountdown] = useState(180);
  const [isTimeout, setIsTimeout] = useState(false);
  const [qrError, setQrError] = useState('');
  const [manualChecking, setManualChecking] = useState(false);
  const [manualCheckNotice, setManualCheckNotice] = useState('');

  // States for user's ABA payer name for automatic verification matching
  const [abaPayerName] = useState(username || '');
  const [pendingSince] = useState(Date.now());
  const payerNameRef = useRef(abaPayerName);
  const selectedDaysRef = useRef<30 | 180 | 360>(30);
  const hasActivatedRef = useRef(false);
  const isFetchingQrRef = useRef(false);
  const isVerifyingRef = useRef(false);
  const isMountedRef = useRef(true);
  const qrExpiresAtMsRef = useRef<number>(0);
  const verifyAbortRef = useRef<AbortController | null>(null);
  const lastVisibilityCheckAtRef = useRef<number>(0);
  const qrImgErrorCountRef = useRef<number>(0);
  const onActivatedRef = useRef(onActivated);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      try {
        verifyAbortRef.current?.abort();
      } catch (_) {}
      verifyAbortRef.current = null;
    };
  }, []);

  useEffect(() => {
    selectedDaysRef.current = selectedDays;
  }, [selectedDays]);

  useEffect(() => {
    payerNameRef.current = abaPayerName;
  }, [abaPayerName]);

  useEffect(() => {
    onActivatedRef.current = onActivated;
    onCloseRef.current = onClose;
  }, [onActivated, onClose]);

  // Pre-check on mount: if user is ALREADY an active VIP member and NOT explicitly extending/stacking, sync and close immediately
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    const precheckParams = new URLSearchParams({
      userId,
      name: username || ''
    });
    if (userEmail) precheckParams.set('userEmail', userEmail);
    fetch(`/api/subscription-status?${precheckParams.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !isMountedRef.current || hasActivatedRef.current) return;
        const info = data?.subscriptionInfo;
        if (info && info.status === 'active') {
          const expTime = info.expiresAt ? new Date(info.expiresAt).getTime() : 0;
          if (!isExtending && (!expTime || expTime > Date.now())) {
            hasActivatedRef.current = true;
            clearAllActiveQrCache(userId);
            onActivatedRef.current({
              status: 'active',
              expiresAt: info.expiresAt || '',
              timeLeftSeconds: info.timeLeftSeconds || 86400,
              alreadyActiveOnOpen: true
            });
            onCloseRef.current();
            return;
          }
          if (isExtending && !baselineLockedRef.current && expTime > 0) {
            baselineExpiresAtMsRef.current = expTime;
            baselineLockedRef.current = true;
          }
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [userId, userEmail, username, isExtending]);

  const verifyPaymentStatusOnce = async (options?: {
    forceCheck?: boolean;
  }): Promise<boolean> => {
    if (!isMountedRef.current || hasActivatedRef.current || !userId) return false;
    // Prevent overlapping polling requests on slow Android mobile networks
    if (isVerifyingRef.current && !options?.forceCheck) return false;
    isVerifyingRef.current = true;

    const forceCheck = Boolean(options?.forceCheck);
    const activeDays = selectedDaysRef.current || 30;
    const controller = new AbortController();
    verifyAbortRef.current = controller;
    const reqTimeout = setTimeout(() => controller.abort(), 12000);

    try {
      const currentPayerName = payerNameRef.current;
      const params = new URLSearchParams();
      if (qrTranId) params.set('tranId', qrTranId);
      if (currentPayerName) params.set('name', currentPayerName);
      if (userEmail) params.set('userEmail', userEmail);
      if (isExtending) params.set('extending', '1');
      params.set('since', String(pendingSince));
      params.set('days', String(activeDays));
      if (forceCheck) params.set('force', '1');

      const statusUrl = `/api/subscription-status/${encodeURIComponent(userId)}?${params.toString()}`;
      if (!isMountedRef.current || hasActivatedRef.current) return true;
      try {
        const response = await fetch(statusUrl, { signal: controller.signal });
        if (response.ok && isMountedRef.current) {
          const data = await response.json();
          const incomingExpMs = data?.expiresAt ? new Date(data.expiresAt).getTime() || 0 : 0;
          const isNewExtensionCompleted = !isExtending || incomingExpMs > baselineExpiresAtMsRef.current + 60_000;
          if (data && data.status === 'active' && isNewExtensionCompleted && !hasActivatedRef.current) {
            hasActivatedRef.current = true;
            clearAllActiveQrCache(userId);
            setSuccess(true);
            setTimeout(() => {
              if (!isMountedRef.current) return;
              onActivatedRef.current({
                status: 'active',
                expiresAt: data.expiresAt || '',
                timeLeftSeconds: data.timeLeftSeconds || activeDays * 86400
              });
              onCloseRef.current();
            }, 600);
            return true;
          }
        }
      } catch (_) {}
    } catch (err) {
      console.error('[Subscription Polling Error]', err);
    } finally {
      clearTimeout(reqTimeout);
      if (verifyAbortRef.current === controller) {
        verifyAbortRef.current = null;
      }
      isVerifyingRef.current = false;
    }
    return false;
  };

  const handleManualVerifyPayment = async () => {
    if (manualChecking || hasActivatedRef.current) return;
    setManualChecking(true);
    setManualCheckNotice('');
    try {
      const unlocked = await verifyPaymentStatusOnce({ forceCheck: true });
      if (!unlocked && isMountedRef.current && !hasActivatedRef.current) {
        setManualCheckNotice('មិនទាន់ឃើញការទូទាត់ពីធនាគារនៅឡើយទេ — បើអ្នកទើបតែបង់ប្រាក់ សូមរង់ចាំ ៥ វិនាទី រួចចុចម្ដងទៀត។');
      }
    } finally {
      if (isMountedRef.current) {
        setManualChecking(false);
      }
    }
  };

  // Immediately sync remaining countdown & verify payment once when returning from ABA Mobile App on Android
  useEffect(() => {
    if (!qrTranId || success || hasActivatedRef.current) return;
    const handleReturnFromBankApp = () => {
      if (document.visibilityState === 'hidden' || hasActivatedRef.current || !isMountedRef.current) return;
      const now = Date.now();
      // Sync absolute deadline immediately so Android background sleep never leaves a frozen timer
      if (qrExpiresAtMsRef.current > 0) {
        const remaining = Math.max(0, Math.ceil((qrExpiresAtMsRef.current - now) / 1000));
        setCountdown(remaining);
        if (remaining <= 0) {
          setIsTimeout(true);
          clearAllActiveQrCache(userId);
        }
      }
      // Debounce visibilitychange + focus firing back-to-back on Android app resume
      if (now - lastVisibilityCheckAtRef.current < 2500) return;
      lastVisibilityCheckAtRef.current = now;
      verifyPaymentStatusOnce({ forceCheck: true });
    };
    document.addEventListener('visibilitychange', handleReturnFromBankApp);
    window.addEventListener('focus', handleReturnFromBankApp);
    return () => {
      document.removeEventListener('visibilitychange', handleReturnFromBankApp);
      window.removeEventListener('focus', handleReturnFromBankApp);
    };
  }, [qrTranId, qrClientId, qrToken, qrAmount, success, userId, userEmail, pendingSince, isExtending]);

  // Combined ticker for real-clock countdown (Android sleep-safe) and single-flight 4s status polling
  useEffect(() => {
    if (!qrTranId || success || isTimeout || hasActivatedRef.current) return;

    const countdownInterval = setInterval(() => {
      if (!isMountedRef.current || hasActivatedRef.current) {
        clearInterval(countdownInterval);
        return;
      }
      if (qrExpiresAtMsRef.current > 0) {
        const remaining = Math.max(0, Math.ceil((qrExpiresAtMsRef.current - Date.now()) / 1000));
        setCountdown(remaining);
        if (remaining <= 0) {
          clearInterval(countdownInterval);
          setIsTimeout(true);
          clearAllActiveQrCache(userId);
        }
      } else {
        setCountdown((prev) => {
          if (prev <= 1) {
            clearInterval(countdownInterval);
            setIsTimeout(true);
            clearAllActiveQrCache(userId);
            return 0;
          }
          return prev - 1;
        });
      }
    }, 1000);

    const pollInterval = setInterval(async () => {
      if (!isMountedRef.current || hasActivatedRef.current) {
        clearInterval(pollInterval);
        return;
      }
      if (qrExpiresAtMsRef.current > 0 && Date.now() >= qrExpiresAtMsRef.current) {
        clearInterval(pollInterval);
        setIsTimeout(true);
        return;
      }
      const unlocked = await verifyPaymentStatusOnce({
        forceCheck: false
      });
      if (unlocked) {
        clearInterval(countdownInterval);
        clearInterval(pollInterval);
      }
    }, 4000);

    return () => {
      clearInterval(countdownInterval);
      clearInterval(pollInterval);
    };
  }, [qrTranId, qrClientId, qrToken, qrAmount, success, isTimeout, userId, userEmail, pendingSince, isExtending]);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const generateLocalKhqrDataUrl = async (rawQrString: string): Promise<string> => {
    try {
      return await QRCode.toDataURL(rawQrString, {
        errorCorrectionLevel: 'Q',
        margin: 1,
        width: 560,
        color: {
          dark: '#000000',
          light: '#FFFFFF'
        }
      });
    } catch (e) {
      console.warn('[KHQR Local Render Warning]', e);
      return '';
    }
  };

  const fetchPaymentQr = async (forceNew = false, targetDaysParam?: 30 | 180 | 360) => {
    const targetDays = targetDaysParam || selectedDaysRef.current || 30;
    const planMeta = VIP_PLANS.find((p) => p.days === targetDays) || VIP_PLANS[0];
    if (isFetchingQrRef.current && !forceNew) return;
    isFetchingQrRef.current = true;
    setQrLoading(true);
    setQrError('');
    setManualCheckNotice('');

    let customTierLink = '';
    try {
      const rawBackup = localStorage.getItem('chakrapp_aba_links_backup');
      if (rawBackup) {
        const parsedBackup = JSON.parse(rawBackup);
        if (targetDays === 360 && parsedBackup.abaPaymentLink12Months) {
          customTierLink = String(parsedBackup.abaPaymentLink12Months).trim();
        } else if (targetDays === 180 && parsedBackup.abaPaymentLink6Months) {
          customTierLink = String(parsedBackup.abaPaymentLink6Months).trim();
        } else if (targetDays === 30 && parsedBackup.abaPaymentLink) {
          customTierLink = String(parsedBackup.abaPaymentLink).trim();
        }
      }
    } catch (_) {}

    try {
      let data: any = null;
      const endpoint = '/api/get-payment-qr';
      for (let attempt = 0; attempt < 2; attempt++) {
        const apiController = new AbortController();
        const apiTimeoutId = setTimeout(() => apiController.abort(), 14000);
        try {
          const response = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              userId,
              days: targetDays,
              planId: planMeta.id,
              customLink: customTierLink || planMeta.defaultLink,
              forceNew: forceNew || attempt > 0
            }),
            signal: apiController.signal
          });
          clearTimeout(apiTimeoutId);
          if (response.ok) {
            const candidate = await response.json();
            if (
              candidate?.success &&
              typeof candidate?.qr_string === 'string' &&
              candidate.qr_string.startsWith('000201')
            ) {
              data = candidate;
              break;
            }
          }
        } catch (_) {
          clearTimeout(apiTimeoutId);
        }
      }

      if (!isMountedRef.current) return;

      let realQrString = data?.success && data?.qr_string ? String(data.qr_string) : '';
      let finalQrImage = data?.success && data?.qr_image ? String(data.qr_image) : '';
      let resolvedTranId = data?.tran_id ? String(data.tran_id) : '';
      let resolvedClientId =
        (data?.client_id ? String(data.client_id) : '') ||
        realQrString.match(/PAYWAY@ABA01\d{2}(\d+-\d+(?:-\d+)?)/)?.[1] ||
        '';
      let resolvedToken = data?.token ? String(data.token) : DEFAULT_PAYWAY_TOKEN;
      let expSeconds = Number(data?.expire_in_sec) > 0 ? Number(data.expire_in_sec) : 180;
      let resolvedAmount = data?.amount ? String(data.amount) : planMeta.defaultAmount;
      let resolvedCurrency = data?.currency ? String(data.currency) : 'USD';
      let resolvedMerchant = data?.merchant_name ? String(data.merchant_name) : 'ENG POR';
      let resolvedLink = data?.aba_payment_link
        ? String(data.aba_payment_link)
        : customTierLink || planMeta.defaultLink;

      // Never show an untrackable offline browser QR (which causes Android users to pay without auto-unlocking!)
      if (!realQrString || !realQrString.startsWith('000201') || !resolvedTranId) {
        qrExpiresAtMsRef.current = 0;
        setQrString('');
        setQrImage('');
        setQrTranId('');
        setQrError('ប្រព័ន្ធធនាគារកំពុងមមាញឹក ឬអ៊ីនធឺណិតយឺត។ សូមចុចប៊ូតុងខាងក្រោមដើម្បីបង្កើត QR ធនាគារម្ដងទៀត!');
        return;
      }

      if (realQrString && realQrString.startsWith('000201')) {
        const localDataUrl = await generateLocalKhqrDataUrl(realQrString);
        if (localDataUrl) {
          finalQrImage = localDataUrl;
        }
      }

      if (!isMountedRef.current) return;
      qrImgErrorCountRef.current = 0;
      baselineLockedRef.current = true;

      setQrString(realQrString);
      setQrImage(finalQrImage);
      setQrTranId(resolvedTranId);
      setQrClientId(resolvedClientId);
      setQrToken(resolvedToken);
      setQrAmount(resolvedAmount);
      setQrCurrency(resolvedCurrency);
      setMerchantName(resolvedMerchant);
      setQrSimulated(false);
      setAbaPaymentLink(resolvedLink);

      // Persist active KHQR session to sessionStorage with absolute expiration timestamp
      const expiresAt = Date.now() + expSeconds * 1000;
      qrExpiresAtMsRef.current = expiresAt;
      const cacheData = {
        qr_version: 3,
        days: targetDays,
        qr_image: finalQrImage,
        qr_string: realQrString,
        tran_id: resolvedTranId,
        client_id: resolvedClientId,
        token: resolvedToken,
        amount: resolvedAmount,
        currency: resolvedCurrency,
        merchant_name: resolvedMerchant,
        simulated: false,
        aba_payment_link: resolvedLink,
        expiresAt
      };
      try {
        sessionStorage.setItem(`active_qr_${userId}_${targetDays}`, JSON.stringify(cacheData));
      } catch (_) {}

      setCountdown(expSeconds);
      setIsTimeout(false);
    } finally {
      isFetchingQrRef.current = false;
      if (isMountedRef.current) {
        setQrLoading(false);
      }
    }
  };

  const handleGenerateNewQr = () => {
    try {
      sessionStorage.removeItem(`active_qr_${userId}_${selectedDays}`);
    } catch (_) {}
    setIsTimeout(false);
    setCountdown(180);
    fetchPaymentQr(true, selectedDays);
  };

  const handleSelectPlan = (days: 30 | 180 | 360) => {
    if (days === selectedDays && !isTimeout) return;
    setSelectedDays(days);
    selectedDaysRef.current = days;
    setIsTimeout(false);
    setCountdown(180);
    fetchPaymentQr(false, days);
  };

  // Restore active real KHQR session from sessionStorage within 3 minutes window
  useEffect(() => {
    let restored = false;
    try {
      const rawCache = sessionStorage.getItem(`active_qr_${userId}_${selectedDays}`);
      if (rawCache) {
        const cache = JSON.parse(rawCache);
        const remainingSecs = Math.floor((cache.expiresAt - Date.now()) / 1000);
        const isValidCachedKhqr =
          cache.qr_version === 3 &&
          typeof cache.qr_string === 'string' &&
          cache.qr_string.startsWith('000201') &&
          !cache.simulated;

        if (remainingSecs > 25 && cache.tran_id && isValidCachedKhqr) {
          qrExpiresAtMsRef.current = Number(cache.expiresAt) || Date.now() + remainingSecs * 1000;
          qrImgErrorCountRef.current = 0;
          baselineLockedRef.current = true;
          setQrImage(cache.qr_image || '');
          setQrString(cache.qr_string);
          setQrTranId(cache.tran_id);
          setQrClientId(cache.client_id || '');
          setQrToken(cache.token || DEFAULT_PAYWAY_TOKEN);
          setQrAmount(cache.amount || '1.99');
          setQrCurrency(cache.currency || 'USD');
          setMerchantName(cache.merchant_name || 'ENG POR');
          setQrSimulated(false);
          if (cache.aba_payment_link) setAbaPaymentLink(cache.aba_payment_link);
          setCountdown(remainingSecs);
          setIsTimeout(false);
          setQrLoading(false);
          restored = true;
          if (!cache.qr_image) {
            generateLocalKhqrDataUrl(cache.qr_string).then((url) => {
              if (url && isMountedRef.current) setQrImage(url);
            });
          }
        } else {
          sessionStorage.removeItem(`active_qr_${userId}_${selectedDays}`);
        }
      }
    } catch (e) {
      console.warn('[Subscription Modal] Cached QR parse failed', e);
    }

    if (!restored) {
      fetchPaymentQr(false, selectedDays);
    }
  }, [userId]);

  const handleSimulatedCallback = async () => {
    if (hasActivatedRef.current) return;
    setLoading(true);
    try {
      const activeDays = selectedDaysRef.current || 30;
      const response = await fetch('/api/test/simulate-telegram-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, tranId: qrTranId, days: activeDays, amount: qrAmount })
      });
      const data = await response.json();
      if (data.success && !hasActivatedRef.current) {
        hasActivatedRef.current = true;
        try {
          sessionStorage.removeItem(`active_qr_${userId}_${activeDays}`);
        } catch (_) {}
        setSuccess(true);
        setTimeout(() => {
          onActivatedRef.current({
            status: 'active',
            expiresAt: data.expiresAt || new Date(Date.now() + activeDays * 24 * 3600 * 1000).toISOString(),
            timeLeftSeconds: activeDays * 24 * 3600
          });
          onCloseRef.current();
        }, 600);
      }
    } catch (err) {
      console.error('[Simulate Payment Error]', err);
    } finally {
      setLoading(false);
    }
  };

  const qrCodeSrc = qrImage
    ? qrImage.startsWith('data:')
      ? qrImage
      : `data:image/png;base64,${qrImage}`
    : qrString
      ? `https://api.qrserver.com/v1/create-qr-code/?size=500x500&ecc=M&margin=0&data=${encodeURIComponent(qrString)}`
      : `https://api.qrserver.com/v1/create-qr-code/?size=500x500&ecc=M&margin=0&data=${encodeURIComponent(abaPaymentLink)}`;

  const loadImage = (src: string): Promise<HTMLImageElement> =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });

  const handleDownloadQr = async () => {
    try {
      const [qrImg, khqrLogoImg, bakongLogoImg] = await Promise.all([
        loadImage(qrCodeSrc),
        loadImage('/images/khqr-icon.svg').catch(() => null),
        loadImage('/images/bakong.svg').catch(() => null)
      ]);

      const canvas = document.createElement('canvas');
      const cardW = 680;
      const cardH = 880;
      canvas.width = cardW;
      canvas.height = cardH;
      const ctx = canvas.getContext('2d');

      if (ctx) {
        // White card background
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, cardW, cardH);

        // Top Red KHQR Header (#E21A1A)
        const headerH = 108;
        ctx.fillStyle = '#E21A1A';
        ctx.fillRect(0, 0, cardW, headerH);

        // Draw KHQR vector logo or fallback text in header
        if (khqrLogoImg) {
          const logoH = 36;
          const logoW = (khqrLogoImg.width / (khqrLogoImg.height || 1)) * logoH || 150;
          ctx.drawImage(khqrLogoImg, (cardW - logoW) / 2, (headerH - logoH) / 2, logoW, logoH);
        } else {
          ctx.fillStyle = '#FFFFFF';
          ctx.font = '900 42px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('KHQR', cardW / 2, headerH / 2);
        }

        // Top-right diagonal red triangle fold below header
        const foldSize = 54;
        ctx.fillStyle = '#E21A1A';
        ctx.beginPath();
        ctx.moveTo(cardW - foldSize, headerH);
        ctx.lineTo(cardW, headerH);
        ctx.lineTo(cardW, headerH + foldSize);
        ctx.closePath();
        ctx.fill();

        // Merchant Name & Amount
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.fillStyle = '#374151';
        ctx.font = '600 28px sans-serif';
        ctx.fillText((merchantName || 'ENG POR').toUpperCase(), 64, headerH + 62);

        ctx.fillStyle = '#111827';
        ctx.font = '800 54px sans-serif';
        const amountText = qrAmount || '1.99';
        ctx.fillText(amountText, 64, headerH + 124);

        const amountWidth = ctx.measureText(amountText).width;
        ctx.fillStyle = '#4B5563';
        ctx.font = '600 28px sans-serif';
        ctx.fillText(qrCurrency || 'USD', 64 + amountWidth + 14, headerH + 122);

        // Dashed divider line
        const dividerY = headerH + 160;
        ctx.strokeStyle = '#D1D5DB';
        ctx.lineWidth = 3;
        ctx.setLineDash([12, 10]);
        ctx.beginPath();
        ctx.moveTo(0, dividerY);
        ctx.lineTo(cardW, dividerY);
        ctx.stroke();
        ctx.setLineDash([]);

        // Draw QR Code Matrix centered in lower body
        const qrSize = 480;
        const qrX = (cardW - qrSize) / 2;
        const qrY = dividerY + (cardH - dividerY - qrSize) / 2;
        ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);

        // Draw Authentic Bakong Emblem in the center of the QR code
        const emblemSize = 80;
        const emblemX = qrX + (qrSize - emblemSize) / 2;
        const emblemY = qrY + (qrSize - emblemSize) / 2;
        if (bakongLogoImg) {
          ctx.drawImage(bakongLogoImg, emblemX, emblemY, emblemSize, emblemSize);
        }

        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (blob) {
          const objectUrl = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = objectUrl;
          link.download = `ABA-KHQR-${qrTranId || 'payment'}.png`;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
          return;
        }
        const canvasDataUrl = canvas.toDataURL('image/png');
        const link = document.createElement('a');
        link.href = canvasDataUrl;
        link.download = `ABA-KHQR-${qrTranId || 'payment'}.png`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        return;
      }
    } catch (err) {
      console.error('Canvas download error, fallback to direct download:', err);
    }

    const link = document.createElement('a');
    link.href = qrCodeSrc;
    link.download = `ABA-KHQR-${qrTranId || 'payment'}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div
      id="subscription-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-sm overflow-y-auto animate-fade-in"
    >
      <div className="relative w-full max-w-[380px] my-auto bg-[#0b0e1b] border border-amber-500/30 rounded-3xl shadow-2xl shadow-black/80 overflow-hidden text-white transition-all duration-200">
        {/* Top Accent Gold Bar */}
        <div className="h-1.5 w-full bg-gradient-to-r from-[#c19a49] via-amber-300 to-[#c19a49]"></div>

        {/* Close Button unless success */}
        {!success && (
          <button
            id="close-sub-modal-btn"
            onClick={onClose}
            type="button"
            className="absolute top-4 right-4 text-zinc-400 hover:text-white transition-colors text-xs w-7 h-7 flex items-center justify-center rounded-full bg-zinc-900 border border-zinc-800 z-40 cursor-pointer"
          >
            ✕
          </button>
        )}

        <div className="p-5 sm:p-6">
          {success ? (
            <div className="flex flex-col items-center justify-center text-center py-10 animate-fade-in">
              <div className="p-4 mb-6 rounded-full bg-gradient-to-tr from-[#c19a49] to-amber-200 text-black shadow-lg">
                <CheckCircle className="w-12 h-12" />
              </div>
              <h3 className="text-2xl font-black text-white mb-2 font-sans">ការទូទាត់ប្រាក់បានជោគជ័យ</h3>
            </div>
          ) : (
            <div>
              {/* Header */}
              <div className="flex items-center gap-3 mb-4">
                <div className="p-2.5 rounded-2xl bg-[#c19a49]/15 text-[#c19a49] border border-[#c19a49]/30 shadow-md">
                  <Award className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-black text-white font-sans">ជាវសមាជិកភាព ចក្រភព VIP</h3>
                </div>
              </div>

              {/* 3-Tier VIP Package Selector */}
              <div className="grid grid-cols-3 gap-2 mb-3">
                {VIP_PLANS.map((plan) => {
                  const isSelected = selectedDays === plan.days;
                  return (
                    <button
                      key={plan.id}
                      type="button"
                      onClick={() => handleSelectPlan(plan.days as 30 | 180 | 360)}
                      className={`p-2.5 rounded-2xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                        isSelected
                          ? 'bg-[#c19a49]/20 border-[#c19a49] text-white shadow-lg shadow-[#c19a49]/15 scale-[1.02]'
                          : 'bg-zinc-950/70 border-zinc-800/80 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                      }`}
                    >
                      <span className={`text-[10px] font-black uppercase ${isSelected ? 'text-[#c19a49]' : 'text-zinc-400'}`}>
                        {plan.badgeKh}
                      </span>
                      <span className="text-sm font-black text-white font-sans">${plan.defaultAmount}</span>
                      <span className="text-[9px] text-zinc-400 leading-tight font-sans">
                        {plan.days === 30 ? '៣០ ថ្ងៃ' : plan.days === 180 ? '៦×៣០ ថ្ងៃ' : '១២×៣០ ថ្ងៃ'}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Price/Package Details */}
              <div className="flex items-center justify-between p-3.5 mb-4 rounded-2xl bg-zinc-950/70 border border-zinc-850">
                <div className="text-left">
                  <span className="text-[10px] text-[#c19a49] font-black uppercase tracking-wider block">
                    {selectedDays === 360
                      ? 'កញ្ចប់សេវាកម្ម ១២ × ៣០ ថ្ងៃ'
                      : selectedDays === 180
                        ? 'កញ្ចប់សេវាកម្ម ៦ × ៣០ ថ្ងៃ'
                        : 'កញ្ចប់សេវាកម្ម ៣០ ថ្ងៃ'}
                  </span>
                  <span className="text-sm font-extrabold text-white">គម្រោងទស្សនាគ្រប់រឿងភាគ</span>
                </div>
                <div className="text-right">
                  <div className="flex items-baseline gap-0.5 justify-end">
                    <span className="text-2xl font-black text-[#c19a49] font-sans">${qrAmount || '1.99'}</span>
                    <span className="text-[10px] text-zinc-500">{qrCurrency || 'USD'}</span>
                  </div>
                  <span className="text-[9px] text-zinc-400 block leading-none mt-0.5 font-sans">
                    / {selectedDays === 360 ? '១២×៣០ ថ្ងៃ (៣៦០ ថ្ងៃ)' : selectedDays === 180 ? '៦×៣០ ថ្ងៃ (១៨០ ថ្ងៃ)' : '៣០ ថ្ងៃ'}
                  </span>
                </div>
              </div>

              {/* QR and Payment Code details */}
              <div className="space-y-4">
                {qrLoading ? (
                  <div className="flex flex-col items-center justify-center p-6 bg-zinc-950/50 rounded-2xl border border-zinc-850 h-64 max-w-[268px] mx-auto gap-3">
                    <Loader2 className="w-8 h-8 text-[#c19a49] animate-spin" />
                    <span className="text-xs text-zinc-400 font-sans">រងចាំបន្តិច...</span>
                  </div>
                ) : (
                  <div className="flex flex-col gap-3 max-w-xs mx-auto">
                    <div className="p-3.5 rounded-2xl bg-zinc-950/80 border border-zinc-850 text-center space-y-3">
                      {qrError ? (
                        <div className="flex flex-col items-center justify-center py-6 px-4 space-y-4 bg-zinc-950 rounded-2xl border border-amber-500/30 min-h-[240px] animate-fade-in">
                          <div className="p-3 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20">
                            <ShieldAlert className="w-7 h-7" />
                          </div>
                          <div className="space-y-1">
                            <p className="text-xs text-amber-300 font-sans font-black leading-tight">
                              មិនអាចបង្កើត QR ធនាគារបានទេ
                            </p>
                            <p className="text-[11px] text-zinc-400 leading-relaxed font-sans">{qrError}</p>
                          </div>
                          <button
                            type="button"
                            onClick={handleGenerateNewQr}
                            className="px-5 py-2.5 bg-[#c19a49] hover:bg-[#b08a3f] text-black font-extrabold rounded-xl text-xs transition-all flex items-center justify-center gap-2 cursor-pointer shadow-lg active:scale-95 mx-auto"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>ព្យាយាមបង្កើត QR ម្ដងទៀត</span>
                          </button>
                        </div>
                      ) : isTimeout ? (
                        <div className="flex flex-col items-center justify-center py-6 px-4 space-y-3.5 bg-zinc-950 rounded-2xl border border-red-500/30 min-h-[240px] animate-fade-in">
                          <div className="p-3 rounded-full bg-red-500/10 text-red-500 border border-red-500/20">
                            <ShieldAlert className="w-7 h-7" />
                          </div>
                          <div className="space-y-1">
                            <p className="text-xs text-red-400 font-sans font-black uppercase tracking-wider leading-tight">QR កូដហួសកំណត់ (៣នាទី)</p>
                            <p className="text-[10px] text-zinc-400 leading-normal font-sans">
                              បើអ្នកបានបង់ប្រាក់រួចហើយ សូមចុច «ផ្ទៀងផ្ទាត់ការបង់ប្រាក់» ឬបង្កើត QR ថ្មី
                            </p>
                          </div>
                          <div className="flex flex-col gap-2 w-full max-w-[230px]">
                            <button
                              type="button"
                              onClick={handleManualVerifyPayment}
                              disabled={manualChecking}
                              className="w-full px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-black font-extrabold rounded-xl text-xs transition-all flex items-center justify-center gap-2 cursor-pointer shadow-lg active:scale-95"
                            >
                              {manualChecking ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <CheckCircle className="w-3.5 h-3.5" />
                              )}
                              <span>ខ្ញុំបានបង់ប្រាក់រួចហើយ (ផ្ទៀងផ្ទាត់)</span>
                            </button>
                            <button
                              type="button"
                              onClick={handleGenerateNewQr}
                              className="w-full px-4 py-2.5 bg-[#c19a49] hover:bg-[#b08a3f] text-black font-extrabold rounded-xl text-xs transition-all flex items-center justify-center cursor-pointer shadow-lg active:scale-95"
                            >
                              <span>បង្កើត QR កូដថ្មី</span>
                            </button>
                          </div>
                          {manualCheckNotice && (
                            <p className="text-[11px] text-amber-300 font-sans leading-relaxed px-2">
                              {manualCheckNotice}
                            </p>
                          )}
                        </div>
                      ) : (
                        <>
                          <span className="text-[11px] text-[#c19a49] font-black uppercase tracking-wider block font-sans">
                            ស្កេន KHQR ខាងក្រោមដើម្បីទូទាត់
                          </span>

                          {/* Authentic Official Bakong / ABA PayWay KHQR Card */}
                          <div
                            id="authentic-khqr-card"
                            className="w-full max-w-[260px] mx-auto rounded-[20px] bg-white shadow-[0_10px_30px_rgba(0,0,0,0.5)] overflow-hidden font-sans text-[#111827] text-left select-none"
                          >
                            {/* Official Red KHQR Top Header Bar */}
                            <div className="bg-[#E21A1A] h-[44px] flex items-center justify-center relative">
                              <img
                                src="/images/khqr-icon.svg"
                                alt="KHQR"
                                className="h-[15px] w-auto object-contain pointer-events-none"
                              />
                            </div>

                            {/* Signature Top-Right Red Diagonal Triangle Fold */}
                            <div className="flex justify-end">
                              <div className="w-0 h-0 border-l-[22px] border-l-transparent border-t-[22px] border-t-[#E21A1A]" />
                            </div>

                            {/* Merchant Name & Amount */}
                            <div className="px-6 pt-0 pb-3 -mt-2">
                              <p className="text-[12px] text-[#374151] font-semibold uppercase tracking-wide leading-tight truncate">
                                {merchantName || 'ENG POR'}
                              </p>
                              <div className="flex items-baseline gap-1.5 mt-1">
                                <span className="text-[22px] font-extrabold text-[#111827] leading-none tracking-tight">
                                  {qrAmount || '1.99'}
                                </span>
                                <span className="text-[12px] font-semibold text-[#4B5563] uppercase">
                                  {qrCurrency || 'USD'}
                                </span>
                              </div>
                            </div>

                            {/* Dashed Line Divider */}
                            <div className="w-full border-b border-dashed border-[#D1D5DB]" />

                            {/* Crisp QR Matrix with Official Bakong Emblem in Center */}
                            <div className="p-5 bg-white flex items-center justify-center">
                              <div className="relative w-[192px] h-[192px] bg-white flex items-center justify-center">
                                <img
                                  src={qrCodeSrc || undefined}
                                  alt="ABA Bakong KHQR Code"
                                  className="w-full h-full object-contain"
                                  referrerPolicy="no-referrer"
                                  onError={async () => {
                                    if (qrImgErrorCountRef.current >= 1) {
                                      setQrError('មិនអាចបង្ហាញរូបភាព QR បានទេ។ សូមចុចព្យាយាមម្ដងទៀត!');
                                      return;
                                    }
                                    qrImgErrorCountRef.current += 1;
                                    if (qrString && qrString.startsWith('000201')) {
                                      const localUrl = await generateLocalKhqrDataUrl(qrString);
                                      if (localUrl && isMountedRef.current) setQrImage(localUrl);
                                    } else {
                                      setQrError('មិនអាចផ្ទុករូបភាព QR បានទេ។ សូមចុចបង្កើត QR ម្ដងទៀត!');
                                    }
                                  }}
                                />
                                {/* Official Bakong Center Symbol (/images/bakong.svg) */}
                                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                                  <img
                                    src="/images/bakong.svg"
                                    alt="Bakong"
                                    className="w-[34px] h-[34px] rounded-full shadow-sm"
                                  />
                                </div>
                              </div>
                            </div>
                          </div>

                          {/* Download & Instant Verify Buttons */}
                          <div className="flex flex-col items-center gap-2 mt-3">
                            <button
                              type="button"
                              onClick={handleDownloadQr}
                              className="flex items-center justify-center gap-2 w-full max-w-[230px] px-4 py-2.5 bg-gradient-to-r from-cyan-500 to-blue-500 hover:from-cyan-400 hover:to-blue-400 text-black font-black rounded-xl text-xs font-sans transition-all active:scale-95 cursor-pointer shadow-md"
                            >
                              <Download className="w-4 h-4 stroke-[2.5]" />
                              <span>Download QR</span>
                            </button>

                            <button
                              type="button"
                              onClick={handleManualVerifyPayment}
                              disabled={manualChecking}
                              className="flex items-center justify-center gap-2 w-full max-w-[230px] px-4 py-2 bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-60 border border-emerald-500/40 text-emerald-300 font-bold rounded-xl text-[11px] font-sans transition-all active:scale-95 cursor-pointer"
                            >
                              {manualChecking ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <CheckCircle className="w-3.5 h-3.5" />
                              )}
                              <span>{manualChecking ? 'កំពុងផ្ទៀងផ្ទាត់...' : 'ខ្ញុំបានបង់ប្រាក់រួចហើយ (ផ្ទៀងផ្ទាត់)'}</span>
                            </button>

                            {manualCheckNotice && (
                              <p className="text-[10px] text-amber-300 font-sans leading-relaxed max-w-[250px] text-center">
                                {manualCheckNotice}
                              </p>
                            )}
                          </div>

                          {/* Countdown Timer Badge */}
                          <div className="mt-2 flex items-center justify-center gap-1.5 bg-zinc-900/90 px-3 py-1.5 rounded-xl border border-zinc-800 max-w-[210px] mx-auto">
                            <span className="w-2 h-2 rounded-full bg-[#c19a49] animate-pulse"></span>
                            <span className="text-xs font-bold text-[#c19a49] font-mono">រង់ចាំការទូទាត់៖ {formatTime(countdown)}</span>
                          </div>

                          <div className="text-[11px] text-red-400 font-extrabold mt-3 font-sans leading-relaxed max-w-[280px] mx-auto text-center bg-red-950/30 border border-red-900/40 p-3 rounded-xl shadow-inner">
                            ⚠️ សូមបញ្ជាក់៖ QR code នេះអាចស្កេនទូទាត់បានតែម្ដងគត់សូមធ្វើការលុបQR code ចេញបន្ទាប់ពីទូទាត់រួចហើយ មានរយៈពេល៣នាទីសម្រាប់ទូទាត់ បើផុតការកំណត់សូមចុចបង្កើត QR code ថ្មីបាន។
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Simulate Callback (only if simulated mode is explicitly returned) */}
              {!qrLoading && qrTranId && qrSimulated && (
                <div className="flex flex-col gap-2 max-w-xs mx-auto mt-4">
                  <button
                    type="button"
                    onClick={handleSimulatedCallback}
                    disabled={loading}
                    className="flex items-center justify-center gap-2 w-full py-2.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 font-semibold rounded-xl text-[11px] transition-all cursor-pointer shadow-md active:scale-98"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#c19a49]" />
                    <span>ធ្វើតេស្តសាកល្បង៖ ក្លែងបន្លំទូទាត់ជោគជ័យ</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
