# Export SB7 — pacote de atualização

Gera CSV no formato da tabela SB7 do Protheus a partir das conferências
de inventário APLICADAS, pra importar direto no ERP.

## Estrutura

```
backend/
  sql/016_sb1_locpad_tipo.sql          ← migração: +2 colunas em db_sb1
  services/protheusSyncService.js      ← sync atualizado (pega B1_LOCPAD e B1_TIPO)
  models/inventoryReportModel.js       ← novo método sb7Export
  controllers/inventoryReportController.js  ← endpoints sb7 e sb7Csv
  routes/inventoryRoutes.js            ← rotas GET /report/sb7 e /report/sb7.csv
frontend/
  src/pages/inventory/Report.jsx       ← botão "Exportar SB7" ao lado do CSV atual
```

## Ordem de aplicação

### 1. Local (teste)

```powershell
cd C:\Techlog\backend
$env:PGPASSWORD = "sua_senha"
$PSQL = "C:\Program Files\PostgreSQL\16\bin\psql.exe"
& $PSQL -h 127.0.0.1 -U postgres -d techlog_test -f sql\016_sb1_locpad_tipo.sql
```

Depois copia os 5 arquivos restantes e reinicia o backend.

### 2. Testa na tela

- Login como Administrador
- Inventário → Relatório
- Seleciona filial no filtro
- Clica "Exportar SB7" → baixa `SB7_AAAAMMDD_filialN.csv`

### 3. Commit e push

```powershell
cd C:\Techlog
git add .
git commit -m "feat: export SB7 pra importação no Protheus"
git push
```

### 4. Servidor

```bash
cd /home/claude/tl3/Techlog
git pull
# roda a migração 016 no banco prod
psql -U postgres -d techlog_prod -f backend/sql/016_sb1_locpad_tipo.sql
pm2 restart all
```

## Mapeamento das colunas SB7

| Coluna      | Origem                                      |
|-------------|---------------------------------------------|
| B7_FILIAL   | branch.protheus_code                        |
| B7_COD      | tdb_inventory_conference.product            |
| B7_LOCAL    | db_sb1.local_padrao (B1_LOCPAD)             |
| B7_TIPO     | db_sb1.tipo (B1_TIPO)                       |
| B7_DOC      | "INV" + DDMM da applied_at (ex: INV0912)    |
| B7_QUANT    | final_quantity (UM real)                    |
| B7_QTSEGUM  | convertido pra TN (só p/ UM = TN ou KG)     |
| B7_DATA     | applied_at (AAAAMMDD)                       |
| B7_DTVALID  | db_sb8.b8_dtvalid (AAAAMMDD, quando existe) |
| B7_LOCALIZ  | "A01" (constante)                           |
| B7_CONTAGE  | "1" (constante)                             |
| B7_NUMDOC   | "INVENT" (constante)                        |
| B7_LOTECTL  | batch                                       |
| demais      | vazio (não usados nesse export)             |

## CSV gerado

- Separador: `;`
- Encoding: Windows-1252 (ANSI) — Protheus importa; fallback UTF-8 com BOM
- Datas: AAAAMMDD
- Só inclui conferências com `applied_at IS NOT NULL` e `final_quantity > 0`

## Pontos de atenção

- `B7_LOCAL` e `B7_TIPO` só aparecem preenchidos depois que o sync Protheus
  rodou pelo menos uma vez com o código novo (puxa B1_LOCPAD e B1_TIPO).
- `B7_QTSEGUM` fica vazio pra UMs que não têm conversão peso confiável
  (PC, FL, M2, UN, ML, LT).
