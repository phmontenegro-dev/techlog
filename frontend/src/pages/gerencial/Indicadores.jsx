// ============================================================================
// Indicadores — dashboard com KPIs + 5 gráficos, escopado pela unidade
// selecionada. Filtro de período: 7 / 30 / 90 dias.
// ============================================================================
import { useEffect, useState } from 'react';
import {
    ArrowLeftRight, PackageCheck, Truck as TruckIcon, LayoutGrid,
    Boxes, Clock, User, Package as PackageIcon, Rows3, Users
} from 'lucide-react';
import {
    AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
    PieChart, Pie, Cell, Legend, BarChart, Bar
} from 'recharts';
import { api, apiError } from '../../lib/api';
import { Card, Select, useToast } from '../../components/ui';
import { useBranch } from '../../contexts/BranchContext';
import { GerencialTabs } from './GerencialTabs';

const PERIODS = [
    { value: 7, label: '7 dias' },
    { value: 30, label: '30 dias' },
    { value: 90, label: '90 dias' }
];

const TYPE_COLORS = {
    RECEBIMENTO: '#0F172A',
    MOVIMENTACAO: '#64748B',
    EXPEDICAO: '#16A34A',
    SEPARACAO: '#D97706'
};
const TYPE_LABELS = {
    RECEBIMENTO: 'Recebimento',
    MOVIMENTACAO: 'Movimentação',
    EXPEDICAO: 'Expedição',
    SEPARACAO: 'Separação'
};

export function Indicadores() {
    const toast = useToast();
    const { branch } = useBranch();
    const [days, setDays] = useState(30);
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        if (!branch) return;
        setLoading(true);
        api.get('/api/gerencial/kpis', { params: { days, branch_id: branch.id } })
            .then(r => setData(r.data))
            .catch(err => toast.error(apiError(err).message))
            .finally(() => setLoading(false));
        // eslint-disable-next-line
    }, [days, branch]);

    return (
        <div className="space-y-5">
            <GerencialTabs />

            {/* Filtro de período */}
            <div className="flex gap-1.5">
                {PERIODS.map(p => (
                    <button
                        key={p.value}
                        onClick={() => setDays(p.value)}
                        className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors
                                    ${days === p.value
                                        ? 'bg-ink text-white'
                                        : 'bg-slate-100 text-muted hover:bg-slate-200'}`}
                    >
                        {p.label}
                    </button>
                ))}
            </div>

            {loading && <div className="text-center py-16 text-sm text-muted">Carregando…</div>}

            {!loading && data && (
                <>
                    {/* KPI cards */}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        <Kpi icon={ArrowLeftRight} label="Movimentações no período" value={data.movimentacoes_periodo} color="muted" />
                        <Kpi icon={PackageCheck}   label="Recebimentos"             value={data.recebimentos} color="match" />
                        <Kpi icon={TruckIcon}      label="Expedições"               value={data.expedicoes} color="over" />
                        <Kpi icon={LayoutGrid}     label="Taxa de ocupação"         value={`${data.taxa_ocupacao}%`} color="primary" />
                        <Kpi icon={Boxes}          label="Lotes em estoque"         value={data.lotes_em_estoque} color="match" />
                        <Kpi icon={Clock}          label="Permanência média"        value={data.permanencia_media} color="over" />
                        <Kpi icon={User}           label="Operador mais ativo"      value={data.operador_mais_ativo || '—'} small color="primary" />
                        <Kpi icon={PackageIcon}    label="Produtos"                 value={data.produtos} color="muted" />
                        <Kpi icon={Rows3}          label="Faixas"                   value={data.faixas} color="muted" />
                        <Kpi icon={Users}          label="Usuários ativos"          value={data.usuarios_ativos} color="muted" />
                    </div>

                    {/* Movimentações por dia + Por tipo */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        <Card padding="md">
                            <h3 className="text-sm font-bold text-ink mb-4">Movimentações por dia</h3>
                            <ResponsiveContainer width="100%" height={260}>
                                <AreaChart data={data.movimentacoes_por_dia}>
                                    <defs>
                                        <linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="5%" stopColor="#0F172A" stopOpacity={0.15} />
                                            <stop offset="95%" stopColor="#0F172A" stopOpacity={0} />
                                        </linearGradient>
                                    </defs>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                                    <XAxis dataKey="day" tickFormatter={d => d.slice(5, 10)}
                                           tick={{ fontSize: 11, fill: '#64748B' }} tickLine={false} axisLine={{ stroke: '#E2E8F0' }} />
                                    <YAxis tick={{ fontSize: 11, fill: '#64748B' }} tickLine={false} axisLine={false} allowDecimals={false} />
                                    <Tooltip labelFormatter={d => `Dia ${String(d).slice(5, 10)}`}
                                             contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #E2E8F0' }} />
                                    <Area type="monotone" dataKey="count" stroke="#0F172A" strokeWidth={2}
                                          fill="url(#areaFill)" name="Movimentações" />
                                </AreaChart>
                            </ResponsiveContainer>
                        </Card>

                        <Card padding="md">
                            <h3 className="text-sm font-bold text-ink mb-4">Por tipo</h3>
                            <ResponsiveContainer width="100%" height={260}>
                                <PieChart>
                                    <Pie data={data.por_tipo} dataKey="count" nameKey="tipo"
                                         innerRadius={60} outerRadius={95} paddingAngle={2}>
                                        {data.por_tipo.map((entry, i) => (
                                            <Cell key={i} fill={TYPE_COLORS[entry.tipo] || '#94A3B8'} />
                                        ))}
                                    </Pie>
                                    <Tooltip formatter={(v, n, p) => [v, TYPE_LABELS[p.payload.tipo] || p.payload.tipo]}
                                             contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #E2E8F0' }} />
                                    <Legend
                                        formatter={v => TYPE_LABELS[v] || v}
                                        wrapperStyle={{ fontSize: 12 }}
                                        iconType="circle"
                                    />
                                </PieChart>
                            </ResponsiveContainer>
                            {data.por_tipo.length === 0 && (
                                <p className="text-center text-xs text-muted -mt-32">Sem movimentações no período.</p>
                            )}
                        </Card>
                    </div>

                    {/* Produtividade + Lotes por produto */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        <Card padding="md">
                            <h3 className="text-sm font-bold text-ink mb-4">Produtividade por operador</h3>
                            <ResponsiveContainer width="100%" height={Math.max(180, data.produtividade_por_operador.length * 44)}>
                                <BarChart data={data.produtividade_por_operador} layout="vertical" margin={{ left: 8 }}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                                    <XAxis type="number" tick={{ fontSize: 11, fill: '#64748B' }} tickLine={false} axisLine={{ stroke: '#E2E8F0' }} allowDecimals={false} />
                                    <YAxis type="category" dataKey="operador" width={110}
                                           tick={{ fontSize: 12, fill: '#0F172A' }} tickLine={false} axisLine={false} />
                                    <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #E2E8F0' }} />
                                    <Bar dataKey="count" name="Movimentações" fill="#334155" radius={[0, 4, 4, 0]} barSize={22} />
                                </BarChart>
                            </ResponsiveContainer>
                        </Card>

                        <Card padding="md">
                            <h3 className="text-sm font-bold text-ink mb-4">Lotes por produto</h3>
                            <ResponsiveContainer width="100%" height={Math.max(180, data.lotes_por_produto.length * 32)}>
                                <BarChart data={data.lotes_por_produto} layout="vertical" margin={{ left: 8 }}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                                    <XAxis type="number" tick={{ fontSize: 11, fill: '#64748B' }} tickLine={false} axisLine={{ stroke: '#E2E8F0' }} allowDecimals={false} />
                                    <YAxis type="category" dataKey="produto" width={130}
                                           tick={{ fontSize: 12, fill: '#0F172A' }} tickLine={false} axisLine={false} />
                                    <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #E2E8F0' }} />
                                    <Bar dataKey="count" name="Lotes" fill="#1D4ED8" radius={[0, 4, 4, 0]} barSize={16} />
                                </BarChart>
                            </ResponsiveContainer>
                        </Card>
                    </div>

                    {/* Ocupação por armazém */}
                    <Card padding="md">
                        <h3 className="text-sm font-bold text-ink mb-4">Ocupação por armazém</h3>
                        <ResponsiveContainer width="100%" height={280}>
                            <BarChart data={data.ocupacao_por_armazem}>
                                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                                <XAxis dataKey="armazem" tick={{ fontSize: 11, fill: '#64748B' }}
                                       tickLine={false} axisLine={{ stroke: '#E2E8F0' }}
                                       angle={-20} textAnchor="end" height={70} interval={0} />
                                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} tickLine={false} axisLine={false} allowDecimals={false} />
                                <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #E2E8F0' }} />
                                <Bar dataKey="count" name="Lotes" fill="#334155" radius={[4, 4, 0, 0]} barSize={40} />
                            </BarChart>
                        </ResponsiveContainer>
                    </Card>
                </>
            )}
        </div>
    );
}

function Kpi({ icon: Icon, label, value, color = 'muted', small }) {
    const colorTxt = {
        primary: 'text-primary-700', match: 'text-match',
        under: 'text-under', over: 'text-over', muted: 'text-ink'
    }[color];
    const colorBg = {
        primary: 'border-t-primary-500', match: 'border-t-match',
        under: 'border-t-under', over: 'border-t-over', muted: 'border-t-slate-300'
    }[color];
    return (
        <Card padding="sm" className={`border-t-4 ${colorBg}`}>
            <div className={`${small ? 'text-base' : 'text-2xl'} font-extrabold ${colorTxt} truncate`}>
                {value}
            </div>
            <div className="text-xs font-semibold text-muted uppercase tracking-wide mt-0.5">
                {label}
            </div>
        </Card>
    );
}
