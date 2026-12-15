// ============================================================================
// Gerenciar Inventários — ciclo formal por filial (item #10 do roadmap).
//
// Só Admin. Lista ciclos ativos em cards de destaque e o histórico embaixo.
// Permite criar/finalizar/cancelar ciclos + baixar o SB7 direto da tela.
//
// Enquanto o endpoint POST /cycle/:id/finalize não existir (sub-entrega 2b),
// o botão Finalizar aparece normalmente e já chama o endpoint esperado. Vai
// devolver 404 até ser implementado, e o erro é mostrado via toast — zero
// retrabalho quando a 2b ficar pronta.
// ============================================================================
import { useEffect, useMemo, useState } from 'react';
import {
    PlayCircle, CheckCircle2, XCircle, Download,
    Package, Clock, Rows3, Factory, AlertTriangle,
    History, RefreshCw
} from 'lucide-react';
import { api, apiError } from '../../lib/api';
import { Card, Button, Select, Modal, useToast } from '../../components/ui';

// Formata número no padrão pt-BR (vírgula decimal, milhar com ponto)
function fmtNum(v, maxFrac = 4) {
    if (v === null || v === undefined) return '—';
    const n = Number(v);
    if (!Number.isFinite(n)) return '—';
    return n.toLocaleString('pt-BR', { maximumFractionDigits: maxFrac });
}

// Formata data/hora pro padrão brasileiro
function fmtDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('pt-BR', {
        day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit'
    });
}

// Meta visual dos status
const STATUS_META = {
    active:    { label: 'Ativo',     color: 'bg-green-100 text-green-800 border-green-200' },
    finished:  { label: 'Finalizado', color: 'bg-slate-100 text-slate-700 border-slate-200' },
    cancelled: { label: 'Cancelado', color: 'bg-danger-50 text-under border-danger-500/40' }
};

export function ManageCycles() {
    const toast = useToast();

    // -- Estado base
    const [cycles, setCycles] = useState([]);
    const [loading, setLoading] = useState(true);
    const [branches, setBranches] = useState([]);
    // resumos por branch_id — buscados sob demanda só dos ciclos ativos
    const [summaries, setSummaries] = useState({});

    // -- Modais
    const [createOpen, setCreateOpen] = useState(false);
    const [createBranchId, setCreateBranchId] = useState('');
    const [creating, setCreating] = useState(false);
    const [finalizeTarget, setFinalizeTarget] = useState(null);   // ciclo inteiro
    const [finalizing, setFinalizing] = useState(false);
    const [cancelTarget, setCancelTarget]     = useState(null);
    const [cancelling, setCancelling] = useState(false);

    async function loadAll() {
        setLoading(true);
        try {
            const [cRes, bRes] = await Promise.all([
                api.get('/api/inventory/cycle', { params: { limit: 200 } }),
                api.get('/api/branches')
            ]);
            const rows = cRes.data.rows || [];
            setCycles(rows);
            setBranches(bRes.data.branches || []);

            // Busca resumo em tempo real só pros ativos (chamadas em paralelo)
            const actives = rows.filter(c => c.status === 'active');
            const sums = await Promise.all(
                actives.map(c => api.get(`/api/inventory/cycle/${c.id}`)
                    .then(r => [c.id, r.data.summary])
                    .catch(() => [c.id, null]))
            );
            setSummaries(Object.fromEntries(sums));
        } catch (err) {
            toast.error(apiError(err).message);
        } finally {
            setLoading(false);
        }
    }
    useEffect(() => { loadAll(); /* eslint-disable-next-line */ }, []);

    // Filiais que ainda NÃO têm ciclo ativo — só essas podem ser escolhidas
    // no modal de criar (as com ativo ficam removidas pra evitar tentativa que
    // já cairia em 409 no backend).
    const availableBranches = useMemo(() => {
        const busy = new Set(
            cycles.filter(c => c.status === 'active').map(c => Number(c.branch_id))
        );
        return branches.filter(b => !busy.has(Number(b.id)));
    }, [cycles, branches]);

    const activeCycles   = cycles.filter(c => c.status === 'active');
    const historyCycles  = cycles.filter(c => c.status !== 'active');

    // -- Ações
    async function onCreate() {
        if (!createBranchId) return toast.warning('Selecione a filial.');
        setCreating(true);
        try {
            const { data } = await api.post('/api/inventory/cycle', {
                branch_id: Number(createBranchId)
            });
            toast.success(data.message || 'Ciclo aberto.');
            setCreateOpen(false);
            setCreateBranchId('');
            loadAll();
        } catch (err) {
            const { message, code } = apiError(err);
            const nice = {
                cycle_already_active: 'Essa filial já tem um ciclo ativo.',
                in_progress_session_exists: 'Existe sessão de contagem em andamento nessa filial — finalize ou descarte antes.'
            }[code];
            toast.error(nice || message);
        } finally {
            setCreating(false);
        }
    }

    async function onFinalize() {
        if (!finalizeTarget) return;
        setFinalizing(true);
        try {
            const { data } = await api.post(
                `/api/inventory/cycle/${finalizeTarget.id}/finalize`
            );
            toast.success(data.message || 'Ciclo finalizado — sobreposição aplicada.');
            setFinalizeTarget(null);
            loadAll();
        } catch (err) {
            const { message, code } = apiError(err);
            // 404 = endpoint ainda não existe (sub-entrega 2b pendente).
            // Mostra mensagem clara pro usuário entender que a UI está pronta.
            if (err.response?.status === 404) {
                toast.error('Endpoint de finalizar ainda não foi publicado no backend.');
            } else {
                toast.error(message);
            }
        } finally {
            setFinalizing(false);
        }
    }

    async function onCancel() {
        if (!cancelTarget) return;
        setCancelling(true);
        try {
            const { data } = await api.post(
                `/api/inventory/cycle/${cancelTarget.id}/cancel`
            );
            toast.success(data.message || 'Ciclo cancelado — estado pré-ciclo restaurado.');
            setCancelTarget(null);
            loadAll();
        } catch (err) {
            toast.error(apiError(err).message);
        } finally {
            setCancelling(false);
        }
    }

    // Baixa o SB7 da filial do ciclo. Endpoint já existia antes do #10.
    async function downloadSb7(cycle) {
        try {
            const res = await api.get('/api/inventory/report/sb7.csv', {
                params: { branch_id: cycle.branch_id },
                responseType: 'blob'
            });
            const url = URL.createObjectURL(res.data);
            const a = document.createElement('a');
            a.href = url;
            const date = new Date().toISOString().slice(0, 10);
            a.download = `SB7_${cycle.branch_code || 'filial'}_${date}.csv`;
            document.body.appendChild(a); a.click(); document.body.removeChild(a);
            URL.revokeObjectURL(url);
            toast.success('SB7 baixado.');
        } catch (err) {
            toast.error(apiError(err).message);
        }
    }

    if (loading) return <SkeletonLoader />;

    return (
        <div className="max-w-6xl mx-auto space-y-6">
            {/* Cabeçalho */}
            <div className="flex items-start justify-between gap-4 flex-wrap">
                <div>
                    <h1 className="text-2xl font-extrabold text-ink">Gerenciar inventários</h1>
                    <p className="text-sm text-muted mt-0.5">
                        Abra um ciclo por filial. Enquanto estiver ativo, o Protheus fica
                        congelado pra filial e as operações (endereçamento, movimentação,
                        separação, expedição) ficam bloqueadas.
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    <Button variant="ghost" size="sm" icon={RefreshCw} onClick={loadAll}>
                        Atualizar
                    </Button>
                    <Button
                        variant="primary" size="md" icon={PlayCircle}
                        onClick={() => setCreateOpen(true)}
                        disabled={availableBranches.length === 0}
                        title={availableBranches.length === 0
                            ? 'Todas as filiais já têm ciclo ativo.'
                            : 'Abrir novo ciclo de inventário'}
                    >
                        Criar inventário
                    </Button>
                </div>
            </div>

            {/* Ciclos ativos */}
            <section>
                <h2 className="text-sm font-bold text-ink uppercase tracking-wide mb-3">
                    Ativos ({activeCycles.length})
                </h2>
                {activeCycles.length === 0 ? (
                    <Card padding="md" className="text-center text-muted py-8">
                        <Clock className="w-8 h-8 mx-auto mb-2 opacity-50" />
                        Nenhum ciclo de inventário aberto no momento.
                    </Card>
                ) : (
                    <div className="grid gap-4 md:grid-cols-2">
                        {activeCycles.map(c => (
                            <ActiveCard
                                key={c.id} cycle={c}
                                summary={summaries[c.id]}
                                onDownloadSb7={() => downloadSb7(c)}
                                onFinalize={() => setFinalizeTarget(c)}
                                onCancel={() => setCancelTarget(c)}
                            />
                        ))}
                    </div>
                )}
            </section>

            {/* Histórico */}
            <section>
                <h2 className="text-sm font-bold text-ink uppercase tracking-wide mb-3 flex items-center gap-2">
                    <History className="w-4 h-4" strokeWidth={2.25} />
                    Histórico ({historyCycles.length})
                </h2>
                {historyCycles.length === 0 ? (
                    <Card padding="md" className="text-center text-muted py-6">
                        Nenhum ciclo no histórico ainda.
                    </Card>
                ) : (
                    <Card padding="sm">
                        <table className="w-full text-sm">
                            <thead className="text-xs uppercase text-muted border-b border-border">
                                <tr>
                                    <th className="text-left px-3 py-2">Filial</th>
                                    <th className="text-left px-3 py-2">Status</th>
                                    <th className="text-left px-3 py-2">Aberto em</th>
                                    <th className="text-left px-3 py-2">Fechado em</th>
                                    <th className="text-left px-3 py-2">Por</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                                {historyCycles.map(c => (
                                    <HistoryRow key={c.id} cycle={c} />
                                ))}
                            </tbody>
                        </table>
                    </Card>
                )}
            </section>

            {/* ── Modal: criar ciclo ─────────────────────────────────────── */}
            <Modal
                open={createOpen}
                onClose={() => { if (!creating) { setCreateOpen(false); setCreateBranchId(''); } }}
                title="Abrir novo ciclo de inventário"
                footer={
                    <>
                        <Button variant="ghost" onClick={() => { setCreateOpen(false); setCreateBranchId(''); }}>
                            Cancelar
                        </Button>
                        <Button variant="primary" icon={PlayCircle} loading={creating} onClick={onCreate}>
                            Abrir ciclo
                        </Button>
                    </>
                }
            >
                <Select
                    label="Filial"
                    value={createBranchId}
                    onChange={e => setCreateBranchId(e.target.value)}
                    disabled={creating}
                >
                    <option value="">Selecione a filial…</option>
                    {availableBranches.map(b => (
                        <option key={b.id} value={b.id}>
                            {b.branch_name} ({b.branch_code})
                        </option>
                    ))}
                </Select>
                <div className="mt-4 bg-amber-50 border border-amber-200 rounded-lg p-3 flex gap-2">
                    <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" strokeWidth={2.25} />
                    <div className="text-sm text-ink">
                        <strong>Isso vai:</strong>
                        <ul className="list-disc list-inside mt-1 space-y-0.5 text-muted">
                            <li>Arquivar todas as contagens e conferências atuais da filial</li>
                            <li>Descartar qualquer trabalho em andamento não aplicado</li>
                            <li>Congelar o sync do Protheus pra essa filial</li>
                            <li>Bloquear operações (endereçamento, movimentação, separação, expedição) até o ciclo ser finalizado ou cancelado</li>
                        </ul>
                    </div>
                </div>
            </Modal>

            {/* ── Modal: finalizar ciclo ─────────────────────────────────── */}
            <Modal
                open={!!finalizeTarget}
                onClose={() => !finalizing && setFinalizeTarget(null)}
                title={`Finalizar ciclo ${finalizeTarget?.branch_name || ''}?`}
                footer={
                    <>
                        <Button variant="ghost" onClick={() => setFinalizeTarget(null)}>
                            Cancelar
                        </Button>
                        <Button variant="primary" icon={CheckCircle2} loading={finalizing} onClick={onFinalize}>
                            Finalizar e aplicar
                        </Button>
                    </>
                }
            >
                <p className="text-sm text-ink mb-2">
                    Ao finalizar, o inventário aplicado vira a nova verdade do estoque:
                </p>
                <ul className="list-disc list-inside text-sm text-muted space-y-0.5 mb-3">
                    <li>Lotes contados → saldo atualizado pra quantidade conferida</li>
                    <li><strong className="text-ink">Lotes que estavam na faixa mas não foram contados → removidos</strong></li>
                    <li>Lotes novos bipados → adicionados à faixa</li>
                </ul>
                <div className="bg-slate-50 border border-border rounded-lg p-3 text-sm text-muted">
                    Depois disso: o sync do Protheus volta a rodar normalmente pra essa filial
                    e as operações são destravadas.
                </div>
            </Modal>

            {/* ── Modal: cancelar ciclo ──────────────────────────────────── */}
            <Modal
                open={!!cancelTarget}
                onClose={() => !cancelling && setCancelTarget(null)}
                title={`Cancelar ciclo ${cancelTarget?.branch_name || ''}?`}
                footer={
                    <>
                        <Button variant="ghost" onClick={() => setCancelTarget(null)}>
                            Voltar
                        </Button>
                        <Button variant="danger" icon={XCircle} loading={cancelling} onClick={onCancel}>
                            Cancelar ciclo
                        </Button>
                    </>
                }
            >
                <p className="text-sm text-ink mb-2">
                    Isso vai <strong className="text-under">apagar todas as leituras feitas
                    durante esse ciclo</strong> e restaurar o estado anterior (contagens e
                    conferências que tinham sido arquivadas voltam pras tabelas operacionais).
                </p>
                <p className="text-sm text-muted mb-3">
                    O sync do Protheus é descongelado e as operações destravadas. <strong>Essa
                    ação não pode ser desfeita.</strong>
                </p>
            </Modal>
        </div>
    );
}

// ============================================================================
// Card de ciclo ativo — com resumo em tempo real
// ============================================================================
function ActiveCard({ cycle, summary, onDownloadSb7, onFinalize, onCancel }) {
    const meta = STATUS_META.active;
    return (
        <Card padding="md" className="border-l-4 border-l-primary-700">
            <div className="flex items-start justify-between gap-3 mb-3">
                <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-lg font-extrabold text-ink truncate">
                            {cycle.branch_name}
                        </h3>
                        <span className={`inline-flex text-[10px] font-bold uppercase tracking-wide
                                          px-2 py-0.5 rounded border ${meta.color}`}>
                            {meta.label}
                        </span>
                    </div>
                    <div className="text-xs text-muted mt-1">
                        Aberto por <strong className="text-ink">{cycle.started_by_name}</strong>{' '}
                        em {fmtDate(cycle.started_at)}
                    </div>
                </div>
            </div>

            {/* Métricas */}
            <div className="grid grid-cols-3 gap-3 mb-4">
                <Metric icon={Package} label="Lotes" value={summary ? fmtNum(summary.lotes_lidos, 0) : '…'} />
                <Metric icon={Factory} label="Total TN" value={summary ? fmtNum(summary.total_tn, 3) : '…'} />
                <Metric
                    icon={Rows3}
                    label="Filas bipadas"
                    value={summary ? `${summary.filas_bipadas}/${summary.filas_total}` : '…'}
                />
            </div>

            {/* Ações */}
            <div className="flex items-center gap-2 flex-wrap">
                <Button variant="outline" size="sm" icon={Download} onClick={onDownloadSb7}>
                    SB7
                </Button>
                <Button variant="primary" size="sm" icon={CheckCircle2} onClick={onFinalize}>
                    Finalizar
                </Button>
                <Button variant="danger" size="sm" icon={XCircle} onClick={onCancel}>
                    Cancelar
                </Button>
            </div>
        </Card>
    );
}

function Metric({ icon: Icon, label, value }) {
    return (
        <div className="bg-slate-50 border border-border rounded-lg p-2.5">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-muted">
                <Icon className="w-3 h-3" strokeWidth={2.25} />
                {label}
            </div>
            <div className="text-lg font-extrabold text-ink tabular-nums mt-0.5">{value}</div>
        </div>
    );
}

// ============================================================================
// Linha do histórico
// ============================================================================
function HistoryRow({ cycle }) {
    const meta = STATUS_META[cycle.status] || STATUS_META.finished;
    const endDate = cycle.status === 'finished' ? cycle.finished_at : cycle.cancelled_at;
    const endUser = cycle.status === 'finished' ? cycle.finished_by_name : cycle.cancelled_by_name;
    return (
        <tr>
            <td className="px-3 py-2.5 font-semibold text-ink">{cycle.branch_name}</td>
            <td className="px-3 py-2.5">
                <span className={`inline-flex text-[10px] font-bold uppercase tracking-wide
                                  px-2 py-0.5 rounded border ${meta.color}`}>
                    {meta.label}
                </span>
            </td>
            <td className="px-3 py-2.5 text-muted">{fmtDate(cycle.started_at)}</td>
            <td className="px-3 py-2.5 text-muted">{fmtDate(endDate)}</td>
            <td className="px-3 py-2.5 text-muted">{endUser || '—'}</td>
        </tr>
    );
}

// ============================================================================
// Skeleton
// ============================================================================
function SkeletonLoader() {
    return (
        <div className="max-w-6xl mx-auto space-y-6">
            <div className="h-10 w-72 bg-slate-200 rounded animate-pulse" />
            <div className="grid gap-4 md:grid-cols-2">
                {[0,1].map(i => (
                    <div key={i} className="h-40 bg-slate-100 rounded-xl animate-pulse" />
                ))}
            </div>
            <div className="h-48 bg-slate-100 rounded-xl animate-pulse" />
        </div>
    );
}
