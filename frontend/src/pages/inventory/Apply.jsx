// ============================================================================
// Aplicar — lista de faixas com conferência confirmada, aguardando materializar.
//
// Fluxo:
//   1. Backend informa quais faixas têm state='conferred' ou 'partially_applied'
//   2. Admin escolhe:
//      - Aplicar UMA faixa (com preview de items)
//      - Aplicar todas de uma filial (cascata)
//   3. Backend materializa em movement_log + db_inventory + db_batch (atômico)
//   4. Faixa some da lista (vai pra 'applied')
// ============================================================================
import { useEffect, useMemo, useState } from 'react';
import {
    CheckCircle2, ChevronRight, RefreshCw, PlayCircle, Package,
    AlertTriangle, Zap, X
} from 'lucide-react';
import { api, apiError } from '../../lib/api';
import { Card, Button, Select, useToast, Modal } from '../../components/ui';

const APPLICABLE = ['conferred', 'partially_applied'];

export function Apply() {
    const toast = useToast();
    const [branches, setBranches] = useState([]);
    const [branchId, setBranchId] = useState('');
    const [streets, setStreets]   = useState([]);
    const [loading, setLoading]   = useState(false);
    const [previewStreet, setPreviewStreet] = useState(null);
    const [previewItems, setPreviewItems]   = useState([]);
    const [applying, setApplying] = useState(false);
    const [confirmBranch, setConfirmBranch] = useState(false);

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
            setStreets((data.streets || []).filter(s => APPLICABLE.includes(s.state)));
        } catch (err) {
            toast.error(apiError(err).message);
        } finally {
            setLoading(false);
        }
    }
    useEffect(() => { reload(); /* eslint-disable-next-line */ }, [branchId]);

    async function openPreview(street) {
        setPreviewStreet(street);
        try {
            const { data } = await api.get(`/api/inventory/apply/preview/street/${street.street_id}`);
            setPreviewItems(data.rows || []);
        } catch (err) {
            toast.error(apiError(err).message);
        }
    }

    async function doApplyStreet() {
        setApplying(true);
        try {
            const { data } = await api.post(`/api/inventory/apply/street/${previewStreet.street_id}`);
            toast.success(`${data.conferences_applied} lotes aplicados em ${previewStreet.street_name}.`);
            setPreviewStreet(null);
            reload();
        } catch (err) {
            toast.error(apiError(err).message);
        } finally {
            setApplying(false);
        }
    }

    async function doApplyBranch() {
        if (!branchId) return;
        setApplying(true);
        try {
            const { data } = await api.post(`/api/inventory/apply/branch/${branchId}`);
            const branch = branches.find(b => String(b.id) === String(branchId));
            if (data.streets_failed > 0) {
                toast.warning(`Aplicação parcial: ${data.streets_succeeded}/${data.streets_attempted} faixas em ${branch?.branch_name}.`);
            } else {
                toast.success(`${data.streets_succeeded} faixas aplicadas em ${branch?.branch_name}.`);
            }
            setConfirmBranch(false);
            reload();
        } catch (err) {
            toast.error(apiError(err).message);
        } finally {
            setApplying(false);
        }
    }

    const totalItems = useMemo(
        () => previewItems.reduce((s, r) => s + Number(r.final_quantity || 0), 0),
        [previewItems]
    );

    return (
        <div className="max-w-5xl mx-auto space-y-5">
            {/* Filtros + ação em cascata */}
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
                <Button variant="outline" size="md" icon={RefreshCw}
                        onClick={reload} loading={loading}>
                    Atualizar
                </Button>
                {branchId && streets.length > 0 && (
                    <Button variant="primary" size="md" icon={Zap}
                            onClick={() => setConfirmBranch(true)}>
                        Aplicar todas ({streets.length})
                    </Button>
                )}
            </div>

            {/* Lista */}
            {streets.length === 0 && !loading && (
                <Card className="text-center py-12">
                    <div className="inline-flex bg-green-50 rounded-2xl p-4 mb-4">
                        <CheckCircle2 className="w-10 h-10 text-match" strokeWidth={1.5} />
                    </div>
                    <h3 className="text-lg font-bold text-ink mb-1">
                        Nada pendente pra aplicar
                    </h3>
                    <p className="text-sm text-muted max-w-md mx-auto">
                        Assim que alguma conferência for confirmada, ela aparece aqui.
                    </p>
                </Card>
            )}

            {streets.length > 0 && (
                <div className="space-y-2">
                    {streets.map(s => (
                        <button
                            key={s.street_id}
                            onClick={() => openPreview(s)}
                            className="w-full bg-surface border border-border rounded-xl shadow-card
                                       hover:shadow-card-hover hover:border-primary-300 transition-all
                                       p-4 flex items-center gap-4 text-left"
                        >
                            <div className={`w-11 h-11 rounded-lg flex items-center justify-center border
                                             ${s.state === 'partially_applied'
                                                ? 'bg-orange-50 text-over border-orange-200'
                                                : 'bg-primary-50 text-primary-700 border-primary-200'}`}>
                                {s.state === 'partially_applied'
                                    ? <AlertTriangle className="w-5 h-5" strokeWidth={2} />
                                    : <PlayCircle className="w-5 h-5" strokeWidth={2} />}
                            </div>

                            <div className="flex-1 min-w-0">
                                <div className="flex items-baseline gap-2 flex-wrap">
                                    <span className="text-base font-bold text-ink">{s.street_name}</span>
                                    <span className="text-sm text-muted">·</span>
                                    <span className="text-sm text-muted">{s.branch_name}</span>
                                </div>
                                <div className="mt-1 text-xs text-muted">
                                    {s.state === 'partially_applied'
                                        ? 'Parcialmente aplicada — alguns lotes ainda faltam'
                                        : 'Conferência confirmada, pronta pra materializar'}
                                </div>
                            </div>

                            <ChevronRight className="w-5 h-5 text-muted shrink-0" />
                        </button>
                    ))}
                </div>
            )}

            {/* Modal preview + apply de uma faixa */}
            <Modal
                open={!!previewStreet}
                onClose={() => setPreviewStreet(null)}
                title={`Aplicar em ${previewStreet?.street_name || ''}?`}
                footer={
                    <>
                        <Button variant="ghost" onClick={() => setPreviewStreet(null)}>
                            Cancelar
                        </Button>
                        <Button variant="primary" icon={Zap} onClick={doApplyStreet} loading={applying}>
                            Aplicar
                        </Button>
                    </>
                }
            >
                <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                        <div className="bg-slate-50 rounded-lg p-3">
                            <div className="text-xs font-semibold text-muted uppercase">Lotes</div>
                            <div className="text-2xl font-extrabold text-primary-700">
                                {previewItems.length}
                            </div>
                        </div>
                        <div className="bg-slate-50 rounded-lg p-3">
                            <div className="text-xs font-semibold text-muted uppercase">Qtde total</div>
                            <div className="text-2xl font-extrabold text-ink tabular-nums">
                                {totalItems.toFixed(0)}
                            </div>
                        </div>
                    </div>

                    <div className="max-h-64 overflow-y-auto -mx-1 divide-y divide-border border-y border-border">
                        {previewItems.map((r, i) => (
                            <div key={i} className="flex items-center justify-between px-3 py-2 text-sm">
                                <div className="min-w-0 flex-1">
                                    <div className="font-semibold text-ink truncate">{r.product}</div>
                                    <div className="font-mono text-xs text-muted">{r.batch}</div>
                                </div>
                                <div className="text-right shrink-0">
                                    <div className="font-bold tabular-nums text-ink">
                                        {Number(r.final_quantity).toFixed(2)}
                                    </div>
                                    {Number(r.final_quantity) === 0 && (
                                        <div className="text-[10px] font-bold text-under uppercase">
                                            Excluído
                                        </div>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>

                    <p className="text-xs text-muted">
                        Ao aplicar, o Techlog grava as posições finais na tabela de estoque
                        e no log central. <strong className="text-ink">Não dá pra desfazer</strong>.
                    </p>
                </div>
            </Modal>

            {/* Modal aplicar filial inteira */}
            <Modal
                open={confirmBranch}
                onClose={() => setConfirmBranch(false)}
                title="Aplicar todas as pendentes da filial?"
                footer={
                    <>
                        <Button variant="ghost" onClick={() => setConfirmBranch(false)}>
                            Cancelar
                        </Button>
                        <Button variant="primary" icon={Zap} onClick={doApplyBranch} loading={applying}>
                            Aplicar {streets.length} faixas
                        </Button>
                    </>
                }
            >
                <p className="text-sm text-ink mb-2">
                    Vai materializar <strong>{streets.length}</strong> faixas em cascata.
                </p>
                <p className="text-xs text-muted">
                    Cada faixa é aplicada em sua própria transação — se uma der pau, as outras
                    já aplicadas continuam intactas.
                </p>
            </Modal>
        </div>
    );
}
