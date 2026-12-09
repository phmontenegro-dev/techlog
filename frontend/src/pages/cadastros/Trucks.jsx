// ============================================================================
// Cadastro — Caminhões. Não pertencem a filial (podem circular entre elas).
// Placa é imutável após criado — desabilitada na edição.
// ============================================================================
import { useEffect, useState } from 'react';
import { Plus, Pencil, Power, PowerOff, Truck as TruckIcon } from 'lucide-react';
import { api, apiError } from '../../lib/api';
import { Button, Card, Input, useToast, Modal } from '../../components/ui';
import { CadastroTabs } from './CadastroTabs';

const EMPTY = { truck_plate: '', truck_driver: '', truck_model: '', truck_capacity: '' };

export function Trucks() {
    const toast = useToast();
    const [trucks, setTrucks]     = useState([]);
    const [loading, setLoading]   = useState(false);
    const [showInactive, setShowInactive] = useState(false);
    const [modalOpen, setModalOpen] = useState(false);
    const [editing, setEditing]   = useState(null);
    const [form, setForm]         = useState(EMPTY);
    const [saving, setSaving]     = useState(false);

    async function load() {
        setLoading(true);
        try {
            const { data } = await api.get('/api/trucks', {
                params: { includeInactive: showInactive ? 'true' : 'false' }
            });
            setTrucks(data.trucks || []);
        } catch (err) {
            toast.error(apiError(err).message);
        } finally {
            setLoading(false);
        }
    }
    useEffect(() => { load(); /* eslint-disable-next-line */ }, [showInactive]);

    function openCreate() { setEditing(null); setForm(EMPTY); setModalOpen(true); }
    function openEdit(t) {
        setEditing(t);
        setForm({
            truck_plate: t.truck_plate, truck_driver: t.truck_driver || '',
            truck_model: t.truck_model || '', truck_capacity: t.truck_capacity || ''
        });
        setModalOpen(true);
    }

    async function onSave() {
        if (!editing && !form.truck_plate.trim()) return toast.warning('Placa é obrigatória.');
        setSaving(true);
        try {
            const payload = {
                truck_driver: form.truck_driver.trim() || null,
                truck_model: form.truck_model.trim() || null,
                truck_capacity: form.truck_capacity ? Number(form.truck_capacity) : null
            };
            if (editing) {
                await api.put(`/api/trucks/${editing.id}`, payload);
                toast.success('Caminhão atualizado.');
            } else {
                await api.post('/api/trucks', { truck_plate: form.truck_plate.trim(), ...payload });
                toast.success('Caminhão cadastrado.');
            }
            setModalOpen(false);
            load();
        } catch (err) {
            toast.error(apiError(err).message);
        } finally {
            setSaving(false);
        }
    }

    async function toggleActive(t) {
        try {
            if (t.active) {
                await api.delete(`/api/trucks/${t.id}`);
                toast.success(`${t.truck_plate} desativado.`);
            } else {
                await api.put(`/api/trucks/${t.id}`, { active: true });
                toast.success(`${t.truck_plate} reativado.`);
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
                        Mostrar inativos
                    </label>
                    <Button variant="primary" size="sm" icon={Plus} onClick={openCreate}>
                        Novo caminhão
                    </Button>
                </div>

                {trucks.length === 0 && !loading && (
                    <Card className="text-center py-12">
                        <div className="inline-flex bg-primary-50 rounded-2xl p-4 mb-4">
                            <TruckIcon className="w-10 h-10 text-primary-700" strokeWidth={1.5} />
                        </div>
                        <h3 className="text-lg font-bold text-ink mb-1">Nenhum caminhão cadastrado</h3>
                        <p className="text-sm text-muted">Clique em "Novo caminhão" pra começar.</p>
                    </Card>
                )}

                <div className="space-y-2">
                    {trucks.map(t => (
                        <Card key={t.id} padding="sm" className={!t.active ? 'opacity-60' : ''}>
                            <div className="flex items-center gap-3">
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <span className="text-sm font-bold text-ink font-mono">{t.truck_plate}</span>
                                        {!t.active && (
                                            <span className="text-[10px] font-bold text-under bg-danger-50 px-1.5 py-0.5 rounded-sm">
                                                inativo
                                            </span>
                                        )}
                                    </div>
                                    {(t.truck_driver || t.truck_model) && (
                                        <div className="text-xs text-muted mt-0.5 truncate">
                                            {t.truck_driver}{t.truck_model ? ` · ${t.truck_model}` : ''}
                                            {t.truck_capacity ? ` · ${t.truck_capacity}kg` : ''}
                                        </div>
                                    )}
                                </div>
                                <button onClick={() => openEdit(t)}
                                        className="shrink-0 p-2 rounded-lg text-muted hover:text-primary-700 hover:bg-primary-50">
                                    <Pencil className="w-4 h-4" />
                                </button>
                                <button onClick={() => toggleActive(t)}
                                        title={t.active ? 'Desativar' : 'Reativar'}
                                        className={`shrink-0 p-2 rounded-lg ${t.active
                                            ? 'text-muted hover:text-under hover:bg-danger-50'
                                            : 'text-muted hover:text-match hover:bg-green-50'}`}>
                                    {t.active ? <PowerOff className="w-4 h-4" /> : <Power className="w-4 h-4" />}
                                </button>
                            </div>
                        </Card>
                    ))}
                </div>
            </div>

            <Modal
                open={modalOpen}
                onClose={() => setModalOpen(false)}
                title={editing ? 'Editar caminhão' : 'Novo caminhão'}
                footer={
                    <>
                        <Button variant="ghost" onClick={() => setModalOpen(false)}>Cancelar</Button>
                        <Button variant="primary" onClick={onSave} loading={saving}>Salvar</Button>
                    </>
                }
            >
                <div className="space-y-4">
                    <Input
                        label="Placa"
                        value={form.truck_plate}
                        onChange={e => setForm(f => ({ ...f, truck_plate: e.target.value.toUpperCase() }))}
                        disabled={!!editing}
                        placeholder="ABC1D23"
                    />
                    {editing && (
                        <p className="text-xs text-muted -mt-3">
                            Placa não pode ser alterada após o cadastro.
                        </p>
                    )}
                    <Input
                        label="Motorista"
                        value={form.truck_driver}
                        onChange={e => setForm(f => ({ ...f, truck_driver: e.target.value }))}
                    />
                    <Input
                        label="Modelo"
                        value={form.truck_model}
                        onChange={e => setForm(f => ({ ...f, truck_model: e.target.value }))}
                    />
                    <Input
                        label="Capacidade (kg)"
                        type="number"
                        value={form.truck_capacity}
                        onChange={e => setForm(f => ({ ...f, truck_capacity: e.target.value }))}
                    />
                </div>
            </Modal>
        </div>
    );
}
