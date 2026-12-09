// ============================================================================
// pages/reports/ActiveUsers.jsx
//
// Mostra usuários com sessão ativa (heartbeat < 5min) + quantidade de
// lotes bipados por eles nas últimas 24h. Só admin.
//
// Auto-refresh a cada 30s pra dar sensação "ao vivo" — bem menos que o
// intervalo do próprio heartbeat (2min), mas suficiente pra ver alguém
// entrar/sair sem F5.
// ============================================================================
import { useEffect, useState, useRef } from 'react';
import { Users, Activity, Package, Clock, RefreshCw } from 'lucide-react';
import { api, apiError } from '../../lib/api';
import { Card, Button, useToast } from '../../components/ui';
import { ReportsTabs } from './ReportsTabs';

const REFRESH_MS = 30 * 1000;

export function ActiveUsers() {
    const toast = useToast();
    const [users, setUsers]     = useState([]);
    const [loading, setLoading] = useState(true);
    const [lastAt, setLastAt]   = useState(null);
    const timerRef              = useRef(null);

    async function load(showToastOnErr = true) {
        try {
            const { data } = await api.get('/api/reports/active-users');
            setUsers(data.users || []);
            setLastAt(new Date(data.at || Date.now()));
        } catch (err) {
            if (showToastOnErr) toast.error(apiError(err).message);
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        load();
        timerRef.current = setInterval(() => load(false), REFRESH_MS);
        return () => clearInterval(timerRef.current);
    }, []);

    const totalLotes = users.reduce((s, u) => s + Number(u.lotes_bipados_24h || 0), 0);

    return (
        <>
            <ReportsTabs />

            <div className="flex items-center justify-between mb-4">
                <div>
                    <div className="text-sm text-muted">
                        Sessões com heartbeat recente (últimos 5 minutos).
                        Atualiza sozinho a cada {REFRESH_MS / 1000}s.
                    </div>
                    {lastAt && (
                        <div className="text-xs text-muted mt-0.5">
                            Última atualização: {lastAt.toLocaleTimeString('pt-BR')}
                        </div>
                    )}
                </div>
                <Button variant="ghost" size="sm" onClick={() => load()}>
                    <RefreshCw className="w-4 h-4" /> Atualizar
                </Button>
            </div>

            {/* Cards resumo */}
            <div className="grid grid-cols-2 gap-3 mb-6">
                <StatCard
                    icon={Users}
                    label="Usuários ativos"
                    value={users.length}
                    color="text-primary-700 bg-primary-50"
                />
                <StatCard
                    icon={Package}
                    label="Lotes bipados 24h"
                    value={totalLotes}
                    color="text-emerald-700 bg-emerald-50"
                />
            </div>

            {loading && (
                <div className="text-center py-8 text-muted text-sm">Carregando…</div>
            )}

            {!loading && users.length === 0 && (
                <div className="text-center py-12 text-muted text-sm">
                    Nenhum usuário com sessão ativa no momento.
                </div>
            )}

            {!loading && users.length > 0 && (
                <div className="space-y-2">
                    {users.map(u => <UserRow key={u.id} user={u} />)}
                </div>
            )}
        </>
    );
}

function StatCard({ icon: Icon, label, value, color }) {
    return (
        <Card className="p-4">
            <div className="flex items-center gap-3">
                <div className={`p-2 rounded-lg ${color}`}>
                    <Icon className="w-5 h-5" strokeWidth={2.25} />
                </div>
                <div>
                    <div className="text-2xl font-extrabold text-ink tabular-nums leading-none">
                        {value}
                    </div>
                    <div className="text-xs text-muted mt-1">{label}</div>
                </div>
            </div>
        </Card>
    );
}

function UserRow({ user }) {
    const s = Number(user.segundos_desde_ping || 0);
    const pingAgo = s < 60 ? `${s}s`
                  : s < 3600 ? `${Math.floor(s / 60)}min`
                  : `${Math.floor(s / 3600)}h${Math.floor((s % 3600) / 60)}min`;

    // Cor do status baseada em quanto tempo desde o último ping
    const statusColor =
        s < 60   ? 'bg-emerald-500'
      : s < 180  ? 'bg-lime-500'
      : 'bg-amber-500';

    return (
        <Card className="p-3">
            <div className="flex items-center gap-3">
                <span className={`w-2.5 h-2.5 rounded-full ${statusColor} shrink-0`}
                      title={`Último ping há ${pingAgo}`} />

                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                        <div className="text-sm font-bold text-ink truncate">
                            {user.user_name}
                        </div>
                        <span className="text-xs font-mono text-muted">
                            {user.user_totvs}
                        </span>
                        <span className="text-[10px] font-semibold uppercase tracking-wide
                                         px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                            {user.user_role}
                        </span>
                    </div>
                    <div className="flex items-center gap-3 text-xs text-muted mt-1">
                        <span className="flex items-center gap-1">
                            <Clock className="w-3 h-3" /> Ping há {pingAgo}
                        </span>
                        {user.ultima_leitura && (
                            <span className="flex items-center gap-1">
                                <Activity className="w-3 h-3" />
                                Última leitura: {formatRelative(user.ultima_leitura)}
                            </span>
                        )}
                    </div>
                </div>

                <div className="text-right shrink-0">
                    <div className="text-xl font-extrabold text-primary-700 tabular-nums leading-none">
                        {Number(user.lotes_bipados_24h)}
                    </div>
                    <div className="text-[10px] text-muted uppercase tracking-wide mt-0.5">
                        Lotes 24h
                    </div>
                </div>
            </div>
        </Card>
    );
}

function formatRelative(iso) {
    if (!iso) return '—';
    const diff = (Date.now() - new Date(iso).getTime()) / 1000;
    if (diff < 60) return 'agora';
    if (diff < 3600) return `há ${Math.floor(diff / 60)} min`;
    if (diff < 86400) return `há ${Math.floor(diff / 3600)} h`;
    return new Date(iso).toLocaleString('pt-BR');
}
