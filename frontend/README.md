# Techlog Frontend

Interface web do Techlog v2 — React + Vite + Tailwind. Responsivo (desktop
com sidebar, mobile com bottom nav). Consome a API do backend Techlog v2.

## Setup

```bash
npm install
cp .env.example .env
npm run dev
#    → http://localhost:5173
```

Acesse `http://<IP-do-servidor>:5173` de qualquer dispositivo na rede local —
o Vite já vem configurado com `host: true` e proxy pra API.

## Pré-requisitos

- Node 18+
- Backend Techlog v2 rodando (default `http://localhost:5050`)
- Pelo menos 1 usuário criado (`npm run create-admin` no backend)

## Módulo de inventário — ciclo completo pronto

### /inventario/leitura
Fluxo LEITURA do fluxograma. Contador em tempo real, botão "Sem etiqueta",
seleção de faixa, feedback SB8-aware colorido, lista dos lotes desta contagem,
"Finalizar contagem".

### /inventario/conferencia
Lista de faixas em processo de conferência. Filtros por filial + estado.
Cada linha mostra semáforo de rodadas (C1/C2/C3) + badge de estado.

### /inventario/conferencia/:streetId
Detalhe da conferência. Resumo das contagens, tabela lote-a-lote com
C1/C2/C3/SB8, status classificado (match / precisa C3 / resolvido C3 /
escolha manual). Preenche automaticamente valores sugeridos. Se ainda há
divergência que precisa C3, botão "Iniciar C3" redireciona direto pra
leitura na faixa. Confirmação com modal.

### /inventario/aplicar
Lista das faixas com conferência confirmada. Clicar abre modal-preview com
lotes que serão materializados. Ação "Aplicar todas da filial" pra rodar
em cascata.

### /inventario/relatorio
Filtros: filial, período, apenas divergentes. 5 cards de resumo (total,
batendo, faltando, sobrando, sem SB8) com cores consistentes com o resto
do sistema. Tabela paginada. Download CSV direto do backend.

## Design system

Tokens em `tailwind.config.js`. Marca:

- Sidebar: banner "TECHNOCOAT group" branco em navy `#0F172A`
- Login: mark colorido (azul + vermelho) em card branco sobre gradiente
- Topbar mobile: mark compacto + "Techlog WMS"

Paleta:

| Token | Hex | Uso |
|-------|-----|-----|
| `primary-700` | `#1D4ED8` | Botões primários, item ativo do menu, breadcrumb |
| `sidebar-bg` | `#0F172A` | Sidebar do desktop |
| `danger-600` | `#DC2626` | "Sem etiqueta", badge de notificações, alertas críticos |
| `match` | `#16A34A` | Divergência = 0 |
| `under` | `#DC2626` | Contagem < Protheus (falta) |
| `over` | `#EA580C` | Contagem > Protheus (sobra) |
| `bg` | `#F8FAFC` | Background da área principal |
| `ink` | `#0F172A` | Texto padrão |
| `muted` | `#64748B` | Texto secundário |

Tipografia: **Inter** (Google Fonts), pesos 400/500/600/700/800.
Ícones: **lucide-react** (outline style).

## Estrutura

```
src/
├── main.jsx                   entry
├── App.jsx                    router (rotas aninhadas em /inventario)
├── index.css                  tailwind + globals
│
├── contexts/
│   └── AuthContext.jsx        login/logout/user state
│
├── lib/
│   └── api.js                 axios com token + tratamento de erro
│
├── components/
│   ├── ui/index.jsx           Button, Input, Select, Card, Toast, Modal
│   └── layout/
│       ├── Layout.jsx         shell + sidebar + topbar + bottom nav
│       └── Logo.jsx           SidebarLogo, LoginLogo, CompactLogo
│
└── pages/
    ├── Login.jsx
    ├── Placeholder.jsx        outras abas ainda não construídas
    └── inventory/
        ├── index.jsx          InventoryLayout — sub-tabs
        ├── Reading.jsx        leitura
        ├── Conference.jsx     lista de faixas prontas
        ├── ConferenceDetail.jsx  preview + resolução
        ├── Apply.jsx          aplicar por faixa / em cascata
        └── Report.jsx         relatório Protheus + CSV
```

## O que ainda falta

1. **Cadastros** (usuários, filiais, faixas, máquinas, caminhões, lotes)
2. **Operações** (5 tipos: endereçamento, recebimento, movimentação,
   separação, expedição — mesmo padrão de sessão do inventário)
3. **Gerencial** (dashboard, últimas atividades, status da sync Protheus)
4. **Relatórios** (relatórios gerais além do de inventário)
