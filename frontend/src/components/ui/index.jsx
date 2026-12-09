// ============================================================================
// src/components/ui/index.jsx
// Primitivos de UI — botão, input, select, card, toast.
// ============================================================================
import { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { CheckCircle, XCircle, AlertCircle, Info } from 'lucide-react';

// ----------------------------------------------------------------------------
// Button
// ----------------------------------------------------------------------------
export function Button({
    children,
    variant = 'primary',   // primary | danger | ghost | outline
    size = 'md',           // sm | md | lg
    icon: Icon,
    loading = false,
    disabled,
    className = '',
    ...props
}) {
    const base = 'inline-flex items-center justify-center gap-2 rounded-lg font-medium ' +
                 'transition-all focus-visible:ring-2 focus-visible:ring-offset-2 ' +
                 'focus-visible:ring-primary-500 disabled:opacity-50 disabled:cursor-not-allowed';

    const variants = {
        primary: 'bg-primary-700 hover:bg-primary-800 active:bg-primary-900 text-white shadow-sm',
        danger:  'bg-danger-600 hover:bg-danger-700 active:bg-danger-700 text-white shadow-sm',
        ghost:   'bg-transparent hover:bg-slate-100 text-ink',
        outline: 'bg-white hover:bg-slate-50 text-ink border border-border shadow-sm'
    };

    const sizes = {
        sm: 'px-3 py-1.5 text-sm',
        md: 'px-4 py-2.5 text-sm',
        lg: 'px-5 py-3.5 text-base'
    };

    return (
        <button
            className={`${base} ${variants[variant]} ${sizes[size]} ${className}`}
            disabled={disabled || loading}
            {...props}
        >
            {loading ? (
                <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
            ) : Icon ? <Icon className="w-4 h-4" strokeWidth={2.25} /> : null}
            {children}
        </button>
    );
}

// ----------------------------------------------------------------------------
// Card
// ----------------------------------------------------------------------------
export function Card({ children, className = '', padding = 'md' }) {
    const p = padding === 'lg' ? 'p-6' : padding === 'sm' ? 'p-3' : 'p-5';
    return (
        <div className={`bg-surface border border-border rounded-xl shadow-card ${p} ${className}`}>
            {children}
        </div>
    );
}

// ----------------------------------------------------------------------------
// Input com label integrado
// ----------------------------------------------------------------------------
export function Input({ label, error, icon: Icon, className = '', ...props }) {
    return (
        <label className="block">
            {label && (
                <span className="block text-sm font-semibold text-ink mb-1.5">
                    {label}
                </span>
            )}
            <div className="relative">
                <input
                    className={`w-full px-4 py-3 bg-white border rounded-lg text-ink
                                placeholder:text-muted transition-all
                                focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500
                                ${error ? 'border-danger-500' : 'border-border'}
                                ${Icon ? 'pr-11' : ''}
                                ${className}`}
                    {...props}
                />
                {Icon && (
                    <Icon className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted"
                          strokeWidth={2} />
                )}
            </div>
            {error && (
                <span className="block mt-1.5 text-xs text-danger-600">{error}</span>
            )}
        </label>
    );
}

// ----------------------------------------------------------------------------
// Select
// ----------------------------------------------------------------------------
export function Select({ label, error, className = '', children, ...props }) {
    return (
        <label className="block">
            {label && (
                <span className="block text-sm font-semibold text-ink mb-1.5">
                    {label}
                </span>
            )}
            <select
                className={`w-full px-4 py-3 bg-white border rounded-lg text-ink appearance-none
                            bg-[url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24' fill='none' stroke='%2364748B' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><polyline points='6 9 12 15 18 9'/></svg>')]
                            bg-no-repeat bg-[right_0.75rem_center] pr-11
                            focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500
                            ${error ? 'border-danger-500' : 'border-border'}
                            ${className}`}
                {...props}
            >
                {children}
            </select>
            {error && <span className="block mt-1.5 text-xs text-danger-600">{error}</span>}
        </label>
    );
}

// ----------------------------------------------------------------------------
// Toast — sistema simples de notificações
// ----------------------------------------------------------------------------
const ToastContext = createContext(null);

export function ToastProvider({ children }) {
    const [toasts, setToasts] = useState([]);

    const show = useCallback((type, message, opts = {}) => {
        const id = Date.now() + Math.random();
        setToasts(t => [...t, { id, type, message, ...opts }]);
        const ttl = opts.duration ?? 3500;
        if (ttl > 0) {
            setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), ttl);
        }
        return id;
    }, []);

    const remove = useCallback(id => setToasts(t => t.filter(x => x.id !== id)), []);

    const toast = {
        success: (msg, o) => show('success', msg, o),
        error:   (msg, o) => show('error', msg, o),
        warning: (msg, o) => show('warning', msg, o),
        info:    (msg, o) => show('info', msg, o),
        remove
    };

    return (
        <ToastContext.Provider value={toast}>
            {children}
            <ToastViewport toasts={toasts} onDismiss={remove} />
        </ToastContext.Provider>
    );
}

export function useToast() {
    const ctx = useContext(ToastContext);
    if (!ctx) throw new Error('useToast dentro de ToastProvider');
    return ctx;
}

function ToastViewport({ toasts, onDismiss }) {
    return (
        <div className="fixed top-4 right-4 z-50 flex flex-col gap-2 max-w-sm">
            {toasts.map(t => <ToastItem key={t.id} toast={t} onDismiss={onDismiss} />)}
        </div>
    );
}

function ToastItem({ toast, onDismiss }) {
    const cfg = {
        success: { Icon: CheckCircle, bg: 'bg-green-50', border: 'border-green-200', text: 'text-green-800', icon: 'text-green-600' },
        error:   { Icon: XCircle,     bg: 'bg-danger-50', border: 'border-danger-500/40', text: 'text-danger-700', icon: 'text-danger-600' },
        warning: { Icon: AlertCircle, bg: 'bg-orange-50', border: 'border-orange-200', text: 'text-orange-800', icon: 'text-orange-600' },
        info:    { Icon: Info,        bg: 'bg-primary-50', border: 'border-primary-200', text: 'text-primary-800', icon: 'text-primary-600' }
    }[toast.type] || {};
    const { Icon, bg, border, text, icon } = cfg;
    return (
        <div className={`${bg} ${border} ${text} border rounded-lg shadow-lg px-4 py-3 flex items-start gap-3 animate-in slide-in-from-top-2`}
             role="status">
            {Icon && <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${icon}`} />}
            <div className="flex-1 text-sm font-medium">{toast.message}</div>
            <button onClick={() => onDismiss(toast.id)}
                    className="text-current opacity-60 hover:opacity-100 shrink-0"
                    aria-label="Fechar">
                <XCircle className="w-4 h-4" />
            </button>
        </div>
    );
}

// ----------------------------------------------------------------------------
// Modal simples (usado em confirmações)
// ----------------------------------------------------------------------------
export function Modal({ open, onClose, title, children, footer }) {
    useEffect(() => {
        if (!open) return;
        const onEsc = e => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', onEsc);
        return () => window.removeEventListener('keydown', onEsc);
    }, [open, onClose]);

    if (!open) return null;
    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/40"
             onClick={onClose}>
            <div className="bg-surface rounded-xl shadow-xl max-w-md w-full max-h-[90vh] overflow-auto"
                 onClick={e => e.stopPropagation()}>
                {title && (
                    <div className="px-6 pt-6 pb-2">
                        <h2 className="text-lg font-bold text-ink">{title}</h2>
                    </div>
                )}
                <div className="px-6 py-4">{children}</div>
                {footer && (
                    <div className="px-6 py-4 border-t border-border bg-slate-50 rounded-b-xl flex justify-end gap-2">
                        {footer}
                    </div>
                )}
            </div>
        </div>
    );
}
