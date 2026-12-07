import React, { useState } from 'react';
import { X, Copy, Check, Share2 } from 'lucide-react';

interface ShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  url: string;
  description?: string;
}

export const ShareModal: React.FC<ShareModalProps> = ({
  isOpen,
  onClose,
  title,
  url,
  description = 'ទស្សនារឿងភាគ និងភាពយន្តគុណភាពខ្ពស់នៅលើ ចក្រភព (Chakrapub)',
}) => {
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const shareText = `${title} - ${description}`;
  const encodedUrl = encodeURIComponent(url);
  const encodedText = encodeURIComponent(shareText);

  const handleCopyLink = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = url;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  const handleNativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title,
          text: description,
          url,
        });
      } catch {
        // User cancelled or share failed silently
      }
    } else {
      handleCopyLink();
    }
  };

  const shareChannels = [
    {
      id: 'facebook',
      name: 'Facebook',
      color: 'from-blue-600 to-blue-700 hover:from-blue-500 hover:to-blue-600',
      icon: (
        <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
          <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
        </svg>
      ),
      action: () => {
        const fbUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}&quote=${encodedText}`;
        window.open(fbUrl, '_blank', 'noopener,noreferrer,width=600,height=500');
      },
    },
    {
      id: 'telegram',
      name: 'Telegram',
      color: 'from-sky-500 to-blue-500 hover:from-sky-400 hover:to-blue-400',
      icon: (
        <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
          <path d="M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zm5.562 8.161c-.18.868-1.488 6.273-2.152 9.091-.28.118-.616.142-.897-.035-.397-.25-1.543-.996-2.42-1.637-.474-.347-.942-.713-.889-1.287.054-.582 1.482-1.996 2.457-2.923.382-.363.738-.724.629-1.077-.107-.348-.686-.182-.992-.093-1.472.432-3.896 1.95-4.821 2.392-.613.292-1.08.312-1.487.185-.494-.153-1.439-.46-2.143-.687-.863-.277-.923-.746-.027-1.096 3.65-1.427 6.084-2.378 7.303-2.854 3.477-1.358 4.2-.1.218 0z"/>
        </svg>
      ),
      action: () => {
        const tgUrl = `https://t.me/share/url?url=${encodedUrl}&text=${encodedText}`;
        window.open(tgUrl, '_blank', 'noopener,noreferrer,width=600,height=500');
      },
    },
    {
      id: 'messenger',
      name: 'Messenger',
      color: 'from-blue-500 to-indigo-600 hover:from-blue-400 hover:to-indigo-500',
      icon: (
        <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
          <path d="M12 0C5.373 0 0 4.974 0 11.111c0 3.498 1.744 6.614 4.469 8.654V24l4.088-2.242c1.092.302 2.247.464 3.443.464 6.627 0 12-4.974 12-11.111C24 4.974 18.627 0 12 0zm1.196 14.935l-3.055-3.26-5.96 3.26 6.557-6.96 3.13 3.26 5.885-3.26-6.557 6.96z"/>
        </svg>
      ),
      action: () => {
        // Universal web intent for messenger or fallback to share dialog
        const msgUrl = `https://www.facebook.com/dialog/send?link=${encodedUrl}&app_id=291494419107518&redirect_uri=${encodedUrl}`;
        window.open(msgUrl, '_blank', 'noopener,noreferrer,width=600,height=500');
      },
    },
    {
      id: 'tiktok',
      name: 'TikTok',
      color: 'from-zinc-900 to-black hover:from-zinc-800 hover:to-zinc-950 border border-zinc-700/60',
      icon: (
        <svg className="w-5 h-5 fill-current text-white" viewBox="0 0 24 24">
          <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64c.298 0 .591.045.87.134V9.41a6.34 6.34 0 0 0-.87-.06 6.34 6.34 0 1 0 6.34 6.34V8.71a8.21 8.21 0 0 0 4.82 1.55v-3.5a4.78 4.78 0 0 1-1.05-.07z"/>
        </svg>
      ),
      action: async () => {
        await handleCopyLink();
        window.open('https://www.tiktok.com/', '_blank', 'noopener,noreferrer');
      },
    },
    {
      id: 'x',
      name: 'X (Twitter)',
      color: 'from-zinc-850 to-zinc-950 hover:from-zinc-750 hover:to-zinc-900 border border-zinc-750',
      icon: (
        <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
        </svg>
      ),
      action: () => {
        const xUrl = `https://twitter.com/intent/tweet?url=${encodedUrl}&text=${encodedText}`;
        window.open(xUrl, '_blank', 'noopener,noreferrer,width=600,height=500');
      },
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fade-in"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-md bg-zinc-900/95 border border-zinc-750/90 rounded-2xl shadow-2xl overflow-hidden p-6 text-zinc-100 animate-scale-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-zinc-800">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">
              <Share2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-black tracking-wide text-white">ចែករំលែករឿងនេះ</h3>
              <p className="text-xs text-zinc-400 truncate max-w-[240px] sm:max-w-xs">{title}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
            aria-label="បិទ"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Social Buttons Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 my-5">
          {shareChannels.map((channel) => (
            <button
              key={channel.id}
              type="button"
              onClick={channel.action}
              className={`flex flex-col items-center justify-center gap-2 p-3.5 rounded-xl bg-gradient-to-b ${channel.color} text-white shadow-md hover:scale-[1.03] active:scale-[0.98] transition-all duration-200 cursor-pointer`}
            >
              {channel.icon}
              <span className="text-xs font-bold tracking-wide">{channel.name}</span>
            </button>
          ))}

          {/* Web Share API Button if supported */}
          {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
            <button
              type="button"
              onClick={handleNativeShare}
              className="flex flex-col items-center justify-center gap-2 p-3.5 rounded-xl bg-gradient-to-b from-emerald-600 to-teal-700 hover:from-emerald-500 hover:to-teal-600 text-white shadow-md hover:scale-[1.03] active:scale-[0.98] transition-all duration-200 cursor-pointer"
            >
              <Share2 className="w-5 h-5" />
              <span className="text-xs font-bold tracking-wide">កម្មវិធីផ្សេងទៀត</span>
            </button>
          )}
        </div>

        {/* Link Copy Field */}
        <div className="mt-2 pt-4 border-t border-zinc-800">
          <label className="block text-xs font-bold text-zinc-300 mb-2">
            តំណភ្ជាប់រឿង (Direct Link)
          </label>
          <div className="flex items-center gap-2 bg-zinc-950/80 border border-zinc-800 rounded-xl p-1.5 focus-within:border-cyan-500 transition-colors">
            <input
              type="text"
              readOnly
              value={url}
              className="w-full bg-transparent px-2 text-xs font-mono text-zinc-300 outline-none select-all truncate"
            />
            <button
              type="button"
              onClick={handleCopyLink}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold cursor-pointer transition-all duration-200 flex-shrink-0 ${
                copied
                  ? 'bg-emerald-500 text-black shadow-lg shadow-emerald-500/30'
                  : 'bg-cyan-500 hover:bg-cyan-400 text-black font-black shadow-lg shadow-cyan-500/20'
              }`}
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                  <span>បានចម្លង</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>ចម្លងលីង</span>
                </>
              )}
            </button>
          </div>
          {copied && (
            <p className="mt-1.5 text-[11px] text-emerald-400 font-medium animate-fade-in flex items-center gap-1">
              <Check className="w-3 h-3" /> បានចម្លងតំណភ្ជាប់ជោគជ័យ! អ្នកអាចយកទៅបិទចែករំលែកបាន។
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
