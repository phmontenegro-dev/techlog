// ============================================================================
// models/inventoryReportModel.js
// Relatório Protheus — diferenças entre Techlog contado × SB8 congelado.
// ============================================================================
const db = require('../config/database');

const ReportModel = {

    /**
     * Gera as linhas do relatório. Filtros:
     *   - branchId
     *   - from, to (por applied_at)
     *   - appliedOnly (default true — só o que foi materializado)
     *   - onlyDivergent (só linhas com diff != 0)
     */
    async protheusReport({
        branchId = null,
        from = null, to = null,
        appliedOnly = true,
        onlyDivergent = false
    } = {}) {
        const conds = [];
        const params = [];

        // Lotes excluídos na conferência (final_quantity=0, marcados com a
        // bandeirinha) nunca aparecem no relatório — eles não representam
        // posição física, são só um "não confirmo esse lote aqui" do admin.
        conds.push('c.final_quantity > 0');

        if (appliedOnly) {
            conds.push('c.applied_at IS NOT NULL');
        }
        if (branchId) { params.push(branchId); conds.push(`s.branch_id = $${params.length}`); }
        if (from)     { params.push(from);     conds.push(`c.applied_at >= $${params.length}`); }
        if (to)       { params.push(to);       conds.push(`c.applied_at <= $${params.length}`); }
        if (onlyDivergent) {
            conds.push(`(
                (c.sb8_saldo_snapshot IS NOT NULL AND c.final_quantity <> c.sb8_saldo_snapshot)
                OR (c.sb8_saldo_snapshot IS NULL AND c.final_quantity > 0)
            )`);
        }
        const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

        const { rows } = await db.query(
            `SELECT b.branch_code       AS filial,
                    b.protheus_code     AS filial_protheus,
                    b.branch_name,
                    s.street_name       AS faixa,
                    c.product           AS produto,
                    c.batch             AS lote,
                    sb8u.unit           AS um,
                    c.sb8_saldo_snapshot AS saldo_sb8,
                    c.final_quantity    AS saldo_techlog,
                    (c.final_quantity - COALESCE(c.sb8_saldo_snapshot, 0)) AS diferenca,
                    c.divergence_type,
                    c.without_label,
                    c.conferred_at,
                    c.applied_at,
                    uc.user_name        AS conferido_por,
                    ua.user_name        AS aplicado_por,
                    -- Ordem de leitura por rodada — vem da última sessão
                    -- FINALIZED de cada count_number pra essa faixa. Se o
                    -- lote não foi bipado em determinada rodada, vem NULL.
                    o1.reading_order    AS ordem_c1,
                    o2.reading_order    AS ordem_c2,
                    o3.reading_order    AS ordem_c3,
                    -- Quantidades somadas e usuário por rodada: vêm do SUM
                    -- dos itens bipados pra esse (produto, lote) na sessão
                    -- FINALIZED daquela count_number. Usuário é o que iniciou
                    -- a sessão (ic.user_id). NULL = não foi bipado na rodada.
                    q1.qtd              AS contagem_1,
                    q1.user_name        AS user_contagem_1,
                    q2.qtd              AS contagem_2,
                    q2.user_name        AS user_contagem_2,
                    q3.qtd              AS contagem_3,
                    q3.user_name        AS user_contagem_3
               FROM tdb_inventory_conference c
               JOIN db_street s ON s.id = c.street_id
               JOIN db_branch b ON b.id = s.branch_id
               JOIN db_user  uc ON uc.id = c.conferred_by
          LEFT JOIN db_user  ua ON ua.id = c.applied_by
          LEFT JOIN LATERAL (
                SELECT unit FROM db_sb8
                 WHERE b8_produto = c.product AND unit IS NOT NULL
                 LIMIT 1
          ) sb8u ON TRUE
          LEFT JOIN LATERAL (
                SELECT ROW_NUMBER() OVER (ORDER BY i.created_at, i.id) AS reading_order,
                       i.product, i.batch, ic.count_number
                  FROM tdb_inventory_count ic
                  JOIN tdb_inventory_count_item i ON i.count_id = ic.id
                 WHERE ic.street_id = c.street_id
                   AND ic.count_number = 1
                   AND ic.status = 'finalized'
          ) o1 ON o1.product = c.product AND o1.batch = c.batch
          LEFT JOIN LATERAL (
                SELECT ROW_NUMBER() OVER (ORDER BY i.created_at, i.id) AS reading_order,
                       i.product, i.batch
                  FROM tdb_inventory_count ic
                  JOIN tdb_inventory_count_item i ON i.count_id = ic.id
                 WHERE ic.street_id = c.street_id
                   AND ic.count_number = 2
                   AND ic.status = 'finalized'
          ) o2 ON o2.product = c.product AND o2.batch = c.batch
          LEFT JOIN LATERAL (
                SELECT ROW_NUMBER() OVER (ORDER BY i.created_at, i.id) AS reading_order,
                       i.product, i.batch
                  FROM tdb_inventory_count ic
                  JOIN tdb_inventory_count_item i ON i.count_id = ic.id
                 WHERE ic.street_id = c.street_id
                   AND ic.count_number = 3
                   AND ic.status = 'finalized'
          ) o3 ON o3.product = c.product AND o3.batch = c.batch
          LEFT JOIN LATERAL (
                -- SUM pra tolerar bipagem dupla do mesmo lote na mesma sessão.
                -- user_name vem do operador que abriu a sessão de contagem
                -- (ic.user_id). MAX é só pra satisfazer o agregado sem GROUP BY
                -- — como só há 1 sessão finalized por rodada/faixa, o resultado
                -- é o único user_name presente.
                SELECT SUM(i.quantity)   AS qtd,
                       MAX(u.user_name)  AS user_name
                  FROM tdb_inventory_count ic
                  JOIN tdb_inventory_count_item i ON i.count_id = ic.id
             LEFT JOIN db_user u ON u.id = ic.user_id
                 WHERE ic.street_id   = c.street_id
                   AND ic.count_number = 1
                   AND ic.status       = 'finalized'
                   AND i.product       = c.product
                   AND i.batch         = c.batch
          ) q1 ON TRUE
          LEFT JOIN LATERAL (
                SELECT SUM(i.quantity)   AS qtd,
                       MAX(u.user_name)  AS user_name
                  FROM tdb_inventory_count ic
                  JOIN tdb_inventory_count_item i ON i.count_id = ic.id
             LEFT JOIN db_user u ON u.id = ic.user_id
                 WHERE ic.street_id   = c.street_id
                   AND ic.count_number = 2
                   AND ic.status       = 'finalized'
                   AND i.product       = c.product
                   AND i.batch         = c.batch
          ) q2 ON TRUE
          LEFT JOIN LATERAL (
                SELECT SUM(i.quantity)   AS qtd,
                       MAX(u.user_name)  AS user_name
                  FROM tdb_inventory_count ic
                  JOIN tdb_inventory_count_item i ON i.count_id = ic.id
             LEFT JOIN db_user u ON u.id = ic.user_id
                 WHERE ic.street_id   = c.street_id
                   AND ic.count_number = 3
                   AND ic.status       = 'finalized'
                   AND i.product       = c.product
                   AND i.batch         = c.batch
          ) q3 ON TRUE
               ${where}
              ORDER BY b.branch_code, s.street_name, c.product, c.batch`,
            params
        );

        // Sumário
        const summary = {
            total_items: rows.length,
            matching:      0,
            under_count:   0,   // techlog < sb8 (falta física)
            over_count:    0,   // techlog > sb8 (sobra física)
            not_in_sb8:    0,   // lote sem referência
            total_diff_positive: 0,
            total_diff_negative: 0
        };
        for (const r of rows) {
            const tech = Number(r.saldo_techlog || 0);
            const sb8  = r.saldo_sb8 !== null ? Number(r.saldo_sb8) : null;
            if (sb8 === null) {
                summary.not_in_sb8++;
            } else {
                const d = tech - sb8;
                if (d === 0) summary.matching++;
                else if (d < 0) { summary.under_count++; summary.total_diff_negative += d; }
                else            { summary.over_count++;  summary.total_diff_positive += d; }
            }
        }
        summary.net_diff = summary.total_diff_positive + summary.total_diff_negative;

        return { rows, summary };
    },

    /**
     * Export SB7 — gera linhas prontas pra importação na tabela SB7 do Protheus
     * a partir das conferências APLICADAS de uma filial.
     *
     * Regras de preenchimento (confirmadas com o usuário):
     *   B7_FILIAL   ← branch.protheus_code
     *   B7_COD      ← tdb_inventory_conference.product
     *   B7_LOCAL    ← db_sb8.b8_local do lote na filial atual (se existe);
     *                   senão db_sb1.local_padrao (B1_LOCPAD) como fallback;
     *                   exceção: lote novo + tipo PA → '89'.
     *   B7_TIPO     ← db_sb1.tipo         (B1_TIPO)
     *   B7_DOC      ← "INV" + DDMM da data de aplicação (ex: INV0912)
     *   B7_QUANT    ← final_quantity (na UM real do produto)
     *   B7_QTSEGUM  ← final_quantity convertido pra TN quando a UM é TN ou KG;
     *                  outras UMs ficam vazias (não dá pra converter PC/FL/M2 em peso)
     *   B7_DATA     ← applied_at formatado AAAAMMDD
     *   B7_DTVALID  ← db_sb8.b8_dtvalid (quando existe) no formato AAAAMMDD
     *   B7_LOTECTL  ← batch
     *   B7_LOCALIZ  = se o produto controla endereço na filial
     *                  (COALESCE(sbz.bz_localiz, sb1.cntr_endereco) = 'S'):
     *                     → endereço vindo da SBF (bf_localiz) por
     *                       (filial, produto, lote), ou 'A01' como fallback
     *                       se o lote não está na SBF.
     *                  Senão (não controla endereço): fica vazio.
     *   B7_CONTAGE  = "1"      (constante)
     *   B7_NUMDOC   = "INVENT" (constante)
     *
     * Só pega aplicadas (applied_at IS NOT NULL) e com final_quantity > 0
     * (exclui "lote confirmado como EXCLUÍDO" na conferência).
     */
    async sb7Export({ branchId }) {
        if (!branchId) throw new Error('branchId é obrigatório pro export SB7.');

        // Query faz UNION em 2 blocos:
        //
        //  LIDOS      → conferências aplicadas da filial (final_quantity > 0)
        //               Sai no SB7 com B7_QUANT = final_quantity conferida.
        //
        //  NÃO LIDOS  → lotes do SB8 dessa filial (por protheus_code) com
        //               saldo > 0 que NÃO foram conferidos no ciclo atual.
        //               Sai no SB7 com B7_QUANT = 0 pra Protheus dar baixa.
        //               Garante que o inventário "sobrepõe" o estoque: se o
        //               físico não tem, SB8 vai pra zero.
        //
        // Campos específicos dos NÃO LIDOS:
        //   - B7_LOCAL  : b8_local (local do Protheus onde o lote estava)
        //   - B7_DTVALID: b8_dtvalid direto do SB8
        //   - applied_at: MAX(applied_at) das conferências da filial, ou NOW()
        //                 se nenhuma foi aplicada. Isso garante que o B7_DOC
        //                 (código filial + INV + DDMM) e o B7_DATA caem na
        //                 mesma data do inventário.
        //   - b7_tipo   : vazio (não usamos pra não-lidos — SB7 enxuto não
        //                 emite essa coluna de qualquer jeito)
        //   - lote_novo : false (vem do SB8, então por definição não é novo)
        const { rows } = await db.query(
            `WITH branch_info AS (
                SELECT id AS branch_id, protheus_code
                  FROM db_branch
                 WHERE id = $1
             ),
             -- Data de referência do inventário (apply mais recente da filial).
             -- Se nenhuma conferência foi aplicada ainda, usa NOW() como
             -- fallback — isso permite gerar o relatório mesmo antes do apply
             -- formal (útil pra validação).
             ref_date AS (
                SELECT COALESCE(
                    (SELECT MAX(c.applied_at)
                       FROM tdb_inventory_conference c
                       JOIN db_street s ON s.id = c.street_id
                      WHERE s.branch_id = $1 AND c.applied_at IS NOT NULL),
                    NOW()
                ) AS d
             ),
             lidos AS (
                SELECT b.protheus_code              AS b7_filial,
                       c.product                    AS b7_cod,
                       -- B7_LOCAL: prioriza o armazém real do SB8 na mesma
                       -- filial (onde o lote realmente está hoje); se não
                       -- achar, cai no local_padrao do SB1 como fallback.
                       -- Múltiplos armazéns pro mesmo lote: pega o de maior
                       -- saldo (ORDER BY b8_saldo DESC).
                       COALESCE(sb8_loc.b8_local, sb1.local_padrao)
                                                    AS b7_local,
                       sb1.tipo                     AS b7_tipo,
                       c.final_quantity             AS quantidade,
                       sb1.un_produto               AS unidade,
                       c.applied_at                 AS applied_at,
                       c.batch                      AS b7_lotectl,
                       sb8.b8_dtvalid               AS dtvalid,
                       NOT EXISTS (
                           SELECT 1 FROM db_sb8
                            WHERE b8_produto = c.product
                              AND b8_lotectl = c.batch
                       )                            AS lote_novo,
                       -- Controle de endereço efetivo: SBZ sobrepõe SB1.
                       -- Se o produto tem cadastro na SBZ dessa filial,
                       -- usa BZ_LOCALIZ; senão, cai no B1_LOCALIZ do mestre.
                       COALESCE(sbz.bz_localiz, sb1.cntr_endereco)
                                                    AS controla_endereco,
                       -- Endereço físico vindo da SBF pelo (filial, produto, lote).
                       -- Se o lote está em vários endereços, pega o primeiro.
                       -- NULL = lote não tem endereço cadastrado na SBF → cai no
                       -- fallback 'A01' lá no map, quando controla endereço.
                       sbf.bf_localiz               AS b7_localiz_sbf,
                       FALSE                        AS nao_lido
                  FROM tdb_inventory_conference c
                  JOIN db_street s ON s.id = c.street_id
                  JOIN db_branch b ON b.id = s.branch_id
             LEFT JOIN db_sb1 sb1 ON sb1.cod_produto = c.product
             LEFT JOIN db_sbz sbz
                       ON sbz.bz_cod    = c.product
                      AND sbz.bz_filial = '01010' || b.protheus_code
             LEFT JOIN LATERAL (
                       SELECT b8_dtvalid FROM db_sb8
                        WHERE b8_produto = c.product
                          AND b8_lotectl = c.batch
                          AND b8_dtvalid IS NOT NULL
                        LIMIT 1
                  ) sb8 ON TRUE
             LEFT JOIN LATERAL (
                       -- Armazém real do lote NA FILIAL atual.
                       -- Filtro b8_saldo > 0 pra ignorar linhas zeradas que
                       -- ainda não foram expurgadas pelo Protheus.
                       SELECT b8_local FROM db_sb8
                        WHERE b8_filial  = '01010' || b.protheus_code
                          AND b8_produto = c.product
                          AND b8_lotectl = c.batch
                          AND b8_saldo   > 0
                        ORDER BY b8_saldo DESC
                        LIMIT 1
                  ) sb8_loc ON TRUE
             LEFT JOIN LATERAL (
                       SELECT bf_localiz FROM db_sbf
                        WHERE bf_filial  = '01010' || b.protheus_code
                          AND bf_produto = c.product
                          AND bf_lotectl = c.batch
                          AND bf_localiz IS NOT NULL
                          AND TRIM(bf_localiz) <> ''
                        LIMIT 1
                  ) sbf ON TRUE
                 WHERE s.branch_id = $1
                   AND c.applied_at IS NOT NULL
                   AND c.final_quantity > 0
                   -- Exceção filial 05: lotes que começam com '000' são
                   -- descartados do SB7 (regra operacional pedida em 19/12/2026).
                   AND NOT (b.protheus_code = '05' AND c.batch LIKE '000%')
             ),
             nao_lidos AS (
                SELECT bi.protheus_code             AS b7_filial,
                       sb8.b8_produto               AS b7_cod,
                       sb8.b8_local                 AS b7_local,
                       NULL::TEXT                   AS b7_tipo,
                       0::NUMERIC                   AS quantidade,
                       sb8.unit                     AS unidade,
                       rd.d                         AS applied_at,
                       sb8.b8_lotectl               AS b7_lotectl,
                       sb8.b8_dtvalid               AS dtvalid,
                       FALSE                        AS lote_novo,
                       -- Mesma regra dos LIDOS: SBZ sobrepõe SB1.
                       -- Pros não lidos, b8_filial já vem com o prefixo
                       -- completo (ex: '0101001'), então bate direto em sbz.
                       COALESCE(sbz_nl.bz_localiz, sb1_nl.cntr_endereco)
                                                    AS controla_endereco,
                       sbf_nl.bf_localiz            AS b7_localiz_sbf,
                       TRUE                         AS nao_lido
                  FROM db_sb8 sb8
                  -- b8_filial no Protheus vem como '01010' + protheus_code
                  -- (ex: filial 01 → b8_filial '0101001'). O protheus_code
                  -- do db_branch é só o sufixo ('01', '04'). Monta o prefixo
                  -- pra bater no JOIN.
                  JOIN branch_info bi ON sb8.b8_filial = '01010' || bi.protheus_code
             LEFT JOIN db_sb1 sb1_nl ON sb1_nl.cod_produto = sb8.b8_produto
             LEFT JOIN db_sbz sbz_nl
                       ON sbz_nl.bz_cod    = sb8.b8_produto
                      AND sbz_nl.bz_filial = sb8.b8_filial
             LEFT JOIN LATERAL (
                       SELECT bf_localiz FROM db_sbf
                        WHERE bf_filial  = sb8.b8_filial
                          AND bf_produto = sb8.b8_produto
                          AND bf_lotectl = sb8.b8_lotectl
                          AND bf_localiz IS NOT NULL
                          AND TRIM(bf_localiz) <> ''
                        LIMIT 1
                  ) sbf_nl ON TRUE
                 CROSS JOIN ref_date rd
                 WHERE sb8.b8_saldo > 0
                   AND NOT EXISTS (
                       SELECT 1
                         FROM tdb_inventory_conference c
                         JOIN db_street s ON s.id = c.street_id
                        WHERE c.product    = sb8.b8_produto
                          AND c.batch      = sb8.b8_lotectl
                          AND c.applied_at IS NOT NULL
                          AND s.branch_id  = $1
                   )
                   -- Mesma exceção dos LIDOS: filial 05 não recebe lotes
                   -- que começam com '000' no SB7.
                   AND NOT (sb8.b8_filial = '0101005' AND sb8.b8_lotectl LIKE '000%')
             )
             SELECT * FROM lidos
             UNION ALL
             SELECT * FROM nao_lidos
             ORDER BY nao_lido, b7_cod, b7_lotectl`,
            [branchId]
        );

        // Pós-processa cada linha pra montar os campos computados (B7_DOC,
        // B7_QTSEGUM, B7_DATA no formato Protheus, etc).
        const pad = (n, w) => String(n).padStart(w, '0');
        const yyyymmdd = d => {
            if (!d) return '';
            const dt = d instanceof Date ? d : new Date(d);
            if (isNaN(dt.getTime())) return '';
            return `${dt.getFullYear()}${pad(dt.getMonth() + 1, 2)}${pad(dt.getDate(), 2)}`;
        };

        const items = rows.map(r => {
            const applied = r.applied_at ? new Date(r.applied_at) : null;
            const ddmm = applied
                ? `${pad(applied.getDate(), 2)}${pad(applied.getMonth() + 1, 2)}`
                : '';
            const un = (r.unidade || '').toUpperCase();
            const qtd = Number(r.quantidade || 0);

            // Converte pra TN: se já é TN, mantém; se é KG, divide por 1000;
            // outras UMs (PC, FL, M2, UN, ML, LT) não têm equivalência em peso
            // confiável — deixa vazio pro Protheus não interpretar errado.
            //
            // Formato numérico: VÍRGULA como separador decimal (padrão brasileiro
            // esperado pela importação no Protheus). Ponto quebrava a conversão
            // no destino, então converte aqui antes de emitir.
            const fmtBr = n => n.toFixed(4).replace('.', ',');

            let qtSegUm = '';
            if (un === 'TN')       qtSegUm = fmtBr(qtd);
            else if (un === 'KG')  qtSegUm = fmtBr(qtd / 1000);

            // Modelo enxuto (11 colunas) definido pela operação em 16/12/2026.
            // Colunas descartadas intencionalmente: B7_TIPO, B7_QTSEGUM,
            // B7_NUMLOTE, B7_TPESTR, B7_OK, B7_ESCOLHA, B7_NUMDOC, B7_SERIE,
            // B7_FORNECE, B7_LOJA, B7_ORIGEM, B7_CODUNI, B7_STATUS, B7_IDUNIT,
            // B7_SDOC, B7_SLDTERC, D_E_L_E_T_, R_E_C_N_O_, R_E_C_D_E_L_.
            // qtSegUm continua calculado acima mas não é mais emitido — deixo
            // a lógica caso seja preciso restaurar depois.
            void qtSegUm;

            // Normaliza tipo do produto pra comparação case-insensitive
            const tipoProd = (r.b7_tipo || '').toString().trim().toUpperCase();

            // Regra 1: lote novo (não existe em SB8) → B7_DTVALID = 2050-01-01
            // Regra 2: lote novo + tipo PA → B7_LOCAL = '89'; senão usa o
            //          local_padrao do SB1 (comportamento default).
            // Regra 3: B7_FILIAL = '01010' + protheus_code (ex: '04' → '0101004')
            // Regra 4: B7_LOCALIZ depende se o produto controla endereço na
            //          filial. COALESCE(sbz.bz_localiz, sb1.cntr_endereco) já veio
            //          resolvido na query.
            // Regra 5: Se controla endereço → tenta usar o endereço real da SBF
            //          (bf_localiz por filial+produto+lote); se não achar, cai
            //          em 'A01' como fallback. Se NÃO controla, fica vazio.
            const b7Local   = (r.lote_novo && tipoProd === 'PA')
                                ? '89'
                                : (r.b7_local || '');
            const b7DtValid = r.lote_novo ? '20500101' : yyyymmdd(r.dtvalid);
            const b7Filial  = r.b7_filial ? `01010${r.b7_filial}` : '';
            const controlaEndereco = (r.controla_endereco || '').toString()
                                                              .trim()
                                                              .toUpperCase() === 'S';
            const enderecoSbf = (r.b7_localiz_sbf || '').toString().trim();
            const b7Localiz   = controlaEndereco
                                    ? (enderecoSbf || 'A01')
                                    : '';

            // B7_DOC: concatena o código REDUZIDO da filial (protheus_code,
            // ex: "04") com "INV" e a data DDMM. Fica, por exemplo: "04INV1612".
            // Usa o protheus_code puro (r.b7_filial), SEM o prefixo "01010" que
            // só entra no B7_FILIAL.
            const codFilialReduzido = r.b7_filial || '';

            return {
                B7_FILIAL:   b7Filial,
                B7_COD:      r.b7_cod,
                B7_LOCAL:    b7Local,
                B7_DOC:      `${codFilialReduzido}INV${ddmm}`,
                B7_QUANT:    fmtBr(qtd),
                B7_DATA:     yyyymmdd(applied),
                B7_LOTECTL:  r.b7_lotectl || '',
                B7_DTVALID:  b7DtValid,
                B7_LOCALIZ:  b7Localiz,
                B7_NUMSERI:  '',
                B7_CONTAGE:  '1'
            };
        });

        return items;
    },

    // ========================================================================
    // Relatório de lotes SEM ETIQUETA
    //
    // Lista todos os lotes com `without_label = true` lidos na filial, com
    // filial, faixa, posição da bobina (ex: o "24" em SE-C09MATRIZ-24) e o
    // código gerado do lote. Só considera sessões finalizadas (C1/C2) pra
    // não trazer bipagens de contagens que ainda estão em curso.
    //
    // A "posição da bobina" é extraída do código do próprio lote via regex,
    // já que ele é determinístico: SE-<faixa><filial>-<n>  ou  SE-T-...-<n>
    // pra terceiros. Linhas em que o número não é extraível ficam como null.
    // ========================================================================
    async semEtiquetasExport({ branchId = null } = {}) {
        const conds  = [];
        const params = [];
        if (branchId) { params.push(branchId); conds.push(`s.branch_id = $${params.length}`); }
        const where = conds.length ? `AND ${conds.join(' AND ')}` : '';

        // "Posição da bobina" = ordem FÍSICA de bipagem dentro da contagem.
        // Ex: operador bipou 5 bobinas na C1 da faixa A01; se a 5ª não tinha
        // etiqueta, a posição é 5 (mesmo que o código gerado seja -1, porque
        // o -1 é um contador de "sem etiquetas" geradas, não a posição física).
        //
        // Calculado via ROW_NUMBER sobre TODOS os itens da contagem, porque
        // bobinas COM etiqueta também contam na sequência física — depois
        // filtramos só os sem etiqueta pro relatório.
        const { rows } = await db.query(
            `WITH items_ordenados AS (
                SELECT i.*,
                       ROW_NUMBER() OVER (
                           PARTITION BY i.count_id
                           ORDER BY i.created_at, i.id
                       ) AS posicao_fisica
                  FROM tdb_inventory_count_item i
             )
             SELECT b.branch_code                        AS filial_codigo,
                    b.branch_name                        AS filial,
                    b.protheus_code                      AS filial_protheus,
                    s.street_name                        AS faixa,
                    c.count_number                       AS contagem,
                    i.batch                              AS lote,
                    i.product                            AS produto,
                    i.quantity                           AS quantidade,
                    i.posicao_fisica                     AS posicao,
                    CASE WHEN i.batch LIKE 'SE-T-%' THEN true ELSE false END
                                                         AS terceiro,
                    i.created_at                         AS bipado_em
               FROM items_ordenados i
               JOIN tdb_inventory_count c ON c.id = i.count_id
               JOIN db_street s           ON s.id = c.street_id
               JOIN db_branch b           ON b.id = s.branch_id
              WHERE i.without_label = true
                AND c.status        = 'finalized'
                ${where}
              ORDER BY b.branch_name, s.street_name, c.count_number,
                       i.posicao_fisica, i.created_at`,
            params
        );
        return rows;
    }
};

module.exports = ReportModel;
