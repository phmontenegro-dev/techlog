// ============================================================================
// Cadastro — Faixas (endereços de armazenagem).
// Sempre pertencem a uma filial — filtro obrigatório pra listar/criar.
// ============================================================================
import { useEffect, useState } from 'react';
import { Plus, Pencil, Power, PowerOff, Rows3 } from 'lucide-react';
import { api, apiError } from '../../lib/api';
import { Button, Card, Input, Select, useToast, Modal } from '../../components/ui';
import { CadastroTabs } from './CadastroTabs';

export function Streets() {
    const toast = useToast();
    const [branches, setBranches] = useState([]);
    const [branchId, setBranchId] = useState('');
    const [streets, setStreets]   = useState([]);
    const [loading, setLoading]   = useState(false);
    const [showInactive, setShowInactive] = useState(false);
    const [modalOpen, setModalOpen] = useState(false);
    const [editing, setEditing]   = useState(null);
    const [name, setName]         = useState('');
    const [zone, setZone]         = useState('');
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
        if (!branchId) { setStreets([]); return; }
        setLoading(true);
        try {
            const { data } = await api.get('/api/streets', {
                params: { branch_id: branchId, includeInactive: showInactive ? 'true' : 'false' }
            });
            setStreets(data.streets || []);
        } catch (err) {
            toast.error(apiError(err).message);
        } finally {
            setLoading(false);
        }
    }
    useEffect(() => { load(); /* eslint-disable-next-line */ }, [branchId, showInactive]);

    function openCreate() {
        setEditing(null); setName(''); setZone(''); setModalOpen(true);
    }
    function openEdit(s) {
        setEditing(s); setName(s.street_name); setZone(s.zone || ''); setModalOpen(true);
    }

    async function onSave() {
        if (!name.trim()) return toast.warning('Nome da faixa é obrigatório.');
        setSaving(true);
        try {
            if (editing) {
                await api.put(`/api/streets/${editing.id}`, {
                    street_name: name.trim(), zone: zone.trim() || null
                });
                toast.success('Faixa atualizada.');
            } else {
                await api.post('/api/streets', {
                    branch_id: Number(branchId), street_name: name.trim(), zone: zone.trim() || null
                });
                toast.success('Faixa criada.');
            }
            setModalOpen(false);
            load();
        } catch (err) {
            toast.error(apiError(err).message);
        } finally {
            setSaving(false);
        }
    }

    async function toggleActive(s) {
        try {
            if (s.active) {
                await api.delete(`/api/streets/${s.id}`);
                toast.success(`${s.street_name} desativada.`);
            } else {
                await api.put(`/api/streets/${s.id}`, { active: true });
                toast.success(`${s.street_name} reativada.`);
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
                        Nova faixa
                    </Button>
                </div>

                {streets.length === 0 && !loading && (
                    <Card className="text-center py-12">
                        <div className="inline-flex bg-primary-50 rounded-2xl p-4 mb-4">
                            <Rows3 className="w-10 h-10 text-primary-700" strokeWidth={1.5} />
                        </div>
                        <h3 className="text-lg font-bold text-ink mb-1">Nenhuma faixa nessa filial</h3>
                        <p className="text-sm text-muted">Clique em "Nova faixa" pra começar.</p>
                    </Card>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                    {streets.map(s => (
                        <Card key={s.id} padding="sm" className={!s.active ? 'opacity-60' : ''}>
                            <div className="flex items-start justify-between gap-1">
                                <span className="text-sm font-bold text-ink">{s.street_name}</span>
                                <div className="flex gap-0.5 shrink-0">
                                    <button onClick={() => openEdit(s)}
                                            className="p-1 rounded text-muted hover:text-primary-700 hover:bg-primary-50">
                                        <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button onClick={() => toggleActive(s)}
                                            title={s.active ? 'Desativar' : 'Reativar'}
                                            className={`p-1 rounded ${s.active
                                                ? 'text-muted hover:text-under hover:bg-danger-50'
                                                : 'text-muted hover:text-match hover:bg-green-50'}`}>
                                        {s.active ? <PowerOff className="w-3.5 h-3.5" /> : <Power className="w-3.5 h-3.5" />}
                                    </button>
                                </div>
                            </div>
                            {!s.active && (
                                <span className="text-[10px] font-bold text-under">inativa</span>
                            )}
                            {s.zone && (
                                <span className="text-[11px] text-muted truncate block">{s.zone}</span>
                            )}
                        </Card>
                    ))}
                </div>
            </div>

            <Modal
                open={modalOpen}
                onClose={() => setModalOpen(false)}
                title={editing ? 'Editar faixa' : 'Nova faixa'}
                footer={
                    <>
                        <Button variant="ghost" onClick={() => setModalOpen(false)}>Cancelar</Button>
                        <Button variant="primary" onClick={onSave} loading={saving}>Salvar</Button>
                    </>
                }
            >
                <Input
                    label="Nome da faixa"
                    value={name}
                    onChange={e => setName(e.target.value)}
                    placeholder="Ex: A01"
                    autoFocus
                />
                <div className="mt-4">
                    <Input
                        label="Zona (opcional)"
                        value={zone}
                        onChange={e => setZone(e.target.value)}
                        placeholder="Ex: Zona A, Picking, Pulmão"
                    />
                    <p className="mt-1.5 text-xs text-muted">
                        Agrupamento livre pra organizar faixas dentro da filial — aparece na tela de Ocupação.
                    </p>
                </div>
            </Modal>
        </div>
    );
}
