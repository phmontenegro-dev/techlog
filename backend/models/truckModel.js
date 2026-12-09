// ============================================================================
// models/truckModel.js
// Caminhões (db_truck).
// ============================================================================
const db = require('../config/database');

// Normaliza placa: sobe pra maiúscula, tira espaços e traços/espaços
// Aceita AAA0000 (antigo) e AAA0A00 (Mercosul).
function normalizePlate(plate) {
    return String(plate || '').toUpperCase().replace(/[\s-]/g, '');
}

const TruckModel = {

    async list({ includeInactive = false, plateLike = null,
                 limit = 500, offset = 0 } = {}) {
        const { rows } = await db.query(
            `SELECT id, truck_plate, truck_driver, truck_model, truck_capacity,
                    active, created_at, updated_at
               FROM db_truck
              WHERE ($1 OR active = TRUE)
                AND ($2::text IS NULL OR truck_plate ILIKE '%' || $2 || '%')
              ORDER BY truck_plate
              LIMIT $3 OFFSET $4`,
            [includeInactive, plateLike, limit, offset]
        );
        return rows;
    },

    async findById(id) {
        const { rows } = await db.query(
            `SELECT id, truck_plate, truck_driver, truck_model, truck_capacity,
                    active, created_at, updated_at
               FROM db_truck WHERE id = $1 LIMIT 1`,
            [id]
        );
        return rows[0] || null;
    },

    async findByPlate(plate) {
        const { rows } = await db.query(
            `SELECT id FROM db_truck WHERE truck_plate = $1 LIMIT 1`,
            [normalizePlate(plate)]
        );
        return rows[0] || null;
    },

    async create({ truck_plate, truck_driver = null,
                    truck_model = null, truck_capacity = null }) {
        const { rows } = await db.query(
            `INSERT INTO db_truck
                (truck_plate, truck_driver, truck_model, truck_capacity)
             VALUES ($1, $2, $3, $4)
             RETURNING id, truck_plate, truck_driver, truck_model,
                       truck_capacity, active, created_at`,
            [normalizePlate(truck_plate), truck_driver, truck_model, truck_capacity]
        );
        return rows[0];
    },

    /**
     * Placa é imutável — se precisar trocar, cadastra outro e desativa esse.
     */
    async update(id, patch) {
        const allowed = ['truck_driver', 'truck_model', 'truck_capacity', 'active'];
        const sets = [];
        const vals = [];
        let i = 1;
        for (const k of allowed) {
            if (patch[k] !== undefined) { sets.push(`${k} = $${i++}`); vals.push(patch[k]); }
        }
        if (sets.length === 0) return await this.findById(id);
        vals.push(id);
        const { rows } = await db.query(
            `UPDATE db_truck SET ${sets.join(', ')} WHERE id = $${i}
             RETURNING id, truck_plate, truck_driver, truck_model,
                       truck_capacity, active, created_at, updated_at`,
            vals
        );
        return rows[0] || null;
    },

    async deactivate(id) {
        const { rowCount } = await db.query(
            `UPDATE db_truck SET active = FALSE WHERE id = $1`, [id]
        );
        return rowCount === 1;
    },

    normalizePlate
};

module.exports = TruckModel;
