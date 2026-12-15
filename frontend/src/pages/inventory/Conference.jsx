// ============================================================================
// Conferência (lista) — mostra faixas com C1+C2 finalizadas ou já em
// alguma etapa do processo de conferência. Cada linha é clicável e leva
// pro detalhe.
//
// Estados possíveis por faixa (state do backend v_inventory_progress):
//   not_started        → nem começou (não aparece nessa tela)
//   in_progress        → contagens em andamento
//   ready_to_confer    → pronto pra conferir (C1 e C2 done)
//   conferred          → conferência confirmada, esperando aplicar
//   partially_applied  → alguns lotes aplicados
//   applied            → tudo aplicado (arquivado)
// ============================================================================
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    ClipboardCheck, ChevronRight, RefreshCw, AlertTriangle,
    CheckCircle2, Clock, PackageX, Rows3, ListChecks, Target, Download
} from 'lucide-react';
import { api, apiError } from '../../lib/api';
import { Card, Button, Select, useToast } from '../../components/ui';

const STATE_META = {
    ready_to_confer:   { label: 'Pronto pra conferir',  color: 'primary', Icon: ClipboardCheck },
    conferred:         { label: 'Conferência confirmada', color: 'match', Icon: CheckCircle2 },
    partially_applied: { label: 'Parcialmente aplicada',   color: 'over',  Icon: AlertTriangle },
    applied:           { label: 'Aplicada',                color: 'muted', Icon: CheckCircle2 },
    in_progress:       { label: 'Contagem em andamento',   color: 'over',  Icon: Clock },
    not_started:       { label: 'Não iniciada',            color: 'muted', Icon: PackageX }
};

const RELEVANT_STATES = ['ready_to_confer', 'conferred', 'partially_applied'];

export function Conference() {
    const navigate = useNavigate();
    const toast = useToast();
    const [branches, setBranches] = useState([]);
    const [branchId, setBranchId] = useState('');
    const [streets, setStreets]   = useState([]);
    const [summary, setSummary]   = useState([]);
    const [loading, setLoading]   = useState(false);
    const [filter, setFilter]     = useState('relevant');  // relevant | all

    useEffect(() => {
        api.get('/api/branches')
            .then(r => setBranches(r.data.branches || []))
            .catch(err => toast.error(apiError(err).message));
    }, []);

    async function reload() {
        setLoading(true);
        try {
            const params = branchId ? { branch_id: branchId } : {};
            // Puxa a lista de faixas E o resumo agregado em paralelo —
            // o summary alimenta os cards de andamento do topo.
            const [listRes, sumRes] = await Promise.all([
                api.get('/api/inventory/progress',         { params }),
                api.get('/api/inventory/progress/summary', { params })
            ]);
            setStreets(listRes.data.streets  || []);
            setSummary(sumRes.data.summary   || []);
        } catch (err) {
            toast.error(apiError(err).message);
        } finally {
            setLoading(false);
        }
    }
    useEffect(() => { reload(); /* eslint-disable-next-line */ }, [branchId]);

    const filtered = useMemo(() => {
        if (filter === 'all') return streets;
        return streets.filter(s => RELEVANT_STATES.includes(s.state));
    }, [streets, filter]);

    // Agrega os números do summary (vem 1 linha por filial) em um total
    // consolidado — quando a filial selecionada está em "Todas", soma tudo;
    // quando é 1 filial só, vira a única linha.
    const totals = useMemo(() => {
        const base = { total_streets: 0, with_c1: 0, with_c2: 0,
                       pending_conference: 0, fully_applied: 0 };
        for (const row of summary) {
            base.total_streets      += Number(row.total_streets      || 0);
            base.with_c1            += Number(row.with_c1            || 0);
            base.with_c2            += Number(row.with_c2            || 0);
            base.pending_conference += Number(row.pending_conference || 0);
            base.fully_applied      += Number(row.fully_applied      || 0);
        }
        return base;
    }, [summary]);

    // Gera o CSV com o snapshot atual das faixas — mesma lista que está na
    // tela, respeitando o filtro de filial (mas NÃO o "Mostrar: relevantes" —
    // relatório gerencial precisa da base completa). Gerado no cliente a
    // partir dos dados já carregados, sem round-trip novo.
    function downloadCsv() {
        if (streets.length === 0) {
            return toast.warning('Nada pra exportar — sem faixas carregadas.');
        }
        const cols = [
            'filial', 'faixa', 'status', 'c1_feita', 'c2_feita',
            'sessoes_em_andamento', 'conferencia', 'aplicado',
            'divergencias_pendentes', 'ultima_atividade'
        ];
        const esc = v => {
            if (v === null || v === undefined) return '';
            const s = String(v);
            return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        };
        const fmtDate = iso => {
            if (!iso) return '';
            const d = new Date(iso);
            return Number.isNaN(d.getTime())
                ? iso
                : d.toLocaleString('pt-BR', {
                    day: '2-digit', month: '2-digit', year: 'numeric',
                    hour: '2-digit', minute: '2-digit'
                });
        };
        const stateLabel = {
            ready_to_confer:   'Pronto pra conferir',
            conferred:         'Conferência confirmada',
            partially_applied: 'Parcialmente aplicada',
            applied:           'Aplicada',
            in_progress:       'Contagem em andamento',
            not_started:       'Não iniciada'
        };
        const confLabel = {
            none:     'Pendente',
            pending:  'Pendente aplicação',
            complete: 'Aplicada'
        };
        const applyLabel = {
            none:     'Não',
            partial:  'Parcial',
            complete: 'Sim'
        };
        const rows = streets.map(s => [
            s.branch_name,
            s.street_name,
            stateLabel[s.state] || s.state,
            Number(s.count_1_done) > 0 ? 'Sim' : 'Não',
            Number(s.count_2_done) > 0 ? 'Sim' : 'Não',
            Number(s.in_progress_sessions) || 0,
            confLabel[s.conference_state] || s.conference_state || '',
            applyLabel[s.apply_state] || s.apply_state || '',
            Number(s.divergent_rows) || 0,
            fmtDate(s.last_activity_at)
        ]);
        const csv = [cols.join(';'), ...rows.map(r => r.map(esc).join(';'))].join('\n');
        const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const branchSlug = branchId && summary[0]?.branch_name
            ? summary[0].branch_name.replace(/[^a-zA-Z0-9]/g, '_')
            : 'todas';
        a.download = `andamento_inventario_${branchSlug}_${new Date().toISOString().slice(0,10)}.csv`;
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        URL.revokeObjectURL(url);
        toast.success(`${rows.length} faixa${rows.length !== 1 ? 's' : ''} exportada${rows.length !== 1 ? 's' : ''}.`);
    }

    return (
        <div className="max-w-5xl mx-auto space-y-5">
            {/* Andamento do inventário — cards de controle gerencial.
                Totais consolidados pela seleção de filial (ou somados em
                "Todas"). Clicável só visualmente — não têm navegação. */}
            <div>
                <h2 className="text-sm font-bold text-ink uppercase tracking-wide mb-3">
                    Andamento{branchId && summary[0] ? ` — ${summary[0].branch_name}` : ''}
                </h2>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <ProgressStat
                        icon={Rows3}
                        label="Total de faixas"
                        value={totals.total_streets}
                        hint="Base da filial"
                        color="muted"
                    />
                    <ProgressStat
                        icon={ClipboardCheck}
                        label="Com 1ª contagem"
                        value={totals.with_c1}
                        hint={totals.total_streets > 0
                            ? `${Math.round((totals.with_c1 / totals.total_streets) * 100)}% das faixas`
                            : '—'}
                        color="primary"
                    />
                    <ProgressStat
                        icon={ListChecks}
                        label="Com 2ª contagem"
                        value={totals.with_c2}
                        hint={totals.with_c1 > 0 && totals.with_c1 > totals.with_c2
                            ? `Faltam ${totals.with_c1 - totals.with_c2} em C2`
                            : (totals.with_c2 > 0 ? 'Todas prontas' : '—')}
                        color="over"
                    />
                    <ProgressStat
                        icon={Target}
                        label="Aguardando conferência"
                        value={totals.pending_conference}
                        hint="C1 + C2 feitas, falta conferir"
                        color="match"
                    />
                </div>
            </div>

            {/* Filtros + refresh */}
            <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
                <div className="flex-1">
                    <Select
                        label="Filial"
                        value={branchId}
                        onChange={e => setBranchId(e.target.value)}
                    >
                        <option value="">Todas as filiais</option>
                        {branches.map(b => (
                            <option key={b.id} value={b.id}>{b.branch_name}</option>
                        ))}
                    </Select>
                </div>
                <div className="flex-1">
                    <Select
                        label="Mostrar"
                        value={filter}
                        onChange={e => setFilter(e.target.value)}
                    >
                        <option value="relevant">Só faixas relevantes</option>
                        <option value="all">Todas as faixas</option>
                    </Select>
                </div>
                <Button variant="outline" size="md" icon={RefreshCw}
                        onClick={reload} loading={loading}>
                    Atualizar
                </Button>
                <Button variant="outline" size="md" icon={Download}
                        onClick={downloadCsv}
                        disabled={loading || streets.length === 0}>
                    Exportar CSV
                </Button>
            </div>

            {/* Lista */}
            {filtered.length === 0 && !loading && (
                <Card className="text-center py-12">
                    <div className="inline-flex bg-primary-50 rounded-2xl p-4 mb-4">
                        <ClipboardCheck className="w-10 h-10 text-primary-700" strokeWidth={1.5} />
                    </div>
                    <h3 className="text-lg font-bold text-ink mb-1">
                        Nenhuma faixa pra conferir
                    </h3>
                    <p className="text-sm text-muted max-w-md mx-auto">
                        Assim que uma faixa tiver C1 e C2 finalizadas, ela aparece aqui.
                    </p>
                </Card>
            )}

            {filtered.length > 0 && (
                <div className="space-y-2">
                    {filtered.map(s => (
                        <StreetRow key={s.street_id} street={s}
                                   onClick={() => navigate(`/inventario/conferencia/${s.street_id}`)} />
                    ))}
                </div>
            )}
        </div>
    );
}

function ProgressStat({ icon: Icon, label, value, hint, color }) {
    const palette = {
        primary: 'bg-primary-50 text-primary-700 border-primary-200',
        match:   'bg-green-50 text-match border-green-200',
        over:    'bg-orange-50 text-over border-orange-200',
        muted:   'bg-slate-100 text-muted border-slate-200'
    }[color] || 'bg-slate-100 text-muted border-slate-200';

    return (
        <Card padding="md">
            <div className="flex items-start gap-3">
                <div className={`w-10 h-10 rounded-lg flex items-center justify-center border shrink-0 ${palette}`}>
                    <Icon className="w-5 h-5" strokeWidth={2.25} />
                </div>
                <div className="min-w-0 flex-1">
                    <div className="text-[10px] font-bold uppercase tracking-wide text-muted">
                        {label}
                    </div>
                    <div className="text-2xl font-extrabold text-ink tabular-nums leading-tight mt-0.5">
                        {value}
                    </div>
                    <div className="text-[11px] text-muted mt-0.5 truncate">
                        {hint}
                    </div>
                </div>
            </div>
        </Card>
    );
}

function StreetRow({ street, onClick }) {
    const meta = STATE_META[street.state] || STATE_META.not_started;
    const colorClass = {
        primary: 'bg-primary-50 text-primary-700 border-primary-200',
        match:   'bg-green-50 text-match border-green-200',
        over:    'bg-orange-50 text-over border-orange-200',
        muted:   'bg-slate-100 text-muted border-slate-200'
    }[meta.color];

    // Traço de rodadas finalizadas — visual "C1 ● C2 ○"
    const rounds = [
        { label: 'C1', done: Number(street.count_1_done) > 0 },
        { label: 'C2', done: Number(street.count_2_done) > 0 }
    ];

    return (
        <button
            onClick={onClick}
            className="w-full bg-surface border border-border rounded-xl shadow-card
                       hover:shadow-card-hover hover:border-primary-300 transition-all
                       p-4 flex items-center gap-4 text-left"
        >
            <div className={`w-11 h-11 rounded-lg flex items-center justify-center border ${colorClass}`}>
                <meta.Icon className="w-5 h-5" strokeWidth={2} />
            </div>

            <div className="flex-1 min-w-0">
                <div className="flex items-baseline gap-2 flex-wrap">
                    <span className="text-base font-bold text-ink">{street.street_name}</span>
                    <span className="text-sm text-muted">·</span>
                    <span className="text-sm text-muted">{street.branch_name}</span>
                </div>
                <div className="mt-1 flex items-center gap-3 flex-wrap">
                    <span className={`text-xs font-semibold px-2 py-0.5 rounded-sm border ${colorClass}`}>
                        {meta.label}
                    </span>
                    <div className="flex items-center gap-1.5">
                        {rounds.map(r => (
                            <span key={r.label}
                                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded
                                              ${r.done
                                                ? 'bg-primary-700 text-white'
                                                : 'bg-slate-100 text-muted'}`}>
                                {r.label}
                            </span>
                        ))}
                    </div>
                    {Number(street.divergent_rows) > 0 && (
                        <span className="text-xs text-under font-semibold">
                            {street.divergent_rows} divergências
                        </span>
                    )}
                </div>
            </div>

            <ChevronRight className="w-5 h-5 text-muted shrink-0" />
        </button>
    );
}
