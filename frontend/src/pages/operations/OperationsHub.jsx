// ============================================================================
// OperationsHub — landing de /operacoes. Mostra os 5 tipos como cards.
// Se o usuário já tem uma sessão in_progress daquele tipo, o card mostra
// "Continuar" em vez de "Iniciar" — mesmo comportamento de retomada que
// o inventário tem.
// ============================================================================
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, Clock } from 'lucide-react';
import { api, apiError } from '../../lib/api';
import { Card, useToast } from '../../components/ui';
import { useAuth } from '../../contexts/AuthContext';
import { OPERATION_TYPES, OPERATION_CONFIG } from './operationConfig';

export function OperationsHub() {
    const toast = useToast();
    const navigate = useNavigate();
    const { user } = useAuth();
    const [inProgress, setInProgress] = useState({}); // { TYPE: draft }
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        api.get('/api/operations', { params: { user_id: user.id, status: 'in_progress' } })
            .then(r => {
                const map = {};
                (r.data.drafts || []).forEach(d => { map[d.operation_type] = d; });
                setInProgress(map);
            })
            .catch(err => toast.error(apiError(err).message))
            .finally(() => setLoading(false));
        // eslint-disable-next-line
    }, []);

    return (
        <div className="max-w-4xl mx-auto p-4 md:p-8 pb-8">
            <div className="mb-6">
                <h1 className="text-2xl md:text-3xl font-bold text-ink">Operações</h1>
                <div className="mt-1 text-sm text-muted">
                    <span>Início</span>
                    <span className="mx-1.5">/</span>
                    <span className="text-primary-700 font-medium">Operações</span>
                </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {OPERATION_TYPES.map(type => {
                    const cfg = OPERATION_CONFIG[type];
                    const active = inProgress[type];
                    return (
                        <button
                            key={type}
                            onClick={() => navigate(`/operacoes/${type.toLowerCase()}`)}
                            className="text-left bg-surface border border-border rounded-xl shadow-card
                                       hover:shadow-card-hover hover:border-primary-300 transition-all p-4"
                        >
                            <div className="flex items-start gap-3">
                                <div className={`w-11 h-11 rounded-lg flex items-center justify-center border shrink-0 ${cfg.color}`}>
                                    <cfg.icon className="w-5 h-5" strokeWidth={2} />
                                </div>
                                <div className="flex-1 min-w-0">
                                    <div className="text-base font-bold text-ink">{cfg.label}</div>
                                    <div className="text-xs text-muted mt-0.5">{cfg.subtitle}</div>
                                    {!loading && active && (
                                        <div className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-over">
                                            <Clock className="w-3.5 h-3.5" />
                                            Sessão em andamento — continuar
                                        </div>
                                    )}
                                </div>
                                <ChevronRight className="w-5 h-5 text-muted shrink-0" />
                            </div>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
