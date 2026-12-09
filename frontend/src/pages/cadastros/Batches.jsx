// ============================================================================
// Cadastro — Lotes.
// A maioria dos lotes nasce automaticamente pelas operações/inventário —
// esta tela serve pra consulta e, ocasionalmente, cadastro manual de um
// lote que ainda não passou pelo sistema. Sem exclusão (histórico).
// ============================================================================
import { useEffect, useState } from 'react';
import { Plus, Search, Boxes, Pencil } from 'lucide-react';
import { api, apiError } from '../../lib/api';
import { Button, Card, Input, useToast, Modal } from '../../components/ui';
import { CadastroTabs } from './CadastroTabs';

export function Batches() {
    const toast = useToast();
    const [batches, setBatches] = useState([]);
    const [loading, setLoading] = useState(false);
    const [q, setQ] = useState('');

    const [modalOpen, setModalOpen] = useState(false);
    const [form, setForm] = useState({ batch: '', product: '', quantity: '' });
    const [saving, setSaving] = useState(false);

    const [editingQty, setEditingQty] = useState(null); // { id, batch, product, quantity }
    const [qtyValue, setQtyValue] = useState('');
    const [savingQty, setSavingQty] = useState(false);

    async function load() {
        setLoading(true);
        try {
            const { data } = await api.get('/api/batches', { params: q.trim() ? { q: q.trim() } : {} });
            setBatches(data.batches || []);
        } catch (err) {
            toast.error(apiError(err).message);
        } finally {
            setLoading(false);
        }
    }
    useEffect(() => {
        const timer = setTimeout(load, 300);
        return () => clearTimeout(timer);
        // eslint-disable-next-line
    }, [q]);

    async function onCreate() {
        if (!form.batch.trim() || !form.product.trim()) {
            return toast.warning('Lote e produto são obrigatórios.');
        }
        if (form.quantity && !Number.isInteger(Number(form.quantity))) {
            return toast.warning('Quantidade deve ser um número inteiro.');
        }
        setSaving(true);
        try {
            await api.post('/api/batches', {
                batch: form.batch.trim(),
                product: form.product.trim(),
                quantity: form.quantity ? Number(form.quantity) : 0
            });
            toast.success('Lote cadastrado.');
            setModalOpen(false);
            setForm({ batch: '', product: '', quantity: '' });
            load();
        } catch (err) {
            const { message, code } = apiError(err);
            toast.error(message);
        } finally {
            setSaving(false);
        }
    }

    async function onSaveQty() {
        if (!editingQty) return;
        if (qtyValue === '' || isNaN(qtyValue) || !Number.isInteger(Number(qtyValue)) || Number(qtyValue) < 0) {
            return toast.warning('Quantidade deve ser um número inteiro maior ou igual a zero.');
        }
        setSavingQty(true);
        try {
            await api.put(`/api/batches/${editingQty.id}`, { quantity: Number(qtyValue) });
            toast.success('Quantidade atualizada.');
            setEditingQty(null);
            load();
        } catch (err) {
            toast.error(apiError(err).message);
        } finally {
            setSavingQty(false);
        }
    }

    return (
        <div>
            <CadastroTabs />
            <div className="space-y-4">
                <div className="flex flex-col sm:flex-row gap-3">
                    <div className="flex-1">
                        <Input
                            placeholder="Buscar por lote ou produto"
                            icon={Search}
                            value={q}
                            onChange={e => setQ(e.target.value)}
                        />
                    </div>
                    <Button variant="primary" size="md" icon={Plus} onClick={() => setModalOpen(true)}>
                        Novo lote
                    </Button>
                </div>

                {batches.length === 0 && !loading && (
                    <Card className="text-center py-12">
                        <div className="inline-flex bg-primary-50 rounded-2xl p-4 mb-4">
                            <Boxes className="w-10 h-10 text-primary-700" strokeWidth={1.5} />
                        </div>
                        <h3 className="text-lg font-bold text-ink mb-1">
                            {q.trim() ? 'Nenhum lote encontrado' : 'Nenhum lote cadastrado ainda'}
                        </h3>
                        <p className="text-sm text-muted">
                            {q.trim()
                                ? 'Tente outro termo de busca.'
                                : 'Lotes normalmente nascem das operações e do inventário — cadastre manualmente só em casos especiais.'}
                        </p>
                    </Card>
                )}

                <div className="space-y-2">
                    {batches.map(b => (
                        <Card key={b.id} padding="sm">
                            <div className="flex items-center gap-3">
                                <div className="flex-1 min-w-0">
                                    <div className="text-sm font-bold text-ink">{b.product}</div>
                                    <div className="text-xs text-muted font-mono">{b.batch}</div>
                                </div>
                                <div className="text-right shrink-0">
                                    <div className="text-sm font-bold text-ink tabular-nums">
                                        {Number(b.quantity).toLocaleString('pt-BR')}
                                    </div>
                                    <div className="text-[10px] text-muted uppercase">qtde</div>
                                </div>
                                <button
                                    onClick={() => { setEditingQty(b); setQtyValue(String(b.quantity)); }}
                                    className="shrink-0 p-2 rounded-lg text-muted hover:text-primary-700 hover:bg-primary-50">
                                    <Pencil className="w-4 h-4" />
                                </button>
                            </div>
                        </Card>
                    ))}
                </div>
            </div>

            {/* Modal criar */}
            <Modal
                open={modalOpen}
                onClose={() => setModalOpen(false)}
                title="Novo lote"
                footer={
                    <>
                        <Button variant="ghost" onClick={() => setModalOpen(false)}>Cancelar</Button>
                        <Button variant="primary" onClick={onCreate} loading={saving}>Salvar</Button>
                    </>
                }
            >
                <div className="space-y-4">
                    <Input
                        label="Código do lote"
                        value={form.batch}
                        onChange={e => setForm(f => ({ ...f, batch: e.target.value }))}
                        autoFocus
                    />
                    <Input
                        label="Produto"
                        value={form.product}
                        onChange={e => setForm(f => ({ ...f, product: e.target.value }))}
                    />
                    <Input
                        label="Quantidade inicial"
                        type="number"
                        step="1"
                        min="0"
                        inputMode="numeric"
                        value={form.quantity}
                        onChange={e => setForm(f => ({ ...f, quantity: e.target.value.replace(/[^\d]/g, '') }))}
                        placeholder="0"
                    />
                </div>
            </Modal>

            {/* Modal editar quantidade */}
            <Modal
                open={!!editingQty}
                onClose={() => setEditingQty(null)}
                title={editingQty ? `Ajustar quantidade — ${editingQty.batch}` : ''}
                footer={
                    <>
                        <Button variant="ghost" onClick={() => setEditingQty(null)}>Cancelar</Button>
                        <Button variant="primary" onClick={onSaveQty} loading={savingQty}>Salvar</Button>
                    </>
                }
            >
                {editingQty && (
                    <div className="space-y-3">
                        <p className="text-xs text-muted">
                            Isso ajusta a posição registrada do lote diretamente — normalmente a
                            quantidade é atualizada pelo inventário ou pelas operações. Use com
                            cuidado.
                        </p>
                        <Input
                            label="Nova quantidade"
                            type="number"
                            step="1"
                            min="0"
                            inputMode="numeric"
                            value={qtyValue}
                            onChange={e => setQtyValue(e.target.value.replace(/[^\d]/g, ''))}
                            autoFocus
                        />
                    </div>
                )}
            </Modal>
        </div>
    );
}
