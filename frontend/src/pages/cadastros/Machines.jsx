// ============================================================================
// Cadastro — Máquinas. Mesmo padrão de Faixas (pertence a uma filial).
// ============================================================================
import { useEffect, useState } from 'react';
import { Plus, Pencil, Power, PowerOff, Cog } from 'lucide-react';
import { api, apiError } from '../../lib/api';
import { Button, Card, Input, Select, useToast, Modal } from '../../components/ui';
import { CadastroTabs } from './CadastroTabs';

export function Machines() {
    const toast = useToast();
    const [branches, setBranches] = useState([]);
    const [branchId, setBranchId] = useState('');
    const [machines, setMachines] = useState([]);
    const [loading, setLoading]   = useState(false);
    const [showInactive, setShowInactive] = useState(false);
    const [modalOpen, setModalOpen] = useState(false);
    const [editing, setEditing]   = useState(null);
    const [name, setName]         = useState('');
    const [saving, setSaving]     = useState(false);

    useEffect(() => {
        api.get('/api/branches')
            .then(r => {
                const list = r.data.branches || [];
                setBranches(list);
                if (list.length > 0 && !branchId) setBranchId(String(list[0].id));
            })
            .catch(err => toast.error(apiError(err).message));
        // eslint-disable-next-line
    }, []);

    async function load() {
        if (!branchId) { setMachines([]); return; }
        setLoading(true);
        try {
            const { data } = await api.get('/api/machines', {
                params: { branch_id: branchId, includeInactive: showInactive ? 'true' : 'false' }
            });
            setMachines(data.machines || []);
        } catch (err) {
            toast.error(apiError(err).message);
        } finally {
            setLoading(false);
        }
    }
    useEffect(() => { load(); /* eslint-disable-next-line */ }, [branchId, showInactive]);

    function openCreate() { setEditing(null); setName(''); setModalOpen(true); }
    function openEdit(m) { setEditing(m); setName(m.machine_name); setModalOpen(true); }

    async function onSave() {
        if (!name.trim()) return toast.warning('Nome da máquina é obrigatório.');
        setSaving(true);
        try {
            if (editing) {
                await api.put(`/api/machines/${editing.id}`, { machine_name: name.trim() });
                toast.success('Máquina atualizada.');
            } else {
                await api.post('/api/machines', { branch_id: Number(branchId), machine_name: name.trim() });
                toast.success('Máquina criada.');
            }
            setModalOpen(false);
            load();
        } catch (err) {
            toast.error(apiError(err).message);
        } finally {
            setSaving(false);
        }
    }

    async function toggleActive(m) {
        try {
            if (m.active) {
                await api.delete(`/api/machines/${m.id}`);
                toast.success(`${m.machine_name} desativada.`);
            } else {
                await api.put(`/api/machines/${m.id}`, { active: true });
                toast.success(`${m.machine_name} reativada.`);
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
                <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
                    <div className="flex-1">
                        <Select label="Filial" value={branchId} onChange={e => setBranchId(e.target.value)}>
                            {branches.map(b => (
                                <option key={b.id} value={b.id}>{b.branch_name}</option>
                            ))}
                        </Select>
                    </div>
                    <label className="flex items-center gap-2 text-xs font-semibold text-muted cursor-pointer sm:mb-2.5">
                        <input type="checkbox" checked={showInactive}
                               onChange={e => setShowInactive(e.target.checked)} className="rounded" />
                        Mostrar inativas
                    </label>
                    <Button variant="primary" size="sm" icon={Plus} onClick={openCreate} disabled={!branchId}>
                        Nova máquina
                    </Button>
                </div>

                {machines.length === 0 && !loading && (
                    <Card className="text-center py-12">
                        <div className="inline-flex bg-primary-50 rounded-2xl p-4 mb-4">
                            <Cog className="w-10 h-10 text-primary-700" strokeWidth={1.5} />
                        </div>
                        <h3 className="text-lg font-bold text-ink mb-1">Nenhuma máquina nessa filial</h3>
                        <p className="text-sm text-muted">Clique em "Nova máquina" pra começar.</p>
                    </Card>
                )}

                <div className="space-y-2">
                    {machines.map(m => (
                        <Card key={m.id} padding="sm" className={!m.active ? 'opacity-60' : ''}>
                            <div className="flex items-center gap-3">
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <span className="text-sm font-bold text-ink">{m.machine_name}</span>
                                        {!m.active && (
                                            <span className="text-[10px] font-bold text-under bg-danger-50 px-1.5 py-0.5 rounded-sm">
                                                inativa
                                            </span>
                                        )}
                                    </div>
                                </div>
                                <button onClick={() => openEdit(m)}
                                        className="shrink-0 p-2 rounded-lg text-muted hover:text-primary-700 hover:bg-primary-50">
                                    <Pencil className="w-4 h-4" />
                                </button>
                                <button onClick={() => toggleActive(m)}
                                        title={m.active ? 'Desativar' : 'Reativar'}
                                        className={`shrink-0 p-2 rounded-lg ${m.active
                                            ? 'text-muted hover:text-under hover:bg-danger-50'
                                            : 'text-muted hover:text-match hover:bg-green-50'}`}>
                                    {m.active ? <PowerOff className="w-4 h-4" /> : <Power className="w-4 h-4" />}
                                </button>
                            </div>
                        </Card>
                    ))}
                </div>
            </div>

            <Modal
                open={modalOpen}
                onClose={() => setModalOpen(false)}
                title={editing ? 'Editar máquina' : 'Nova máquina'}
                footer={
                    <>
                        <Button variant="ghost" onClick={() => setModalOpen(false)}>Cancelar</Button>
                        <Button variant="primary" onClick={onSave} loading={saving}>Salvar</Button>
                    </>
                }
            >
                <Input
                    label="Nome da máquina"
                    value={name}
                    onChange={e => setName(e.target.value)}
                    placeholder="Ex: Linha 1"
                    autoFocus
                />
            </Modal>
        </div>
    );
}
