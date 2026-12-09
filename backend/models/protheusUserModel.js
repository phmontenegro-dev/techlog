// ============================================================================
// models/protheusUserModel.js
// Leitura da tabela db_sys (espelho local de SYS_USR do Protheus).
// ============================================================================
//
// Fonte de verdade: o job protheusSyncService copia SYS_USR do Oracle pra
// cá periodicamente. Nunca escreva em db_sys via aplicação — a próxima
// sync sobrescreve.
// ============================================================================
const db = require('../config/database');

const ProtheusUserModel = {

    /**
     * Busca por login (usr_codigo). Case-insensitive e ignora espaços em
     * volta — o Protheus costuma vir com CHAR padded, e mesmo com o TRIM
     * na sync, um espaço a mais no cadastro atrapalha a comparação.
     */
    async findByCodigo(login) {
        const { rows } = await db.query(
            `SELECT usr_id, usr_codigo, usr_nome, usr_email, synced_at
               FROM db_sys
              WHERE LOWER(TRIM(usr_codigo)) = LOWER(TRIM($1))
              LIMIT 1`,
            [login]
        );
        return rows[0] || null;
    },

    /**
     * Busca por USR_ID. Útil para saber quem é dono de um id_totvs
     * salvo em db_user.
     */
    async findById(usrId) {
        const { rows } = await db.query(
            `SELECT usr_id, usr_codigo, usr_nome, usr_email, synced_at
               FROM db_sys
              WHERE usr_id = $1
              LIMIT 1`,
            [usrId]
        );
        return rows[0] || null;
    },

    /**
     * Busca livre por parte do código ou nome — usado no autocomplete
     * do formulário "Criar Usuário" no frontend.
     */
    async search(term, limit = 20) {
        const like = `%${term}%`;
        const { rows } = await db.query(
            `SELECT usr_id, usr_codigo, usr_nome, usr_email
               FROM db_sys
              WHERE usr_codigo ILIKE $1 OR usr_nome ILIKE $1
              ORDER BY usr_codigo
              LIMIT $2`,
            [like, limit]
        );
        return rows;
    }
};

module.exports = ProtheusUserModel;
