// ============================================================================
// SelectLocation — tela entre login e sistema. Lista as filiais que o
// usuário pode acessar (Administrador vê todas automaticamente, demais
// roles só as vinculadas) e pede pra escolher uma antes de entrar.
//
// Se o usuário só tem 1 filial disponível, seleciona automaticamente e
// segue direto — não faz sentido pedir escolha de uma opção só.
// Se não tem NENHUMA, mostra aviso pra contatar o administrador.
// ============================================================================
import { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Building2, ChevronRight, AlertTriangle, LogOut } from 'lucide-react';
import { api, apiError } from '../lib/api';
import { Button, Card, useToast } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { useBranch } from '../contexts/BranchContext';
import { LoginLogo } from '../components/layout/Logo';

export function SelectLocation() {
    const toast = useToast();
    const navigate = useNavigate();
    const location = useLocation();
    const { user, logout } = useAuth();
    const { setBranch } = useBranch();

    const [branches, setBranches] = useState(null); // null = carregando
    const [selecting, setSelecting] = useState(null); // id sendo confirmado

    useEffect(() => {
        api.get('/api/branches/mine')
            .then(r => {
                const list = r.data.branches || [];
                setBranches(list);
                // Só 1 opção — não faz o usuário clicar à toa
                if (list.length === 1) {
                    choose(list[0], true);
                }
            })
            .catch(err => toast.error(apiError(err).message));
        // eslint-disable-next-line
    }, []);

    function choose(b, auto = false) {
        setSelecting(b.id);
        setBranch({ id: b.id, name: b.branch_name, code: b.branch_code });
        const dest = location.state?.from || '/operacoes';
        // Pequeno delay só quando é clique manual, pra dar feedback visual
        setTimeout(() => navigate(dest, { replace: true }), auto ? 0 : 200);
    }

    return (
        <div className="min-h-screen bg-gradient-to-br from-primary-800 to-sidebar-bg
                        flex items-center justify-center p-4">
            <div className="w-full max-w-md">
                <div className="text-center mb-6">
                    <div className="inline-flex bg-white rounded-2xl p-5 shadow-xl">
                        <LoginLogo size={64} />
                    </div>
                </div>

                <Card padding="lg" className="bg-surface">
                    <h1 className="text-xl font-bold text-ink mb-1">Selecione a unidade</h1>
                    <p className="text-sm text-muted mb-5">
                        Olá, {user?.user_name?.split(' ')[0]}. Escolha onde você vai trabalhar.
                    </p>

                    {branches === null && (
                        <div className="py-8 text-center text-sm text-muted">
                            Carregando unidades…
                        </div>
                    )}

                    {branches !== null && branches.length === 0 && (
                        <div className="py-6 text-center">
                            <div className="inline-flex bg-orange-50 rounded-2xl p-3 mb-3">
                                <AlertTriangle className="w-8 h-8 text-over" strokeWidth={1.5} />
                            </div>
                            <h3 className="text-sm font-bold text-ink mb-1">
                                Nenhuma unidade vinculada
                            </h3>
                            <p className="text-xs text-muted mb-4">
                                Fale com um administrador pra vincular seu usuário a uma filial.
                            </p>
                            <Button variant="outline" size="sm" icon={LogOut} onClick={logout}>
                                Sair
                            </Button>
                        </div>
                    )}

                    {branches !== null && branches.length > 1 && (
                        <div className="space-y-2">
                            {branches.map(b => (
                                <button
                                    key={b.id}
                                    onClick={() => choose(b)}
                                    disabled={!!selecting}
                                    className={`w-full flex items-center gap-3 p-4 rounded-xl border-2
                                                text-left transition-all
                                                ${selecting === b.id
                                                    ? 'border-primary-600 bg-primary-50'
                                                    : 'border-border hover:border-primary-300 hover:bg-slate-50'}
                                                disabled:cursor-not-allowed`}
                                >
                                    <div className="w-10 h-10 rounded-lg bg-primary-50 flex items-center
                                                    justify-center shrink-0">
                                        <Building2 className="w-5 h-5 text-primary-700" strokeWidth={2} />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <div className="text-sm font-bold text-ink">{b.branch_name}</div>
                                        <div className="text-xs text-muted font-mono">{b.branch_code}</div>
                                    </div>
                                    <ChevronRight className="w-5 h-5 text-muted shrink-0" />
                                </button>
                            ))}
                        </div>
                    )}
                </Card>

                <div className="text-center mt-6">
                    <button onClick={logout}
                            className="text-xs text-slate-400 hover:text-white transition-colors">
                        Sair e entrar com outro usuário
                    </button>
                </div>
            </div>
        </div>
    );
}
