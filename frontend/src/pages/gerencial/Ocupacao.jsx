// ============================================================================
// Ocupação — detalhe da ocupação da unidade selecionada: taxa geral,
// barra de progresso, e grid de faixas com contagem de lotes por uma.
// ============================================================================
import { useEffect, useState } from 'react';
import { LayoutGrid, Boxes, CheckSquare, Square } from 'lucide-react';
import { api, apiError } from '../../lib/api';
import { Card, useToast } from '../../components/ui';
import { useBranch } from '../../contexts/BranchContext';
import { GerencialTabs } from './GerencialTabs';

export function Ocupacao() {
    const toast = useToast();
    const { branch } = useBranch();
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        if (!branch) return;
        setLoading(true);
        api.get('/api/gerencial/occupancy', { params: { branch_id: branch.id } })
            .then(r => setData(r.data))
            .catch(err => toast.error(apiError(err).message))
            .finally(() => setLoading(false));
        // eslint-disable-next-line
    }, [branch]);

    return (
        <div className="space-y-5">
            <GerencialTabs />

            {loading && <div className="text-center py-16 text-sm text-muted">Carregando…</div>}

            {!loading && data && (
                <>
                    {/* KPIs */}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        <Card padding="sm" className="border-t-4 border-t-ink">
                            <div className="text-2xl font-extrabold text-ink">{data.taxa_ocupacao}%</div>
                            <div className="text-xs font-semibold text-muted uppercase tracking-wide mt-0.5">
                                Taxa de ocupação
                            </div>
                        </Card>
                        <Card padding="sm" className="border-t-4 border-t-match">
                            <div className="text-2xl font-extrabold text-match">{data.faixas_ocupadas}</div>
                            <div className="text-xs font-semibold text-muted uppercase tracking-wide mt-0.5">
                                Faixas ocupadas
                            </div>
                        </Card>
                        <Card padding="sm" className="border-t-4 border-t-slate-300">
                            <div className="text-2xl font-extrabold text-ink">{data.faixas_livres}</div>
                            <div className="text-xs font-semibold text-muted uppercase tracking-wide mt-0.5">
                                Faixas livres
                            </div>
                        </Card>
                        <Card padding="sm" className="border-t-4 border-t-over">
                            <div className="text-2xl font-extrabold text-over">{data.lotes_em_estoque}</div>
                            <div className="text-xs font-semibold text-muted uppercase tracking-wide mt-0.5">
                                Lotes em estoque
                            </div>
                        </Card>
                    </div>

                    {/* Barra de progresso */}
                    <Card padding="md">
                        <div className="h-3 bg-slate-100 overflow-hidden">
                            <div className="h-full bg-ink transition-all"
                                 style={{ width: `${data.taxa_ocupacao}%` }} />
                        </div>
                        <p className="text-xs text-muted mt-2">
                            {data.faixas_ocupadas} de {data.faixas_total} faixas ocupadas
                        </p>
                    </Card>

                    {/* Grid de faixas */}
                    <div>
                        <h3 className="text-sm font-bold text-ink mb-3 flex items-center gap-2">
                            <LayoutGrid className="w-4 h-4" />
                            Faixas
                        </h3>
                        {data.streets.length === 0 ? (
                            <Card className="text-center py-10 text-sm text-muted">
                                Nenhuma faixa cadastrada nessa unidade.
                            </Card>
                        ) : (
                            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                                {data.streets.map(s => (
                                    <StreetCard key={s.id} street={s} branchName={branch?.name} />
                                ))}
                            </div>
                        )}
                    </div>
                </>
            )}
        </div>
    );
}

function StreetCard({ street, branchName }) {
    const occupied = street.lot_count > 0;
    return (
        <div className={`bg-surface border-l-4 rounded-lg shadow-card p-3
                         ${occupied ? 'border-l-match' : 'border-l-slate-300'}`}>
            <div className="flex items-center gap-1.5 mb-1">
                {occupied
                    ? <CheckSquare className="w-3.5 h-3.5 text-match shrink-0" strokeWidth={2.25} />
                    : <Square className="w-3.5 h-3.5 text-muted shrink-0" strokeWidth={2} />}
                <span className="text-sm font-bold text-ink truncate">{street.street_name}</span>
            </div>
            <div className="text-[11px] text-muted truncate">
                {branchName}{street.zone ? ` · ${street.zone}` : ''}
            </div>
            <div className="mt-2 flex items-center gap-1 text-xs font-semibold text-ink">
                <Boxes className="w-3.5 h-3.5 text-muted" />
                {street.lot_count} {street.lot_count === 1 ? 'lote' : 'lotes'}
            </div>
        </div>
    );
}
