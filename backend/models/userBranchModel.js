// ============================================================================
// models/userBranchModel.js
//
// Resolve quais filiais um usuário pode acessar, e gerencia o vínculo pra
// roles não-admin. Administrador é tratado como "acesso total" sempre —
// nunca lê db_user_branch pra ele, então não precisa manter vínculo
// artificial quando um usuário vira Administrador.
// ============================================================================
const db = require('../config/database');

const UserBranchModel = {

    /**
     * Filiais que o usuário pode acessar. Administrador = todas as ativas.
     * Demais roles = só as vinculadas (e ativas).
     */
    async accessibleBranches(userId, role) {
        if (role === 'Administrador') {
            const { rows } = await db.query(
                `SELECT id, branch_code, branch_name, branch_doc,
                        protheus_code, plant_address, active
                   FROM db_branch
                  WHERE active = TRUE
                  ORDER BY branch_name`
            );
            return rows;
        }
        const { rows } = await db.query(
            `SELECT b.id, b.branch_code, b.branch_name, b.branch_doc,
                    b.protheus_code, b.plant_address, b.active
               FROM db_user_branch ub
               JOIN db_branch b ON b.id = ub.branch_id
              WHERE ub.user_id = $1 AND b.active = TRUE
              ORDER BY b.branch_name`,
            [userId]
        );
        return rows;
    },

    /**
     * Confere se o usuário tem acesso a UMA filial específica.
     * Usado como guarda em operações que exigem branch_id explícito.
     */
    async hasAccess(userId, role, branchId) {
        if (role === 'Administrador') return true;
        const { rows } = await db.query(
            `SELECT 1 FROM db_user_branch
              WHERE user_id = $1 AND branch_id = $2`,
            [userId, branchId]
        );
        return rows.length > 0;
    },

    /** IDs das filiais vinculadas — usado pra pré-preencher o form de edição. */
    async listBranchIds(userId) {
        const { rows } = await db.query(
            `SELECT branch_id FROM db_user_branch WHERE user_id = $1 ORDER BY branch_id`,
            [userId]
        );
        return rows.map(r => r.branch_id);
    },

    /**
     * Substitui o conjunto de filiais vinculadas ao usuário (idempotente).
     * Transação: apaga tudo e reinsere a lista nova.
     */
    async setBranches(userId, branchIds) {
        const client = await db.getClient();
        try {
            await client.query('BEGIN');
            await client.query(`DELETE FROM db_user_branch WHERE user_id = $1`, [userId]);
            for (const branchId of branchIds) {
                await client.query(
                    `INSERT INTO db_user_branch (user_id, branch_id) VALUES ($1, $2)
                     ON CONFLICT DO NOTHING`,
                    [userId, branchId]
                );
            }
            await client.query('COMMIT');
        } catch (err) {
            await client.query('ROLLBACK');
            throw err;
        } finally {
            client.release();
        }
        return this.listBranchIds(userId);
    }
};

module.exports = UserBranchModel;
