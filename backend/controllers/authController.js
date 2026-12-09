// ============================================================================
// controllers/authController.js
// Login por nome.sobrenome (user_totvs), não mais por email.
// ============================================================================
const jwt       = require('jsonwebtoken');
const UserModel = require('../models/userModel');

const JWT_SECRET     = process.env.JWT_SECRET || 'CHANGE_ME_IN_PRODUCTION';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '8h';

function buildTokenPayload(user) {
    return {
        userId: user.id,
        login:  user.user_totvs,   // nome.sobrenome
        name:   user.user_name,
        role:   user.user_role
    };
}

const authController = {

    /**
     * POST /api/auth/login
     * Body: { login, password }
     *   - "login" é o nome.sobrenome do usuário no Techlog.
     *   - Não valida db_sys aqui; login é rápido e desacoplado da sync.
     *     A validação com Protheus acontece só no CADASTRO do usuário.
     */
    async login(req, res) {
        try {
            const { login, password } = req.body || {};

            if (!login || !password) {
                return res.status(400).json({
                    error: 'Login e senha são obrigatórios.'
                });
            }

            const user = await UserModel.findByLogin(login);

            // Mensagem genérica de propósito (não vaza se o login existe).
            if (!user) {
                return res.status(401).json({ error: 'Credenciais inválidas.' });
            }
            if (!user.active) {
                return res.status(403).json({
                    error: 'Usuário inativo. Contate o administrador.'
                });
            }

            const ok = await UserModel.verifyPassword(password, user.password_hash);
            if (!ok) {
                return res.status(401).json({ error: 'Credenciais inválidas.' });
            }

            const payload = buildTokenPayload(user);
            const token   = jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
            await UserModel.touchLastLogin(user.id);
            await UserModel.touchLastSeen(user.id);

            return res.json({
                token,
                user: {
                    id:    user.id,
                    login: user.user_totvs,
                    name:  user.user_name,
                    email: user.user_email,
                    role:  user.user_role
                }
            });
        } catch (err) {
            console.error('[auth.login]', err);
            return res.status(500).json({ error: 'Erro interno no login.' });
        }
    },

    /**
     * GET /api/auth/me
     */
    async me(req, res) {
        try {
            const user = await UserModel.findById(req.user.userId);
            if (!user)          return res.status(404).json({ error: 'Usuário não encontrado.' });
            if (!user.active)   return res.status(403).json({ error: 'Usuário inativo.' });
            return res.json({ user });
        } catch (err) {
            console.error('[auth.me]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * POST /api/auth/change-password
     * Body: { currentPassword, newPassword }
     */
    async changePassword(req, res) {
        try {
            const { currentPassword, newPassword } = req.body || {};
            if (!currentPassword || !newPassword) {
                return res.status(400).json({
                    error: 'Senha atual e nova senha são obrigatórias.'
                });
            }
            if (newPassword.length < 6) {
                return res.status(400).json({
                    error: 'A nova senha deve ter ao menos 6 caracteres.'
                });
            }

            const user = await UserModel.findByLogin(req.user.login);
            if (!user || !user.active) {
                return res.status(403).json({ error: 'Usuário não pode trocar senha.' });
            }

            const ok = await UserModel.verifyPassword(currentPassword, user.password_hash);
            if (!ok) return res.status(401).json({ error: 'Senha atual incorreta.' });

            await UserModel.changePassword(user.id, newPassword);
            return res.json({ message: 'Senha alterada com sucesso.' });
        } catch (err) {
            console.error('[auth.changePassword]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * POST /api/auth/verify
     */
    async verify(req, res) {
        return res.json({ valid: true, user: req.user });
    },

    /**
     * POST /api/auth/heartbeat
     *
     * Chamado periodicamente pelo frontend (a cada 2 min) enquanto a aba
     * está aberta. Só atualiza last_seen_at — mantém o sistema sabendo
     * quem tem sessão ativa. Não devolve nada pesado, response mínimo.
     *
     * Se o token expirou/inválido, verifyToken já responde 401 antes de
     * chegar aqui — nesse caso o frontend deve parar de pingar e mandar
     * o usuário pra tela de login.
     */
    async heartbeat(req, res) {
        try {
            await UserModel.touchLastSeen(req.user.userId);
            return res.json({ ok: true, ts: Date.now() });
        } catch (err) {
            console.error('[auth.heartbeat]', err);
            return res.status(500).json({ ok: false });
        }
    }
};

module.exports = authController;
