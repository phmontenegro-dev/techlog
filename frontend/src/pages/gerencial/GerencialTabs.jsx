// ============================================================================
// GerencialTabs — sub-navegação visual dentro de cada tela gerencial.
// ============================================================================
import { NavLink } from 'react-router-dom';
import { LineChart, LayoutGrid, History } from 'lucide-react';

const TABS = [
    { to: '/gerencial/indicadores', label: 'Indicadores', icon: LineChart },
    { to: '/gerencial/ocupacao',    label: 'Ocupação',    icon: LayoutGrid },
    { to: '/gerencial/auditoria',   label: 'Auditoria',   icon: History }
];

export function GerencialTabs() {
    return (
        <div className="mb-6 border-b border-border overflow-x-auto scrollbar-none -mx-4 px-4 md:mx-0 md:px-0">
            <nav className="flex gap-1 min-w-max" aria-label="Seções gerenciais">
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
