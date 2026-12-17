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
                    o3.reading_order    AS ordem_c3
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
     *   B7_LOCAL    ← db_sb1.local_padrao (B1_LOCPAD)
     *   B7_TIPO     ← db_sb1.tipo         (B1_TIPO)
     *   B7_DOC      ← "INV" + DDMM da data de aplicação (ex: INV0912)
     *   B7_QUANT    ← final_quantity (na UM real do produto)
     *   B7_QTSEGUM  ← final_quantity convertido pra TN quando a UM é TN ou KG;
     *                  outras UMs ficam vazias (não dá pra converter PC/FL/M2 em peso)
     *   B7_DATA     ← applied_at formatado AAAAMMDD
     *   B7_DTVALID  ← db_sb8.b8_dtvalid (quando existe) no formato AAAAMMDD
     *   B7_LOTECTL  ← batch
     *   B7_LOCALIZ  = "A01"    (constante)
     *   B7_CONTAGE  = "1"      (constante)
     *   B7_NUMDOC   = "INVENT" (constante)
     *
     * Só pega aplicadas (applied_at IS NOT NULL) e com final_quantity > 0
     * (exclui "lote confirmado como EXCLUÍDO" na conferência).
     */
    async sb7Export({ branchId }) {
        if (!branchId) throw new Error('branchId é obrigatório pro export SB7.');

        const { rows } = await db.query(
            `SELECT b.protheus_code              AS b7_filial,
                    c.product                    AS b7_cod,
                    sb1.local_padrao             AS b7_local,
                    sb1.tipo                     AS b7_tipo,
                    c.final_quantity             AS quantidade,
                    sb1.un_produto               AS unidade,
                    c.applied_at                 AS applied_at,
                    c.batch                      AS b7_lotectl,
                    sb8.b8_dtvalid               AS dtvalid,
                    -- "Lote novo" = o par (produto, lote) não existe na
                    -- SB8 inteira (o inventário descobriu algo que não
                    -- estava mapeado no Protheus). Usado abaixo pra:
                    --   - forçar B7_DTVALID = 2050-01-01
                    --   - usar B7_LOCAL = '89' quando o produto é tipo PA
                    NOT EXISTS (
                        SELECT 1 FROM db_sb8
                         WHERE b8_produto = c.product
                           AND b8_lotectl = c.batch
                    )                            AS lote_novo
               FROM tdb_inventory_conference c
               JOIN db_street s ON s.id = c.street_id
               JOIN db_branch b ON b.id = s.branch_id
          LEFT JOIN db_sb1 sb1 ON sb1.cod_produto = c.product
          LEFT JOIN LATERAL (
                -- Pega a primeira data de validade do SB8 pro lote (nem sempre
                -- existe — produto pode não controlar validade; nesse caso
                -- fica NULL e a CSV vai gerar campo vazio).
                SELECT b8_dtvalid FROM db_sb8
                 WHERE b8_produto = c.product
                   AND b8_lotectl = c.batch
                   AND b8_dtvalid IS NOT NULL
                 LIMIT 1
          ) sb8 ON TRUE
              WHERE s.branch_id = $1
                AND c.applied_at IS NOT NULL
                AND c.final_quantity > 0
              ORDER BY c.applied_at, c.product, c.batch`,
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
            const b7Local   = (r.lote_novo && tipoProd === 'PA')
                                ? '89'
                                : (r.b7_local || '');
            const b7DtValid = r.lote_novo ? '20500101' : yyyymmdd(r.dtvalid);
            const b7Filial  = r.b7_filial ? `01010${r.b7_filial}` : '';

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
                B7_LOCALIZ:  'A01',
                B7_NUMSERI:  '',
                B7_CONTAGE:  '1'
            };
        });

        return items;
    }
};

module.exports = ReportModel;
