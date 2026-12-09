// ============================================================================
// utils/audit.js
//
// Wrapper de melhor esforço pro log de auditoria. Nunca deixa uma falha de
// log derrubar a operação principal — só registra no console e segue.
// Controllers chamam `await logAudit(req, {...})` sem se preocupar com
// try/catch repetido.
// ============================================================================
const AuditLogModel = require('../models/auditLogModel');

async function logAudit(req, { action, entityType, entityId, label }) {
    try {
        await AuditLogModel.log({
            userId: req.user?.userId || null,
            action, entityType, entityId, label
        });
    } catch (err) {
        console.error('[audit.log] falhou (não bloqueante):', err.message);
    }
}

module.exports = { logAudit };
