// ============================================================================
// Cadastro — Usuários.
//
// Fluxo de criação (obrigatório passar pelo Protheus):
//   1. Busca por nome/login em db_sys (?q=)
//   2. Escolhe um resultado
//   3. Define role + senha inicial + filiais vinculadas (se não-Admin)
//   4. POST /api/users — backend puxa nome/email do Protheus automaticamente
//   5. Se marcou filiais, PUT /api/users/:id/branches na sequência
//
// Edição: role, active, e as filiais vinculadas (só relevante pra não-Admin
// — Administrador tem acesso automático a todas, então o seletor de filiais
// fica escondido pra esse perfil).
// ============================================================================
import { useEffect, useState } from 'react';
import {
    Search, UserPlus, Shield, ShieldCheck, ShieldQuestion,
    Pencil, X, Loader2, Building2
} from 'lucide-react';
import { api, apiError } from '../../lib/api';
import { Button, Card, Input, Select, useToast, Modal } from '../../components/ui';
import { useAuth } from '../../contexts/AuthContext';
import { CadastroTabs } from './CadastroTabs';

const ROLES = ['Administrador', 'Operador', 'Consulta'];

const ROLE_META = {
    Administrador: { Icon: ShieldCheck, color: 'text-primary-700 bg-primary-50 border-primary-200' },
    Operador:      { Icon: Shield,      color: 'text-ink bg-slate-100 border-slate-200' },
    Consulta:      { Icon: ShieldQuestion, color: 'text-muted bg-slate-50 border-slate-200' }
};

export function Users() {
    const toast = useToast();
    const { user: me } = useAuth();

    const [users, setUsers]     = useState([]);
    const [loading, setLoading] = useState(false);
    const [showInactive, setShowInactive] = useState(false);
    const [allBranches, setAllBranches] = useState([]);

    // Busca Protheus
    const [query, setQuery]         = useState('');
    const [searching, setSearching] = useState(false);
    const [results, setResults]     = useState([]);
    const [picked, setPicked]       = useState(null);
    const [role, setRole]           = useState('Operador');
    const [password, setPassword]   = useState('');
    const [branchIds, setBranchIds] = useState([]);
    const [creating, setCreating]   = useState(false);

    // Edição
    const [editing, setEditing] = useState(null);
    const [editBranchIds, setEditBranchIds] = useState([]);
    const [savingEdit, setSavingEdit] = useState(false);

    async function loadUsers() {
        setLoading(true);
        try {
            const { data } = await api.get('/api/users', {
                params: { includeInactive: showInactive ? 'true' : 'false' }
            });
            setUsers(data.users || []);
        } catch (err) {
            toast.error(apiError(err).message);
        } finally {
            setLoading(false);
        }
    }
    useEffect(() => { loadUsers(); /* eslint-disable-next-line */ }, [showInactive]);

    useEffect(() => {
        api.get('/api/branches')
            .then(r => setAllBranches(r.data.branches || []))
            .catch(err => toast.error(apiError(err).message));
        // eslint-disable-next-line
    }, []);

    // Busca debounced no Protheus
    useEffect(() => {
        const q = query.trim();
        if (q.length < 2) { setResults([]); return; }
        setSearching(true);
        const timer = setTimeout(async () => {
            try {
                const { data } = await api.get('/api/users/protheus/search', { params: { q } });
                setResults(data.results || []);
            } catch (err) {
                toast.error(apiError(err).message);
            } finally {
                setSearching(false);
            }
        }, 350);
        return () => clearTimeout(timer);
    }, [query]);

    function pick(result) {
        setPicked(result);
        setResults([]);
        setQuery('');
        setBranchIds([]);
    }

    function toggleBranch(list, setList, id) {
        setList(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
    }

    async function onCreate() {
        if (!picked) return;
        if (!password || password.length < 6) {
            return toast.warning('Senha deve ter ao menos 6 caracteres.');
        }
        if (role !== 'Administrador' && branchIds.length === 0) {
            return toast.warning('Vincule ao menos uma unidade — sem isso o usuário não consegue entrar no sistema.');
        }
        setCreating(true);
        try {
            const { data } = await api.post('/api/users', {
                login: picked.usr_codigo,
                password,
                role
            });
            if (role !== 'Administrador' && branchIds.length > 0) {
                await api.put(`/api/users/${data.user.id}/branches`, { branch_ids: branchIds });
            }
            toast.success(`${picked.usr_nome} cadastrado como ${role}.`);
            setPicked(null); setPassword(''); setRole('Operador'); setBranchIds([]);
            loadUsers();
        } catch (err) {
            toast.error(apiError(err).message);
        } finally {
            setCreating(false);
        }
    }

    async function openEdit(u) {
        setEditing({ ...u });
        setEditBranchIds([]);
        if (u.user_role !== 'Administrador') {
            try {
                const { data } = await api.get(`/api/users/${u.id}/branches`);
                setEditBranchIds((data.branch_ids || []).map(Number));
            } catch (err) {
                toast.error(apiError(err).message);
            }
        }
    }

    async function onSaveEdit() {
        if (!editing) return;
        if (editing.user_role !== 'Administrador' && editBranchIds.length === 0) {
            return toast.warning('Vincule ao menos uma unidade — sem isso o usuário não consegue entrar no sistema.');
        }
        setSavingEdit(true);
        try {
            await api.put(`/api/users/${editing.id}`, {
                user_role: editing.user_role,
                active: editing.active
            });
            if (editing.user_role !== 'Administrador') {
                await api.put(`/api/users/${editing.id}/branches`, { branch_ids: editBranchIds });
            }
            toast.success('Usuário atualizado.');
            setEditing(null);
            loadUsers();
        } catch (err) {
            toast.error(apiError(err).message);
        } finally {
            setSavingEdit(false);
        }
    }

    return (
        <div>
            <CadastroTabs />
            <div className="space-y-5">

                {/* Card de cadastro novo */}
                <Card padding="md">
                    <h2 className="text-sm font-bold text-ink mb-3">Adicionar usuário</h2>

                    {!picked ? (
                        <div className="relative">
                            <Input
                                placeholder="Busque por nome ou login (nome.sobrenome)"
                                icon={Search}
                                value={query}
                                onChange={e => setQuery(e.target.value)}
                            />
                            {searching && (
                                <div className="absolute right-11 top-1/2 -translate-y-1/2">
                                    <Loader2 className="w-4 h-4 text-muted animate-spin" />
                                </div>
                            )}
                            {results.length > 0 && (
                                <div className="absolute z-20 mt-1 w-full bg-white border border-border
                                                rounded-lg shadow-xl max-h-64 overflow-y-auto">
                                    {results.map(r => (
                                        <button
                                            key={r.usr_id}
                                            onClick={() => pick(r)}
                                            className="w-full text-left px-4 py-2.5 hover:bg-slate-50
                                                       border-b border-border last:border-0"
                                        >
                                            <div className="text-sm font-semibold text-ink">{r.usr_nome}</div>
                                            <div className="text-xs text-muted font-mono">
                                                {r.usr_codigo}{r.usr_email ? ` · ${r.usr_email}` : ''}
                                            </div>
                                        </button>
                                    ))}
                                </div>
                            )}
                            {query.trim().length >= 2 && !searching && results.length === 0 && (
                                <p className="mt-2 text-xs text-muted">
                                    Nenhum usuário encontrado no Protheus com esse termo.
                                </p>
                            )}
                        </div>
                    ) : (
                        <div className="space-y-4">
                            <div className="flex items-center justify-between bg-primary-50 border
                                            border-primary-200 rounded-lg px-4 py-3">
                                <div>
                                    <div className="text-sm font-bold text-ink">{picked.usr_nome}</div>
                                    <div className="text-xs text-muted font-mono">
                                        {picked.usr_codigo}{picked.usr_email ? ` · ${picked.usr_email}` : ''}
                                    </div>
                                </div>
                                <button onClick={() => setPicked(null)}
                                        className="text-muted hover:text-ink" aria-label="Trocar">
                                    <X className="w-4 h-4" />
                                </button>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <Select label="Perfil" value={role} onChange={e => setRole(e.target.value)}>
                                    {ROLES.map(r => <option key={r} value={r}>{r}</option>)}
                                </Select>
                                <Input
                                    label="Senha inicial"
                                    type="password"
                                    placeholder="Mínimo 6 caracteres"
                                    value={password}
                                    onChange={e => setPassword(e.target.value)}
                                />
                            </div>

                            {role === 'Administrador' ? (
                                <p className="text-xs text-muted flex items-center gap-1.5">
                                    <Building2 className="w-3.5 h-3.5" />
                                    Administradores têm acesso automático a todas as unidades.
                                </p>
                            ) : (
                                <BranchPicker
                                    branches={allBranches}
                                    selected={branchIds}
                                    onToggle={id => toggleBranch(branchIds, setBranchIds, id)}
                                />
                            )}

                            <Button variant="primary" icon={UserPlus} onClick={onCreate} loading={creating}>
                                Cadastrar {picked.usr_nome}
                            </Button>
                        </div>
                    )}
                </Card>

                {/* Lista de usuários */}
                <Card padding="md">
                    <div className="flex items-center justify-between mb-4">
                        <h2 className="text-sm font-bold text-ink">
                            Usuários cadastrados ({users.length})
                        </h2>
                        <label className="flex items-center gap-2 text-xs font-semibold text-muted cursor-pointer">
                            <input type="checkbox" checked={showInactive}
                                   onChange={e => setShowInactive(e.target.checked)}
                                   className="rounded" />
                            Mostrar inativos
                        </label>
                    </div>

                    <div className="divide-y divide-border -mx-1">
                        {users.map(u => (
                            <UserRow key={u.id} u={u} isMe={u.id === me?.id}
                                     onEdit={() => openEdit(u)} />
                        ))}
                        {users.length === 0 && !loading && (
                            <p className="text-sm text-muted text-center py-6">
                                Nenhum usuário cadastrado ainda.
                            </p>
                        )}
                    </div>
                </Card>
            </div>

            {/* Modal de edição */}
            <Modal
                open={!!editing}
                onClose={() => setEditing(null)}
                title={editing ? `Editar ${editing.user_name}` : ''}
                footer={
                    <>
                        <Button variant="ghost" onClick={() => setEditing(null)}>Cancelar</Button>
                        <Button variant="primary" onClick={onSaveEdit} loading={savingEdit}>
                            Salvar
                        </Button>
                    </>
                }
            >
                {editing && (
                    <div className="space-y-4">
                        <div className="text-xs text-muted font-mono bg-slate-50 rounded-lg px-3 py-2">
                            {editing.user_totvs}
                        </div>
                        <Select
                            label="Perfil"
                            value={editing.user_role}
                            onChange={e => setEditing(prev => ({ ...prev, user_role: e.target.value }))}
                            disabled={editing.id === me?.id}
                        >
                            {ROLES.map(r => <option key={r} value={r}>{r}</option>)}
                        </Select>
                        {editing.id === me?.id && (
                            <p className="text-xs text-muted -mt-2">
                                Você não pode alterar seu próprio perfil ou status.
                            </p>
                        )}
                        <label className="flex items-center gap-2 text-sm font-semibold text-ink">
                            <input
                                type="checkbox"
                                checked={editing.active}
                                onChange={e => setEditing(prev => ({ ...prev, active: e.target.checked }))}
                                disabled={editing.id === me?.id}
                                className="rounded"
                            />
                            Usuário ativo
                        </label>

                        {editing.user_role === 'Administrador' ? (
                            <p className="text-xs text-muted flex items-center gap-1.5 pt-1 border-t border-border">
                                <Building2 className="w-3.5 h-3.5 shrink-0" />
                                Administradores têm acesso automático a todas as unidades.
                            </p>
                        ) : (
                            <div className="pt-1 border-t border-border">
                                <BranchPicker
                                    branches={allBranches}
                                    selected={editBranchIds}
                                    onToggle={id => toggleBranch(editBranchIds, setEditBranchIds, id)}
                                />
                            </div>
                        )}
                    </div>
                )}
            </Modal>
        </div>
    );
}

// ============================================================================
// Seletor de filiais — checkboxes, usado em criação e edição
// ============================================================================
function BranchPicker({ branches, selected, onToggle }) {
    return (
        <div>
            <span className="block text-sm font-semibold text-ink mb-1.5">
                Unidades vinculadas
            </span>
            {branches.length === 0 ? (
                <p className="text-xs text-muted">Nenhuma filial cadastrada ainda.</p>
            ) : (
                <div className="space-y-1.5 max-h-40 overflow-y-auto border border-border rounded-lg p-2">
                    {branches.map(b => (
                        <label key={b.id}
                               className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-slate-50 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={selected.includes(b.id) || selected.includes(String(b.id))}
                                onChange={() => onToggle(b.id)}
                                className="rounded"
                            />
                            <span className="text-sm text-ink">{b.branch_name}</span>
                            <span className="text-xs text-muted font-mono">{b.branch_code}</span>
                        </label>
                    ))}
                </div>
            )}
        </div>
    );
}

function UserRow({ u, isMe, onEdit }) {
    const meta = ROLE_META[u.user_role] || ROLE_META.Operador;
    return (
        <div className="flex items-center gap-3 py-3 px-1">
            <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-ink">{u.user_name}</span>
                    {isMe && (
                        <span className="text-[10px] font-bold text-primary-700 bg-primary-50
                                         px-1.5 py-0.5 rounded-sm">
                            você
                        </span>
                    )}
                    {!u.active && (
                        <span className="text-[10px] font-bold text-under bg-danger-50
                                         px-1.5 py-0.5 rounded-sm">
                            inativo
                        </span>
                    )}
                </div>
                <div className="text-xs text-muted font-mono mt-0.5">
                    {u.user_totvs}{u.user_email ? ` · ${u.user_email}` : ''}
                </div>
            </div>
            <span className={`text-xs font-semibold px-2 py-1 rounded-sm border flex items-center gap-1 shrink-0 ${meta.color}`}>
                <meta.Icon className="w-3.5 h-3.5" strokeWidth={2.25} />
                {u.user_role}
            </span>
            <button onClick={onEdit}
                    className="shrink-0 p-2 rounded-lg text-muted hover:text-primary-700 hover:bg-primary-50">
                <Pencil className="w-4 h-4" strokeWidth={2} />
            </button>
        </div>
    );
}
