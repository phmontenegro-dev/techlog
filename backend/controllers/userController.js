// ============================================================================
// controllers/userController.js
// CRUD de db_user. Criação valida contra db_sys (Protheus).
// ============================================================================
const UserModel         = require('../models/userModel');
const ProtheusUserModel = require('../models/protheusUserModel');
const UserBranchModel   = require('../models/userBranchModel');
const { logAudit } = require('../utils/audit');

const VALID_ROLES = ['Administrador', 'Operador', 'Consulta'];

const userController = {

    /**
     * GET /api/users
     * Query: ?includeInactive=true|false  (default true)
     * Retorna a lista de usuários da aplicação (não do Protheus).
     */
    async list(req, res) {
        try {
            const includeInactive = req.query.includeInactive !== 'false';
            const users = await UserModel.list({ includeInactive });
            return res.json({ users, total: users.length });
        } catch (err) {
            console.error('[users.list]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * GET /api/users/:id
     */
    async getById(req, res) {
        try {
            const user = await UserModel.findById(req.params.id);
            if (!user) return res.status(404).json({ error: 'Usuário não encontrado.' });
            return res.json({ user });
        } catch (err) {
            console.error('[users.getById]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * POST /api/users
     * Body: { login, password, role? }
     *
     * Fluxo:
     *   1. Valida payload
     *   2. Verifica em db_sys se o login existe (senão, 404)
     *   3. Verifica se já existe em db_user (senão, 409)
     *   4. Cria em db_user usando os dados de db_sys como fonte de verdade
     *      para nome e email — só a senha e a role vêm do request
     */
    async create(req, res) {
        try {
            const { login, password, role = 'Operador' } = req.body || {};

            // 1) Validação de payload
            if (!login || !password) {
                return res.status(400).json({
                    error: 'Login (nome.sobrenome) e senha são obrigatórios.'
                });
            }
            if (password.length < 6) {
                return res.status(400).json({
                    error: 'A senha deve ter ao menos 6 caracteres.'
                });
            }
            if (!VALID_ROLES.includes(role)) {
                return res.status(400).json({
                    error: `Role inválida. Válidas: ${VALID_ROLES.join(', ')}.`
                });
            }

            // 2) Existe no Protheus?
            const protheus = await ProtheusUserModel.findByCodigo(login);
            if (!protheus) {
                return res.status(404).json({
                    error: 'Usuário não encontrado no Protheus (db_sys).',
                    detail: 'Verifique se o login está correto e se a sincronização com o Protheus está em dia.',
                    login
                });
            }

            // 3) Já existe no Techlog?
            const existing = await UserModel.findByLogin(login);
            if (existing) {
                return res.status(409).json({
                    error: 'Usuário já cadastrado no Techlog.',
                    userId: existing.id
                });
            }

            // 4) Cria puxando nome e email do Protheus (fonte de verdade)
            const created = await UserModel.create({
                id_totvs:   protheus.usr_id,
                user_totvs: protheus.usr_codigo,
                user_name:  protheus.usr_nome,
                user_email: protheus.usr_email,   // pode ser null
                password,
                user_role:  role
            });
            await logAudit(req, { action: 'CRIACAO', entityType: 'Usuários',
                entityId: created.id, label: created.user_name });

            return res.status(201).json({
                message: 'Usuário criado com sucesso.',
                user: created,
                sourced_from_protheus: {
                    usr_id:    protheus.usr_id,
                    usr_nome:  protheus.usr_nome,
                    usr_email: protheus.usr_email
                }
            });
        } catch (err) {
            console.error('[users.create]', err);
            return res.status(500).json({ error: 'Erro interno.', details: err.message });
        }
    },

    /**
     * PUT /api/users/:id
     * Body: { user_name?, user_email?, user_role?, active? }
     * NÃO permite mudar login (user_totvs) nem id_totvs — se precisar,
     * refaça o cadastro.
     */
    async update(req, res) {
        try {
            const { id } = req.params;
            const { user_name, user_email, user_role, active } = req.body || {};

            if (user_role !== undefined && !VALID_ROLES.includes(user_role)) {
                return res.status(400).json({
                    error: `Role inválida. Válidas: ${VALID_ROLES.join(', ')}.`
                });
            }

            // Não deixa o próprio admin se rebaixar (evita "me tranquei fora")
            if (String(req.user.userId) === String(id) &&
                (user_role !== undefined && user_role !== 'Administrador' ||
                 active === false)) {
                return res.status(400).json({
                    error: 'Você não pode alterar sua própria role/estado.'
                });
            }

            const updated = await UserModel.update(id, {
                user_name, user_email, user_role, active
            });
            if (!updated) return res.status(404).json({ error: 'Usuário não encontrado.' });
            await logAudit(req, { action: 'ALTERACAO', entityType: 'Usuários',
                entityId: updated.id, label: updated.user_name });
            return res.json({ user: updated });
        } catch (err) {
            console.error('[users.update]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * DELETE /api/users/:id
     * Soft delete — marca active=false, preserva histórico e FKs.
     */
    async remove(req, res) {
        try {
            const { id } = req.params;
            if (String(req.user.userId) === String(id)) {
                return res.status(400).json({
                    error: 'Você não pode desativar a si mesmo.'
                });
            }
            const user = await UserModel.findById(id);
            const ok = await UserModel.deactivate(id);
            if (!ok) return res.status(404).json({ error: 'Usuário não encontrado.' });
            await logAudit(req, { action: 'EXCLUSAO', entityType: 'Usuários',
                entityId: id, label: user?.user_name });
            return res.json({ message: 'Usuário desativado.' });
        } catch (err) {
            console.error('[users.remove]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    // ------------------------------------------------------------------------
    // Endpoints de suporte pro frontend
    // ------------------------------------------------------------------------

    /**
     * GET /api/users/protheus/search?q=jo
     * Busca em db_sys por parte do login OU nome. Usado no autocomplete
     * do formulário de criação de usuário.
     */
    async searchProtheus(req, res) {
        try {
            const q = (req.query.q || '').trim();
            if (q.length < 2) {
                return res.status(400).json({
                    error: 'Informe ao menos 2 caracteres.'
                });
            }
            const results = await ProtheusUserModel.search(q, 20);
            return res.json({ query: q, results, total: results.length });
        } catch (err) {
            console.error('[users.searchProtheus]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * GET /api/users/protheus/:login
     * Preview individual: mostra o que vai virar db_user antes de criar.
     */
    async previewProtheus(req, res) {
        try {
            const p = await ProtheusUserModel.findByCodigo(req.params.login);
            if (!p) {
                return res.status(404).json({
                    error: 'Login não encontrado em db_sys.',
                    login: req.params.login
                });
            }
            // Já indica se ele já está cadastrado no Techlog
            const local = await UserModel.findByLogin(p.usr_codigo);
            return res.json({
                protheus: p,
                already_registered: !!local,
                techlog_user_id: local ? local.id : null
            });
        } catch (err) {
            console.error('[users.previewProtheus]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * GET /api/users/:id/branches
     * Filiais vinculadas a este usuário (só relevante pra roles não-admin —
     * um Administrador tem acesso automático a todas, então a lista aqui
     * é meramente informativa nesse caso, não é o que rege o acesso dele).
     */
    async getBranches(req, res) {
        try {
            const user = await UserModel.findById(req.params.id);
            if (!user) return res.status(404).json({ error: 'Usuário não encontrado.' });
            const branchIds = await UserBranchModel.listBranchIds(req.params.id);
            return res.json({ user_id: req.params.id, branch_ids: branchIds });
        } catch (err) {
            console.error('[users.getBranches]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * PUT /api/users/:id/branches
     * Body: { branch_ids: [1, 3, 5] }
     * Substitui o conjunto de filiais vinculadas. Ignorado na prática se o
     * usuário for Administrador (ele já tem acesso total), mas não bloqueamos
     * a chamada — só não tem efeito no controle de acesso.
     */
    async setBranches(req, res) {
        try {
            const { branch_ids } = req.body || {};
            if (!Array.isArray(branch_ids)) {
                return res.status(400).json({ error: 'branch_ids deve ser um array.' });
            }
            const user = await UserModel.findById(req.params.id);
            if (!user) return res.status(404).json({ error: 'Usuário não encontrado.' });

            const ids = branch_ids.map(Number).filter(n => !isNaN(n));
            const result = await UserBranchModel.setBranches(req.params.id, ids);
            return res.json({
                message: `${result.length} ${result.length === 1 ? 'filial vinculada' : 'filiais vinculadas'}.`,
                branch_ids: result
            });
        } catch (err) {
            console.error('[users.setBranches]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    }
};

module.exports = userController;
