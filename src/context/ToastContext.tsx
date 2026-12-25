import React, { createContext, useCallback, useContext, useState } from 'react';

type ToastTone = 'info' | 'success' | 'error';

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastContextValue {
  showToast: (message: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

let toastSeq = 1;

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, tone: ToastTone = 'info') => {
      const id = toastSeq++;
      setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
      window.setTimeout(() => {
        dismiss(id);
      }, 3600);
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          aria-atomic="false"
          className="fixed bottom-20 lg:bottom-6 right-4 left-4 sm:left-auto sm:max-w-sm z-[70] flex flex-col gap-2 pointer-events-none"
        >
          {toasts.map((toast) => {
            const toneClass =
              toast.tone === 'success'
                ? 'bg-[#2F094B] text-white border-gold-soft/70'
                : toast.tone === 'error'
                  ? 'bg-rose-900 text-white border-rose-300/60'
                  : 'bg-[#431067] text-white border-white/25';
            const iconClass =
              toast.tone === 'success'
                ? 'fa-circle-check text-gold-soft'
                : toast.tone === 'error'
                  ? 'fa-circle-exclamation text-rose-200'
                  : 'fa-bell text-gold-soft';
            return (
              <div
                key={toast.id}
                role="status"
                className={`pointer-events-auto flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl border shadow-xl text-xs sm:text-sm font-medium ${toneClass}`}
              >
                <i className={`fa-solid ${iconClass} mt-0.5 shrink-0`} aria-hidden="true" />
                <span className="flex-1 leading-snug">{toast.message}</span>
                <button
                  type="button"
                  onClick={() => dismiss(toast.id)}
                  aria-label="Dismiss notification"
                  className="text-white/70 hover:text-white shrink-0 cursor-pointer"
                >
                  <i className="fa-solid fa-xmark text-xs" aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </ToastContext.Provider>
  );
};

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return ctx;
}
