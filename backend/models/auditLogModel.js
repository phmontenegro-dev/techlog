// ============================================================================
// models/auditLogModel.js
//
// Trilha de auditoria — melhor esforço. Se o log falhar por qualquer razão,
// isso NUNCA deve derrubar a operação principal (criar/editar/excluir um
// cadastro é mais importante que registrar que aconteceu). Por isso o
// helper `log()` é chamado com try/catch nos controllers, nunca com await
// que propaga erro.
// ============================================================================
const db = require('../config/database');

const AuditLogModel = {

    async log({ userId, action, entityType, entityId, label = null }) {
        await db.query(
            `INSERT INTO db_audit_log (user_id, action, entity_type, entity_id, entity_label)
             VALUES ($1, $2, $3, $4, $5)`,
            [userId, action, entityType, entityId, label]
        );
    },

    async list({ entityType = null, action = null, from = null, to = null, limit = 100 } = {}) {
        const conds  = [];
        const params = [];
        if (entityType) { params.push(entityType); conds.push(`a.entity_type = $${params.length}`); }
        if (action)     { params.push(action);     conds.push(`a.action = $${params.length}`); }
        if (from)       { params.push(from);       conds.push(`a.created_at >= $${params.length}`); }
        if (to)         { params.push(to);         conds.push(`a.created_at <= $${params.length}`); }
        const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
        params.push(Math.min(Number(limit) || 100, 500));

        const { rows } = await db.query(
            `SELECT a.id, a.action, a.entity_type, a.entity_id, a.entity_label, a.created_at,
                    u.user_name
               FROM db_audit_log a
          LEFT JOIN db_user u ON u.id = a.user_id
             ${where}
              ORDER BY a.created_at DESC
              LIMIT $${params.length}`,
            params
        );
        return rows;
    }
};

module.exports = AuditLogModel;
