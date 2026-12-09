// ============================================================================
// models/machineModel.js
// Máquinas de produção (db_machine). Estrutura idêntica a streetModel.
// ============================================================================
const db = require('../config/database');

const MachineModel = {

    async list({ branchId = null, includeInactive = false,
                 limit = 500, offset = 0 } = {}) {
        const { rows } = await db.query(
            `SELECT m.id, m.branch_id, m.machine_name, m.active,
                    m.created_at, m.updated_at,
                    b.branch_name, b.branch_code
               FROM db_machine m
               JOIN db_branch  b ON b.id = m.branch_id
              WHERE ($1 OR m.active = TRUE)
                AND ($2::bigint IS NULL OR m.branch_id = $2)
              ORDER BY b.branch_name, m.machine_name
              LIMIT $3 OFFSET $4`,
            [includeInactive, branchId, limit, offset]
        );
        return rows;
    },

    async findById(id) {
        const { rows } = await db.query(
            `SELECT m.id, m.branch_id, m.machine_name, m.active,
                    m.created_at, m.updated_at,
                    b.branch_name, b.branch_code
               FROM db_machine m
               JOIN db_branch  b ON b.id = m.branch_id
              WHERE m.id = $1 LIMIT 1`,
            [id]
        );
        return rows[0] || null;
    },

    async findByNameInBranch(branchId, machineName) {
        const { rows } = await db.query(
            `SELECT id FROM db_machine
              WHERE branch_id = $1 AND LOWER(machine_name) = LOWER($2)
              LIMIT 1`,
            [branchId, machineName]
        );
        return rows[0] || null;
    },

    async create({ branch_id, machine_name }) {
        const { rows } = await db.query(
            `INSERT INTO db_machine (branch_id, machine_name)
             VALUES ($1, $2)
             RETURNING id, branch_id, machine_name, active, created_at`,
            [branch_id, machine_name]
        );
        return rows[0];
    },

    async update(id, patch) {
        const allowed = ['machine_name', 'active'];
        const sets = [];
        const vals = [];
        let i = 1;
        for (const k of allowed) {
            if (patch[k] !== undefined) { sets.push(`${k} = $${i++}`); vals.push(patch[k]); }
        }
        if (sets.length === 0) return await this.findById(id);
        vals.push(id);
        const { rows } = await db.query(
            `UPDATE db_machine SET ${sets.join(', ')} WHERE id = $${i}
             RETURNING id, branch_id, machine_name, active, created_at, updated_at`,
            vals
        );
        return rows[0] || null;
    },

    async deactivate(id) {
        const { rowCount } = await db.query(
            `UPDATE db_machine SET active = FALSE WHERE id = $1`, [id]
        );
        return rowCount === 1;
    }
};

module.exports = MachineModel;
