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
    CheckCircle2, Clock, PackageX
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
            const { data } = await api.get('/api/inventory/progress', { params });
            setStreets(data.streets || []);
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

    return (
        <div className="max-w-5xl mx-auto space-y-5">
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
