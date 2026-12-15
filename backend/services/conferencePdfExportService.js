// ============================================================================
// services/conferencePdfExportService.js
//
// Gera a FOLHA DE CONFERÊNCIA em PDF pra uma faixa (rua) com conferência
// ainda não aplicada. O conferente baixa esse PDF, leva no físico, confere
// os pallets um a um e volta ao sistema pra alimentar os valores finais.
//
// Como funciona:
//   1. Busca os itens das contagens C1 e C2 finalizadas da faixa, com a
//      ORDEM FÍSICA de cada leitura (sequência da bipagem) e a UM do produto.
//   2. Monta um CSV temporário no formato que o script Python espera.
//   3. Chama `python backend/scripts/reports/gerar_relatorio_conferencia.py`.
//   4. Lê o PDF gerado, devolve o buffer, limpa os temporários.
//
// O script Python é mantido intacto — qualquer evolução visual acontece lá
// e o backend não precisa mudar.
// ============================================================================
const db     = require('../config/database');
const fs     = require('fs');
const os     = require('os');
const path   = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

// Binário Python do sistema. Em Windows normalmente "python" (ou "py" se o
// launcher do PY estiver no PATH). Em Linux, "python3". Configurável via env.
const PYTHON_BIN = process.env.PYTHON_BIN
    || (process.platform === 'win32' ? 'python' : 'python3');

// Caminho absoluto do script, resolvido a partir deste arquivo
// (…/backend/services/… → …/backend/scripts/reports/…)
const SCRIPT_PATH = path.resolve(
    __dirname, '..', 'scripts', 'reports', 'gerar_relatorio_conferencia.py'
);

/**
 * Carrega os itens das contagens C1 e C2 finalizadas de uma faixa, já
 * emparelhados por (produto, lote), com ordem física em cada contagem e
 * a unidade de medida do produto. Zero round-trips extras — uma query só.
 *
 * Retorna:
 *   {
 *     street: { street_name, branch_name, branch_code },
 *     items: [{
 *       product, batch, unit, without_label,
 *       c1_quantity, c1_ordem,
 *       c2_quantity, c2_ordem,
 *       sb8_saldo, status  // 'Bateu' | 'Escolha manual'
 *     }],
 *     applied: boolean  // true se a conferência já foi aplicada
 *   }
 */
async function _loadDataForPdf(streetId) {
    // Metadados da faixa
    const { rows: [street] } = await db.query(
        `SELECT s.street_name, b.branch_name, b.branch_code
           FROM db_street s
           JOIN db_branch b ON b.id = s.branch_id
          WHERE s.id = $1`,
        [streetId]
    );
    if (!street) {
        const err = new Error('Faixa não encontrada.');
        err.status = 404;
        throw err;
    }

    // Já aplicada? Bloqueia — o PDF é folha de trabalho pra antes do apply.
    const { rows: [applied] } = await db.query(
        `SELECT 1 FROM tdb_inventory_conference
          WHERE street_id = $1 AND applied_at IS NOT NULL LIMIT 1`,
        [streetId]
    );
    if (applied) {
        const err = new Error('Conferência dessa faixa já foi aplicada — a folha só vale antes do apply.');
        err.status = 409;
        err.code   = 'conference_already_applied';
        throw err;
    }

    // Itens das contagens finalizadas 1 e 2, com row_number por contagem
    // (ordem física da bipagem) e UM do produto.
    //
    // UM vem via subquery em db_sb8 (coluna `unit` adicionada na migração 012
    // junto com o sync) — pego qualquer linha do SB8 que tenha esse produto,
    // porque a UM é propriedade do produto, não do lote. Produto que nunca
    // apareceu em SB8 cai pro default 'KG'.
    const { rows } = await db.query(
        `WITH counts AS (
            SELECT c.id, c.count_number
              FROM tdb_inventory_count c
             WHERE c.street_id = $1
               AND c.status    = 'finalized'
               AND c.count_number IN (1, 2)
         ),
         items AS (
            SELECT c.count_number,
                   i.product, i.batch, i.quantity,
                   i.sb8_saldo_snapshot, i.without_label,
                   ROW_NUMBER() OVER (
                       PARTITION BY c.id ORDER BY i.created_at
                   ) AS ordem
              FROM counts c
              JOIN tdb_inventory_count_item i ON i.count_id = c.id
         )
         SELECT i.product, i.batch,
                COALESCE(
                    (SELECT s.unit FROM db_sb8 s
                      WHERE s.b8_produto = i.product AND s.unit IS NOT NULL
                      LIMIT 1),
                    'KG'
                )                                                              AS unit,
                BOOL_OR(i.without_label)                                       AS without_label,
                MAX(CASE WHEN i.count_number = 1 THEN i.quantity      END)     AS c1_quantity,
                MAX(CASE WHEN i.count_number = 1 THEN i.ordem         END)     AS c1_ordem,
                MAX(CASE WHEN i.count_number = 2 THEN i.quantity      END)     AS c2_quantity,
                MAX(CASE WHEN i.count_number = 2 THEN i.ordem         END)     AS c2_ordem,
                MAX(COALESCE(i.sb8_saldo_snapshot, 0))                         AS sb8_saldo
           FROM items i
       GROUP BY i.product, i.batch
       ORDER BY i.product, i.batch`,
        [streetId]
    );

    // Classifica cada linha em 'Bateu' ou 'Escolha manual' — mesma regra do
    // previewForStreet: ambos leram E quantidades iguais = bate; qualquer
    // outra coisa (só C1, só C2, ou C1 != C2) = escolha manual.
    const items = rows.map(r => {
        const c1 = r.c1_quantity != null ? Number(r.c1_quantity) : null;
        const c2 = r.c2_quantity != null ? Number(r.c2_quantity) : null;
        const bateu = c1 !== null && c2 !== null && c1 === c2;
        return {
            product:       r.product,
            batch:         r.batch,
            unit:          r.unit || 'KG',
            without_label: !!r.without_label,
            c1_quantity:   c1,
            c1_ordem:      r.c1_ordem != null ? Number(r.c1_ordem) : null,
            c2_quantity:   c2,
            c2_ordem:      r.c2_ordem != null ? Number(r.c2_ordem) : null,
            sb8_saldo:     r.sb8_saldo != null ? Number(r.sb8_saldo) : null,
            status:        bateu ? 'Bateu' : 'Escolha manual'
        };
    });

    return { street, items, applied: false };
}

/**
 * Serializa valor numérico pro CSV. Vazio se null; usa ponto como decimal
 * (o parse_numero do script Python aceita ponto e vírgula).
 */
function _num(v) {
    if (v === null || v === undefined || Number.isNaN(v)) return '';
    return String(v);
}

/**
 * Escapa valor pra CSV com delimitador ';'.
 */
function _esc(v) {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Monta o CSV no formato que o script Python espera:
 *   status;rua;produto;lote;um;sem_etiqueta;c1;ordem_c1;c2;ordem_c2;sb8;valor_final
 * valor_final fica em branco (é o que o conferente preenche no físico).
 */
function _buildCsv({ street, items }) {
    const header = [
        'status', 'rua', 'produto', 'lote', 'um', 'sem_etiqueta',
        'c1', 'ordem_c1', 'c2', 'ordem_c2', 'sb8', 'valor_final'
    ].join(';');

    const lines = items.map(it => [
        _esc(it.status),
        _esc(street.street_name),
        _esc(it.product),
        _esc(it.batch),
        _esc(it.unit),
        it.without_label ? 'sim' : 'não',
        _num(it.c1_quantity),
        _num(it.c1_ordem),
        _num(it.c2_quantity),
        _num(it.c2_ordem),
        _num(it.sb8_saldo),
        ''   // valor_final sempre vazio — é a folha de trabalho
    ].join(';'));

    // BOM UTF-8 pro Python abrir com 'utf-8-sig' corretamente
    return '﻿' + [header, ...lines].join('\n');
}

/**
 * Executa o script Python e devolve uma Promise que resolve quando terminar.
 */
function _runPython(csvPath, pdfPath) {
    return new Promise((resolve, reject) => {
        const proc = spawn(PYTHON_BIN, [SCRIPT_PATH, csvPath, pdfPath], {
            stdio: ['ignore', 'pipe', 'pipe']
        });
        let stderr = '';
        proc.stderr.on('data', chunk => { stderr += chunk.toString(); });

        proc.on('error', err => {
            // Comum: Python não instalado, não está no PATH, ou PYTHON_BIN errado.
            const e = new Error(
                `Não foi possível executar o Python (${PYTHON_BIN}). ` +
                `Verifique se Python 3 + reportlab estão instalados. Detalhes: ${err.message}`
            );
            e.status = 500;
            e.code   = 'python_unavailable';
            reject(e);
        });

        proc.on('close', code => {
            if (code === 0) return resolve();
            const e = new Error(
                `Script de geração falhou (exit ${code}). stderr: ${stderr.trim() || '(vazio)'}`
            );
            e.status = 500;
            e.code   = 'pdf_generation_failed';
            reject(e);
        });
    });
}

/**
 * API pública: gera o PDF e devolve buffer + nome sugerido.
 * O chamador decide como entregar (download direto, etc).
 */
async function generatePreviewPdf(streetId) {
    const data = await _loadDataForPdf(streetId);
    if (data.items.length === 0) {
        const err = new Error('Faixa sem itens nas contagens finalizadas — nada pra conferir.');
        err.status = 400;
        err.code   = 'no_items_to_confer';
        throw err;
    }

    // Diretório temporário isolado por chamada — evita colisão entre operadores
    // gerando PDFs ao mesmo tempo e permite limpeza atômica.
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'techlog-conf-'));
    const streetSlug = String(data.street.street_name)
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^a-zA-Z0-9]/g, '_');
    const today = new Date().toISOString().slice(0, 10);
    const baseName = `conferencia_${streetSlug}_${today}`;
    const csvPath = path.join(workDir, `${baseName}.csv`);
    const pdfPath = path.join(workDir, `${baseName}.pdf`);

    try {
        fs.writeFileSync(csvPath, _buildCsv(data), 'utf8');
        await _runPython(csvPath, pdfPath);
        const buffer = fs.readFileSync(pdfPath);
        return {
            buffer,
            filename: `${baseName}.pdf`,
            streetName: data.street.street_name
        };
    } finally {
        // Limpa sempre — sucesso ou falha — pra não entupir o tmpdir.
        try { fs.rmSync(workDir, { recursive: true, force: true }); } catch { /* ignora */ }
    }
}

module.exports = { generatePreviewPdf };
