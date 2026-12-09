// ============================================================================
// utils/quantity.js
//
// Regra unificada de unidade de medida (UM):
//
//   Toda quantidade NO BANCO fica na UM real do produto (TN, KG, L, PC...).
//   Toda quantidade DIGITADA em contagem física ou operação manual é em KG
//   (é o que a balança mostra). Conversão de KG → UM real acontece na
//   entrada, uma vez, no ponto onde o valor vai virar registro persistido.
//
//   Fator por UM: só TN divide por 1000. Todas as demais (KG, L, PC, FL,
//   M2, UN, ML, LT) mantêm o valor cru. Se a UM for desconhecida ou o
//   produto não estiver em SB8, usa-se KG (fator 1) — é a opção mais
//   conservadora.
//
//   O que era `normalizeSb8Quantity` (dividia SB8 por 1000) foi removido:
//   hoje o sync do Protheus já traz o b8_saldo na UM real, então usar
//   o valor "as-is" é o certo. Renomeado pra sb8SaldoAsIs pra deixar
//   explícito.
// ============================================================================

/**
 * Fatores de divisão por UM. Chave em UPPERCASE.
 * Adicione aqui quando o Protheus introduzir alguma nova UM que precise
 * conversão. Ausência = fator 1 (não converte).
 */
const UM_DIVISORS = {
    TN: 1000
};

/**
 * Normaliza uma UM pra chave do mapa. Trata null/vazio/case como "sem UM"
 * — quem chama decide o que fazer com isso (default = KG).
 */
function _normalizeUnit(unit) {
    if (!unit) return null;
    const u = String(unit).trim().toUpperCase();
    return u || null;
}

/**
 * Devolve o fator de conversão pra UM. Se UM desconhecida ou nula,
 * retorna 1 (não converte) — regra conservadora.
 */
function unitFactor(unit) {
    const u = _normalizeUnit(unit);
    if (!u) return 1;
    return UM_DIVISORS[u] || 1;
}

/**
 * Converte uma quantidade DIGITADA em KG (contagem física, operação
 * manual) pra quantidade que vai pro banco na UM real do produto.
 *
 * Ex: (872, 'TN') → 0.872
 *     (872, 'KG') → 872
 *     (872, 'PC') → 872
 *     (872, null) → 872  (sem UM conhecida = trata como KG)
 *
 * Sempre retorna um Number, arredondado a 4 casas decimais (mesma
 * precisão do NUMERIC(16,4) da coluna).
 */
function kgToStorage(kgValue, unit) {
    const val = Number(kgValue);
    if (!Number.isFinite(val)) return 0;
    const f = unitFactor(unit);
    const out = val / f;
    return Math.round(out * 10000) / 10000;
}

/**
 * Devolve o saldo do SB8 como está — o sync já grava na UM real.
 * Existe como função separada só pra fixar a intenção no código
 * ("sim, é as-is, revisado"). Arredonda a 4 casas por precaução
 * (elimina ruído de ponto flutuante).
 */
function sb8SaldoAsIs(rawSaldo) {
    const val = Number(rawSaldo);
    if (!Number.isFinite(val)) return 0;
    return Math.round(val * 10000) / 10000;
}

/**
 * Valida quantidade DIGITADA MANUALMENTE — sempre em KG, sempre inteira
 * positiva (é o que sai da balança). Aplica-se à contagem de inventário,
 * operação manual e resolução de conferência.
 */
function isValidIntegerQuantity(value) {
    if (value === undefined || value === null || value === '') return false;
    const n = Number(value);
    if (isNaN(n)) return false;
    return Number.isInteger(n) && n > 0;
}

/**
 * Mesma validação aceitando zero — usada em cadastro de lote, onde uma
 * posição zerada é um estado válido.
 */
function isValidNonNegativeIntegerQuantity(value) {
    if (value === undefined || value === null || value === '') return false;
    const n = Number(value);
    if (isNaN(n)) return false;
    return Number.isInteger(n) && n >= 0;
}

module.exports = {
    unitFactor,
    kgToStorage,
    sb8SaldoAsIs,
    isValidIntegerQuantity,
    isValidNonNegativeIntegerQuantity
};
