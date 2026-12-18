// ============================================================================
// Relatório Protheus — comparativo entre Techlog contado × SB8 congelado.
//
// Filtros: filial, período (from/to), só divergentes
// Ações: baixar CSV (via download direto do backend)
// ============================================================================
import { useEffect, useMemo, useState } from 'react';
import {
    FileBarChart, Download, RefreshCw, Filter, FileOutput, FileText, Flag,
    CheckCircle2, MinusCircle, PlusCircle, HelpCircle
} from 'lucide-react';
import { api, apiError } from '../../lib/api';
import { Card, Button, Select, Input, useToast } from '../../components/ui';

export function Report() {
    const toast = useToast();
    const [branches, setBranches] = useState([]);
    const [filters, setFilters] = useState({
        branch_id: '',
        from: '',
        to: '',
        only_divergent: false
    });
    const [data, setData] = useState({ items: [], summary: null });
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        api.get('/api/branches')
            .then(r => setBranches(r.data.branches || []))
            .catch(err => toast.error(apiError(err).message));
    }, []);

    async function load() {
        setLoading(true);
        try {
            const params = {};
            if (filters.branch_id)     params.branch_id     = filters.branch_id;
            if (filters.from)          params.from          = filters.from;
            if (filters.to)            params.to            = filters.to;
            if (filters.only_divergent) params.only_divergent = 'true';
            const { data: resp } = await api.get('/api/inventory/report/protheus', { params });
            setData(resp);
        } catch (err) {
            toast.error(apiError(err).message);
        } finally {
            setLoading(false);
        }
    }
    useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

    async function downloadCsv() {
        try {
            const params = new URLSearchParams();
            if (filters.branch_id)     params.set('branch_id', filters.branch_id);
            if (filters.from)          params.set('from', filters.from);
            if (filters.to)            params.set('to', filters.to);
            if (filters.only_divergent) params.set('only_divergent', 'true');

            const res = await api.get(
                `/api/inventory/report/protheus.csv?${params.toString()}`,
                { responseType: 'blob' }
            );
            const url = URL.createObjectURL(res.data);
            const a = document.createElement('a');
            a.href = url;
            const disp = res.headers['content-disposition'] || '';
            const match = disp.match(/filename="?([^"]+)"?/);
            a.download = match ? match[1] : `inventario_protheus.csv`;
            document.body.appendChild(a); a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        } catch (err) {
            toast.error('Falha ao baixar o CSV.');
        }
    }

    // ------------------------------------------------------------------------
    // Export SB7 — CSV no formato de importação do Protheus. Exige filial
    // selecionada (o B7_FILIAL do Protheus é por filial). Se ninguém escolheu,
    // alerta e não baixa. Só considera conferências APLICADAS.
    // ------------------------------------------------------------------------
    async function downloadSb7() {
        if (!filters.branch_id) {
            toast.warning('Selecione uma filial antes de gerar o SB7.');
            return;
        }
        try {
            const res = await api.get(
                `/api/inventory/report/sb7.csv?branch_id=${filters.branch_id}`,
                { responseType: 'blob' }
            );
            if (res.data.size === 0) {
                toast.warning('Nenhuma conferência aplicada pra essa filial.');
                return;
            }
            const url = URL.createObjectURL(res.data);
            const a = document.createElement('a');
            a.href = url;
            const disp = res.headers['content-disposition'] || '';
            const match = disp.match(/filename="?([^"]+)"?/);
            a.download = match ? match[1] : 'SB7.csv';
            document.body.appendChild(a); a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            toast.success('SB7 gerado. Importe no Protheus.');
        } catch (err) {
            toast.error(apiError(err).message || 'Falha ao gerar SB7.');
        }
    }

    // ------------------------------------------------------------------------
    // Export SB7 — TXT pipe-delimited. Mesmas regras do CSV (vírgula decimal,
    // filial com prefixo, lotes novos com DTVALID e LOCAL especiais), só muda
    // o layout de saída pra "|v1|v2|...|vn|", sem cabeçalho.
    // ------------------------------------------------------------------------
    async function downloadSb7Txt() {
        if (!filters.branch_id) {
            toast.warning('Selecione uma filial antes de gerar o SB7.');
            return;
        }
        try {
            const res = await api.get(
                `/api/inventory/report/sb7.txt?branch_id=${filters.branch_id}`,
                { responseType: 'blob' }
            );
            if (res.data.size === 0) {
                toast.warning('Nenhuma conferência aplicada pra essa filial.');
                return;
            }
            const url = URL.createObjectURL(res.data);
            const a = document.createElement('a');
            a.href = url;
            const disp = res.headers['content-disposition'] || '';
            const match = disp.match(/filename="?([^"]+)"?/);
            a.download = match ? match[1] : 'SB7.txt';
            document.body.appendChild(a); a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            toast.success('SB7 TXT gerado.');
        } catch (err) {
            toast.error(apiError(err).message || 'Falha ao gerar SB7 TXT.');
        }
    }

    // ------------------------------------------------------------------------
    // Relatório de Lotes Sem Etiqueta — CSV com filial, faixa, posição e lote
    // sem etiqueta (de sessões finalizadas). Filtra por filial se selecionada;
    // sem filial traz de todas.
    // ------------------------------------------------------------------------
    async function downloadSemEtiquetas() {
        try {
            const params = filters.branch_id ? `?branch_id=${filters.branch_id}` : '';
            const res = await api.get(
                `/api/inventory/report/sem-etiquetas.csv${params}`,
                { responseType: 'blob' }
            );
            if (res.data.size === 0) {
                toast.warning('Nenhum lote sem etiqueta encontrado.');
                return;
            }
            const url = URL.createObjectURL(res.data);
            const a = document.createElement('a');
            a.href = url;
            const disp = res.headers['content-disposition'] || '';
            const match = disp.match(/filename="?([^"]+)"?/);
            a.download = match ? match[1] : 'sem_etiquetas.csv';
            document.body.appendChild(a); a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            toast.success('Relatório de lotes sem etiqueta gerado.');
        } catch (err) {
            toast.error(apiError(err).message || 'Falha ao gerar relatório.');
        }
    }

    const s = data.summary;

    return (
        <div className="max-w-6xl mx-auto space-y-5">
            {/* Filtros */}
            <Card padding="md">
                <div className="flex items-center gap-2 mb-3">
                    <Filter className="w-4 h-4 text-muted" />
                    <h2 className="text-sm font-bold text-ink">Filtros</h2>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                    <Select
                        label="Filial"
                        value={filters.branch_id}
                        onChange={e => setFilters(f => ({ ...f, branch_id: e.target.value }))}
                    >
                        <option value="">Todas</option>
                        {branches.map(b => (
                            <option key={b.id} value={b.id}>{b.branch_name}</option>
                        ))}
                    </Select>
                    <Input
                        label="A partir de"
                        type="date"
                        value={filters.from}
                        onChange={e => setFilters(f => ({ ...f, from: e.target.value }))}
                    />
                    <Input
                        label="Até"
                        type="date"
                        value={filters.to}
                        onChange={e => setFilters(f => ({ ...f, to: e.target.value }))}
                    />
                    <label className="flex items-center gap-2 mt-6 px-3 py-2.5 rounded-lg border border-border cursor-pointer hover:bg-slate-50">
                        <input
                            type="checkbox"
                            checked={filters.only_divergent}
                            onChange={e => setFilters(f => ({ ...f, only_divergent: e.target.checked }))}
                            className="rounded"
                        />
                        <span className="text-sm font-semibold text-ink">Só divergentes</span>
                    </label>
                </div>
                <div className="mt-3 flex gap-2 flex-wrap">
                    <Button variant="primary" size="md" icon={RefreshCw}
                            onClick={load} loading={loading}>
                        Aplicar filtros
                    </Button>
                    <Button variant="outline" size="md" icon={Download} onClick={downloadCsv}
                            disabled={!data.items.length}>
                        Baixar CSV
                    </Button>
                    <Button variant="outline" size="md" icon={FileOutput} onClick={downloadSb7}
                            disabled={!filters.branch_id}
                            title={filters.branch_id
                                ? 'Gera CSV no layout da tabela SB7 pra importar no Protheus'
                                : 'Selecione uma filial pra habilitar'}>
                        Exportar SB7
                    </Button>
                    <Button variant="outline" size="md" icon={FileText} onClick={downloadSb7Txt}
                            disabled={!filters.branch_id}
                            title={filters.branch_id
                                ? 'Gera TXT pipe-delimited (|) no mesmo layout do SB7'
                                : 'Selecione uma filial pra habilitar'}>
                        Exportar B7 - TXT
                    </Button>
                    <Button variant="outline" size="md" icon={Flag} onClick={downloadSemEtiquetas}
                            title="Lista todos os lotes bipados como sem etiqueta (filtra pela filial selecionada, ou traz de todas)">
                        Sem Etiquetas
                    </Button>
                </div>
            </Card>

            {/* Summary */}
            {s && (
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                    <SummaryCard
                        label="Total"
                        value={s.total_items}
                        Icon={FileBarChart}
                        color="primary"
                    />
                    <SummaryCard
                        label="Batendo"
                        value={s.matching}
                        Icon={CheckCircle2}
                        color="match"
                    />
                    <SummaryCard
                        label="Faltando"
                        value={s.under_count}
                        sublabel={s.total_diff_negative ? `${s.total_diff_negative}` : null}
                        Icon={MinusCircle}
                        color="under"
                    />
                    <SummaryCard
                        label="Sobrando"
                        value={s.over_count}
                        sublabel={s.total_diff_positive ? `+${s.total_diff_positive}` : null}
                        Icon={PlusCircle}
                        color="over"
                    />
                    <SummaryCard
                        label="Sem SB8"
                        value={s.not_in_sb8}
                        Icon={HelpCircle}
                        color="muted"
                    />
                </div>
            )}

            {/* Tabela — desktop */}
            <Card padding="sm" className="hidden md:block overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead className="text-xs uppercase text-muted border-b border-border">
                            <tr>
                                <th className="text-left px-3 py-2 font-semibold">Filial</th>
                                <th className="text-left px-3 py-2 font-semibold">Faixa</th>
                                <th className="text-left px-3 py-2 font-semibold">Produto</th>
                                <th className="text-left px-3 py-2 font-semibold">Lote</th>
                                <th className="text-center px-3 py-2 font-semibold">UM</th>
                                <th className="text-center px-3 py-2 font-semibold" title="Ordem de leitura em C1 / C2 / C3">
                                    Ordem
                                </th>
                                <th className="text-right px-3 py-2 font-semibold">SB8</th>
                                <th className="text-right px-3 py-2 font-semibold">Techlog</th>
                                <th className="text-right px-3 py-2 font-semibold">Diferença</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                            {data.items.map((r, i) => <ReportRow key={i} row={r} />)}
                            {data.items.length === 0 && !loading && (
                                <tr>
                                    <td colSpan={9} className="text-center py-8 text-muted">
                                        Nenhum lote com esses filtros.
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </Card>

            {/* Cards — mobile */}
            <div className="md:hidden space-y-3">
                {data.items.map((r, i) => <ReportMobileCard key={i} row={r} />)}
                {data.items.length === 0 && !loading && (
                    <Card className="text-center py-8 text-muted text-sm">
                        Nenhum lote com esses filtros.
                    </Card>
                )}
            </div>
        </div>
    );
}

function SummaryCard({ label, value, sublabel, Icon, color }) {
    const colorTxt = {
        primary: 'text-primary-700',
        match:   'text-match',
        under:   'text-under',
        over:    'text-over',
        muted:   'text-muted'
    }[color];
    const colorBg = {
        primary: 'bg-primary-50',
        match:   'bg-green-50',
        under:   'bg-danger-50',
        over:    'bg-orange-50',
        muted:   'bg-slate-100'
    }[color];
    return (
        <Card padding="sm">
            <div className="flex items-center gap-2 mb-1">
                <div className={`w-8 h-8 rounded-lg ${colorBg} flex items-center justify-center`}>
                    <Icon className={`w-4 h-4 ${colorTxt}`} strokeWidth={2} />
                </div>
                <span className="text-xs font-semibold text-ink/70 uppercase">{label}</span>
            </div>
            <div className={`text-2xl font-extrabold ${colorTxt} tabular-nums`}>
                {value}
            </div>
            {sublabel && (
                <div className="text-xs font-semibold text-ink/60 tabular-nums">{sublabel}</div>
            )}
        </Card>
    );
}

function diffColor(r) {
    if (r.saldo_sb8 === null || r.saldo_sb8 === undefined) return 'muted';
    const d = Number(r.diferenca);
    if (d === 0) return 'match';
    if (d < 0)   return 'under';
    return 'over';
}

const diffTxt = {
    match: 'text-match',
    under: 'text-under',
    over:  'text-over',
    muted: 'text-muted'
};

function ReportRow({ row }) {
    const col = diffColor(row);
    return (
        <tr className="hover:bg-slate-50">
            <td className="px-3 py-2 whitespace-nowrap">
                <span className="text-ink font-medium">{row.filial}</span>
                {row.filial_protheus && (
                    <span className="ml-1 text-xs text-muted">({row.filial_protheus})</span>
                )}
            </td>
            <td className="px-3 py-2 font-mono text-xs">{row.faixa}</td>
            <td className="px-3 py-2 font-mono text-xs">{row.produto}</td>
            <td className="px-3 py-2 font-mono text-xs">{row.lote}</td>
            <td className="px-3 py-2 text-center">
                <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-xs font-semibold">
                    {row.um || 'KG'}
                </span>
            </td>
            <td className="px-3 py-2 text-center text-xs tabular-nums whitespace-nowrap">
                <OrdemBadges row={row} />
            </td>
            <td className="px-3 py-2 text-right tabular-nums text-muted">
                {row.saldo_sb8 ?? '—'}
            </td>
            <td className="px-3 py-2 text-right tabular-nums text-ink font-semibold">
                {row.saldo_techlog}
            </td>
            <td className={`px-3 py-2 text-right tabular-nums font-bold ${diffTxt[col]}`}>
                {row.saldo_sb8 === null || row.saldo_sb8 === undefined
                    ? 'novo'
                    : (Number(row.diferenca) > 0 ? '+' : '') + row.diferenca}
            </td>
        </tr>
    );
}

function ReportMobileCard({ row }) {
    const col = diffColor(row);
    return (
        <Card padding="sm">
            <div className="flex items-center justify-between gap-2 mb-2">
                <div className="min-w-0">
                    <div className="text-sm font-bold text-ink">{row.produto}</div>
                    <div className="font-mono text-xs text-muted flex items-center gap-1.5">
                        {row.lote}
                        <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold">
                            {row.um || 'KG'}
                        </span>
                    </div>
                </div>
                <div className="text-right shrink-0">
                    <div className={`text-lg font-extrabold tabular-nums ${diffTxt[col]}`}>
                        {row.saldo_sb8 === null || row.saldo_sb8 === undefined
                            ? 'novo'
                            : (Number(row.diferenca) > 0 ? '+' : '') + row.diferenca}
                    </div>
                </div>
            </div>
            <div className="flex items-center justify-between text-xs text-muted border-t border-border pt-2">
                <div>{row.filial} · {row.faixa}</div>
                <div className="tabular-nums">
                    SB8: <span className="text-ink">{row.saldo_sb8 ?? '—'}</span>
                    <span className="mx-1">·</span>
                    Techlog: <span className="text-ink font-bold">{row.saldo_techlog}</span>
                </div>
            </div>
            <div className="flex items-center justify-end gap-2 text-xs mt-1.5">
                <span className="text-muted">Ordem:</span>
                <OrdemBadges row={row} />
            </div>
        </Card>
    );
}

function OrdemBadges({ row }) {
    // Renderiza badges compactos C1/C2/C3 — só aparece o que existe.
    // Ex: "C1:3 · C2:5" ou "C1:12" pra lote que só apareceu numa contagem.
    const parts = [];
    if (row.ordem_c1 != null) parts.push({ label: 'C1', v: row.ordem_c1 });
    if (row.ordem_c2 != null) parts.push({ label: 'C2', v: row.ordem_c2 });
    if (row.ordem_c3 != null) parts.push({ label: 'C3', v: row.ordem_c3 });
    if (parts.length === 0) return <span className="text-muted">—</span>;
    return (
        <span className="inline-flex gap-1 flex-wrap justify-center">
            {parts.map(p => (
                <span key={p.label} className="inline-block px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                    {p.label}:{p.v}
                </span>
            ))}
        </span>
    );
}
