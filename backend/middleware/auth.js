// ============================================================================
// middleware/auth.js
// verifyToken:  garante que a request tem um JWT válido
// requireRole: garante que o usuário tem uma das roles aceitas
// ============================================================================
const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'CHANGE_ME_IN_PRODUCTION';

/**
 * Extrai o token do header Authorization: "Bearer <token>".
 * Retorna null se não encontrar.
 */
function extractToken(req) {
    const auth = req.headers.authorization || '';
    const match = auth.match(/^Bearer\s+(.+)$/i);
    return match ? match[1] : null;
}

const authMiddleware = {

    /**
     * Valida o token e coloca o payload em req.user.
     * Diferencia motivo do 401 pra facilitar debug no frontend:
     *   - missing_token: não veio header
     *   - invalid_token: assinatura errada / corrompido
     *   - expired_token: passou do prazo
     */
    verifyToken(req, res, next) {
        const token = extractToken(req);
        if (!token) {
            return res.status(401).json({
                error: 'Token não fornecido.',
                code:  'missing_token'
            });
        }

        try {
            const payload = jwt.verify(token, JWT_SECRET);
            req.user = payload;   // { userId, email, name, role, iat, exp }
            return next();
        } catch (err) {
            if (err.name === 'TokenExpiredError') {
                return res.status(401).json({
                    error: 'Sessão expirada. Faça login novamente.',
                    code:  'expired_token'
                });
            }
            return res.status(401).json({
                error: 'Token inválido.',
                code:  'invalid_token'
            });
        }
    },

    /**
     * Uso: router.get('/x', verifyToken, requireRole(['Administrador']), handler)
     * Deve vir DEPOIS de verifyToken.
     */
    requireRole(roles) {
        const allowed = Array.isArray(roles) ? roles : [roles];
        return (req, res, next) => {
            if (!req.user) {
                return res.status(401).json({ error: 'Não autenticado.' });
            }
            if (!allowed.includes(req.user.role)) {
                return res.status(403).json({
                    error: 'Você não tem permissão para esta ação.',
                    required_role: allowed,
                    your_role: req.user.role
                });
            }
            return next();
        };
    }
};

module.exports = authMiddleware;
