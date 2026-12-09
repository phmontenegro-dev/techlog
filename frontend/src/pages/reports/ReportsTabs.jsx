// ============================================================================
// ReportsTabs — sub-navegação visual dentro de cada tela de relatório.
// Filtra por role: Operador só vê "Consulta" e "Consultar Produto"
// (Movimentações e Estoque Atual são Admin/Consulta apenas).
// ============================================================================
import { NavLink } from 'react-router-dom';
import { Search, ListOrdered, Boxes, Package, Users } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';

const TABS = [
    { to: '/relatorios/consulta',      label: 'Consulta',           icon: Search,       roles: ['Administrador', 'Operador', 'Consulta'] },
    { to: '/relatorios/produto',       label: 'Consultar Produto',  icon: Package,      roles: ['Administrador', 'Operador', 'Consulta'] },
    { to: '/relatorios/movimentacoes', label: 'Movimentações',      icon: ListOrdered,  roles: ['Administrador', 'Consulta'] },
    { to: '/relatorios/estoque',       label: 'Estoque Atual',      icon: Boxes,        roles: ['Administrador', 'Consulta'] },
    { to: '/relatorios/usuarios',      label: 'Usuários Ativos',    icon: Users,        roles: ['Administrador'] }
];

export function ReportsTabs() {
    const { user } = useAuth();
    const visible = TABS.filter(t => t.roles.includes(user?.role));

    return (
        <div className="mb-6 border-b border-border overflow-x-auto scrollbar-none -mx-4 px-4 md:mx-0 md:px-0">
            <nav className="flex gap-1 min-w-max" aria-label="Tipos de relatório">
                {visible.map(t => (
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
