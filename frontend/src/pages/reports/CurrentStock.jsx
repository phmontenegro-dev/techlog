// ============================================================================
// Relatório — Estoque Atual. Posição de cada lote agora, derivada do
// último evento em db_movement_log (view v_current_stock).
// ============================================================================
import { useEffect, useState } from 'react';
import { Download, RefreshCw, Filter, Boxes } from 'lucide-react';
import { api, apiError } from '../../lib/api';
import { Card, Button, Input, useToast } from '../../components/ui';
import { useBranch } from '../../contexts/BranchContext';
import { ReportsTabs } from './ReportsTabs';

export function CurrentStock() {
    const toast = useToast();
    const { branch } = useBranch();
    const [filters, setFilters] = useState({ product: '', batch: '' });
    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(true);

    async function load() {
        if (!branch) return;
        setLoading(true);
        try {
            const params = { branch_id: branch.id };
            if (filters.product.trim()) params.product = filters.product.trim();
            if (filters.batch.trim()) params.batch = filters.batch.trim();
            const { data } = await api.get('/api/reports/current-stock', { params });
            setRows(data.stock || []);
        } catch (err) {
            toast.error(apiError(err).message);
        } finally {
            setLoading(false);
        }
    }
    useEffect(() => { load(); /* eslint-disable-next-line */ }, [branch]);

    async function downloadCsv() {
        try {
            const params = new URLSearchParams({ branch_id: branch.id });
            if (filters.product.trim()) params.set('product', filters.product.trim());
            if (filters.batch.trim()) params.set('batch', filters.batch.trim());

            const res = await api.get(`/api/reports/current-stock.csv?${params.toString()}`, { responseType: 'blob' });
            const url = URL.createObjectURL(res.data);
            const a = document.createElement('a');
            a.href = url;
            const disp = res.headers['content-disposition'] || '';
            const match = disp.match(/filename="?([^"]+)"?/);
            a.download = match ? match[1] : 'estoque_atual.csv';
            document.body.appendChild(a); a.click(); document.body.removeChild(a);
            URL.revokeObjectURL(url);
        } catch {
            toast.error('Falha ao baixar o CSV.');
        }
    }

    const totalQty = rows.reduce((s, r) => s + parseFloat(r.quantity || 0), 0);

    return (
        <div className="space-y-5">
            <ReportsTabs />

            <Card padding="md">
                <div className="flex items-center gap-2 mb-3">
                    <Filter className="w-4 h-4 text-muted" />
                    <h2 className="text-sm font-bold text-ink">Filtros</h2>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <Input label="Produto" placeholder="Buscar produto"
                           value={filters.product} onChange={e => setFilters(f => ({ ...f, product: e.target.value }))} />
                    <Input label="Lote" placeholder="Buscar lote"
                           value={filters.batch} onChange={e => setFilters(f => ({ ...f, batch: e.target.value }))} />
                </div>
                <div className="mt-3 flex gap-2">
                    <Button variant="primary" size="md" icon={RefreshCw} onClick={load} loading={loading}>
                        Aplicar filtros
                    </Button>
                    <Button variant="outline" size="md" icon={Download} onClick={downloadCsv} disabled={!rows.length}>
                        Baixar CSV
                    </Button>
                </div>
            </Card>

            {/* Resumo */}
            <div className="grid grid-cols-2 gap-3">
                <Card padding="sm" className="border-t-4 border-t-primary-500">
                    <div className="text-2xl font-extrabold text-primary-700">{rows.length}</div>
                    <div className="text-xs font-semibold text-muted uppercase">Lotes</div>
                </Card>
                <Card padding="sm" className="border-t-4 border-t-match">
                    <div className="text-2xl font-extrabold text-match tabular-nums">
                        {totalQty.toLocaleString('pt-BR')}
                    </div>
                    <div className="text-xs font-semibold text-muted uppercase">Quantidade total</div>
                </Card>
            </div>

            {rows.length === 0 && !loading && (
                <Card className="text-center py-12">
                    <div className="inline-flex bg-primary-50 rounded-2xl p-4 mb-4">
                        <Boxes className="w-10 h-10 text-primary-700" strokeWidth={1.5} />
                    </div>
                    <h3 className="text-lg font-bold text-ink mb-1">Nenhum lote em estoque</h3>
                    <p className="text-sm text-muted">Ajuste os filtros ou verifique se há posições nessa unidade.</p>
                </Card>
            )}

            {/* Tabela — desktop */}
            {rows.length > 0 && (
                <Card padding="sm" className="hidden md:block overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead className="text-xs uppercase text-muted border-b border-border">
                                <tr>
                                    <th className="text-left px-3 py-2 font-semibold">Faixa</th>
                                    <th className="text-left px-3 py-2 font-semibold">Lote/Produto</th>
                                    <th className="text-center px-3 py-2 font-semibold">UM</th>
                                    <th className="text-right px-3 py-2 font-semibold">Quantidade</th>
                                    <th className="text-left px-3 py-2 font-semibold">Última movimentação</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                                {rows.map((r, i) => (
                                    <tr key={i} className="hover:bg-slate-50">
                                        <td className="px-3 py-2">
                                            <div className="font-semibold text-ink">{r.street_name}</div>
                                            {r.zone && <div className="text-xs text-muted">{r.zone}</div>}
                                        </td>
                                        <td className="px-3 py-2">
                                            <div className="font-semibold text-ink">{r.batch}</div>
                                            <div className="font-mono text-xs text-muted">{r.product}</div>
                                        </td>
                                        <td className="px-3 py-2 text-center">
                                            <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-xs font-semibold">
                                                {r.unit || 'KG'}
                                            </span>
                                        </td>
                                        <td className="px-3 py-2 text-right tabular-nums font-bold text-ink">
                                            {parseFloat(r.quantity)}
                                        </td>
                                        <td className="px-3 py-2 text-xs text-muted">
                                            {formatDate(r.moved_at)} · {r.last_moved_by}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </Card>
            )}

            {/* Cards — mobile */}
            <div className="md:hidden space-y-2">
                {rows.map((r, i) => (
                    <Card key={i} padding="sm">
                        <div className="flex items-center justify-between mb-1">
                            <div>
                                <div className="text-sm font-bold text-ink">{r.product}</div>
                                <div className="font-mono text-xs text-muted">{r.batch}</div>
                            </div>
                            <div className="text-lg font-extrabold text-ink tabular-nums">
                                {parseFloat(r.quantity)} <span className="text-xs font-semibold text-muted">{r.unit || 'KG'}</span>
                            </div>
                        </div>
                        <div className="text-xs text-muted border-t border-border pt-1.5 mt-1.5">
                            {r.street_name}{r.zone ? ` · ${r.zone}` : ''} — {formatDate(r.moved_at)}
                        </div>
                    </Card>
                ))}
            </div>
        </div>
    );
}

function formatDate(iso) {
    return new Date(iso).toLocaleString('pt-BR', {
        day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
    });
}
