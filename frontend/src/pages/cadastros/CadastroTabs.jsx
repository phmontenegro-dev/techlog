// ============================================================================
// CadastroTabs — sub-navegação visual dentro de cada tela de cadastro.
// A navegação real já acontece pelo sidebar/hamburger, mas ter tabs também
// aqui deixa claro em qual dos 6 cadastros o usuário está e facilita pular
// entre eles sem abrir o menu de novo.
// ============================================================================
import { NavLink } from 'react-router-dom';
import { UserCog, Building2, Rows3, Cog, Truck, Boxes } from 'lucide-react';

const TABS = [
    { to: '/cadastros/usuarios',  label: 'Usuários',  icon: UserCog },
    { to: '/cadastros/filiais',   label: 'Filiais',   icon: Building2 },
    { to: '/cadastros/faixas',    label: 'Faixas',    icon: Rows3 },
    { to: '/cadastros/maquinas',  label: 'Máquinas',  icon: Cog },
    { to: '/cadastros/caminhoes', label: 'Caminhões', icon: Truck },
    { to: '/cadastros/lotes',     label: 'Lotes',     icon: Boxes }
];

export function CadastroTabs() {
    return (
        <div className="mb-6 border-b border-border overflow-x-auto scrollbar-none -mx-4 px-4 md:mx-0 md:px-0">
            <nav className="flex gap-1 min-w-max" aria-label="Tipos de cadastro">
                {TABS.map(t => (
                    <NavLink
                        key={t.to}
                        to={t.to}
                        className={({ isActive }) =>
                            `flex items-center gap-2 px-4 py-3 text-sm font-semibold
                             border-b-2 -mb-px transition-colors whitespace-nowrap
                             ${isActive
                                ? 'border-primary-700 text-primary-700'
                                : 'border-transparent text-muted hover:text-ink'}`
                        }
                    >
                        <t.icon className="w-4 h-4" strokeWidth={2.25} />
                        {t.label}
                    </NavLink>
                ))}
            </nav>
        </div>
    );
}
