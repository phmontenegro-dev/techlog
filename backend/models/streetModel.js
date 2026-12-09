// ============================================================================
// models/streetModel.js
// Faixas físicas dentro de uma filial (db_street).
// ============================================================================
const db = require('../config/database');

const StreetModel = {

    /**
     * Lista faixas com JOIN pro nome da filial (útil pro frontend não
     * precisar de outra request pra mostrar).
     */
    async list({ branchId = null, includeInactive = false,
                 limit = 500, offset = 0 } = {}) {
        const { rows } = await db.query(
            `SELECT s.id, s.branch_id, s.street_name, s.zone, s.active,
                    s.created_at, s.updated_at,
                    b.branch_name, b.branch_code
               FROM db_street s
               JOIN db_branch b ON b.id = s.branch_id
              WHERE ($1 OR s.active = TRUE)
                AND ($2::bigint IS NULL OR s.branch_id = $2)
              ORDER BY b.branch_name, s.street_name
              LIMIT $3 OFFSET $4`,
            [includeInactive, branchId, limit, offset]
        );
        return rows;
    },

    async findById(id) {
        const { rows } = await db.query(
            `SELECT s.id, s.branch_id, s.street_name, s.zone, s.active,
                    s.created_at, s.updated_at,
                    b.branch_name, b.branch_code
               FROM db_street s
               JOIN db_branch b ON b.id = s.branch_id
              WHERE s.id = $1 LIMIT 1`,
            [id]
        );
        return rows[0] || null;
    },

    /**
     * Verifica se já existe faixa com esse nome NA mesma filial
     * (uq_street_per_branch no schema).
     */
    async findByNameInBranch(branchId, streetName) {
        const { rows } = await db.query(
            `SELECT id FROM db_street
              WHERE branch_id = $1 AND LOWER(street_name) = LOWER($2)
              LIMIT 1`,
            [branchId, streetName]
        );
        return rows[0] || null;
    },

    async create({ branch_id, street_name, zone = null }) {
        const { rows } = await db.query(
            `INSERT INTO db_street (branch_id, street_name, zone)
             VALUES ($1, $2, $3)
             RETURNING id, branch_id, street_name, zone, active, created_at`,
            [branch_id, street_name, zone]
        );
        return rows[0];
    },

    /**
     * street_name pode ser alterado. branch_id NÃO — trocar de filial
     * confundiria os logs de movimento. Se precisar mudar, cadastra
     * outra e desativa a antiga.
     */
    async update(id, patch) {
        const allowed = ['street_name', 'zone', 'active'];
        const sets = [];
        const vals = [];
        let i = 1;
        for (const k of allowed) {
            if (patch[k] !== undefined) { sets.push(`${k} = $${i++}`); vals.push(patch[k]); }
        }
        if (sets.length === 0) return await this.findById(id);
        vals.push(id);
        const { rows } = await db.query(
            `UPDATE db_street SET ${sets.join(', ')} WHERE id = $${i}
             RETURNING id, branch_id, street_name, zone, active, created_at, updated_at`,
            vals
        );
        return rows[0] || null;
    },

    async deactivate(id) {
        const { rowCount } = await db.query(
            `UPDATE db_street SET active = FALSE WHERE id = $1`, [id]
        );
        return rowCount === 1;
    }
};

module.exports = StreetModel;
