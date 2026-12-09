// ============================================================================
// OperationFlow — página única que conduz o fluxo completo de UMA operação:
//   1. Se não há sessão in_progress: form de início (campos por tipo)
//   2. Com sessão ativa: entrada de itens — SÓ O LOTE é bipado. Se o lote
//      está em SB8, produto e quantidade vêm automáticos (o operador não
//      digita nada além do lote). Só quando o lote NÃO existe em SB8 é
//      que aparecem os campos manuais de produto e quantidade.
//   3. Finalizar: modal com os campos restantes (destino, doc, etc.)
// ============================================================================
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
    ChevronLeft, Package, ScanBarcode, Save, Trash2, Tag,
    AlertCircle, CheckCircle2, XCircle, Boxes
} from 'lucide-react';
import { api, apiError } from '../../lib/api';
import { Button, Card, Input, Select, useToast, Modal } from '../../components/ui';
import { useBranch } from '../../contexts/BranchContext';
import { useAuth } from '../../contexts/AuthContext';
import { OPERATION_CONFIG, FIELD_META } from './operationConfig';

export function OperationFlow() {
    const { type: typeParam } = useParams();
    const type = (typeParam || '').toUpperCase();
    const cfg = OPERATION_CONFIG[type];

    const navigate = useNavigate();
    const toast = useToast();
    const { branch } = useBranch();
    const { user } = useAuth();

    const [draft, setDraft]       = useState(null); // sessão ativa, ou null
    const [items, setItems]       = useState([]);
    const [loading, setLoading]   = useState(true);

    // Fontes pros selects (dependem da unidade)
    const [streets, setStreets]   = useState([]);
    const [machines, setMachines] = useState([]);
    const [trucks, setTrucks]     = useState([]);

    // Form de início
    const [startForm, setStartForm] = useState({});
    const [starting, setStarting]   = useState(false);

    // Form de itens
    const [batch, setBatch]         = useState('');
    const [qty, setQty]             = useState('');
    const [productManual, setProductManual] = useState('');
    const [lookup, setLookup]       = useState(null);
    const [lookingUp, setLookingUp] = useState(false);
    const [saving, setSaving]       = useState(false);

    // Refs pra controlar foco — mesma facilitação da tela de Leitura
    const batchInputRef      = useRef(null);
    const productInputRef    = useRef(null);
    const lastJumpedBatchRef = useRef('');

    // Finalize
    const [finalizeOpen, setFinalizeOpen] = useState(false);
    const [finalizeForm, setFinalizeForm] = useState({});
    const [finalizing, setFinalizing]     = useState(false);

    // Discard
    const [discardOpen, setDiscardOpen] = useState(false);
    const [discarding, setDiscarding]   = useState(false);

    if (!cfg) {
        return (
            <div className="max-w-2xl mx-auto p-8 text-center text-muted">
                Tipo de operação desconhecido.
            </div>
        );
    }

    // Carrega listas de apoio (faixas e máquinas da unidade, caminhões geral)
    useEffect(() => {
        if (!branch) return;
        api.get('/api/streets', { params: { branch_id: branch.id } })
            .then(r => setStreets(r.data.streets || [])).catch(() => {});
        api.get('/api/machines', { params: { branch_id: branch.id } })
            .then(r => setMachines(r.data.machines || [])).catch(() => {});
        api.get('/api/trucks')
            .then(r => setTrucks(r.data.trucks || [])).catch(() => {});
    }, [branch]);

    // Busca sessão in_progress deste tipo (retomada automática)
    useEffect(() => {
        setLoading(true);
        api.get('/api/operations', { params: { user_id: user.id, type, status: 'in_progress' } })
            .then(async r => {
                const found = (r.data.drafts || [])[0];
                if (found) {
                    const full = await api.get(`/api/operations/${found.id}`);
                    setDraft(full.data.draft);
                    setItems(full.data.items || []);
                }
            })
            .catch(err => toast.error(apiError(err).message))
            .finally(() => setLoading(false));
        // eslint-disable-next-line
    }, [type]);

    // ── Lookup silencioso do lote ──────────────────────────────────────────
    useEffect(() => {
        const trimmed = batch.trim();
        if (!trimmed || !draft) { setLookup(null); return; }
        setLookingUp(true);
        const timer = setTimeout(async () => {
            try {
                const { data } = await api.get(`/api/inventory/lookup/batch/${encodeURIComponent(trimmed)}`);
                setLookup(data);
            } catch { setLookup(null); }
            finally { setLookingUp(false); }
        }, 350);
        return () => { clearTimeout(timer); setLookingUp(false); };
    }, [batch, draft]);

    // Precisa de entrada manual (produto + quantidade) quando:
    //   - lote não existe em SB8, OU
    //   - existe mas com produtos ambíguos (não sabe qual escolher)
    // Quando resolve sozinho, o operador só bipa o lote — nada mais.
    const needsManualEntry = useMemo(() => {
        if (!lookup || !batch.trim()) return false;
        if (!lookup.found || lookup.in_sb8.length === 0) return true;
        if (lookup.sb8_summary?.ambiguous_products) return true;
        return false;
    }, [lookup, batch]);

    // Resolvido automaticamente — pronto pra adicionar só com o lote
    const resolvedAuto = useMemo(() => {
        if (!lookup || !batch.trim() || needsManualEntry) return null;
        return lookup.sb8_summary || null;
    }, [lookup, batch, needsManualEntry]);

    // ── Pula o foco assim que o lote resolve ──────────────────────────────
    // Se precisa entrada manual → foca Produto. Se resolveu sozinho, não tem
    // mais nada pra digitar — só pula uma vez por valor de lote.
    useEffect(() => {
        const trimmed = batch.trim();
        if (!trimmed || lookingUp || !lookup) return;
        if (lastJumpedBatchRef.current === trimmed) return;
        lastJumpedBatchRef.current = trimmed;

        if (needsManualEntry) {
            productInputRef.current?.focus();
        }
        // resolvido automático: nada a focar, o operador já pode confirmar
    }, [lookup, lookingUp, needsManualEntry, batch]);

    // ── Iniciar sessão ──────────────────────────────────────────────────────
    async function onStart(e) {
        e.preventDefault();
        const missing = cfg.startFields.filter(f => !startForm[f]);
        if (missing.length > 0) {
            return toast.warning(`Preencha: ${missing.map(f => FIELD_META[f].label).join(', ')}.`);
        }
        setStarting(true);
        try {
            const payload = { operation_type: type, branch_id: branch.id, ...startForm };
            const { data } = await api.post('/api/operations', payload);
            setDraft(data.draft);
            setItems([]);
            toast.success('Operação iniciada.');
        } catch (err) {
            const { message, code } = apiError(err);
            if (code === 'already_in_progress') toast.error(message);
            else toast.error(message);
        } finally {
            setStarting(false);
        }
    }

    // ── Adicionar item ───────────────────────────────────────────────────
    // Se resolveu automático (lote em SB8, produto único): manda só o lote,
    // backend usa o saldo do B8 como quantidade. Senão, exige produto+quantidade.
    async function onAddItem(e) {
        e.preventDefault();
        if (saving) return;   // evita duplo-envio
        if (!batch.trim()) return toast.warning('Informe o lote.');

        const payload = { batch: batch.trim() };
        if (needsManualEntry) {
            const q = parseInt(qty, 10);
            if (!productManual.trim()) return toast.warning('Informe o produto pra este lote.');
            if (!qty.trim() || isNaN(q) || q <= 0 || String(q) !== qty.trim()) {
                return toast.warning('Informe a quantidade em um número inteiro (sem casas decimais).');
            }
            payload.product = productManual.trim();
            payload.quantity = q;
        }

        setSaving(true);
        try {
            const { data } = await api.post(`/api/operations/${draft.id}/items`, payload);
            setItems(prev => [...prev, data.item]);
            setBatch(''); setQty(''); setProductManual(''); setLookup(null);
            lastJumpedBatchRef.current = '';
            toast.success('Lote adicionado.');
        } catch (err) {
            const { message, code } = apiError(err);
            const nice = {
                batch_already_in_session: 'Esse lote já foi adicionado nessa sessão.',
                product_required_not_in_sb8: 'Informe o produto pra este lote.',
                quantity_required: 'Informe a quantidade pra este lote.',
                sb8_ambiguous_product: 'Este lote aparece em SB8 com produtos diferentes — confirme o produto.',
                sb8_zero_balance: 'Lote com saldo zerado em SB8 — informe a quantidade manualmente.',
                batch_not_in_origin: message   // usa a msg do backend, que já traz onde o lote está
            }[code];
            toast.error(nice || message);
        } finally {
            setSaving(false);
        }
        // Campo Lote nunca fica disabled (só o botão) — foco direto funciona
        // sem depender de nenhum timing de re-render.
        batchInputRef.current?.focus();
    }

    async function removeItem(itemId) {
        try {
            await api.delete(`/api/operations/${draft.id}/items/${itemId}`);
            setItems(prev => prev.filter(i => i.id !== itemId));
        } catch (err) {
            toast.error(apiError(err).message);
        }
    }

    // ── Finalizar ─────────────────────────────────────────────────────────
    function openFinalize() {
        if (items.length === 0) return toast.warning('Adicione ao menos um lote antes de finalizar.');
        setFinalizeForm({});
        setFinalizeOpen(true);
    }

    async function onFinalize() {
        const missing = cfg.finalizeFields.filter(f => !finalizeForm[f]);
        if (missing.length > 0) {
            return toast.warning(`Preencha: ${missing.map(f => FIELD_META[f].label).join(', ')}.`);
        }
        setFinalizing(true);
        try {
            await api.post(`/api/operations/${draft.id}/finalize`, finalizeForm);
            toast.success(`${cfg.label} finalizada — ${items.length} ${items.length === 1 ? 'lote' : 'lotes'}.`);
            setFinalizeOpen(false);
            setDraft(null); setItems([]);
        } catch (err) {
            const { message, code } = apiError(err);
            const nice = { same_origin_destination: 'Origem e destino não podem ser a mesma faixa.' }[code];
            toast.error(nice || message);
        } finally {
            setFinalizing(false);
        }
    }

    // ── Descartar ─────────────────────────────────────────────────────────
    async function onDiscard() {
        setDiscarding(true);
        try {
            await api.post(`/api/operations/${draft.id}/discard`);
            toast.success('Sessão descartada.');
            setDiscardOpen(false);
            setDraft(null); setItems([]);
        } catch (err) {
            toast.error(apiError(err).message);
        } finally {
            setDiscarding(false);
        }
    }

    const sourceMap = { streets, machines, trucks };
    const optionLabel = { streets: 'street_name', machines: 'machine_name', trucks: 'truck_plate' };

    return (
        <div className="max-w-3xl mx-auto p-4 md:p-8 pb-8 space-y-5">
            <div className="flex items-center gap-3">
                <Button variant="ghost" size="sm" icon={ChevronLeft} onClick={() => navigate('/operacoes')}>
                    Operações
                </Button>
                <div className="flex items-center gap-2">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center border ${cfg.color}`}>
                        <cfg.icon className="w-4 h-4" strokeWidth={2.25} />
                    </div>
                    <div>
                        <div className="text-sm font-bold text-ink leading-tight">{cfg.label}</div>
                        <div className="text-xs text-muted leading-tight">{cfg.subtitle}</div>
                    </div>
                </div>
            </div>

            {loading && (
                <Card className="text-center py-12 text-sm text-muted">Carregando…</Card>
            )}

            {/* Sem sessão ativa: form de início */}
            {!loading && !draft && (
                <Card padding="md">
                    <h2 className="text-sm font-bold text-ink mb-4">Iniciar {cfg.label.toLowerCase()}</h2>
                    <form onSubmit={onStart} className="space-y-4">
                        {cfg.startFields.map(f => (
                            <DynamicField
                                key={f}
                                fieldKey={f}
                                value={startForm[f] || ''}
                                onChange={v => setStartForm(prev => ({ ...prev, [f]: v }))}
                                sourceMap={sourceMap}
                                optionLabel={optionLabel}
                            />
                        ))}
                        <Button type="submit" variant="primary" size="lg" icon={Save}
                                loading={starting} className="w-full">
                            Iniciar
                        </Button>
                    </form>
                </Card>
            )}

            {/* Sessão ativa */}
            {!loading && draft && (
                <>
                    <Card padding="md" className="flex items-center gap-4">
                        <div className="w-14 h-14 rounded-xl bg-primary-50 flex items-center justify-center shrink-0">
                            <Package className="w-7 h-7 text-primary-700" strokeWidth={2} />
                        </div>
                        <div className="flex-1 min-w-0">
                            <div className="text-xs font-semibold uppercase tracking-wide text-muted">
                                Lotes adicionados
                            </div>
                            <div className="text-3xl font-extrabold text-primary-700 leading-tight">
                                {items.length}
                            </div>
                        </div>
                        <div className="text-xs text-muted text-right">
                            {draft.street_origin_name && <div>Origem: {draft.street_origin_name}</div>}
                            {draft.machine_name && <div>Máquina: {draft.machine_name}</div>}
                            {draft.truck_plate && <div>Caminhão: {draft.truck_plate}</div>}
                            {draft.op_doc && <div>OP: {draft.op_doc}</div>}
                            {draft.nf_doc && <div>NF: {draft.nf_doc}</div>}
                        </div>
                    </Card>

                    <Card padding="md">
                        <h2 className="text-sm font-bold text-ink mb-4">Adicionar lote</h2>
                        <form onSubmit={onAddItem} className="space-y-4">
                            <Input
                                ref={batchInputRef}
                                label="Lote"
                                placeholder="Digite ou bipa o lote"
                                icon={ScanBarcode}
                                value={batch}
                                onChange={e => setBatch(e.target.value)}
                                onKeyDown={e => {
                                    // Bloqueio incondicional: o lookup do lote é
                                    // debounced (350ms) — se o Enter do leitor de
                                    // código de barras disparar antes disso, o
                                    // estado needsManualEntry ainda pode estar
                                    // desatualizado. Mais seguro sempre bloquear
                                    // aqui e deixar o Enter/clique confirmarem
                                    // depois, já com o lookup resolvido.
                                    if (e.key === 'Enter') e.preventDefault();
                                }}
                                autoComplete="off"
                            />

                            {/* Resolvido automático — só mostra o que vai ser gravado */}
                            {resolvedAuto && (
                                <div className="bg-primary-50 border border-primary-200 rounded-lg p-3
                                                flex items-start gap-2.5">
                                    <Boxes className="w-4 h-4 text-primary-700 shrink-0 mt-0.5" strokeWidth={2.25} />
                                    <div className="text-xs text-ink/80">
                                        Produto <strong className="text-primary-800">{resolvedAuto.product}</strong>{' '}
                                        · quantidade <strong className="text-primary-800">
                                            {resolvedAuto.total_saldo}{resolvedAuto.unit ? ` ${resolvedAuto.unit}` : ''}
                                        </strong>{' '}
                                        (saldo do Protheus). Não precisa digitar mais nada.
                                    </div>
                                </div>
                            )}

                            {/* Precisa entrada manual */}
                            {batch.trim() && !lookingUp && needsManualEntry && (
                                <div className="text-xs text-muted flex items-start gap-2 -mt-2 pl-1">
                                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" strokeWidth={2.25} />
                                    <span>
                                        {lookup?.sb8_summary?.ambiguous_products
                                            ? 'Confirme o produto — esse lote está associado a mais de um.'
                                            : 'Lote novo no sistema — informe o produto e a quantidade.'}
                                    </span>
                                </div>
                            )}
                            {needsManualEntry && (
                                <>
                                    <Input
                                        ref={productInputRef}
                                        label="Produto"
                                        placeholder="Código do produto"
                                        icon={Tag}
                                        value={productManual}
                                        onChange={e => setProductManual(e.target.value)}
                                        disabled={saving}
                                    />
                                    <Input
                                        label="Quantidade"
                                        type="number" step="1" min="1" inputMode="numeric"
                                        placeholder="Digite a quantidade"
                                        value={qty}
                                        onChange={e => setQty(e.target.value.replace(/[^\d]/g, ''))}
                                        disabled={saving}
                                    />
                                </>
                            )}

                            <Button type="submit" variant="primary" size="lg" icon={Save}
                                    loading={saving} disabled={!batch.trim()} className="w-full">
                                Adicionar lote
                            </Button>
                        </form>
                    </Card>

                    {items.length > 0 && (
                        <Card padding="md">
                            <h3 className="text-sm font-bold text-ink mb-3">
                                Lotes desta sessão ({items.length})
                            </h3>
                            <div className="divide-y divide-border -mx-1">
                                {items.slice().reverse().map(it => (
                                    <div key={it.id} className="flex items-center gap-3 py-2.5 px-1">
                                        <div className="flex-1 min-w-0">
                                            <div className="text-sm font-semibold text-ink">
                                                {it.product}
                                                <span className="text-muted font-normal mx-1.5">/</span>
                                                <span className="font-mono">{it.batch}</span>
                                            </div>
                                        </div>
                                        <div className="text-sm font-bold text-ink tabular-nums">
                                            {parseFloat(it.quantity)}
                                        </div>
                                        <button onClick={() => removeItem(it.id)}
                                                className="p-1.5 rounded-lg text-muted hover:text-under hover:bg-danger-50">
                                            <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                    </div>
                                ))}
                            </div>
                        </Card>
                    )}

                    <div className="flex gap-2 pt-2">
                        <Button variant="outline" size="md" icon={XCircle}
                                onClick={() => setDiscardOpen(true)} className="flex-1">
                            Descartar
                        </Button>
                        <Button variant="primary" size="md" icon={CheckCircle2}
                                onClick={openFinalize} className="flex-[2]">
                            Finalizar {cfg.label.toLowerCase()}
                        </Button>
                    </div>
                </>
            )}

            {/* Modal finalizar */}
            <Modal
                open={finalizeOpen}
                onClose={() => setFinalizeOpen(false)}
                title={`Finalizar ${cfg.label.toLowerCase()}`}
                footer={
                    <>
                        <Button variant="ghost" onClick={() => setFinalizeOpen(false)}>Cancelar</Button>
                        <Button variant="primary" onClick={onFinalize} loading={finalizing}>Finalizar</Button>
                    </>
                }
            >
                <div className="space-y-4">
                    <p className="text-xs text-muted">
                        {items.length} {items.length === 1 ? 'lote será registrado' : 'lotes serão registrados'}.
                    </p>
                    {cfg.finalizeFields.map(f => (
                        <DynamicField
                            key={f}
                            fieldKey={f}
                            value={finalizeForm[f] || ''}
                            onChange={v => setFinalizeForm(prev => ({ ...prev, [f]: v }))}
                            sourceMap={sourceMap}
                            optionLabel={optionLabel}
                            excludeId={type === 'MOVIMENTACAO' ? draft?.street_origin_id : null}
                        />
                    ))}
                </div>
            </Modal>

            {/* Modal descartar */}
            <Modal
                open={discardOpen}
                onClose={() => setDiscardOpen(false)}
                title="Descartar sessão?"
                footer={
                    <>
                        <Button variant="ghost" onClick={() => setDiscardOpen(false)}>Cancelar</Button>
                        <Button variant="danger" icon={Trash2} onClick={onDiscard} loading={discarding}>
                            Descartar
                        </Button>
                    </>
                }
            >
                <p className="text-sm text-ink">
                    Isso descarta a sessão inteira com{' '}
                    <strong className="text-under">{items.length}</strong>{' '}
                    {items.length === 1 ? 'lote' : 'lotes'}. Não pode ser desfeito.
                </p>
            </Modal>
        </div>
    );
}

// ============================================================================
// Campo dinâmico — renderiza texto ou select conforme FIELD_META
// ============================================================================
function DynamicField({ fieldKey, value, onChange, sourceMap, optionLabel, excludeId }) {
    const meta = FIELD_META[fieldKey];
    if (!meta) return null;

    if (meta.type === 'text') {
        return (
            <Input
                label={meta.label}
                placeholder={meta.placeholder}
                value={value}
                onChange={e => onChange(e.target.value)}
            />
        );
    }

    const options = (sourceMap[meta.source] || [])
        .filter(o => !excludeId || String(o.id) !== String(excludeId));
    const labelKey = optionLabel[meta.source];

    return (
        <Select label={meta.label} value={value} onChange={e => onChange(e.target.value)}>
            <option value="">Selecione</option>
            {options.map(o => (
                <option key={o.id} value={o.id}>{o[labelKey]}</option>
            ))}
        </Select>
    );
}
