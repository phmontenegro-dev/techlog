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
    RotateCcw, Flag, Save, Download, Trash2, Printer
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

// Formata quantidade pra exibição — vírgula como decimal (pt-BR), até 4
// casas, sem zeros à direita. Devolve o traço quando não há valor.
// Os valores no backend JÁ ESTÃO na UM real do produto (sem conversão) —
// aqui só formata, nunca divide/multiplica.
function fmtQty(v) {
    if (v === null || v === undefined || v === '') return '—';
    const n = Number(v);
    if (!Number.isFinite(n)) return '—';
    return n.toLocaleString('pt-BR', { maximumFractionDigits: 4 });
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
    const [generatingPdf, setGeneratingPdf] = useState(false);

    useEffect(() => { loadPreview(); /* eslint-disable-next-line */ }, [streetId]);

    async function loadPreview() {
        setLoading(true);
        try {
            const { data } = await api.get(
                `/api/inventory/conference/street/${streetId}/preview`
            );
            setPreview(data);
            // Auto-preenche resolutions: usa suggested_final_quantity quando
            // tem (caso "match"); senão, cai pro saldo do SB8 já tratado
            // (convertido por unidade de medida) como sugestão de partida
            // pra "Escolha manual" — o admin ajusta se precisar.
            const initial = {};
            (data.items || []).forEach(it => {
                const key = `${it.product}|${it.batch}`;
                const fallback = it.suggested_final_quantity ?? it.sb8_saldo_snapshot ?? '';
                initial[key] = {
                    final_quantity: fallback === '' ? '' : String(fallback).replace('.', ','),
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
                    const key = `${it.product}|${it.batch}`;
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

    // Gera a FOLHA DE CONFERÊNCIA em PDF — o conferente leva no físico,
    // confere os pallets um a um e anota os valores finais a lápis antes
    // de alimentar no sistema. Chama endpoint do backend que roda o script
    // Python (reportlab) com os dados das contagens C1 e C2 finalizadas.
    async function downloadPdf() {
        if (!preview) return;
        setGeneratingPdf(true);
        try {
            const res = await api.get(
                `/api/inventory/conference/street/${streetId}/preview.pdf`,
                { responseType: 'blob' }
            );
            // Nome bonito pro arquivo baixado — bate com o padrão
            // conferencia_<rua>_<yyyy-mm-dd>.pdf
            const streetName = preview.street.street_name.replace(/[^a-zA-Z0-9]/g, '_');
            const today = new Date().toISOString().slice(0, 10);
            const url = URL.createObjectURL(res.data);
            const a = document.createElement('a');
            a.href = url;
            a.download = `conferencia_${streetName}_${today}.pdf`;
            document.body.appendChild(a); a.click(); document.body.removeChild(a);
            URL.revokeObjectURL(url);
            toast.success('Folha de conferência gerada.');
        } catch (err) {
            // A resposta de erro vem como blob (por causa do responseType);
            // precisa parsear pra extrair a mensagem do backend.
            let msg = 'Erro ao gerar PDF.';
            try {
                const text = await err.response?.data?.text?.();
                if (text) {
                    const parsed = JSON.parse(text);
                    msg = parsed.error || parsed.message || msg;
                }
            } catch { /* ignora, usa msg padrão */ }
            toast.error(msg);
        } finally {
            setGeneratingPdf(false);
        }
    }

    // Exporta a fila de conferência em CSV — mesmos dados da tabela em tela.
    // Gerado no cliente (os dados já estão carregados), sem round-trip novo.
    function downloadCsv() {
        if (!preview) return;
        const cols = ['status', 'produto', 'lote', 'um', 'sem_etiqueta', 'c1', 'c2', 'sb8', 'valor_final'];
        const esc = v => {
            if (v === null || v === undefined) return '';
            const s = String(v);
            return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        };
        const rows = preview.items.map(it => {
            const key = `${it.product}|${it.batch}`;
            const r = resolutions[key] || {};
            const meta = STATUS_META[it.status] || STATUS_META.match;
            const finalVal = r.exclude ? 'EXCLUÍDO' : (r.final_quantity ?? it.suggested_final_quantity ?? '');
            // Valores já estão na UM real do produto — sem divisão.
            return [
                meta.label, it.product, it.batch, it.unit || 'KG',
                it.without_label ? 'sim' : 'não',
                it.c1_quantity ?? '', it.c2_quantity ?? '',
                it.sb8_saldo_snapshot ?? '', finalVal
            ];
        });
        const csv = [cols.join(';'), ...rows.map(r => r.map(esc).join(';'))].join('\n');
        const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const streetName = preview.street.street_name.replace(/[^a-zA-Z0-9]/g, '_');
        a.download = `conferencia_${streetName}_${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    if (loading) return <SkeletonLoader />;
    if (!preview) return null;

    const summary = preview.summary || {};
    const allValid = preview.items.every(it => {
        const key = `${`${it.batch}|${it.product}`}`;
        const r = resolutions[key];
        if (!r) return false;
        if (r.exclude) return true;
        const n = parseDecimalComma(r.final_quantity);
        return r.final_quantity !== '' && !isNaN(n) && n >= 0;
    });

    return (
        <div className="max-w-5xl mx-auto space-y-5">
            {/* Voltar + info da faixa + exportar */}
            <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-3">
                    <Button variant="ghost" size="sm" icon={ChevronLeft}
                            onClick={() => navigate('/inventario/conferencia')}>
                        Voltar
                    </Button>
                    <div className="text-sm text-muted">
                        {preview.street.branch_name} · {preview.street.street_name}
                    </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                    <Button
                        variant="outline" size="sm" icon={Printer}
                        onClick={downloadPdf}
                        loading={generatingPdf}
                    >
                        Imprimir folha
                    </Button>
                    <Button variant="outline" size="sm" icon={Download} onClick={downloadCsv}>
                        Exportar relatório
                    </Button>
                </div>
            </div>

            {/* Resumo das contagens */}
            <Card padding="md">
                <h2 className="text-sm font-bold text-ink mb-3">Contagens</h2>
                <div className="grid grid-cols-2 gap-3">
                    <CountBadge round="1" data={preview.counts?.c1}
                                onDelete={() => setDeleteTarget({ session_id: preview.counts.c1.session_id, round: '1' })} />
                    <CountBadge round="2" data={preview.counts?.c2}
                                onDelete={() => setDeleteTarget({ session_id: preview.counts.c2.session_id, round: '2' })} />
                </div>
            </Card>

            {/* Resumo por status */}
            <div className="grid grid-cols-2 gap-3">
                <StatCard label="Batendo"        value={summary.match || 0}        color="match" />
                <StatCard label="Escolha manual" value={summary.needs_manual || 0} color="over" />
            </div>

            {/* Tabela — desktop */}
            <Card padding="sm" className="hidden md:block">
                <table className="w-full text-sm">
                    <thead className="text-xs uppercase text-muted border-b border-border">
                        <tr>
                            <th className="text-left px-3 py-2 font-semibold">Status</th>
                            <th className="text-left px-3 py-2 font-semibold">Produto / Lote</th>
                            <th className="text-right px-3 py-2 font-semibold">C1</th>
                            <th className="text-right px-3 py-2 font-semibold">C2</th>
                            <th className="text-right px-3 py-2 font-semibold">SB8</th>
                            <th className="text-right px-3 py-2 font-semibold w-40">Valor final</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                        {preview.items.map(it => (
                            <ItemDesktopRow
                                key={`${it.batch}|${it.product}`}
                                item={it}
                                resolution={resolutions[`${it.batch}|${it.product}`]}
                                onChange={update => setResolutions(prev => ({
                                    ...prev, [`${it.batch}|${it.product}`]: {
                                        ...prev[`${it.batch}|${it.product}`], ...update
                                    }
                                }))}
                            />
                        ))}
                    </tbody>
                </table>
            </Card>

            {/* Lista — mobile */}
            <div className="md:hidden space-y-3">
                {preview.items.map(it => (
                    <ItemMobileCard
                        key={`${it.batch}|${it.product}`}
                        item={it}
                        resolution={resolutions[`${it.batch}|${it.product}`]}
                        onChange={update => setResolutions(prev => ({
                            ...prev, [`${it.batch}|${it.product}`]: {
                                ...prev[`${it.batch}|${it.product}`], ...update
                            }
                        }))}
                    />
                ))}
            </div>

            {/* Botão de confirmar */}
            <div className="pt-2">
                <Button
                    variant="primary" size="lg" icon={Save}
                    onClick={() => setConfirmOpen(true)}
                    disabled={!allValid}
                    className="w-full"
                >
                    {allValid ? 'Confirmar conferência' : 'Preencha os valores finais'}
                </Button>
            </div>

            {/* Modal de confirmação */}
            <Modal
                open={confirmOpen}
                onClose={() => setConfirmOpen(false)}
                title="Confirmar conferência?"
                footer={
                    <>
                        <Button variant="ghost" onClick={() => setConfirmOpen(false)}>
                            Cancelar
                        </Button>
                        <Button variant="primary" onClick={onConfirm} loading={confirming}>
                            Confirmar
                        </Button>
                    </>
                }
            >
                <p className="text-sm text-ink mb-2">
                    A conferência de <strong>{preview.street.street_name}</strong> vai ficar
                    gravada como <strong>{preview.items.length}</strong> resoluções. Só pode
                    ser refeita antes do "Aplicar".
                </p>
                <div className="text-sm text-muted">
                    Depois de aplicada, esta conferência é imutável.
                </div>
            </Modal>

            {/* Modal apagar contagem */}
            <Modal
                open={!!deleteTarget}
                onClose={() => setDeleteTarget(null)}
                title={`Apagar contagem C${deleteTarget?.round || ''}?`}
                footer={
                    <>
                        <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
                            Cancelar
                        </Button>
                        <Button variant="danger" icon={Trash2} onClick={onDeleteCount} loading={deleting}>
                            Apagar
                        </Button>
                    </>
                }
            >
                <p className="text-sm text-ink">
                    Isso apaga a contagem C{deleteTarget?.round} inteira (com todos os lotes
                    bipados nela) desta faixa. O operador vai precisar refazer essa rodada
                    do zero.
                </p>
                <p className="text-sm text-muted mt-2">
                    Não pode ser desfeito.
                </p>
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
    const unit = item.unit || 'KG';
    return (
        <tr>
            <td className="px-3 py-2.5"><StatusPill status={item.status} /></td>
            <td className="px-3 py-2.5">
                <div className="font-semibold text-ink text-sm">
                    {item.batch}
                    <span className="ml-2 text-[10px] font-bold uppercase tracking-wide text-primary-700
                                     bg-primary-50 px-1.5 py-0.5 rounded">
                        {unit}
                    </span>
                </div>
                <div className="font-mono text-xs text-muted">{item.product}</div>
                {item.without_label && (
                    <div className="text-[10px] font-bold text-orange-600 uppercase">Sem etiqueta</div>
                )}
            </td>
            {/* Valores exibidos na UM REAL do produto (sem conversão) —
                o quantity no banco já está na UM, pré-preenchimento SB8 grava
                direto e operações legadas KG→UM também gravam na UM. */}
            <td className="px-3 py-2.5 text-right tabular-nums">{fmtQty(item.c1_quantity)}</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{fmtQty(item.c2_quantity)}</td>
            <td className="px-3 py-2.5 text-right tabular-nums text-muted">
                {fmtQty(item.sb8_saldo_snapshot)}
            </td>
            <td className="px-3 py-2.5">
                <FinalQtyInput
                    value={resolution?.final_quantity ?? ''}
                    excluded={resolution?.exclude ?? false}
                    onChange={onChange}
                    disabled={meta.action === 'auto'}
                    suggested={item.suggested_final_quantity ?? item.sb8_saldo_snapshot}
                    unit={unit}
                />
            </td>
        </tr>
    );
}

function ItemMobileCard({ item, resolution, onChange }) {
    const unit = item.unit || 'KG';
    return (
        <Card padding="sm">
            <div className="flex items-start justify-between gap-2 mb-2">
                <div className="min-w-0">
                    <div className="text-sm font-bold text-ink flex items-center gap-2">
                        {item.product}
                        <span className="text-[10px] font-bold uppercase tracking-wide text-primary-700
                                         bg-primary-50 px-1.5 py-0.5 rounded">
                            {unit}
                        </span>
                    </div>
                    <div className="font-mono text-xs text-muted">{item.batch}</div>
                </div>
                <StatusPill status={item.status} />
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs text-center mb-3">
                <MobileQty label="C1"  value={item.c1_quantity} />
                <MobileQty label="C2"  value={item.c2_quantity} />
                <MobileQty label="SB8" value={item.sb8_saldo_snapshot} muted />
            </div>
            <div>
                <label className="block text-xs font-semibold text-ink mb-1">
                    Valor final ({unit})
                </label>
                <FinalQtyInput
                    value={resolution?.final_quantity ?? ''}
                    excluded={resolution?.exclude ?? false}
                    onChange={onChange}
                    disabled={STATUS_META[item.status]?.action === 'auto'}
                    suggested={item.suggested_final_quantity ?? item.sb8_saldo_snapshot}
                    unit={unit}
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
                {fmtQty(value)}
            </div>
        </div>
    );
}

function FinalQtyInput({ value, excluded, onChange, disabled, suggested, unit }) {
    return (
        <div className="flex items-center gap-1.5">
            <div className="relative flex-1 min-w-0">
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
                    className={`w-full px-2.5 py-1.5 text-sm border border-border rounded-lg
                                text-right tabular-nums font-semibold
                                focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500
                                disabled:bg-slate-50 disabled:text-muted
                                ${unit ? 'pr-10' : ''}`}
                />
                {unit && (
                    <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-bold
                                     uppercase tracking-wide text-muted pointer-events-none">
                        {unit}
                    </span>
                )}
            </div>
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
