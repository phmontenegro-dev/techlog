// ============================================================================
// Cadastro — Filiais.
// branch_code é imutável após criado (chave de negócio usada em relatórios
// e integrações) — fica desabilitado na edição.
// ============================================================================
import { useEffect, useState } from 'react';
import { Plus, Pencil, Power, PowerOff, Building2 } from 'lucide-react';
import { api, apiError } from '../../lib/api';
import { Button, Card, Input, useToast, Modal } from '../../components/ui';
import { CadastroTabs } from './CadastroTabs';

const EMPTY = { branch_code: '', branch_name: '', branch_doc: '', protheus_code: '', plant_address: '' };

export function Branches() {
    const toast = useToast();
    const [branches, setBranches] = useState([]);
    const [loading, setLoading]   = useState(false);
    const [showInactive, setShowInactive] = useState(false);
    const [modalOpen, setModalOpen] = useState(false);
    const [editing, setEditing]   = useState(null);  // null = criar novo
    const [form, setForm]         = useState(EMPTY);
    const [saving, setSaving]     = useState(false);

    async function load() {
        setLoading(true);
        try {
            const { data } = await api.get('/api/branches', {
                params: { includeInactive: showInactive ? 'true' : 'false' }
            });
            setBranches(data.branches || []);
        } catch (err) {
            toast.error(apiError(err).message);
        } finally {
            setLoading(false);
        }
    }
    useEffect(() => { load(); /* eslint-disable-next-line */ }, [showInactive]);

    function openCreate() {
        setEditing(null);
        setForm(EMPTY);
        setModalOpen(true);
    }
    function openEdit(b) {
        setEditing(b);
        setForm({
            branch_code: b.branch_code, branch_name: b.branch_name,
            branch_doc: b.branch_doc || '', protheus_code: b.protheus_code || '',
            plant_address: b.plant_address || ''
        });
        setModalOpen(true);
    }

    async function onSave() {
        if (!form.branch_name.trim()) return toast.warning('Nome é obrigatório.');
        if (!editing && !form.branch_code.trim()) return toast.warning('Código é obrigatório.');
        setSaving(true);
        try {
            if (editing) {
                await api.put(`/api/branches/${editing.id}`, {
                    branch_name: form.branch_name.trim(),
                    branch_doc: form.branch_doc.trim() || null,
                    protheus_code: form.protheus_code.trim() || null,
                    plant_address: form.plant_address.trim() || null
                });
                toast.success('Filial atualizada.');
            } else {
                await api.post('/api/branches', {
                    branch_code: form.branch_code.trim(),
                    branch_name: form.branch_name.trim(),
                    branch_doc: form.branch_doc.trim() || null,
                    protheus_code: form.protheus_code.trim() || null,
                    plant_address: form.plant_address.trim() || null
                });
                toast.success('Filial criada.');
            }
            setModalOpen(false);
            load();
        } catch (err) {
            toast.error(apiError(err).message);
        } finally {
            setSaving(false);
        }
    }

    async function toggleActive(b) {
        try {
            if (b.active) {
                await api.delete(`/api/branches/${b.id}`);
                toast.success(`${b.branch_name} desativada.`);
            } else {
                await api.put(`/api/branches/${b.id}`, { active: true });
                toast.success(`${b.branch_name} reativada.`);
            }
            load();
        } catch (err) {
            toast.error(apiError(err).message);
        }
    }

    return (
        <div>
            <CadastroTabs />
            <div className="space-y-4">
                <div className="flex items-center justify-between">
                    <label className="flex items-center gap-2 text-xs font-semibold text-muted cursor-pointer">
                        <input type="checkbox" checked={showInactive}
                               onChange={e => setShowInactive(e.target.checked)} className="rounded" />
                        Mostrar inativas
                    </label>
                    <Button variant="primary" size="sm" icon={Plus} onClick={openCreate}>
                        Nova filial
                    </Button>
                </div>

                {branches.length === 0 && !loading && (
                    <Card className="text-center py-12">
                        <div className="inline-flex bg-primary-50 rounded-2xl p-4 mb-4">
                            <Building2 className="w-10 h-10 text-primary-700" strokeWidth={1.5} />
                        </div>
                        <h3 className="text-lg font-bold text-ink mb-1">Nenhuma filial cadastrada</h3>
                        <p className="text-sm text-muted">Clique em "Nova filial" pra começar.</p>
                    </Card>
                )}

                <div className="space-y-2">
                    {branches.map(b => (
                        <Card key={b.id} padding="sm" className={!b.active ? 'opacity-60' : ''}>
                            <div className="flex items-center gap-3">
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <span className="text-sm font-bold text-ink">{b.branch_name}</span>
                                        <span className="text-xs font-mono text-muted bg-slate-100 px-1.5 py-0.5 rounded">
                                            {b.branch_code}
                                        </span>
                                        {!b.active && (
                                            <span className="text-[10px] font-bold text-under bg-danger-50 px-1.5 py-0.5 rounded-sm">
                                                inativa
                                            </span>
                                        )}
                                    </div>
                                    {(b.plant_address || b.protheus_code) && (
                                        <div className="text-xs text-muted mt-0.5 truncate">
                                            {b.plant_address}{b.protheus_code ? ` · Protheus: ${b.protheus_code}` : ''}
                                        </div>
                                    )}
                                </div>
                                <button onClick={() => openEdit(b)}
                                        className="shrink-0 p-2 rounded-lg text-muted hover:text-primary-700 hover:bg-primary-50">
                                    <Pencil className="w-4 h-4" />
                                </button>
                                <button onClick={() => toggleActive(b)}
                                        title={b.active ? 'Desativar' : 'Reativar'}
                                        className={`shrink-0 p-2 rounded-lg transition-colors
                                                    ${b.active
                                                        ? 'text-muted hover:text-under hover:bg-danger-50'
                                                        : 'text-muted hover:text-match hover:bg-green-50'}`}>
                                    {b.active ? <PowerOff className="w-4 h-4" /> : <Power className="w-4 h-4" />}
                                </button>
                            </div>
                        </Card>
                    ))}
                </div>
            </div>

            <Modal
                open={modalOpen}
                onClose={() => setModalOpen(false)}
                title={editing ? 'Editar filial' : 'Nova filial'}
                footer={
                    <>
                        <Button variant="ghost" onClick={() => setModalOpen(false)}>Cancelar</Button>
                        <Button variant="primary" onClick={onSave} loading={saving}>Salvar</Button>
                    </>
                }
            >
                <div className="space-y-4">
                    <Input
                        label="Código"
                        value={form.branch_code}
                        onChange={e => setForm(f => ({ ...f, branch_code: e.target.value }))}
                        disabled={!!editing}
                        placeholder="Ex: MAT"
                    />
                    {editing && (
                        <p className="text-xs text-muted -mt-3">
                            Código não pode ser alterado após a criação.
                        </p>
                    )}
                    <Input
                        label="Nome"
                        value={form.branch_name}
                        onChange={e => setForm(f => ({ ...f, branch_name: e.target.value }))}
                        placeholder="Ex: Matriz"
                    />
                    <Input
                        label="Documento (CNPJ)"
                        value={form.branch_doc}
                        onChange={e => setForm(f => ({ ...f, branch_doc: e.target.value }))}
                    />
                    <Input
                        label="Código Protheus"
                        value={form.protheus_code}
                        onChange={e => setForm(f => ({ ...f, protheus_code: e.target.value }))}
                        placeholder="Filial correspondente no Protheus"
                    />
                    <Input
                        label="Endereço da planta"
                        value={form.plant_address}
                        onChange={e => setForm(f => ({ ...f, plant_address: e.target.value }))}
                    />
                </div>
            </Modal>
        </div>
    );
}
