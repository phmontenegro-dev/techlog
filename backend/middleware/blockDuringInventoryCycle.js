// ============================================================================
// middleware/blockDuringInventoryCycle.js
//
// Bloqueia operações (Endereçamento, Movimentação, Separação, Expedição)
// em faixas de filiais que estão com ciclo de inventário ativo.
//
// Como usar:
//
//   router.post('/addressing',
//               blockDuringInventoryCycle({ streetIdFrom: 'body.street_id' }),
//               addressingCtrl.create);
//
//   router.post('/movement',
//               blockDuringInventoryCycle({
//                   streetIdFrom: ['body.street_destination_id', 'body.street_origin_id']
//               }),
//               movementCtrl.create);
//
// Resolve o(s) street_id da requisição (body/params/query), descobre a(s)
// filial(is) alcançadas, e se qualquer uma tiver ciclo active, devolve
// 423 Locked. O operador vê mensagem clara e a UI consegue reagir (desabilitar
// botão, mostrar banner).
//
// NÃO bloqueia leituras (contagem de inventário) — essas SÃO o inventário.
// Só operações de movimentação física do estoque.
// ============================================================================
const db = require('../config/database');

/**
 * Retorna um valor de `obj` navegando por uma chave aninhada "body.foo.bar".
 */
function dig(req, path) {
    const parts = path.split('.');
    let cur = req;
    for (const p of parts) {
        if (cur == null) return undefined;
        cur = cur[p];
    }
    return cur;
}

/**
 * Retorna uma Promise<Set<number>> com branch_ids que estão com ciclo active
 * AGORA, pra os street_ids dados. Query única.
 */
async function findBlockingBranches(streetIds) {
    if (!streetIds.length) return new Set();
    const { rows } = await db.query(
        `SELECT DISTINCT s.branch_id
           FROM db_street s
           JOIN tdb_inventory_cycle c ON c.branch_id = s.branch_id
          WHERE s.id = ANY($1::bigint[])
            AND c.status = 'active'`,
        [streetIds]
    );
    return new Set(rows.map(r => Number(r.branch_id)));
}

/**
 * Factory. Opções:
 *   - streetIdFrom: string ou array de strings — caminhos no request pra
 *     extrair street_id(s). Ex: 'body.street_id', 'params.id'.
 *     Pode ser array pra operações com múltiplas faixas (movimentação
 *     origem + destino).
 */
function blockDuringInventoryCycle({ streetIdFrom } = {}) {
    if (!streetIdFrom) {
        throw new Error('blockDuringInventoryCycle: streetIdFrom é obrigatório.');
    }
    const paths = Array.isArray(streetIdFrom) ? streetIdFrom : [streetIdFrom];

    return async function middleware(req, res, next) {
        try {
            const ids = [];
            for (const p of paths) {
                const v = dig(req, p);
                if (v != null && v !== '') ids.push(Number(v));
            }
            if (ids.length === 0) return next();   // sem street_id → nada a bloquear

            const blockingBranches = await findBlockingBranches(ids);
            if (blockingBranches.size === 0) return next();

            // Pega o nome das filiais bloqueadas pra mensagem amigável
            const { rows: brRows } = await db.query(
                `SELECT branch_name FROM db_branch WHERE id = ANY($1::bigint[])`,
                [[...blockingBranches]]
            );
            const names = brRows.map(r => r.branch_name).join(', ');

            return res.status(423).json({
                error: `Operação bloqueada — inventário em andamento na filial ${names}.`,
                code: 'operation_blocked_by_inventory',
                blocked_branches: [...blockingBranches]
            });
        } catch (err) {
            console.error('[blockDuringInventoryCycle]', err);
            // Não bloqueia por falha interna — deixa a request seguir e
            // o controller decide. Não queremos que um bug aqui derrube
            // operações legítimas.
            return next();
        }
    };
}

module.exports = blockDuringInventoryCycle;
