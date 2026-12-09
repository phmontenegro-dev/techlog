// ============================================================================
// Logo — três variantes pra três contextos:
//   sidebar  → banner "TECHNOCOAT group" (branco, pra fundo dark navy)
//   login    → mark quadrado azul+vermelho (pra fundo claro/branco)
//   compact  → mark pequeno, só ícone (topbar mobile e outros lugares)
//
// Todas as marcas ficam em public/ pra virarem cache-friendly assets.
// ============================================================================

/**
 * Logo do sidebar — banner branco "TECHNOCOAT group".
 * Recomendado só sobre fundo escuro (sidebar navy).
 */
export function SidebarLogo({ productLabel = 'Techlog WMS' }) {
    return (
        <div className="flex flex-col gap-1.5">
            <img
                src="/logo-sidebar.png"
                alt="Technocoat"
                width={168}
                height={32}
                className="h-auto"
                style={{ width: '168px' }}
            />
            <div className="text-[10px] font-bold tracking-[0.15em] uppercase text-slate-400 pl-1">
                {productLabel}
            </div>
        </div>
    );
}

/**
 * Logo do login — o mark quadrado (papel dobrado azul+vermelho).
 */
export function LoginLogo({ size = 96 }) {
    return (
        <img
            src="/logo-login.png"
            alt="Techlog"
            width={size}
            height={size}
            className="block"
            style={{ width: size, height: size }}
        />
    );
}

/**
 * Logo compacto — mark pequeno + texto "Techlog WMS". Usado na topbar mobile.
 */
export function CompactLogo() {
    return (
        <div className="flex items-center gap-2">
            <img src="/logo-login.png" alt="" width={28} height={28} className="shrink-0" />
            <div className="leading-tight">
                <div className="text-sm font-extrabold text-ink tracking-tight">
                    Techlog
                </div>
                <div className="text-[9px] font-semibold tracking-widest text-muted uppercase -mt-0.5">
                    WMS
                </div>
            </div>
        </div>
    );
}
