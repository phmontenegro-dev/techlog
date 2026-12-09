// ============================================================================
// Login — tela de entrada. Login = nome.sobrenome (user_totvs).
// ============================================================================
import { useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { User2, Lock, LogIn } from 'lucide-react';
import { Button, Input } from '../components/ui';
import { LoginLogo } from '../components/layout/Logo';
import { useAuth } from '../contexts/AuthContext';

export function Login() {
    const { user, login, loading } = useAuth();
    const [loginStr, setLoginStr] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState(null);
    const location = useLocation();

    if (user) return <Navigate to={location.state?.from || '/operacoes'} replace />;

    async function onSubmit(e) {
        e.preventDefault();
        setError(null);
        const result = await login(loginStr.trim(), password);
        if (!result.ok) setError(result.error);
    }

    return (
        <div className="min-h-screen bg-gradient-to-br from-primary-800 to-sidebar-bg
                        flex items-center justify-center p-4">
            <div className="w-full max-w-md">
                {/* Mark grande em card branco */}
                <div className="text-center mb-6">
                    <div className="inline-flex bg-white rounded-2xl p-6 shadow-xl">
                        <LoginLogo size={80} />
                    </div>
                    <div className="mt-4">
                        <div className="text-2xl font-extrabold text-white tracking-tight">
                            Techlog WMS
                        </div>
                        <div className="text-xs font-semibold tracking-widest uppercase text-slate-400 mt-0.5">
                            by Technocoat
                        </div>
                    </div>
                </div>

                {/* Card do form */}
                <div className="bg-surface rounded-2xl shadow-2xl p-8">
                    <h1 className="text-2xl font-bold text-ink mb-1">Entrar</h1>
                    <p className="text-sm text-muted mb-6">
                        Use seu login do Protheus <span className="text-ink font-medium">nome.sobrenome</span>
                    </p>

                    <form onSubmit={onSubmit} className="space-y-4">
                        <Input
                            label="Usuário"
                            type="text"
                            placeholder="nome.sobrenome"
                            value={loginStr}
                            onChange={e => setLoginStr(e.target.value)}
                            icon={User2}
                            autoComplete="username"
                            autoFocus
                            required
                        />
                        <Input
                            label="Senha"
                            type="password"
                            placeholder="Sua senha"
                            value={password}
                            onChange={e => setPassword(e.target.value)}
                            icon={Lock}
                            autoComplete="current-password"
                            required
                        />

                        {error && (
                            <div className="bg-danger-50 border border-danger-500/40 text-danger-700
                                            text-sm rounded-lg px-4 py-3">
                                {error}
                            </div>
                        )}

                        <Button
                            type="submit"
                            variant="primary"
                            size="lg"
                            icon={LogIn}
                            loading={loading}
                            className="w-full"
                        >
                            Entrar
                        </Button>
                    </form>
                </div>

                <div className="text-center mt-6 text-xs text-slate-400">
                    Techlog WMS · v2.0
                </div>
            </div>
        </div>
    );
}
