// ============================================================================
// Relatório — Movimentações. Extrato completo do log central, com filtros
// e download CSV. Diferente do relatório de Inventário (que só compara
// contagem × Protheus), aqui é o histórico bruto de tudo que aconteceu.
// ============================================================================
import { useEffect, useState } from 'react';
import { Download, RefreshCw, Filter } from 'lucide-react';
import { api, apiError } from '../../lib/api';
import { Card, Button, Select, Input, useToast } from '../../components/ui';
import { useBranch } from '../../contexts/BranchContext';
import { ReportsTabs } from './ReportsTabs';

const MOV_TYPES = [
    { value: '', label: 'Todos os tipos' },
    { value: 'ENDERECAMENTO', label: 'Endereçamento' },
    { value: 'RECEBIMENTO', label: 'Recebimento' },
    { value: 'MOVIMENTACAO', label: 'Movimentação' },
    { value: 'SEPARACAO', label: 'Separação' },
    { value: 'EXPEDICAO', label: 'Expedição' },
    { value: 'INVENTARIO', label: 'Inventário' }
];

const TYPE_BADGE = {
    ENDERECAMENTO: 'bg-primary-50 text-primary-700 border-primary-200',
    RECEBIMENTO:   'bg-green-50 text-match border-green-200',
    MOVIMENTACAO:  'bg-slate-100 text-ink border-slate-200',
    SEPARACAO:     'bg-orange-50 text-over border-orange-200',
    EXPEDICAO:     'bg-danger-50 text-under border-danger-500/30',
    INVENTARIO:    'bg-purple-50 text-purple-700 border-purple-200'
};

export function Movements() {
    const toast = useToast();
    const { branch } = useBranch();
    const [filters, setFilters] = useState({ mov_type: '', product: '', batch: '', from: '', to: '' });
    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(true);

    async function load() {
        if (!branch) return;
        setLoading(true);
        try {
            const params = { branch_id: branch.id };
            if (filters.mov_type) params.mov_type = filters.mov_type;
            if (filters.product.trim()) params.product = filters.product.trim();
            if (filters.batch.trim()) params.batch = filters.batch.trim();
            if (filters.from) params.from = filters.from;
            if (filters.to) params.to = filters.to;
            const { data } = await api.get('/api/reports/movements', { params });
            setRows(data.movements || []);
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
            if (filters.mov_type) params.set('mov_type', filters.mov_type);
            if (filters.product.trim()) params.set('product', filters.product.trim());
            if (filters.batch.trim()) params.set('batch', filters.batch.trim());
            if (filters.from) params.set('from', filters.from);
            if (filters.to) params.set('to', filters.to);

            const res = await api.get(`/api/reports/movements.csv?${params.toString()}`, { responseType: 'blob' });
            const url = URL.createObjectURL(res.data);
            const a = document.createElement('a');
            a.href = url;
            const disp = res.headers['content-disposition'] || '';
            const match = disp.match(/filename="?([^"]+)"?/);
            a.download = match ? match[1] : 'movimentacoes.csv';
            document.body.appendChild(a); a.click(); document.body.removeChild(a);
            URL.revokeObjectURL(url);
        } catch {
            toast.error('Falha ao baixar o CSV.');
        }
    }

    return (
        <div className="space-y-5">
            <ReportsTabs />

            <Card padding="md">
                <div className="flex items-center gap-2 mb-3">
                    <Filter className="w-4 h-4 text-muted" />
                    <h2 className="text-sm font-bold text-ink">Filtros</h2>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                    <Select label="Tipo" value={filters.mov_type}
                            onChange={e => setFilters(f => ({ ...f, mov_type: e.target.value }))}>
                        {MOV_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                    </Select>
                    <Input label="Produto" placeholder="Buscar produto"
                           value={filters.product} onChange={e => setFilters(f => ({ ...f, product: e.target.value }))} />
                    <Input label="Lote" placeholder="Buscar lote"
                           value={filters.batch} onChange={e => setFilters(f => ({ ...f, batch: e.target.value }))} />
                    <Input label="A partir de" type="date"
                           value={filters.from} onChange={e => setFilters(f => ({ ...f, from: e.target.value }))} />
                    <Input label="Até" type="date"
                           value={filters.to} onChange={e => setFilters(f => ({ ...f, to: e.target.value }))} />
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

            {/* Tabela — desktop */}
            <Card padding="sm" className="hidden md:block overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead className="text-xs uppercase text-muted border-b border-border">
                            <tr>
                                <th className="text-left px-3 py-2 font-semibold">Data/Hora</th>
                                <th className="text-left px-3 py-2 font-semibold">Tipo</th>
                                <th className="text-left px-3 py-2 font-semibold">Lote/Produto</th>
                                <th className="text-right px-3 py-2 font-semibold">Qtde</th>
                                <th className="text-left px-3 py-2 font-semibold">Origem → Destino</th>
                                <th className="text-left px-3 py-2 font-semibold">Usuário</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                            {rows.map(r => (
                                <tr key={r.id} className="hover:bg-slate-50">
                                    <td className="px-3 py-2 whitespace-nowrap text-ink">{formatDate(r.created_at)}</td>
                                    <td className="px-3 py-2">
                                        <span className={`text-xs font-semibold px-2 py-0.5 rounded-sm border ${TYPE_BADGE[r.mov_type] || ''}`}>
                                            {r.mov_type}
                                        </span>
                                    </td>
                                    <td className="px-3 py-2">
                                        <div className="font-semibold text-ink">{r.batch}</div>
                                        <div className="font-mono text-xs text-muted">{r.product}</div>
                                    </td>
                                    <td className="px-3 py-2 text-right tabular-nums font-semibold text-ink">
                                        {parseFloat(r.quantity)}
                                    </td>
                                    <td className="px-3 py-2 text-xs text-muted">
                                        {[r.street_origin, r.street_destination, r.machine_name, r.truck_plate]
                                            .filter(Boolean).join(' → ') || '—'}
                                    </td>
                                    <td className="px-3 py-2 text-ink">{r.user_name}</td>
                                </tr>
                            ))}
                            {rows.length === 0 && !loading && (
                                <tr><td colSpan={6} className="text-center py-8 text-muted">Nenhum movimento com esses filtros.</td></tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </Card>

            {/* Cards — mobile */}
            <div className="md:hidden space-y-2">
                {rows.map(r => (
                    <Card key={r.id} padding="sm">
                        <div className="flex items-center justify-between mb-1.5">
                            <span className={`text-xs font-semibold px-2 py-0.5 rounded-sm border ${TYPE_BADGE[r.mov_type] || ''}`}>
                                {r.mov_type}
                            </span>
                            <span className="text-xs text-muted">{formatDate(r.created_at)}</span>
                        </div>
                        <div className="text-sm font-bold text-ink">{r.product}</div>
                        <div className="font-mono text-xs text-muted">{r.batch}</div>
                        <div className="flex items-center justify-between mt-1.5 text-xs">
                            <span className="text-muted">
                                {[r.street_origin, r.street_destination, r.machine_name, r.truck_plate]
                                    .filter(Boolean).join(' → ') || '—'}
                            </span>
                            <span className="font-bold text-ink tabular-nums">{parseFloat(r.quantity)}</span>
                        </div>
                    </Card>
                ))}
                {rows.length === 0 && !loading && (
                    <Card className="text-center py-8 text-sm text-muted">Nenhum movimento com esses filtros.</Card>
                )}
            </div>
        </div>
    );
}

function formatDate(iso) {
    return new Date(iso).toLocaleString('pt-BR', {
        day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
    });
}
