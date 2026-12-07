import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Download, Share2, PlusSquare, X, CheckCircle2, Sparkles, MoreVertical } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import ImperialLogo from './ImperialLogo';
// @ts-ignore
import registerMagicBg from '../assets/images/register_magic_bg_1783800667369.jpg';

interface PWAInstallBannerProps {
  appTheme?: 'light' | 'dark' | 'cosmic';
  compact?: boolean;
}

export const PWAInstallBanner: React.FC<PWAInstallBannerProps> = ({ appTheme = 'dark', compact = true }) => {
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [isIOS, setIsIOS] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [showIOSModal, setShowIOSModal] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem('chakrapub_pwa_dismissed') === 'true';
    } catch {
      return false;
    }
  });
  const [activeGuideTab, setActiveGuideTab] = useState<'ios' | 'android' | 'pc'>('ios');

  useEffect(() => {
    // 1. Check if already running in standalone mode
    const checkStandalone = () => {
      const isStandaloneMode = 
        window.matchMedia('(display-mode: standalone)').matches ||
        (navigator as any).standalone === true ||
        document.referrer.includes('android-app://');
      setIsStandalone(isStandaloneMode);
    };

    checkStandalone();

    // 2. Check iOS Safari & set default guide tab
    const ua = window.navigator.userAgent;
    const isIOSDevice = /iPhone|iPad|iPod/i.test(ua);
    setIsIOS(isIOSDevice);
    if (isIOSDevice) {
      setActiveGuideTab('ios');
    } else if (/Android/i.test(ua)) {
      setActiveGuideTab('android');
    } else {
      setActiveGuideTab('pc');
    }

    // 3. Listen for deferred prompt
    if ((window as any).deferredPWAInstallPrompt) {
      setDeferredPrompt((window as any).deferredPWAInstallPrompt);
    }

    const handleInstallable = () => {
      if ((window as any).deferredPWAInstallPrompt) {
        setDeferredPrompt((window as any).deferredPWAInstallPrompt);
      }
    };

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      (window as any).deferredPWAInstallPrompt = e;
      setDeferredPrompt(e);
    };

    const handleAppInstalled = () => {
      setInstalled(true);
      setDeferredPrompt(null);
      (window as any).deferredPWAInstallPrompt = null;
    };

    window.addEventListener('pwa-installable', handleInstallable);
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('pwa-installable', handleInstallable);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const handleInstallClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isIOS) {
      setShowIOSModal(true);
      return;
    }

    const promptEvent = deferredPrompt || (window as any).deferredPWAInstallPrompt;

    if (promptEvent) {
      try {
        promptEvent.prompt();
        const choiceResult = await promptEvent.userChoice;
        if (choiceResult.outcome === 'accepted') {
          setInstalled(true);
        }
        setDeferredPrompt(null);
        (window as any).deferredPWAInstallPrompt = null;
      } catch (err) {
        console.error('Error triggering PWA prompt:', err);
      }
    } else {
      setShowIOSModal(true);
    }
  };

  // If already installed as PWA or dismissed
  if (isStandalone || installed || dismissed) {
    return null;
  }

  const isLight = appTheme === 'light';

  return (
    <>
      {/* Compact PWA Badge Mode (Placed next to design banner / header) */}
      {compact ? (
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="flex-shrink-0"
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setShowIOSModal(true);
            }}
            className={`px-2 sm:px-3.5 py-1.5 sm:py-2 rounded-xl border shadow-md backdrop-blur-md transition-all duration-250 flex items-center gap-1 sm:gap-1.5 font-bold text-xs cursor-pointer active:scale-95 ${
              isLight
                ? 'bg-gradient-to-r from-cyan-500/10 via-blue-500/10 to-purple-500/10 border-cyan-500/30 text-zinc-900 hover:border-cyan-500/60'
                : 'bg-gradient-to-r from-cyan-950/70 via-zinc-900/80 to-purple-950/70 border-cyan-500/30 text-white shadow-cyan-500/5 hover:border-cyan-400/60'
            }`}
          >
            <Download className="w-3.5 h-3.5 text-cyan-400 stroke-[2.5] animate-pulse flex-shrink-0" />
            <span className="font-sans font-bold text-[10px] sm:text-xs whitespace-nowrap">
              <span className="hidden sm:inline">របៀប</span>ដំឡើង<span className="hidden md:inline">វេបសាយ</span>
            </span>
            <Sparkles className="w-3 h-3 text-amber-300 hidden xs:inline flex-shrink-0" />
          </button>
        </motion.div>
      ) : (
        /* Full Banner Mode (Fallback) */
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          className={`w-full rounded-2xl p-3 sm:p-3.5 mb-3 border shadow-lg backdrop-blur-md relative overflow-hidden transition-all duration-300 ${
            isLight
              ? 'bg-gradient-to-r from-cyan-500/10 via-blue-500/10 to-purple-500/10 border-cyan-500/30 text-zinc-900'
              : 'bg-gradient-to-r from-cyan-950/80 via-zinc-900/90 to-purple-950/80 border-cyan-500/30 text-white shadow-cyan-500/5'
          }`}
        >
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 relative z-10">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-amber-500/20 to-yellow-500/20 p-0.5 shadow-md flex-shrink-0 flex items-center justify-center border border-amber-500/30">
                <ImperialLogo className="w-full h-full drop-shadow-[0_2px_4px_rgba(0,0,0,0.5)]" />
              </div>
              <div>
                <div className="flex items-center gap-1.5 font-bold text-xs sm:text-sm">
                  <Sparkles className="w-3.5 h-3.5 text-cyan-400 animate-pulse" />
                  <span>ដំឡើងកម្មវិធី ចក្រភព (PWA) លើទូរស័ព្ទដៃ</span>
                </div>
                <p className={`text-[10px] sm:text-xs font-sans ${isLight ? 'text-zinc-600' : 'text-zinc-400'}`}>
                  ទស្សនាលឿនរហ័ស ដើរ Offline បាន ងាយស្រួលបើកពី Home Screen (Android / iOS / PC)
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
              <button
                onClick={handleInstallClick}
                className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-black font-black text-xs flex items-center justify-center gap-1.5 shadow shadow-cyan-500/20 active:scale-95 transition-all duration-200 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{isIOS ? 'របៀបដំឡើងលើ iOS' : 'ដំឡើង App ឥឡូវនេះ'}</span>
              </button>

              <button
                onClick={() => {
                  setDismissed(true);
                  try {
                    localStorage.setItem('chakrapub_pwa_dismissed', 'true');
                  } catch (e) {}
                }}
                className={`p-1.5 rounded-lg transition-colors ${
                  isLight ? 'hover:bg-zinc-200 text-zinc-500' : 'hover:bg-zinc-800 text-zinc-400'
                }`}
                title="បិទ"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </motion.div>
      )}

      {/* iOS / Manual Install Guide Modal with Platform Tabs (Styled like Account Register Modal) */}
      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {showIOSModal && (
            <div 
              className="fixed inset-0 z-[10000] flex items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-md overflow-y-auto cursor-pointer"
              onClick={() => setShowIOSModal(false)}
            >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className={`w-full max-w-[390px] rounded-[32px] shadow-2xl p-4 sm:p-5 relative transition-all duration-300 my-auto flex flex-col max-h-[calc(100dvh-2rem)] overflow-hidden cursor-default ${
                isLight 
                  ? 'border border-zinc-200/60 text-zinc-900 shadow-xl' 
                  : 'text-white border border-cyan-500/30 shadow-2xl shadow-cyan-950/30'
              }`}
              style={{
                backgroundImage: isLight 
                  ? `linear-gradient(to bottom, rgba(255, 255, 255, 0.94), rgba(255, 255, 255, 0.97)), url(${registerMagicBg})`
                  : `linear-gradient(to bottom, rgba(10, 10, 12, 0.88), rgba(6, 6, 8, 0.96)), url(${registerMagicBg})`,
                backgroundSize: 'cover',
                backgroundPosition: 'center'
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Drag Handle Top Bar */}
              <div className="absolute top-0 left-12 right-12 h-8 flex items-center justify-center pointer-events-none z-20">
                <div className={`w-12 h-1 rounded-full mt-2 shadow-inner ${
                  isLight ? 'bg-zinc-200' : 'bg-zinc-800'
                }`} />
              </div>

              {/* Close Button */}
              <button
                onClick={() => setShowIOSModal(false)}
                className={`absolute top-3 right-3 text-sm w-7 h-7 flex items-center justify-center rounded-full transition-all active:scale-95 cursor-pointer z-30 ${
                  isLight
                    ? 'bg-zinc-100 border border-zinc-200 text-zinc-650 hover:text-zinc-900'
                    : 'bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white'
                }`}
                title="បិទ"
              >
                ✕
              </button>

              {/* Tab Selector Spanning Across Top */}
              <div className={`flex border-b mb-2.5 pt-2 flex-shrink-0 ${
                isLight ? 'border-zinc-200' : 'border-zinc-900'
              }`}>
                <button
                  type="button"
                  onClick={() => setActiveGuideTab('ios')}
                  className={`flex-1 pb-1.5 text-xs font-black text-center border-b-2 transition-all cursor-pointer font-sans ${
                    activeGuideTab === 'ios'
                      ? 'border-cyan-500 text-cyan-400'
                      : 'border-transparent text-zinc-500 hover:text-zinc-350'
                  }`}
                >
                  iOS (iPhone)
                </button>
                <button
                  type="button"
                  onClick={() => setActiveGuideTab('android')}
                  className={`flex-1 pb-1.5 text-xs font-black text-center border-b-2 transition-all cursor-pointer font-sans ${
                    activeGuideTab === 'android'
                      ? 'border-cyan-500 text-cyan-400'
                      : 'border-transparent text-zinc-500 hover:text-zinc-350'
                  }`}
                >
                  Android
                </button>
                <button
                  type="button"
                  onClick={() => setActiveGuideTab('pc')}
                  className={`flex-1 pb-1.5 text-xs font-black text-center border-b-2 transition-all cursor-pointer font-sans ${
                    activeGuideTab === 'pc'
                      ? 'border-cyan-500 text-cyan-400'
                      : 'border-transparent text-zinc-500 hover:text-zinc-350'
                  }`}
                >
                  កុំព្យូទ័រ (PC)
                </button>
              </div>

              {/* Modal Header Logo & Title */}
              <div className="text-center space-y-1 mb-2.5 flex-shrink-0">
                <div className="flex items-center justify-center gap-2 mb-0.5">
                  <div className="w-9 h-9 rounded-xl overflow-hidden border border-[#c19a49]/40 shadow-md bg-zinc-900 p-0.5 flex items-center justify-center">
                    <ImperialLogo className="w-full h-full" />
                  </div>
                  <div className="text-left">
                    <h2 className="text-sm font-black tracking-tight text-[#c19a49] font-sans leading-none">
                      ចក្រភព <span className="text-[10px] font-semibold text-zinc-400">Chakrapub</span>
                    </h2>
                    <p className="text-[9px] text-zinc-400 font-sans mt-0.5">
                      ប្រព័ន្ធកម្សាន្តភាពយន្តភាគ
                    </p>
                  </div>
                </div>

                <h3 className={`text-xs font-black font-sans ${isLight ? 'text-zinc-900' : 'text-white'}`}>
                  របៀបដំឡើងកម្មវិធីចក្រភព
                </h3>
              </div>

              {/* Step instructions content */}
              <div className="overflow-visible flex-1 space-y-2 text-xs font-sans my-1 px-1">
                {activeGuideTab === 'ios' && (
                  <div className="space-y-2.5 py-0.5">
                    {/* Step 1 */}
                    <div className="flex items-start gap-2.5">
                      <div className="flex flex-col items-center">
                        <div className="w-5.5 h-5.5 rounded-full bg-cyan-400 text-black font-black flex items-center justify-center text-[9px] shadow-md shadow-cyan-400/20">
                          1
                        </div>
                        <div className={`w-0.5 h-6 ${isLight ? 'bg-zinc-200' : 'bg-zinc-800'} mt-0.5`} />
                      </div>
                      <div className="pt-0.5 space-y-0.5">
                        <h4 className={`font-bold text-[11px] leading-tight ${isLight ? 'text-zinc-850' : 'text-zinc-200'}`}>
                          ចុចប៊ូតុង ចែករំលែក <Share2 className="w-3 h-3 text-cyan-400 inline mx-0.5" /> (Share)
                        </h4>
                        <p className={`text-[10px] leading-snug ${isLight ? 'text-zinc-500' : 'text-zinc-400'}`}>
                          នៅផ្នែកខាងក្រោមនៃ Browser Safari លើ iPhone/iPad
                        </p>
                      </div>
                    </div>

                    {/* Step 2 */}
                    <div className="flex items-start gap-2.5">
                      <div className="flex flex-col items-center">
                        <div className="w-5.5 h-5.5 rounded-full bg-cyan-400 text-black font-black flex items-center justify-center text-[9px] shadow-md shadow-cyan-400/20">
                          2
                        </div>
                        <div className={`w-0.5 h-6 ${isLight ? 'bg-zinc-200' : 'bg-zinc-800'} mt-0.5`} />
                      </div>
                      <div className="pt-0.5 space-y-0.5">
                        <h4 className={`font-bold text-[11px] leading-tight ${isLight ? 'text-zinc-850' : 'text-zinc-200'}`}>
                          ជ្រើសរើស <PlusSquare className="w-3 h-3 text-cyan-400 inline mx-0.5" /> "Add to Home Screen"
                        </h4>
                        <p className={`text-[10px] leading-snug ${isLight ? 'text-zinc-500' : 'text-zinc-400'}`}>
                          (បន្ថែមទៅអេក្រង់ដើម)
                        </p>
                      </div>
                    </div>

                    {/* Step 3 */}
                    <div className="flex items-start gap-2.5">
                      <div className="flex flex-col items-center">
                        <div className="w-5.5 h-5.5 rounded-full bg-cyan-400 text-black font-black flex items-center justify-center text-[9px] shadow-md shadow-cyan-400/20">
                          3
                        </div>
                      </div>
                      <div className="pt-0.5 space-y-0.5">
                        <h4 className={`font-bold text-[11px] leading-tight ${isLight ? 'text-zinc-850' : 'text-zinc-200'}`}>
                          ចុច <CheckCircle2 className="w-3 h-3 text-emerald-400 inline mx-0.5" /> "Add" (បន្ថែម) នៅជ្រុងខាងលើ
                        </h4>
                        <p className={`text-[10px] leading-snug ${isLight ? 'text-zinc-500' : 'text-zinc-400'}`}>
                          រួចជាស្រេច! Logo កម្មវិធី ចក្រភព នឹងបង្ហាញលើ Home Screen
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {activeGuideTab === 'android' && (
                  <div className="space-y-2.5 py-0.5">
                    {/* Step 1 */}
                    <div className="flex items-start gap-2.5">
                      <div className="flex flex-col items-center">
                        <div className="w-5.5 h-5.5 rounded-full bg-cyan-400 text-black font-black flex items-center justify-center text-[9px] shadow-md shadow-cyan-400/20">
                          1
                        </div>
                        <div className={`w-0.5 h-6 ${isLight ? 'bg-zinc-200' : 'bg-zinc-800'} mt-0.5`} />
                      </div>
                      <div className="pt-0.5 space-y-0.5">
                        <h4 className={`font-bold text-[11px] leading-tight ${isLight ? 'text-zinc-850' : 'text-zinc-200'}`}>
                          ចុចលើសញ្ញាចុចបី <MoreVertical className="w-3 h-3 text-cyan-400 inline mx-0.5" /> (Menu)
                        </h4>
                        <p className={`text-[10px] leading-snug ${isLight ? 'text-zinc-500' : 'text-zinc-400'}`}>
                          នៅផ្នែកខាងលើស្តាំនៃកម្មវិធី Google Chrome
                        </p>
                      </div>
                    </div>

                    {/* Step 2 */}
                    <div className="flex items-start gap-2.5">
                      <div className="flex flex-col items-center">
                        <div className="w-5.5 h-5.5 rounded-full bg-cyan-400 text-black font-black flex items-center justify-center text-[9px] shadow-md shadow-cyan-400/20">
                          2
                        </div>
                        <div className={`w-0.5 h-6 ${isLight ? 'bg-zinc-200' : 'bg-zinc-800'} mt-0.5`} />
                      </div>
                      <div className="pt-0.5 space-y-0.5">
                        <h4 className={`font-bold text-[11px] leading-tight ${isLight ? 'text-zinc-850' : 'text-zinc-200'}`}>
                          ជ្រើសរើស "Install app" (ដំឡើងកម្មវិធី)
                        </h4>
                        <p className={`text-[10px] leading-snug ${isLight ? 'text-zinc-500' : 'text-zinc-400'}`}>
                          ឬជ្រើសរើស "Add to Home Screen" ប្រសិនបើគ្មានប៊ូតុងដំឡើង
                        </p>
                      </div>
                    </div>

                    {/* Step 3 */}
                    <div className="flex items-start gap-2.5">
                      <div className="flex flex-col items-center">
                        <div className="w-5.5 h-5.5 rounded-full bg-cyan-400 text-black font-black flex items-center justify-center text-[9px] shadow-md shadow-cyan-400/20">
                          3
                        </div>
                      </div>
                      <div className="pt-0.5 space-y-0.5">
                        <h4 className={`font-bold text-[11px] leading-tight ${isLight ? 'text-zinc-850' : 'text-zinc-200'}`}>
                          ចុច <CheckCircle2 className="w-3 h-3 text-emerald-400 inline mx-0.5" /> "Install" (ដំឡើង)
                        </h4>
                        <p className={`text-[10px] leading-snug ${isLight ? 'text-zinc-500' : 'text-zinc-400'}`}>
                          កម្មវិធីនឹងត្រូវបានបញ្ចូលទៅក្នុងទូរស័ព្ទដៃរបស់លោកអ្នកភ្លាមៗ
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {activeGuideTab === 'pc' && (
                  <div className="space-y-2.5 py-0.5">
                    {/* Step 1 */}
                    <div className="flex items-start gap-2.5">
                      <div className="flex flex-col items-center">
                        <div className="w-5.5 h-5.5 rounded-full bg-cyan-400 text-black font-black flex items-center justify-center text-[9px] shadow-md shadow-cyan-400/20">
                          1
                        </div>
                        <div className={`w-0.5 h-6 ${isLight ? 'bg-zinc-200' : 'bg-zinc-800'} mt-0.5`} />
                      </div>
                      <div className="pt-0.5 space-y-0.5">
                        <h4 className={`font-bold text-[11px] leading-tight ${isLight ? 'text-zinc-850' : 'text-zinc-200'}`}>
                          សម្លឹងមើលទៅលើ URL / Address Bar
                        </h4>
                        <p className={`text-[10px] leading-snug ${isLight ? 'text-zinc-500' : 'text-zinc-400'}`}>
                          នៅផ្នែកខាងស្តាំនៃរបារវាយអាសយដ្ឋាន (Google Chrome / Edge / Brave)
                        </p>
                      </div>
                    </div>

                    {/* Step 2 */}
                    <div className="flex items-start gap-2.5">
                      <div className="flex flex-col items-center">
                        <div className="w-5.5 h-5.5 rounded-full bg-cyan-400 text-black font-black flex items-center justify-center text-[9px] shadow-md shadow-cyan-400/20">
                          2
                        </div>
                        <div className={`w-0.5 h-6 ${isLight ? 'bg-zinc-200' : 'bg-zinc-800'} mt-0.5`} />
                      </div>
                      <div className="pt-0.5 space-y-0.5">
                        <h4 className={`font-bold text-[11px] leading-tight ${isLight ? 'text-zinc-850' : 'text-zinc-200'}`}>
                          ចុចលើរូបតំណាង <Download className="w-3 h-3 text-cyan-400 inline mx-0.5" /> (Install App)
                        </h4>
                        <p className={`text-[10px] leading-snug ${isLight ? 'text-zinc-500' : 'text-zinc-400'}`}>
                          រូបតំណាងអេក្រង់កុំព្យូទ័រដែលមានសញ្ញាព្រួញចុះក្រោម
                        </p>
                      </div>
                    </div>

                    {/* Step 3 */}
                    <div className="flex items-start gap-2.5">
                      <div className="flex flex-col items-center">
                        <div className="w-5.5 h-5.5 rounded-full bg-cyan-400 text-black font-black flex items-center justify-center text-[9px] shadow-md shadow-cyan-400/20">
                          3
                        </div>
                      </div>
                      <div className="pt-0.5 space-y-0.5">
                        <h4 className={`font-bold text-[11px] leading-tight ${isLight ? 'text-zinc-850' : 'text-zinc-200'}`}>
                          ចុច "Install" (ដំឡើង)
                        </h4>
                        <p className={`text-[10px] leading-snug ${isLight ? 'text-zinc-500' : 'text-zinc-400'}`}>
                          វេបសាយនឹងបង្កើតជា Application Standalone ដាច់ដោយឡែកនៅលើ Desktop
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Primary Golden Action Button */}
              <div className="pt-2 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => setShowIOSModal(false)}
                  className="w-full py-2.5 rounded-xl bg-[#c19a49] hover:bg-[#b08938] text-black font-black text-xs sm:text-sm transition-all shadow-lg shadow-[#c19a49]/20 active:scale-95 cursor-pointer font-sans"
                >
                  យល់ព្រម (Next →)
                </button>
              </div>

              {/* Footer Branding */}
              <div className={`mt-2.5 pt-2 border-t text-center flex-shrink-0 ${
                isLight ? 'border-zinc-200' : 'border-zinc-900'
              }`}>
                <p className="text-[9px] text-zinc-500 font-sans">
                  © Chakrapub. រក្សាសិទ្ធិគ្រប់យ៉ាង។
                </p>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>,
      document.body
    )}
    </>
  );
};
