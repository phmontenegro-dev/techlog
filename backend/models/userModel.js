// ============================================================================
// models/userModel.js
// Acesso à tabela db_user. Login agora é por user_totvs (nome.sobrenome).
// ============================================================================
const db     = require('../config/database');
const bcrypt = require('bcryptjs');

const SALT_ROUNDS = 10;

const UserModel = {

    /**
     * Busca por login (user_totvs). Retorna com password_hash — uso interno
     * do fluxo de autenticação. Nunca serializar para a UI.
     */
    async findByLogin(login) {
        const { rows } = await db.query(
            `SELECT id, id_totvs, user_totvs, user_name, user_email,
                    password_hash, user_role, active, last_login_at
               FROM db_user
              WHERE LOWER(user_totvs) = LOWER($1)
              LIMIT 1`,
            [login]
        );
        return rows[0] || null;
    },

    /**
     * Busca por id, SEM o hash. Uso: /auth/me, listagens.
     */
    async findById(id) {
        const { rows } = await db.query(
            `SELECT id, id_totvs, user_totvs, user_name, user_email,
                    user_role, active, last_login_at, created_at
               FROM db_user
              WHERE id = $1
              LIMIT 1`,
            [id]
        );
        return rows[0] || null;
    },

    /**
     * Lista usuários (paginação simples). Inclui inativos por default —
     * o controller decide se filtra ou não.
     */
    async list({ includeInactive = true, limit = 100, offset = 0 } = {}) {
        const { rows } = await db.query(
            `SELECT id, id_totvs, user_totvs, user_name, user_email,
                    user_role, active, last_login_at, created_at
               FROM db_user
              WHERE ($1 OR active = TRUE)
              ORDER BY user_name
              LIMIT $2 OFFSET $3`,
            [includeInactive, limit, offset]
        );
        return rows;
    },

    /**
     * Cria usuário PROTHEUS-VINCULADO. Chamado depois que o controller
     * validou que o login existe em db_sys e puxou os dados de lá.
     *
     * Para o admin fantasma existe createGhost().
     */
    async create({ id_totvs, user_totvs, user_name, user_email, password,
                    user_role = 'Operador' }) {
        const hash = await bcrypt.hash(password, SALT_ROUNDS);
        const { rows } = await db.query(
            `INSERT INTO db_user
                (id_totvs, user_totvs, user_name, user_email, password_hash, user_role)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING id, id_totvs, user_totvs, user_name, user_email,
                       user_role, active, created_at`,
            [id_totvs, user_totvs, user_name, user_email, hash, user_role]
        );
        return rows[0];
    },

    /**
     * Cria/atualiza admin fantasma (id_totvs = NULL). Não valida db_sys.
     * Usado pelo script de bootstrap. Idempotente: UPSERT por user_totvs.
     */
    async upsertGhostAdmin({ user_totvs, user_name, password }) {
        const hash = await bcrypt.hash(password, SALT_ROUNDS);
        const { rows } = await db.query(
            `INSERT INTO db_user
                (id_totvs, user_totvs, user_name, password_hash, user_role, active)
             VALUES (NULL, $1, $2, $3, 'Administrador', TRUE)
             ON CONFLICT (user_totvs) DO UPDATE
                SET user_name     = EXCLUDED.user_name,
                    password_hash = EXCLUDED.password_hash,
                    user_role     = 'Administrador',
                    active        = TRUE
             RETURNING id, user_totvs, user_name, user_role,
                       (xmax = 0) AS created`,
            // xmax=0 → true no INSERT, false quando foi UPDATE
            [user_totvs, user_name, hash]
        );
        return rows[0];
    },

    async verifyPassword(plain, hash) {
        return bcrypt.compare(plain, hash);
    },

    async touchLastLogin(id) {
        await db.query(
            `UPDATE db_user SET last_login_at = NOW() WHERE id = $1`,
            [id]
        );
    },

    /**
     * Heartbeat — atualiza last_seen_at. Chamado periodicamente pelo
     * frontend (a cada 2 min) enquanto a aba está aberta. Também toca
     * o last_seen no login pra evitar janela onde o usuário aparece
     * como "logado sem estar visto ainda".
     */
    async touchLastSeen(id) {
        await db.query(
            `UPDATE db_user SET last_seen_at = NOW() WHERE id = $1`,
            [id]
        );
    },

    async changePassword(id, newPassword) {
        const hash = await bcrypt.hash(newPassword, SALT_ROUNDS);
        const { rowCount } = await db.query(
            `UPDATE db_user SET password_hash = $2 WHERE id = $1`,
            [id, hash]
        );
        return rowCount === 1;
    },

    /**
     * Update parcial. Só role/name/email/active. Login (user_totvs) e vínculo
     * com Protheus (id_totvs) não mudam por aqui — quem quiser trocar
     * refaz o cadastro.
     */
    async update(id, patch) {
        const allowed = ['user_name', 'user_email', 'user_role', 'active'];
        const sets = [];
        const vals = [];
        let i = 1;
        for (const k of allowed) {
            if (patch[k] !== undefined) {
                sets.push(`${k} = $${i++}`);
                vals.push(patch[k]);
            }
        }
        if (sets.length === 0) return await this.findById(id);
        vals.push(id);
        const { rows } = await db.query(
            `UPDATE db_user SET ${sets.join(', ')} WHERE id = $${i}
             RETURNING id, id_totvs, user_totvs, user_name, user_email,
                       user_role, active, last_login_at`,
            vals
        );
        return rows[0] || null;
    },

    /**
     * Soft delete — só marca active=false. Preserva histórico e FKs do log.
     */
    async deactivate(id) {
        const { rowCount } = await db.query(
            `UPDATE db_user SET active = FALSE WHERE id = $1`,
            [id]
        );
        return rowCount === 1;
    }
};

module.exports = UserModel;
