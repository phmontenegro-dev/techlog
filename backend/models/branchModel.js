// ============================================================================
// models/branchModel.js
// Acesso à tabela db_branch (filiais/plantas).
// ============================================================================
const db = require('../config/database');

const BranchModel = {

    /**
     * Lista filiais. Por padrão só as ativas (que é o que os selects
     * do frontend querem 99% do tempo).
     */
    async list({ includeInactive = false, limit = 500, offset = 0 } = {}) {
        const { rows } = await db.query(
            `SELECT id, branch_code, branch_name, branch_doc,
                    protheus_code, plant_address, active,
                    created_at, updated_at
               FROM db_branch
              WHERE ($1 OR active = TRUE)
              ORDER BY branch_name
              LIMIT $2 OFFSET $3`,
            [includeInactive, limit, offset]
        );
        return rows;
    },

    async findById(id) {
        const { rows } = await db.query(
            `SELECT id, branch_code, branch_name, branch_doc,
                    protheus_code, plant_address, active,
                    created_at, updated_at
               FROM db_branch WHERE id = $1 LIMIT 1`,
            [id]
        );
        return rows[0] || null;
    },

    async findByCode(code) {
        const { rows } = await db.query(
            `SELECT id FROM db_branch WHERE branch_code = $1 LIMIT 1`,
            [code]
        );
        return rows[0] || null;
    },

    async create({ branch_code, branch_name, branch_doc = null,
                    protheus_code = null, plant_address = null }) {
        const { rows } = await db.query(
            `INSERT INTO db_branch
                (branch_code, branch_name, branch_doc, protheus_code, plant_address)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING id, branch_code, branch_name, branch_doc,
                       protheus_code, plant_address, active, created_at`,
            [branch_code, branch_name, branch_doc, protheus_code, plant_address]
        );
        return rows[0];
    },

    /**
     * Update parcial. branch_code é IMUTÁVEL — se precisar mudar, cadastra
     * outra e desativa a antiga (senão os relacionamentos históricos ficam
     * confusos).
     */
    async update(id, patch) {
        const allowed = ['branch_name', 'branch_doc', 'protheus_code',
                         'plant_address', 'active'];
        const sets = [];
        const vals = [];
        let i = 1;
        for (const k of allowed) {
            if (patch[k] !== undefined) { sets.push(`${k} = $${i++}`); vals.push(patch[k]); }
        }
        if (sets.length === 0) return await this.findById(id);
        vals.push(id);
        const { rows } = await db.query(
            `UPDATE db_branch SET ${sets.join(', ')} WHERE id = $${i}
             RETURNING id, branch_code, branch_name, branch_doc,
                       protheus_code, plant_address, active,
                       created_at, updated_at`,
            vals
        );
        return rows[0] || null;
    },

    async deactivate(id) {
        const { rowCount } = await db.query(
            `UPDATE db_branch SET active = FALSE WHERE id = $1`, [id]
        );
        return rowCount === 1;
    }
};

module.exports = BranchModel;
