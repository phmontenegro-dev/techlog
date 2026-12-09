// ============================================================================
// models/gerencialModel.js
//
// Consultas pra Indicadores e Ocupação. Tudo derivado de db_movement_log
// (fonte única de verdade) via as views v_latest_movement/v_current_stock
// (migration 010). Isso garante que a posição "atual" de um lote reflete
// TUDO que já aconteceu com ele — endereçamento, movimentação, separação,
// expedição e inventário — sem precisar manter um saldo redundante.
// ============================================================================
const db = require('../config/database');

const MOVING_TYPES = ['RECEBIMENTO', 'MOVIMENTACAO', 'EXPEDICAO', 'SEPARACAO'];

const GerencialModel = {

    async kpis({ days = 30, branchId = null } = {}) {
        const branchFilter = branchId ? 'AND branch_id = $2' : '';
        const stockBranchFilter = branchId ? 'AND branch_id = $1' : '';
        const params = branchId ? [days, branchId] : [days];
        const stockParams = branchId ? [branchId] : [];

        // Contadores por tipo no período
        const { rows: [counts] } = await db.query(
            `SELECT
                COUNT(*) FILTER (WHERE mov_type = 'MOVIMENTACAO') AS movimentacoes,
                COUNT(*) FILTER (WHERE mov_type = 'RECEBIMENTO')  AS recebimentos,
                COUNT(*) FILTER (WHERE mov_type = 'EXPEDICAO')    AS expedicoes
               FROM db_movement_log
              WHERE created_at >= NOW() - ($1 || ' days')::interval
                ${branchFilter}`,
            params
        );

        // Estoque atual (via view) — total, produtos distintos, faixas ocupadas
        const { rows: [stock] } = await db.query(
            `SELECT COUNT(*) AS lotes_em_estoque,
                    COUNT(DISTINCT product) AS produtos,
                    COUNT(DISTINCT street_destination_id) AS faixas_ocupadas,
                    COALESCE(EXTRACT(EPOCH FROM AVG(NOW() - moved_at)), 0) AS permanencia_seg
               FROM v_current_stock
              WHERE TRUE ${stockBranchFilter}`,
            stockParams
        );

        // Total de faixas ativas (denominador da taxa de ocupação)
        const { rows: [streetTotals] } = await db.query(
            `SELECT COUNT(*) AS total FROM db_street
              WHERE active = TRUE ${branchId ? 'AND branch_id = $1' : ''}`,
            stockParams
        );

        const faixasOcupadas = Number(stock.faixas_ocupadas);
        const faixasTotal    = Number(streetTotals.total);
        const taxaOcupacao   = faixasTotal > 0 ? (faixasOcupadas / faixasTotal) * 100 : 0;

        // Operador mais ativo no período
        const { rows: [topUser] } = await db.query(
            `SELECT u.user_name, COUNT(*) AS n
               FROM db_movement_log m
               JOIN db_user u ON u.id = m.user_id
              WHERE m.created_at >= NOW() - ($1 || ' days')::interval
                ${branchFilter}
              GROUP BY u.user_name
              ORDER BY n DESC
              LIMIT 1`,
            params
        );

        // Usuários ativos (global — não período-dependente)
        const { rows: [activeUsers] } = await db.query(
            `SELECT COUNT(*) AS total FROM db_user WHERE active = TRUE`
        );

        // Faixas cadastradas (mesmo denominador de streetTotals, reaproveita)

        // Movimentações por dia (série completa, preenchendo dias sem dado com 0)
        const { rows: movementsByDay } = await db.query(
            `SELECT gs::date AS day, COALESCE(cnt, 0) AS count
               FROM generate_series(
                        (NOW() - ($1 || ' days')::interval)::date,
                        NOW()::date,
                        interval '1 day'
                    ) gs
          LEFT JOIN (
                    SELECT created_at::date AS d, COUNT(*) AS cnt
                      FROM db_movement_log
                     WHERE created_at >= NOW() - ($1 || ' days')::interval
                       AND mov_type = ANY($${branchId ? 3 : 2})
                       ${branchFilter}
                     GROUP BY d
                 ) x ON x.d = gs::date
              ORDER BY gs`,
            branchId ? [days, branchId, MOVING_TYPES] : [days, MOVING_TYPES]
        );

        // Por tipo (donut)
        const { rows: byType } = await db.query(
            `SELECT mov_type, COUNT(*) AS count
               FROM db_movement_log
              WHERE created_at >= NOW() - ($1 || ' days')::interval
                AND mov_type = ANY($${branchId ? 3 : 2})
                ${branchFilter}
              GROUP BY mov_type
              ORDER BY count DESC`,
            branchId ? [days, branchId, MOVING_TYPES] : [days, MOVING_TYPES]
        );

        // Produtividade por operador (top 8)
        const { rows: productivity } = await db.query(
            `SELECT u.user_name, COUNT(*) AS count
               FROM db_movement_log m
               JOIN db_user u ON u.id = m.user_id
              WHERE m.created_at >= NOW() - ($1 || ' days')::interval
                ${branchFilter}
              GROUP BY u.user_name
              ORDER BY count DESC
              LIMIT 8`,
            params
        );

        // Lotes por produto — estoque atual (top 8)
        const { rows: byProduct } = await db.query(
            `SELECT product, COUNT(*) AS count
               FROM v_current_stock
              WHERE TRUE ${stockBranchFilter}
              GROUP BY product
              ORDER BY count DESC
              LIMIT 8`,
            stockParams
        );

        // Ocupação por filial/armazém — sempre todas, pra comparação (não filtra por branchId)
        const { rows: byBranch } = await db.query(
            `SELECT b.branch_name, COUNT(DISTINCT v.batch_id) AS count
               FROM db_branch b
          LEFT JOIN v_current_stock v ON v.branch_id = b.id
              WHERE b.active = TRUE
              GROUP BY b.branch_name
              ORDER BY count DESC`
        );

        return {
            movimentacoes_periodo: Number(counts.movimentacoes),
            recebimentos:          Number(counts.recebimentos),
            expedicoes:            Number(counts.expedicoes),
            taxa_ocupacao:         Number(taxaOcupacao.toFixed(1)),
            lotes_em_estoque:      Number(stock.lotes_em_estoque),
            permanencia_media:     formatDuration(Number(stock.permanencia_seg)),
            operador_mais_ativo:   topUser?.user_name || null,
            produtos:              Number(stock.produtos),
            faixas:                faixasTotal,
            usuarios_ativos:       Number(activeUsers.total),
            movimentacoes_por_dia: movementsByDay.map(r => ({
                day: r.day, count: Number(r.count)
            })),
            por_tipo: byType.map(r => ({ tipo: r.mov_type, count: Number(r.count) })),
            produtividade_por_operador: productivity.map(r => ({
                operador: r.user_name, count: Number(r.count)
            })),
            lotes_por_produto: byProduct.map(r => ({
                produto: r.product, count: Number(r.count)
            })),
            ocupacao_por_armazem: byBranch.map(r => ({
                armazem: r.branch_name, count: Number(r.count)
            }))
        };
    },

    async occupancy({ branchId } = {}) {
        const { rows: streets } = await db.query(
            `SELECT s.id, s.street_name, s.zone,
                    COUNT(v.batch_id) AS lot_count
               FROM db_street s
          LEFT JOIN v_current_stock v ON v.street_destination_id = s.id
              WHERE s.active = TRUE ${branchId ? 'AND s.branch_id = $1' : ''}
              GROUP BY s.id, s.street_name, s.zone
              ORDER BY s.street_name`,
            branchId ? [branchId] : []
        );

        const total = streets.length;
        const occupied = streets.filter(s => Number(s.lot_count) > 0).length;
        const free = total - occupied;
        const rate = total > 0 ? (occupied / total) * 100 : 0;

        const { rows: [stock] } = await db.query(
            `SELECT COUNT(*) AS lotes_em_estoque FROM v_current_stock
              WHERE TRUE ${branchId ? 'AND branch_id = $1' : ''}`,
            branchId ? [branchId] : []
        );

        return {
            taxa_ocupacao: Number(rate.toFixed(1)),
            faixas_ocupadas: occupied,
            faixas_livres: free,
            faixas_total: total,
            lotes_em_estoque: Number(stock.lotes_em_estoque),
            streets: streets.map(s => ({
                id: s.id, street_name: s.street_name, zone: s.zone,
                lot_count: Number(s.lot_count)
            }))
        };
    }
};

// Formata segundos em "Xd Yh"
function formatDuration(totalSeconds) {
    if (!totalSeconds || totalSeconds <= 0) return '—';
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    if (days === 0) return `${hours}h`;
    return `${days}d ${hours}h`;
}

module.exports = GerencialModel;
