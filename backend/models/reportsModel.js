// ============================================================================
// models/reportsModel.js
//
// Dois relatórios gerais:
//   - movements: extrato completo do db_movement_log, com filtros
//   - currentStock: posição atual (v_current_stock), com filtros
// ============================================================================
const db = require('../config/database');

const ALL_MOV_TYPES = ['ENDERECAMENTO', 'RECEBIMENTO', 'MOVIMENTACAO', 'SEPARACAO', 'EXPEDICAO', 'INVENTARIO'];

const ReportsModel = {

    async movements({ branchId = null, movType = null, product = null, batch = null,
                       from = null, to = null, limit = 500 } = {}) {
        const conds  = [];
        const params = [];
        if (branchId) { params.push(branchId); conds.push(`m.branch_id = $${params.length}`); }
        if (movType && ALL_MOV_TYPES.includes(movType)) {
            params.push(movType); conds.push(`m.mov_type = $${params.length}`);
        }
        if (product) { params.push(`%${product}%`); conds.push(`m.product ILIKE $${params.length}`); }
        if (batch)   { params.push(`%${batch}%`);   conds.push(`m.batch ILIKE $${params.length}`); }
        if (from)    { params.push(from); conds.push(`m.created_at >= $${params.length}`); }
        if (to)      { params.push(to);   conds.push(`m.created_at <= $${params.length}`); }
        const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
        params.push(Math.min(Number(limit) || 500, 2000));

        const { rows } = await db.query(
            `SELECT m.id, m.created_at, m.mov_type, m.product, m.batch, m.quantity,
                    b.branch_name,
                    so.street_name AS street_origin, sd.street_name AS street_destination,
                    mc.machine_name, t.truck_plate,
                    u.user_name,
                    sb8.unit
               FROM db_movement_log m
               JOIN db_branch b ON b.id = m.branch_id
               JOIN db_user   u ON u.id = m.user_id
          LEFT JOIN db_street  so ON so.id = m.street_origin_id
          LEFT JOIN db_street  sd ON sd.id = m.street_destination_id
          LEFT JOIN db_machine mc ON mc.id = m.machine_id
          LEFT JOIN db_truck   t  ON t.id  = m.truck_id
          LEFT JOIN LATERAL (
                SELECT unit FROM db_sb8
                 WHERE b8_produto = m.product AND unit IS NOT NULL
                 LIMIT 1
          ) sb8 ON TRUE
             ${where}
              ORDER BY m.created_at DESC
              LIMIT $${params.length}`,
            params
        );
        return rows;
    },

    async currentStock({ branchId = null, product = null, batch = null, limit = 500 } = {}) {
        const conds  = [];
        const params = [];
        if (branchId) { params.push(branchId); conds.push(`v.branch_id = $${params.length}`); }
        if (product)  { params.push(`%${product}%`); conds.push(`v.product ILIKE $${params.length}`); }
        if (batch)    { params.push(`%${batch}%`);   conds.push(`v.batch ILIKE $${params.length}`); }
        const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
        params.push(Math.min(Number(limit) || 500, 2000));

        const { rows } = await db.query(
            `SELECT v.product, v.batch, v.quantity, v.moved_at,
                    b.branch_name, s.street_name, s.zone,
                    u.user_name AS last_moved_by,
                    sb8.unit
               FROM v_current_stock v
               JOIN db_branch b ON b.id = v.branch_id
          LEFT JOIN db_street s ON s.id = v.street_destination_id
          LEFT JOIN db_user   u ON u.id = v.user_id
          LEFT JOIN LATERAL (
                SELECT unit FROM db_sb8
                 WHERE b8_produto = v.product AND unit IS NOT NULL
                 LIMIT 1
          ) sb8 ON TRUE
             ${where}
              ORDER BY b.branch_name, s.street_name, v.product
              LIMIT $${params.length}`,
            params
        );
        return rows;
    },

    /**
     * Consulta por lote — busca parcial (ILIKE), sempre no último evento
     * conhecido (v_latest_movement, SEM filtrar por street_destination_id).
     * Isso permite responder "onde está / o que aconteceu por último com
     * esse lote" mesmo pra lotes que já saíram (separação/expedição) —
     * rastreabilidade completa, não só o que ainda está em estoque.
     */
    async lotLookup({ branchId, batch, limit = 20 } = {}) {
        const { rows } = await db.query(
            `SELECT m.batch, m.product, m.mov_type, m.quantity, m.moved_at,
                    s.street_name, s.zone,
                    u.user_name AS last_moved_by,
                    sb8.unit
               FROM v_latest_movement m
          LEFT JOIN db_street s ON s.id = m.street_destination_id
          LEFT JOIN db_user   u ON u.id = m.user_id
          LEFT JOIN LATERAL (
                SELECT unit FROM db_sb8
                 WHERE b8_produto = m.product AND unit IS NOT NULL
                 LIMIT 1
          ) sb8 ON TRUE
              WHERE m.branch_id = $1 AND m.batch ILIKE $2
              ORDER BY m.moved_at DESC
              LIMIT $3`,
            [branchId, `%${batch}%`, Math.min(Number(limit) || 20, 100)]
        );
        return rows;
    },

    /**
     * Consulta por faixa — lotes atualmente posicionados ali (estoque
     * corrente, não histórico).
     */
    async streetLots({ streetId } = {}) {
        const { rows } = await db.query(
            `SELECT v.product, v.batch, v.quantity, v.moved_at,
                    u.user_name AS last_moved_by,
                    sb8.unit
               FROM v_current_stock v
          LEFT JOIN db_user u ON u.id = v.user_id
          LEFT JOIN LATERAL (
                SELECT unit FROM db_sb8
                 WHERE b8_produto = v.product AND unit IS NOT NULL
                 LIMIT 1
          ) sb8 ON TRUE
              WHERE v.street_destination_id = $1
              ORDER BY v.product, v.batch`,
            [streetId]
        );
        return rows;
    },

    /**
     * Busca de produto por descrição/código (ILIKE) contra db_sb1. Usada
     * pela nova tela "Consultar produto" no módulo de relatórios.
     *
     * Estratégia: ILIKE em desc_produto E cod_produto (uma query, dois
     * OR). Os índices trigram (desc_produto) e btree (cod_produto) da
     * migração 014 sustentam a busca. Limite generoso pra deixar o
     * frontend paginar/filtrar visualmente se precisar.
     */
    async productLookup({ q, limit = 50 } = {}) {
        const query = String(q || '').trim();
        if (query.length < 2) {
            // Menos de 2 chars daria resultado gigantesco — devolve vazio.
            return [];
        }
        const wildcard = `%${query}%`;
        const { rows } = await db.query(
            `SELECT id, cod_produto, desc_produto, un_produto,
                    cntr_endereco, cntr_lote, synced_at
               FROM db_sb1
              WHERE desc_produto ILIKE $1
                 OR cod_produto  ILIKE $1
              ORDER BY
                    -- match exato em código primeiro; depois códigos
                    -- que começam com o termo; depois o resto por descrição
                    (cod_produto = $2) DESC,
                    (cod_produto ILIKE $3) DESC,
                    desc_produto
              LIMIT $4`,
            [wildcard, query, `${query}%`, Math.min(Number(limit) || 50, 200)]
        );
        return rows;
    },

    /**
     * Lista todos os usuários com sessão "ativa" (heartbeat recente) +
     * quantidade de lotes bipados por eles nas últimas 24h.
     *
     * Regras:
     *  - "Ativo" = last_seen_at > NOW() - 5 min (heartbeat de 2min com
     *    tolerância de ~3x pra evitar flicker por perda de ping).
     *  - "Lotes bipados 24h" = COUNT em tdb_inventory_count_item onde
     *    created_at > NOW() - 24h. Considera itens de sessões ainda
     *    in_progress ou já finalizadas — o que interessa é o bip
     *    físico, não o estado da sessão.
     *  - LEFT JOIN com contagem: usuário sem bip aparece com 0.
     */
    async activeUsers() {
        const { rows } = await db.query(
            `SELECT u.id,
                    u.user_totvs,
                    u.user_name,
                    u.user_role,
                    u.last_login_at,
                    u.last_seen_at,
                    EXTRACT(EPOCH FROM (NOW() - u.last_seen_at))::int AS segundos_desde_ping,
                    COALESCE(stats.lotes_24h, 0)                       AS lotes_bipados_24h,
                    stats.ultima_leitura
               FROM db_user u
          LEFT JOIN LATERAL (
                SELECT COUNT(*)         AS lotes_24h,
                       MAX(created_at)  AS ultima_leitura
                  FROM tdb_inventory_count_item i
                  JOIN tdb_inventory_count c ON c.id = i.count_id
                 WHERE c.user_id = u.id
                   AND i.created_at > NOW() - INTERVAL '24 hours'
          ) stats ON TRUE
              WHERE u.active = TRUE
                AND u.last_seen_at > NOW() - INTERVAL '5 minutes'
              ORDER BY u.last_seen_at DESC`,
            []
        );
        return rows;
    }
};

module.exports = ReportsModel;
