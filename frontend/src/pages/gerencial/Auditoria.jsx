// ============================================================================
// Auditoria — trilha de criação/alteração/exclusão nos cadastros.
// Filtros: entidade, ação, período (aplicado no cliente via presets simples).
// ============================================================================
import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { api, apiError } from '../../lib/api';
import { Card, Select, useToast } from '../../components/ui';
import { GerencialTabs } from './GerencialTabs';

const ENTITIES = ['Filiais', 'Faixas', 'Máquinas', 'Caminhões', 'Lotes', 'Usuários'];
const ACTIONS = [
    { value: 'CRIACAO',   label: 'Criação' },
    { value: 'ALTERACAO', label: 'Alteração' },
    { value: 'EXCLUSAO',  label: 'Exclusão' }
];
const PERIODS = [
    { value: '', label: 'Todo o período' },
    { value: '7', label: 'Últimos 7 dias' },
    { value: '30', label: 'Últimos 30 dias' },
    { value: '90', label: 'Últimos 90 dias' }
];

const ACTION_META = {
    CRIACAO:   { label: 'Criação',   color: 'bg-green-50 text-match border-green-200' },
    ALTERACAO: { label: 'Alteração', color: 'bg-orange-50 text-over border-orange-200' },
    EXCLUSAO:  { label: 'Exclusão',  color: 'bg-danger-50 text-under border-danger-500/30' }
};

export function Auditoria() {
    const toast = useToast();
    const [entityType, setEntityType] = useState('');
    const [action, setAction] = useState('');
    const [period, setPeriod] = useState('');
    const [events, setEvents] = useState([]);
    const [loading, setLoading] = useState(true);

    async function load() {
        setLoading(true);
        try {
            const params = {};
            if (entityType) params.entity_type = entityType;
            if (action) params.action = action;
            if (period) {
                const from = new Date();
                from.setDate(from.getDate() - Number(period));
                params.from = from.toISOString();
            }
            const { data } = await api.get('/api/gerencial/audit', { params });
            setEvents(data.events || []);
        } catch (err) {
            toast.error(apiError(err).message);
        } finally {
            setLoading(false);
        }
    }
    useEffect(() => { load(); /* eslint-disable-next-line */ }, [entityType, action, period]);

    return (
        <div className="space-y-5">
            <GerencialTabs />

            <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
                <div className="flex-1">
                    <Select label="Entidade" value={entityType} onChange={e => setEntityType(e.target.value)}>
                        <option value="">Todas as entidades</option>
                        {ENTITIES.map(e => <option key={e} value={e}>{e}</option>)}
                    </Select>
                </div>
                <div className="flex-1">
                    <Select label="Ação" value={action} onChange={e => setAction(e.target.value)}>
                        <option value="">Todas as ações</option>
                        {ACTIONS.map(a => <option key={a.value} value={a.value}>{a.label}</option>)}
                    </Select>
                </div>
                <div className="flex-1">
                    <Select label="Período" value={period} onChange={e => setPeriod(e.target.value)}>
                        {PERIODS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
                    </Select>
                </div>
                <div className="text-xs text-muted whitespace-nowrap sm:mb-2.5">
                    {events.length} evento{events.length === 1 ? '' : 's'}
                </div>
            </div>

            {loading && <div className="text-center py-16 text-sm text-muted">Carregando…</div>}

            {!loading && events.length === 0 && (
                <Card className="text-center py-12">
                    <div className="inline-flex bg-primary-50 rounded-2xl p-4 mb-4">
                        <Search className="w-10 h-10 text-primary-700" strokeWidth={1.5} />
                    </div>
                    <h3 className="text-lg font-bold text-ink mb-1">Nenhum evento encontrado</h3>
                    <p className="text-sm text-muted">Ajuste os filtros ou tente um período maior.</p>
                </Card>
            )}

            {/* Tabela — desktop */}
            {!loading && events.length > 0 && (
                <Card padding="sm" className="hidden md:block overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead className="bg-sidebar-bg text-white text-xs uppercase">
                                <tr>
                                    <th className="text-left px-4 py-3 font-semibold">Data/Hora</th>
                                    <th className="text-left px-4 py-3 font-semibold">Usuário</th>
                                    <th className="text-left px-4 py-3 font-semibold">Ação</th>
                                    <th className="text-left px-4 py-3 font-semibold">Entidade</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                                {events.map(e => <EventRow key={e.id} e={e} />)}
                            </tbody>
                        </table>
                    </div>
                </Card>
            )}

            {/* Cards — mobile */}
            {!loading && events.length > 0 && (
                <div className="md:hidden space-y-2">
                    {events.map(e => <EventCard key={e.id} e={e} />)}
                </div>
            )}
        </div>
    );
}

function EventRow({ e }) {
    const meta = ACTION_META[e.action] || {};
    return (
        <tr className="hover:bg-slate-50">
            <td className="px-4 py-3 text-ink whitespace-nowrap">{formatDate(e.created_at)}</td>
            <td className="px-4 py-3 text-ink">{e.user_name || '—'}</td>
            <td className="px-4 py-3">
                <span className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2 py-1 rounded-sm border ${meta.color}`}>
                    <span className="w-1.5 h-1.5 rounded-full bg-current" />
                    {meta.label}
                </span>
            </td>
            <td className="px-4 py-3 text-ink">
                {e.entity_type} <span className="text-muted">#{e.entity_id}</span>
                {e.entity_label && <span className="text-muted"> — {e.entity_label}</span>}
            </td>
        </tr>
    );
}

function EventCard({ e }) {
    const meta = ACTION_META[e.action] || {};
    return (
        <Card padding="sm">
            <div className="flex items-center justify-between mb-1.5">
                <span className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2 py-1 rounded-sm border ${meta.color}`}>
                    <span className="w-1.5 h-1.5 rounded-full bg-current" />
                    {meta.label}
                </span>
                <span className="text-xs text-muted">{formatDate(e.created_at)}</span>
            </div>
            <div className="text-sm font-semibold text-ink">
                {e.entity_type} #{e.entity_id}
                {e.entity_label && <span className="text-muted font-normal"> — {e.entity_label}</span>}
            </div>
            <div className="text-xs text-muted mt-0.5">por {e.user_name || '—'}</div>
        </Card>
    );
}

function formatDate(iso) {
    return new Date(iso).toLocaleString('pt-BR', {
        day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit'
    });
}
