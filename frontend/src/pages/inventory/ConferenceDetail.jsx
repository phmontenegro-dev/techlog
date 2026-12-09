// ============================================================================
// Conferência (detalhe) — o coração do processo.
//
// Só duas contagens (C1, C2). Qualquer divergência — de quantidade ou de
// presença — vai direto pra conferência manual, sem 3ª rodada automática.
// O admin sempre decide o valor final na hora (ou exclui o lote).
//
// Após confirmar: a faixa vira "conferred" (pronta pra aplicar).
// ============================================================================
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
    ChevronLeft, CheckCircle2, HelpCircle,
    RotateCcw, Flag, Save, Download, Trash2
} from 'lucide-react';
import { api, apiError } from '../../lib/api';
import { Card, Button, useToast, Modal } from '../../components/ui';

// Config visual por status (retornado pelo backend em cada item)
const STATUS_META = {
    match:        { label: 'Bateu',         color: 'match', Icon: CheckCircle2, action: 'auto' },
    needs_manual: { label: 'Escolha manual', color: 'over',  Icon: HelpCircle,   action: 'manual' }
};

const colorClass = {
    match: 'text-match',
    under: 'text-under',
    over:  'text-over',
    muted: 'text-muted'
};

const badgeClass = {
    match: 'bg-green-50 text-match border-green-200',
    under: 'bg-danger-50 text-under border-danger-500/40',
    over:  'bg-orange-50 text-over border-orange-200',
    muted: 'bg-slate-100 text-muted border-slate-200'
};

// Converte "1,329" (formato brasileiro digitado no campo) pra 1.329
// (número JS de verdade). Aceita também valores já com ponto, sem quebrar.
function parseDecimalComma(v) {
    if (v === '' || v === null || v === undefined) return NaN;
    return Number(String(v).replace(',', '.'));
}

export function ConferenceDetail() {
    const { streetId } = useParams();
    const navigate = useNavigate();
    const toast = useToast();

    const [loading, setLoading] = useState(true);
    const [preview, setPreview] = useState(null);
    // resolutions[key] = { final_quantity, exclude }
    const [resolutions, setResolutions] = useState({});
    const [confirming, setConfirming]   = useState(false);
    const [confirmOpen, setConfirmOpen] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState(null); // { session_id, round }
    const [deleting, setDeleting] = useState(false);

    useEffect(() => { loadPreview(); /* eslint-disable-next-line */ }, [streetId]);

    async function loadPreview() {
        setLoading(true);
        try {
            const { data } = await api.get(
                `/api/inventory/conference/street/${streetId}/preview`
            );
            setPreview(data);
            // Auto-preenche resolutions: prioridade
            //   1) suggested_final_quantity (vem preenchido nos "match")
            //   2) sb8_saldo_snapshot (fallback quando não bateu mas tem SB8)
            //   3) c1_quantity / c2_quantity (última rede — se um dos dois existir)
            // Admin ajusta se precisar. Se todos forem null, deixa vazio pra
            // forçar decisão manual.
            const initial = {};
            (data.items || []).forEach(it => {
                const key = `${it.batch}|${it.product}`;
                const fallback = it.suggested_final_quantity
                              ?? it.sb8_saldo_snapshot
                              ?? it.c1_quantity
                              ?? it.c2_quantity
                              ?? '';
                initial[key] = {
                    final_quantity: (fallback === '' || fallback == null)
                        ? ''
                        : String(fallback).replace('.', ','),
                    exclude: false
                };
            });
            setResolutions(initial);
        } catch (err) {
            toast.error(apiError(err).message);
            navigate('/inventario/conferencia');
        } finally {
            setLoading(false);
        }
    }

    async function onConfirm() {
        setConfirming(true);
        try {
            const payload = {
                resolutions: preview.items.map(it => {
                    const key = `${it.batch}|${it.product}`;
                    const res = resolutions[key] || {};
                    if (res.exclude) return { product: it.product, batch: it.batch, exclude: true };
                    return {
                        product: it.product,
                        batch: it.batch,
                        final_quantity: parseDecimalComma(res.final_quantity)
                    };
                })
            };
            const { data } = await api.post(
                `/api/inventory/conference/street/${streetId}/confirm`, payload
            );
            toast.success(`Conferência confirmada: ${data.rows_persisted} lotes.`);
            setConfirmOpen(false);
            navigate('/inventario/conferencia');
        } catch (err) {
            const { code, message } = apiError(err);
            if (code === 'unresolved_items') {
                toast.error('Faltam decisões em alguns lotes.');
            } else {
                toast.error(message);
            }
        } finally {
            setConfirming(false);
        }
    }

    async function onDeleteCount() {
        if (!deleteTarget) return;
        setDeleting(true);
        try {
            const { data } = await api.delete(`/api/inventory/counts/${deleteTarget.session_id}`);
            toast.success(data.message || 'Contagem apagada.');
            setDeleteTarget(null);
            // Faixa provavelmente não está mais pronta pra conferência —
            // volta pra lista, que vai refletir o novo estado.
            navigate('/inventario/conferencia');
        } catch (err) {
            const { code, message } = apiError(err);
            const nice = { conference_already_applied: 'Conferência já foi aplicada — não dá mais pra apagar contagens dessa faixa.' }[code];
            toast.error(nice || message);
        } finally {
            setDeleting(false);
        }
    }

    // Exporta a fila de conferência em CSV — mesmos dados da tabela em tela,
    // acrescidos da rua (street_name) e da ordem em que cada lote foi bipado
    // em C1 e C2 (campos c1_order/c2_order vindos do preview).
    // Gerado no cliente (os dados já estão carregados), sem round-trip novo.
    function downloadCsv() {
        if (!preview) return;
        const cols = [
            'status', 'rua', 'produto', 'lote', 'um', 'sem_etiqueta',
            'c1', 'ordem_c1', 'c2', 'ordem_c2',
            'sb8', 'valor_final'
        ];
        const esc = v => {
            if (v === null || v === undefined) return '';
            const s = String(v);
            return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        };
        const streetName = preview.street.street_name;
        const rows = preview.items.map(it => {
            const key = `${it.batch}|${it.product}`;
            const r = resolutions[key] || {};
            const meta = STATUS_META[it.status] || STATUS_META.match;
            const finalVal = r.exclude ? 'EXCLUÍDO' : (r.final_quantity ?? it.suggested_final_quantity ?? '');
            return [
                meta.label,
                streetName,
                it.product,
                it.batch,
                it.unit || 'KG',                     // fallback KG (produtos fora do SB8)
                it.without_label ? 'sim' : 'não',
                it.c1_quantity ?? '',
                it.c1_order    ?? '',
                it.c2_quantity ?? '',
                it.c2_order    ?? '',
                it.sb8_saldo_snapshot ?? '',
                finalVal
            ];
        });
        const csv = [cols.join(';'), ...rows.map(r => r.map(esc).join(';'))].join('\n');
        const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const safeName = streetName.replace(/[^a-zA-Z0-9]/g, '_');
        a.download = `conferencia_${safeName}_${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    if (loading) return <SkeletonLoader />;
    if (!preview) return null;

    const summary = preview.summary || {};
    const allValid = preview.items.every(it => {
        const key = `${it.batch}|${it.product}`;
        const r = resolutions[key];
        if (!r) return false;
        if (r.exclude) return true;
        const n = parseDecimalComma(r.final_quantity);
        return r.final_quantity !== '' && !isNaN(n) && n >= 0;
    });

    return (
        <div className="max-w-5xl mx-auto space-y-5">
            {/* Header */}
            <div className="flex items-center justify-between gap-3">
                <button
                    onClick={() => navigate('/inventario/conferencia')}
                    className="inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-ink"
                >
                    <ChevronLeft className="w-4 h-4" /> Voltar
                </button>
                <div className="flex gap-2">
                    <Button variant="ghost" size="sm" onClick={downloadCsv}>
                        <Download className="w-4 h-4" /> CSV
                    </Button>
                    <Button
                        variant="primary"
                        size="sm"
                        disabled={!allValid}
                        onClick={() => setConfirmOpen(true)}
                    >
                        <Save className="w-4 h-4" />
                        {allValid ? 'Confirmar conferência' : 'Preencha os valores finais'}
                    </Button>
                </div>
            </div>

            {/* Info da faixa */}
            <Card>
                <div className="flex items-center justify-between flex-wrap gap-3">
                    <div>
                        <div className="text-xs font-semibold text-muted uppercase">Faixa</div>
                        <div className="text-2xl font-extrabold text-ink">{preview.street.street_name}</div>
                        <div className="text-sm text-muted">
                            {preview.street.branch_code} — {preview.street.branch_name}
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 min-w-[240px]">
                        <CountBadge round={1} data={preview.counts?.c1}
                            onDelete={() => setDeleteTarget({ session_id: preview.counts.c1.session_id, round: 1 })}
                        />
                        <CountBadge round={2} data={preview.counts?.c2}
                            onDelete={() => setDeleteTarget({ session_id: preview.counts.c2.session_id, round: 2 })}
                        />
                    </div>
                </div>
            </Card>

            {/* Stats */}
            <div className="grid grid-cols-3 gap-3">
                <StatCard label="Total"       value={summary.total_items ?? 0} color="muted" />
                <StatCard label="Bateram"     value={summary.match ?? 0}        color="match" />
                <StatCard label="Precisam"    value={summary.needs_manual ?? 0} color="over" highlight={(summary.needs_manual ?? 0) > 0} />
            </div>

            {/* Tabela desktop */}
            <Card padding="none" className="hidden md:block">
                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead className="bg-slate-50 text-xs uppercase text-muted">
                            <tr>
                                <th className="px-3 py-2 text-left">Status</th>
                                <th className="px-3 py-2 text-left">Lote / Produto</th>
                                <th className="px-3 py-2 text-center">UM</th>
                                <th className="px-3 py-2 text-right">C1</th>
                                <th className="px-3 py-2 text-right">C2</th>
                                <th className="px-3 py-2 text-right">SB8</th>
                                <th className="px-3 py-2 text-left w-56">Valor final</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                            {preview.items.map(it => {
                                const key = `${it.batch}|${it.product}`;
                                return (
                                    <ItemDesktopRow
                                        key={key}
                                        item={it}
                                        resolution={resolutions[key]}
                                        onChange={patch => setResolutions(prev => ({
                                            ...prev,
                                            [key]: { ...prev[key], ...patch }
                                        }))}
                                    />
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </Card>

            {/* Cards mobile */}
            <div className="md:hidden space-y-2">
                {preview.items.map(it => {
                    const key = `${it.batch}|${it.product}`;
                    return (
                        <ItemMobileCard
                            key={key}
                            item={it}
                            resolution={resolutions[key]}
                            onChange={patch => setResolutions(prev => ({
                                ...prev,
                                [key]: { ...prev[key], ...patch }
                            }))}
                        />
                    );
                })}
            </div>

            {/* Modal confirmação — botões no children (o componente Modal
                daqui não renderiza a prop `actions`, então mantemos tudo
                dentro do corpo do modal). */}
            <Modal
                open={confirmOpen}
                onClose={() => setConfirmOpen(false)}
                title="Confirmar conferência"
            >
                <div className="space-y-4">
                    <p className="text-sm text-ink">
                        Confirmar os valores finais dessa faixa? Depois de aplicada,
                        a conferência não pode ser refeita.
                    </p>
                    <div className="flex justify-end gap-2 pt-3 border-t border-border">
                        <Button variant="ghost" onClick={() => setConfirmOpen(false)} disabled={confirming}>
                            Cancelar
                        </Button>
                        <Button variant="primary" onClick={onConfirm} disabled={confirming}>
                            {confirming ? 'Enviando…' : 'Confirmar'}
                        </Button>
                    </div>
                </div>
            </Modal>

            {/* Modal apagar contagem — mesma abordagem do de cima */}
            <Modal
                open={!!deleteTarget}
                onClose={() => setDeleteTarget(null)}
                title={deleteTarget ? `Apagar contagem C${deleteTarget.round}?` : ''}
            >
                <div className="space-y-4">
                    <p className="text-sm text-ink">
                        A contagem será removida e a faixa voltará ao estado anterior.
                        Só é possível apagar se a conferência ainda não foi aplicada.
                    </p>
                    <div className="flex justify-end gap-2 pt-3 border-t border-border">
                        <Button variant="ghost" onClick={() => setDeleteTarget(null)} disabled={deleting}>
                            Cancelar
                        </Button>
                        <Button variant="danger" onClick={onDeleteCount} disabled={deleting}>
                            {deleting ? 'Apagando…' : 'Apagar'}
                        </Button>
                    </div>
                </div>
            </Modal>
        </div>
    );
}

// ============================================================================
// Sub-componentes
// ============================================================================

function CountBadge({ round, data, onDelete }) {
    if (!data) {
        return (
            <div className="rounded-lg border border-dashed border-border p-3 text-center">
                <div className="text-xs font-semibold text-muted">C{round}</div>
                <div className="text-xs text-muted mt-1">—</div>
            </div>
        );
    }
    return (
        <div className="rounded-lg border border-border p-3 relative">
            <div className="flex items-start justify-between">
                <div className="text-xs font-semibold text-primary-700">C{round}</div>
                <button
                    onClick={onDelete}
                    title={`Apagar contagem C${round}`}
                    className="text-muted hover:text-under -mt-1 -mr-1 p-1 rounded"
                >
                    <Trash2 className="w-3.5 h-3.5" />
                </button>
            </div>
            <div className="text-sm font-bold text-ink truncate mt-0.5">{data.user_name}</div>
            <div className="text-xs text-muted mt-0.5">
                {data.items_count} {data.items_count === 1 ? 'lote' : 'lotes'}
            </div>
        </div>
    );
}

function StatCard({ label, value, color, highlight }) {
    const bg = highlight ? 'bg-danger-50 border-danger-500/40' : 'bg-surface border-border';
    return (
        <div className={`${bg} border rounded-xl p-3`}>
            <div className={`text-2xl font-extrabold ${colorClass[color]}`}>{value}</div>
            <div className="text-xs font-semibold text-ink/70 mt-0.5">{label}</div>
        </div>
    );
}

function StatusPill({ status }) {
    const meta = STATUS_META[status] || STATUS_META.match;
    return (
        <span className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-sm border ${badgeClass[meta.color]}`}>
            <meta.Icon className="w-3 h-3" strokeWidth={2.5} />
            {meta.label}
        </span>
    );
}

function ItemDesktopRow({ item, resolution, onChange }) {
    const meta = STATUS_META[item.status] || STATUS_META.match;
    return (
        <tr>
            <td className="px-3 py-2.5"><StatusPill status={item.status} /></td>
            <td className="px-3 py-2.5">
                <div className="font-semibold text-ink text-sm">{item.batch}</div>
                <div className="font-mono text-xs text-muted">{item.product}</div>
                {item.without_label && (
                    <div className="text-[10px] font-bold text-orange-600 uppercase">Sem etiqueta</div>
                )}
            </td>
            <td className="px-3 py-2.5 text-center">
                <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-xs font-semibold">
                    {item.unit || 'KG'}
                </span>
            </td>
            <td className="px-3 py-2.5 text-right tabular-nums">{item.c1_quantity ?? '—'}</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{item.c2_quantity ?? '—'}</td>
            <td className="px-3 py-2.5 text-right tabular-nums text-muted">
                {item.sb8_saldo_snapshot ?? '—'}
            </td>
            <td className="px-3 py-2.5">
                <FinalQtyInput
                    value={resolution?.final_quantity ?? ''}
                    excluded={resolution?.exclude ?? false}
                    onChange={onChange}
                    disabled={meta.action === 'auto'}
                    suggested={item.suggested_final_quantity ?? item.sb8_saldo_snapshot}
                />
            </td>
        </tr>
    );
}

function ItemMobileCard({ item, resolution, onChange }) {
    return (
        <Card padding="sm">
            <div className="flex items-start justify-between gap-2 mb-2">
                <div className="min-w-0">
                    <div className="text-sm font-bold text-ink flex items-center gap-1.5">
                        {item.batch}
                        <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold">
                            {item.unit || 'KG'}
                        </span>
                    </div>
                    <div className="font-mono text-xs text-muted">{item.product}</div>
                </div>
                <StatusPill status={item.status} />
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs text-center mb-3">
                <MobileQty label="C1" value={item.c1_quantity} />
                <MobileQty label="C2" value={item.c2_quantity} />
                <MobileQty label="SB8" value={item.sb8_saldo_snapshot} muted />
            </div>
            <div>
                <label className="block text-xs font-semibold text-ink mb-1">
                    Valor final
                </label>
                <FinalQtyInput
                    value={resolution?.final_quantity ?? ''}
                    excluded={resolution?.exclude ?? false}
                    onChange={onChange}
                    disabled={STATUS_META[item.status]?.action === 'auto'}
                    suggested={item.suggested_final_quantity ?? item.sb8_saldo_snapshot}
                />
            </div>
        </Card>
    );
}

function MobileQty({ label, value, muted }) {
    return (
        <div>
            <div className="text-[10px] font-bold uppercase tracking-wide text-muted">{label}</div>
            <div className={`font-bold tabular-nums ${muted ? 'text-muted' : 'text-ink'}`}>
                {value ?? '—'}
            </div>
        </div>
    );
}

function FinalQtyInput({ value, excluded, onChange, disabled, suggested }) {
    return (
        <div className="flex items-center gap-1.5">
            <input
                type="text"
                inputMode="decimal"
                value={excluded ? '' : value}
                onChange={e => {
                    // Aceita dígitos e uma vírgula (separador decimal
                    // brasileiro) — filtra qualquer outro caractere.
                    let v = e.target.value.replace(/[^\d,]/g, '');
                    const firstComma = v.indexOf(',');
                    if (firstComma !== -1) {
                        v = v.slice(0, firstComma + 1) + v.slice(firstComma + 1).replace(/,/g, '');
                    }
                    onChange({ final_quantity: v, exclude: false });
                }}
                disabled={disabled || excluded}
                placeholder={excluded ? 'Excluído' : (suggested != null ? String(suggested).replace('.', ',') : '?')}
                className="flex-1 min-w-0 px-2.5 py-1.5 text-sm border border-border rounded-lg
                           text-right tabular-nums font-semibold
                           focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500
                           disabled:bg-slate-50 disabled:text-muted"
            />
            <button
                type="button"
                onClick={() => onChange({
                    exclude: !excluded,
                    final_quantity: excluded ? String(suggested ?? '').replace('.', ',') : ''
                })}
                disabled={disabled}
                title={excluded ? 'Reativar' : 'Marcar como não presente'}
                className={`p-1.5 rounded-lg border transition-colors
                            ${excluded
                                ? 'bg-danger-50 border-danger-500/40 text-under'
                                : 'bg-white border-border text-muted hover:text-ink hover:border-slate-400'}`}
            >
                {excluded ? <RotateCcw className="w-3.5 h-3.5" /> : <Flag className="w-3.5 h-3.5" />}
            </button>
        </div>
    );
}

function SkeletonLoader() {
    return (
        <div className="max-w-5xl mx-auto space-y-5">
            <div className="h-8 w-32 bg-slate-200 rounded animate-pulse" />
            <div className="h-24 bg-slate-100 rounded-xl animate-pulse" />
            <div className="grid grid-cols-2 gap-3">
                {Array.from({length: 2}).map((_, i) =>
                    <div key={i} className="h-20 bg-slate-100 rounded-xl animate-pulse" />)}
            </div>
            <div className="h-64 bg-slate-100 rounded-xl animate-pulse" />
        </div>
    );
}
