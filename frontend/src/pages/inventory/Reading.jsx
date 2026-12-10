// ============================================================================
// Inventário — LEITURA.
//
// Filosofia dessa tela: contagem cega. O operador NÃO vê o que Protheus tem,
// NÃO vê comparativos, NÃO vê divergências. Tudo isso fica na Conferência,
// pra quem realmente vai decidir. Aqui só bipa e conta, honestamente.
//
// Fluxo:
//   1. Seleciona faixa (start/resume automático)
//   2. Bipa lote → lookup silencioso resolve produto (se em SB8)
//      Se lote não está em SB8 → aparece campo pro operador informar produto
//   3. Digita quantidade
//   4. Salva → toast simples "Leitura salva"
//   OU
//   1. Clica "Sem etiqueta"
//   2. Escolhe kg no modal (500 / 1000 / 1500 / 2000)
//   3. Salva
// ============================================================================
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
    Package, Clock, ScanBarcode, Save,
    ChevronDown, ChevronUp,
    Flag, X, Tag, AlertCircle, CheckCircle, Trash2, Info
} from 'lucide-react';
import { api, apiError } from '../../lib/api';
import { Button, Card, Input, Select, useToast, Modal } from '../../components/ui';
import { useBranch } from '../../contexts/BranchContext';

// Quantidades pré-definidas pro pallet sem etiqueta
// Valores pré-definidos por tipo de pallet sem etiqueta.
// - Bobina: pallets padrão (o que já existia)
// - Bolacha: valores fixos por tipo de bolacha
const SEM_ETIQUETA_OPCOES = {
    bobina:  [500, 1000, 1500, 2000],
    bolacha: [50, 80, 100, 150, 200]
};

export function Reading() {
    const toast = useToast();
    const [searchParams] = useSearchParams();

    const [streets, setStreets]     = useState([]);
    const [streetId, setStreetId]   = useState(() => searchParams.get('street_id') || '');
    const [session, setSession]     = useState(null);
    const [items, setItems]         = useState([]);
    const [loadingStart, setLoadingStart] = useState(false);
    const [expandedList, setExpandedList] = useState(false);
    const [finalizeOpen, setFinalizeOpen] = useState(false);
    const [semEtiquetaOpen, setSemEtiquetaOpen] = useState(false);
    // Tipo escolhido no modal sem-etiqueta: null (tela inicial), 'bobina' ou 'bolacha'
    const [semEtiquetaTipo, setSemEtiquetaTipo] = useState(null);
    // Só quando o tipo é 'bobina': null (aguardando escolha), 'propria' ou 'terceiro'
    // Bolacha pula essa etapa (não existe bolacha de terceiro).
    const [semEtiquetaOwner, setSemEtiquetaOwner] = useState(null);
    const [clearOpen, setClearOpen] = useState(false);
    const [clearing, setClearing] = useState(false);

    // form
    const [batch, setBatch]         = useState('');
    const [qty, setQty]             = useState('');
    const [productManual, setProductManual] = useState('');
    const [saving, setSaving]       = useState(false);

    // Lookup silencioso — só pra determinar se precisa mostrar campo de produto
    const [lookup, setLookup]       = useState(null);
    const [lookingUp, setLookingUp] = useState(false);

    // Refs pra controlar foco — facilita bipagem sequencial sem tocar na tela
    const batchInputRef   = useRef(null);
    const productInputRef = useRef(null);
    const qtyInputRef     = useRef(null);
    const lastJumpedBatchRef = useRef('');   // evita pular de novo pro mesmo valor

    const { branch } = useBranch();

    // Carrega faixas — só da unidade selecionada
    useEffect(() => {
        if (!branch) return;
        api.get('/api/streets', { params: { branch_id: branch.id } })
            .then(r => setStreets(r.data.streets || []))
            .catch(err => toast.error(apiError(err).message));
    }, [branch]);

    // Start/resume ao mudar de faixa
    //
    // Melhoria: NÃO criamos mais a sessão só por selecionar a faixa. Isso
    // travava a contagem pra outros operadores mesmo antes de bipar o
    // primeiro lote. Agora consultamos o estado da faixa (endpoint
    // /current) — retomamos se já houver sessão in_progress do próprio
    // usuário, ou apenas marcamos "prepared" (session.id = null) e a
    // sessão nasce só quando o primeiro item for bipado (dentro do
    // addItem, via POST /counts).
    useEffect(() => {
        if (!streetId) { setSession(null); setItems([]); return; }
        setLoadingStart(true);
        api.get(`/api/inventory/counts/street/${streetId}/current`)
            .then(async r => {
                const { session: existing, next_count_number, can_start, blocked_by, reason } = r.data;
                if (!can_start) {
                    if (blocked_by) {
                        toast.error(`${reason} Operador: ${blocked_by}.`);
                    } else {
                        toast.error(reason || 'Não é possível iniciar contagem nessa faixa.');
                    }
                    setStreetId('');
                    return;
                }
                if (existing) {
                    // Retoma sessão existente
                    setSession(existing);
                    const itemsRes = await api.get(`/api/inventory/counts/${existing.id}`);
                    setItems(itemsRes.data.items || []);
                } else {
                    // Modo "prepared": sabemos qual seria C1 ou C2, mas ainda
                    // não gravamos nada. session.id === null é o sinal pro
                    // addItem criar a sessão de fato antes de gravar o item.
                    setSession({
                        id: null,
                        street_id: Number(streetId),
                        count_number: next_count_number,
                        status: 'prepared'
                    });
                    setItems([]);
                }
            })
            .catch(err => toast.error(apiError(err).message))
            .finally(() => setLoadingStart(false));
    }, [streetId]);

    // ── Lookup silencioso (debounced) ─────────────────────────────────────
    useEffect(() => {
        const trimmed = batch.trim();
        if (!trimmed || !session) { setLookup(null); return; }
        setLookingUp(true);
        const timer = setTimeout(async () => {
            try {
                const { data } = await api.get(
                    `/api/inventory/lookup/batch/${encodeURIComponent(trimmed)}`
                );
                setLookup(data);
            } catch {
                setLookup(null);
            } finally {
                setLookingUp(false);
            }
        }, 350);
        return () => { clearTimeout(timer); setLookingUp(false); };
    }, [batch, session]);

    // Precisa mostrar campo de produto?
    //  - Lote não achado em SB8, OU
    //  - Lote em SB8 com produtos ambíguos (precisa desambiguar)
    const needsProduct = useMemo(() => {
        if (!lookup || !batch.trim()) return false;
        if (!lookup.found || lookup.in_sb8.length === 0) return true;
        if (lookup.sb8_summary?.ambiguous_products) return true;
        return false;
    }, [lookup, batch]);

    // ── Sugestão do SB8 pra pré-preencher o campo quantidade ─────────────
    // Regras:
    //   - só sugere quando produto NÃO é ambíguo (1 produto só) + saldo > 0
    //   - valor é devolvido NA UM REAL do produto (sem converter pra KG)
    //   - operador pode editar antes de salvar
    // O payload final manda `quantity_in_real_unit: true` pro backend não
    // aplicar conversão.
    const sb8Suggestion = useMemo(() => {
        if (!lookup?.found) return null;
        const s = lookup.sb8_summary;
        if (!s || s.ambiguous_products) return null;
        const saldo = Number(s.total_saldo);
        if (!Number.isFinite(saldo) || saldo <= 0) return null;
        return {
            value: saldo,                    // valor cru pra pré-preencher
            unit:  (s.unit || 'KG').toUpperCase(),
            // Texto formatado pro badge (ex: "0,8720 TN")
            display: `${saldo.toLocaleString('pt-BR', { maximumFractionDigits: 4 })} ${(s.unit || 'KG').toUpperCase()}`
        };
    }, [lookup]);

    // ── Pula o foco pro próximo campo assim que o lote resolve ───────────
    // Se precisa de produto manual → foca Produto. Senão → foca Quantidade
    // direto (produto já veio do SB8 sozinho). Também pré-preenche a
    // quantidade com o saldo SB8 quando há sugestão válida. Só executa
    // uma vez por valor de lote (lastJumpedBatchRef).
    useEffect(() => {
        const trimmed = batch.trim();
        if (!trimmed || lookingUp || !lookup) return;
        if (lastJumpedBatchRef.current === trimmed) return;
        lastJumpedBatchRef.current = trimmed;

        if (needsProduct) {
            productInputRef.current?.focus();
        } else {
            // Pré-preenche com o saldo do SB8 na UM real do produto.
            // Usa vírgula pra decimal (padrão pt-BR). Operador pode sobrescrever.
            if (sb8Suggestion) {
                setQty(String(sb8Suggestion.value).replace('.', ','));
            }
            qtyInputRef.current?.focus();
            // Seleciona o texto pra operador conseguir sobrescrever só digitando
            setTimeout(() => qtyInputRef.current?.select?.(), 0);
        }
    }, [lookup, lookingUp, needsProduct, batch, sb8Suggestion]);

    // Escolha do kg no modal de sem-etiqueta
    async function submitWithoutLabel(kilos) {
        if (!session) return toast.warning('Selecione uma faixa primeiro.');
        const tipo  = semEtiquetaTipo;                          // 'bobina' | 'bolacha'
        const owner = semEtiquetaOwner || 'propria';            // bolacha vira 'propria' sempre
        setSemEtiquetaOpen(false);
        setSemEtiquetaTipo(null);
        setSemEtiquetaOwner(null);
        await addItem({ without_label: true, quantity: kilos, label_type: tipo, owner });
    }

    // Fecha e limpa os steps do modal — usado tanto no cancelar quanto ao
    // abrir de novo (garante sempre começar pela escolha do tipo).
    function closeSemEtiqueta() {
        setSemEtiquetaOpen(false);
        setSemEtiquetaTipo(null);
        setSemEtiquetaOwner(null);
    }

    async function onSave(e) {
        e.preventDefault();
        if (!session) return toast.warning('Selecione uma faixa primeiro.');
        if (!batch.trim()) return toast.warning('Informe o lote.');
        // Aceita vírgula e ponto como separador decimal (padrão pt-BR).
        // A quantidade vai na UM real do produto, portanto decimal permitido.
        const normalized = qty.trim().replace(',', '.');
        const q = Number(normalized);
        if (!normalized || !Number.isFinite(q) || q <= 0) {
            return toast.warning('Informe uma quantidade válida (maior que zero).');
        }
        if (needsProduct && !productManual.trim()) {
            return toast.warning('Informe o produto pra este lote.');
        }
        // quantity_in_real_unit:true → backend grava o valor na UM do produto,
        // sem aplicar a conversão legada kgToStorage. Conversão só nos relatórios.
        const payload = {
            batch:   batch.trim(),
            quantity: q,
            quantity_in_real_unit: true
        };
        if (needsProduct) payload.product = productManual.trim();
        await addItem(payload);
    }

    async function addItem(payload) {
        if (saving) return;   // evita duplo-envio se o operador bipar/clicar rápido demais
        setSaving(true);
        try {
            // Sessão ainda não existe no banco? Cria agora, no primeiro item.
            // Depois disso, sessionId fica disponível pro POST /items.
            let sess = session;
            if (!sess?.id) {
                const created = await api.post('/api/inventory/counts', {
                    street_id:    Number(streetId),
                    count_number: sess?.count_number
                });
                sess = created.data.session;
                setSession(sess);
            }

            const { data } = await api.post(
                `/api/inventory/counts/${sess.id}/items`, payload
            );
            setItems(prev => [...prev, data.item]);
            setBatch(''); setQty(''); setProductManual(''); setLookup(null);
            lastJumpedBatchRef.current = '';   // libera o próximo pulo de foco
            toast.success('Leitura salva.');
        } catch (err) {
            const { message, code } = apiError(err);
            const nice = {
                sb8_ambiguous_product: 'Este lote aparece em SB8 com produtos diferentes — confirme o produto.',
                sb8_product_mismatch:  'Produto informado não bate com o que está em SB8 pra este lote.',
                batch_already_in_session: 'Esse lote já foi bipado nesta contagem.',
                quantity_required: 'Informe a quantidade.',
                batch_required:    'Informe o lote.',
                product_required_not_in_sb8: 'Informe o produto pra este lote.'
            }[code];
            toast.error(nice || message);
        } finally {
            setSaving(false);
        }
        // O campo Lote NUNCA fica disabled (só o botão Salvar fica, evitando
        // clique duplo) — então dá pra focar direto, sem nenhum truque de
        // timing. O operador pode inclusive já começar a bipar o próximo
        // lote enquanto esse ainda está salvando em segundo plano.
        batchInputRef.current?.focus();
    }

    async function onFinalize() {
        // Se ainda não bipou nada, a sessão nem existe no banco — nada a
        // finalizar. Só limpa a tela.
        if (!session?.id) {
            setFinalizeOpen(false);
            setSession(null); setStreetId(''); setItems([]);
            return;
        }
        try {
            await api.post(`/api/inventory/counts/${session.id}/finalize`);
            toast.success(`Contagem C${session.count_number} finalizada.`);
            setFinalizeOpen(false);
            setSession(null); setStreetId(''); setItems([]);
        } catch (err) {
            toast.error(apiError(err).message);
        }
    }

    async function onClearAll() {
        if (!session) return;
        // Sessão ainda não gravada — nada a apagar
        if (!session.id) {
            setItems([]);
            setClearOpen(false);
            toast.success('Nenhum lote pra limpar.');
            return;
        }
        setClearing(true);
        try {
            const { data } = await api.delete(`/api/inventory/counts/${session.id}/items`);
            setItems([]);
            setClearOpen(false);
            toast.success(data.message || 'Lotes removidos.');
        } catch (err) {
            toast.error(apiError(err).message);
        } finally {
            setClearing(false);
        }
    }

    const lastReadRelative = useMemo(() => {
        if (items.length === 0) return null;
        const last = items[items.length - 1];
        const diff = Math.floor((Date.now() - new Date(last.created_at).getTime()) / 1000);
        if (diff < 60) return 'agora há pouco';
        if (diff < 3600) return `${Math.floor(diff/60)} min atrás`;
        if (diff < 86400) return `${Math.floor(diff/3600)}h atrás`;
        return new Date(last.created_at).toLocaleString('pt-BR');
    }, [items]);

    const canOperate = !!session;

    return (
        <div className="max-w-3xl mx-auto space-y-5">

            {/* Card contador */}
            <Card padding="md" className="flex items-center gap-4">
                <div className="w-14 h-14 rounded-xl bg-primary-50 flex items-center justify-center shrink-0">
                    <Package className="w-7 h-7 text-primary-700" strokeWidth={2} />
                </div>
                <div className="flex-1 min-w-0">
                    <div className="text-xs font-semibold uppercase tracking-wide text-muted">
                        Lotes lidos
                    </div>
                    <div className="text-3xl md:text-4xl font-extrabold text-primary-700 leading-tight">
                        {items.length}
                    </div>
                </div>
                {lastReadRelative && (
                    <div className="hidden sm:flex items-center gap-1.5 text-xs text-muted">
                        <Clock className="w-4 h-4" />
                        <span>Atualizado {lastReadRelative}</span>
                    </div>
                )}
            </Card>

            {/* Card principal — leitura */}
            <Card padding="md">
                <div className="flex items-center justify-between mb-4">
                    <h2 className="text-lg font-bold text-ink">Leitura de lotes</h2>
                    {session && (
                        <span className="text-xs font-semibold text-primary-700 bg-primary-50
                                         px-2.5 py-1 rounded-sm">
                            {session.branch_name} · {session.street_name} · C{session.count_number}
                        </span>
                    )}
                </div>

                <Button
                    variant="danger"
                    size="lg"
                    icon={Flag}
                    onClick={() => canOperate && setSemEtiquetaOpen(true)}
                    disabled={!canOperate || saving}
                    className="w-full mb-5"
                >
                    Sem etiqueta
                </Button>

                <div className="mb-4">
                    <Select
                        label="Selecionar faixa"
                        value={streetId}
                        onChange={e => setStreetId(e.target.value)}
                        disabled={loadingStart}
                    >
                        <option value="">Selecione a faixa</option>
                        {streets.map(s => (
                            <option key={s.id} value={s.id}>
                                {s.street_name}
                            </option>
                        ))}
                    </Select>
                    {!streetId && (
                        <p className="mt-1.5 text-xs text-muted">
                            Escolha uma faixa pra começar a contagem.
                        </p>
                    )}
                </div>

                <form onSubmit={onSave} className="space-y-4">
                    <Input
                        ref={batchInputRef}
                        label="Lote"
                        placeholder="Digite ou bipa o lote"
                        icon={ScanBarcode}
                        value={batch}
                        onChange={e => setBatch(e.target.value)}
                        onKeyDown={e => {
                            // Leitor de código de barras manda Enter no final da
                            // bipagem — sem isso, o Enter submeteria o form com
                            // quantidade vazia, mostrando só um aviso e nunca
                            // chegando a salvar (e o foco nunca voltaria).
                            if (e.key === 'Enter') e.preventDefault();
                        }}
                        disabled={!canOperate}
                        autoComplete="off"
                    />

                    {/* Aviso discreto quando precisa informar produto — sem detalhes de SB8 */}
                    {canOperate && batch.trim() && !lookingUp && needsProduct && (
                        <div className="text-xs text-muted flex items-start gap-2 -mt-2 pl-1">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" strokeWidth={2.25} />
                            <span>
                                {lookup?.sb8_summary?.ambiguous_products
                                    ? 'Confirme o produto — esse lote está associado a mais de um.'
                                    : 'Lote novo no sistema — informe o produto.'}
                            </span>
                        </div>
                    )}

                    {needsProduct && (
                        <Input
                            ref={productInputRef}
                            label="Produto"
                            placeholder="Código do produto (ex: PROD001)"
                            icon={Tag}
                            value={productManual}
                            onChange={e => setProductManual(e.target.value)}
                            disabled={!canOperate || saving}
                            autoComplete="off"
                        />
                    )}

                    <Input
                        ref={qtyInputRef}
                        label={
                            sb8Suggestion
                                ? `Quantidade (${sb8Suggestion.unit})`
                                : 'Quantidade'
                        }
                        placeholder="Digite a quantidade contada"
                        type="text"
                        inputMode="decimal"
                        // Permite dígitos, uma vírgula e um ponto; o parse pro número
                        // acontece no onSave (vírgula vira ponto).
                        value={qty}
                        onChange={e => {
                            const v = e.target.value.replace(/[^\d.,]/g, '');
                            // garante no máximo um separador decimal
                            const parts = v.split(/[.,]/);
                            const cleaned = parts.length <= 1
                                ? v
                                : parts[0] + ',' + parts.slice(1).join('');
                            setQty(cleaned);
                        }}
                        disabled={!canOperate || saving}
                    />

                    {/* Badge SB8 — só aparece quando há sugestão válida pra pré-preencher */}
                    {sb8Suggestion && (
                        <div className="-mt-3 pl-1 flex items-start gap-1.5 text-xs text-primary-700">
                            <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" strokeWidth={2.25} />
                            <span>
                                <span className="font-semibold">SB8:</span>{' '}
                                <span className="font-mono">{sb8Suggestion.display}</span>
                                <span className="text-muted ml-1">
                                    — pré-preenchido, altere se divergir do físico.
                                </span>
                            </span>
                        </div>
                    )}
                    <Button
                        type="submit"
                        variant="primary"
                        size="lg"
                        icon={Save}
                        loading={saving}
                        disabled={!canOperate}
                        className="w-full"
                    >
                        Salvar leitura
                    </Button>
                </form>
            </Card>

            {/* Lista dos lotes bipados — SEM comparativos, só o que o operador contou */}
            {items.length > 0 && (
                <Card padding="md">
                    <div className="flex items-center gap-2">
                        <button
                            onClick={() => setExpandedList(e => !e)}
                            className="flex-1 flex items-center justify-between text-left min-w-0"
                        >
                            <div className="min-w-0">
                                <h3 className="text-base font-bold text-ink">
                                    Lotes desta contagem
                                </h3>
                                <p className="text-xs text-muted mt-0.5">
                                    {items.length} {items.length === 1 ? 'lote' : 'lotes'} nesta sessão
                                </p>
                            </div>
                            {expandedList
                                ? <ChevronUp className="w-5 h-5 text-muted shrink-0" />
                                : <ChevronDown className="w-5 h-5 text-muted shrink-0" />}
                        </button>
                        <button
                            onClick={() => setClearOpen(true)}
                            title="Limpar todos os lotes desta contagem"
                            className="shrink-0 p-2 rounded-lg text-muted hover:text-under
                                       hover:bg-danger-50 transition-colors"
                        >
                            <Trash2 className="w-4 h-4" strokeWidth={2} />
                        </button>
                    </div>

                    {expandedList && (
                        <div className="mt-4 -mx-1 divide-y divide-border">
                            {items.slice().reverse().map((it, i) => (
                                <ItemRow key={it.id} item={it} idx={items.length - i} />
                            ))}
                        </div>
                    )}
                </Card>
            )}

            {session && items.length > 0 && (
                <div className="pt-2">
                    <Button
                        variant="outline"
                        size="md"
                        icon={CheckCircle}
                        onClick={() => setFinalizeOpen(true)}
                        className="w-full"
                    >
                        Finalizar contagem C{session.count_number}
                    </Button>
                </div>
            )}

            {/* ── Modal: escolher tipo + owner (se bobina) + kg do pallet sem etiqueta ── */}
            <Modal
                open={semEtiquetaOpen}
                onClose={closeSemEtiqueta}
                title="Pallet sem etiqueta"
                footer={
                    <div className="flex gap-2">
                        {(semEtiquetaTipo || semEtiquetaOwner) && (
                            <Button
                                variant="ghost"
                                onClick={() => {
                                    // Volta um passo: se está no kg de bobina, volta pra
                                    // owner; se está no owner, volta pra tipo; se está
                                    // no kg de bolacha (owner nunca setado), volta pra tipo.
                                    if (semEtiquetaTipo === 'bobina' && semEtiquetaOwner) {
                                        setSemEtiquetaOwner(null);
                                    } else {
                                        setSemEtiquetaTipo(null);
                                        setSemEtiquetaOwner(null);
                                    }
                                }}
                            >
                                Voltar
                            </Button>
                        )}
                        <Button variant="ghost" onClick={closeSemEtiqueta}>
                            Cancelar
                        </Button>
                    </div>
                }
            >
                {/* Step 1: escolha do tipo */}
                {!semEtiquetaTipo && (
                    <>
                        <p className="text-sm text-ink mb-4">
                            Que tipo de pallet é esse?
                        </p>
                        <div className="grid grid-cols-2 gap-3">
                            <button
                                onClick={() => setSemEtiquetaTipo('bobina')}
                                className="bg-white border-2 border-border rounded-xl p-6
                                           hover:border-primary-500 hover:bg-primary-50 hover:shadow-md
                                           active:scale-95 transition-all
                                           flex flex-col items-center gap-1"
                            >
                                <span className="text-xl font-extrabold text-primary-700">
                                    Bobina
                                </span>
                                <span className="text-xs font-semibold text-muted">
                                    500 · 1000 · 1500 · 2000 kg
                                </span>
                            </button>
                            <button
                                onClick={() => setSemEtiquetaTipo('bolacha')}
                                className="bg-white border-2 border-border rounded-xl p-6
                                           hover:border-primary-500 hover:bg-primary-50 hover:shadow-md
                                           active:scale-95 transition-all
                                           flex flex-col items-center gap-1"
                            >
                                <span className="text-xl font-extrabold text-primary-700">
                                    Bolacha
                                </span>
                                <span className="text-xs font-semibold text-muted">
                                    50 · 80 · 100 · 150 · 200 kg
                                </span>
                            </button>
                        </div>
                    </>
                )}

                {/* Step 2: só quando bobina — escolher próprio ou terceiro */}
                {semEtiquetaTipo === 'bobina' && !semEtiquetaOwner && (
                    <>
                        <p className="text-sm text-ink mb-4">
                            Essa bobina é de material próprio ou de terceiro?
                        </p>
                        <div className="grid grid-cols-2 gap-3">
                            <button
                                onClick={() => setSemEtiquetaOwner('propria')}
                                className="bg-white border-2 border-border rounded-xl p-6
                                           hover:border-primary-500 hover:bg-primary-50 hover:shadow-md
                                           active:scale-95 transition-all
                                           flex flex-col items-center gap-1"
                            >
                                <span className="text-lg font-extrabold text-primary-700">
                                    Próprio
                                </span>
                                <span className="text-[10px] font-semibold text-muted uppercase tracking-wide">
                                    Material da Technocoat
                                </span>
                            </button>
                            <button
                                onClick={() => setSemEtiquetaOwner('terceiro')}
                                className="bg-white border-2 border-border rounded-xl p-6
                                           hover:border-amber-500 hover:bg-amber-50 hover:shadow-md
                                           active:scale-95 transition-all
                                           flex flex-col items-center gap-1"
                            >
                                <span className="text-lg font-extrabold text-amber-700">
                                    Terceiro
                                </span>
                                <span className="text-[10px] font-semibold text-muted uppercase tracking-wide">
                                    Material não identificado
                                </span>
                            </button>
                        </div>
                    </>
                )}

                {/* Step 3: escolher o kg — aparece pra bolacha OU pra bobina com owner definido */}
                {(
                    (semEtiquetaTipo === 'bolacha') ||
                    (semEtiquetaTipo === 'bobina' && semEtiquetaOwner)
                ) && (
                    <>
                        <p className="text-sm text-ink mb-4">
                            <span className="font-semibold capitalize">{semEtiquetaTipo}</span>
                            {semEtiquetaOwner === 'terceiro' && (
                                <span className="ml-1 inline-block px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold uppercase">
                                    Terceiro
                                </span>
                            )}
                            {' — escolha a quantidade do pallet.'}
                        </p>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                            {SEM_ETIQUETA_OPCOES[semEtiquetaTipo].map(kg => (
                                <button
                                    key={kg}
                                    onClick={() => submitWithoutLabel(kg)}
                                    disabled={saving}
                                    className="bg-white border-2 border-border rounded-xl p-5
                                               hover:border-primary-500 hover:bg-primary-50 hover:shadow-md
                                               active:scale-95 transition-all
                                               disabled:opacity-50 disabled:cursor-not-allowed
                                               flex flex-col items-center gap-1"
                                >
                                    <span className="text-3xl font-extrabold text-primary-700 tabular-nums">
                                        {kg}
                                    </span>
                                    <span className="text-xs font-semibold text-muted uppercase tracking-wide">
                                        kg
                                    </span>
                                </button>
                            ))}
                        </div>
                    </>
                )}
            </Modal>

            {/* ── Modal: confirmar limpeza total ───────────────────────── */}
            <Modal
                open={clearOpen}
                onClose={() => setClearOpen(false)}
                title="Limpar todos os lotes?"
                footer={
                    <>
                        <Button variant="ghost" onClick={() => setClearOpen(false)}>
                            Cancelar
                        </Button>
                        <Button variant="danger" icon={Trash2} onClick={onClearAll} loading={clearing}>
                            Limpar tudo
                        </Button>
                    </>
                }
            >
                <p className="text-sm text-ink">
                    Isso remove <strong className="text-under">{items.length}</strong>{' '}
                    {items.length === 1 ? 'lote lido' : 'lotes lidos'} nesta contagem
                    (C{session?.count_number}). A faixa continua selecionada — você pode
                    recomeçar a bipar do zero.
                </p>
                <p className="text-sm text-muted mt-2">
                    Essa ação não pode ser desfeita.
                </p>
            </Modal>

            {/* ── Modal: confirmar finalização ─────────────────────────── */}
            <Modal
                open={finalizeOpen}
                onClose={() => setFinalizeOpen(false)}
                title={`Finalizar contagem C${session?.count_number || ''}?`}
                footer={
                    <>
                        <Button variant="ghost" onClick={() => setFinalizeOpen(false)}>
                            Cancelar
                        </Button>
                        <Button variant="primary" onClick={onFinalize}>
                            Finalizar
                        </Button>
                    </>
                }
            >
                <p className="text-sm text-ink">
                    Depois de finalizar, esta sessão vira imutável e entra na fila
                    pra conferência. Não dá pra adicionar mais lotes.
                </p>
                <p className="text-sm text-muted mt-2">
                    Você tem <strong className="text-ink">{items.length}</strong>{' '}
                    {items.length === 1 ? 'lote registrado' : 'lotes registrados'} nessa contagem.
                </p>
            </Modal>
        </div>
    );
}

// ============================================================================
// Linha da lista — SEM referência a SB8/divergência. Só o que o operador bipou.
// ============================================================================
function ItemRow({ item, idx }) {
    const q = parseFloat(item.quantity);
    return (
        <div className="flex items-center gap-3 px-1 py-3">
            {item.without_label
                ? <Flag className="w-4 h-4 text-orange-600 shrink-0" strokeWidth={2.25} />
                : <ScanBarcode className="w-4 h-4 text-muted shrink-0" strokeWidth={2} />}

            <div className="flex-1 min-w-0">
                <div className="text-sm font-semibold text-ink truncate">
                    {item.batch}
                    <span className="text-muted font-normal mx-1.5">/</span>
                    <span className="font-mono">{item.product}</span>
                </div>
                {item.without_label && (
                    <div className="text-[10px] font-bold text-orange-600 uppercase mt-0.5">
                        Sem etiqueta
                    </div>
                )}
            </div>

            <div className="text-right shrink-0">
                <div className="text-sm font-bold text-ink tabular-nums">{q}</div>
                <div className="text-[10px] uppercase tracking-wide text-muted">
                    #{idx}
                </div>
            </div>
        </div>
    );
}
