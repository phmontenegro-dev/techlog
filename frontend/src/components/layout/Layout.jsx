// ============================================================================
// Layout — o shell da aplicação.
//   Desktop (md+): sidebar fixa à esquerda + topbar + conteúdo
//   Mobile (<md): topbar com hamburger + sidebar como drawer
//                 (sem bottom nav — hamburger é a navegação única)
//
// Menu filtrado por role: Operador só vê Inventário/Leitura.
// ============================================================================
import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
    Menu, Bell, LogOut, ChevronDown, ChevronRight,
    UserCircle2,
    Users, PackageOpen, ClipboardList, BarChart3, FileText,
    ScanBarcode, GitCompare, CheckCircle2, FileBarChart,
    UserCog, Building2, Rows3, Cog, Truck, Boxes,
    Factory, PackageCheck, ArrowLeftRight, PackageMinus,
    LineChart, LayoutGrid, History, PlayCircle, ListOrdered, Search
} from 'lucide-react';
import { SidebarLogo, CompactLogo } from './Logo';
import { useAuth } from '../../contexts/AuthContext';
import { useBranch } from '../../contexts/BranchContext';


// ----------------------------------------------------------------------------
// Menu — cada item declara quais roles podem vê-lo.
// Operador só tem acesso à leitura de inventário.
// ----------------------------------------------------------------------------
const ALL_ADMIN = ['Administrador', 'Consulta'];
const ALL_ROLES = ['Administrador', 'Operador', 'Consulta'];
const ADM_OP    = ['Administrador', 'Operador'];

const NAV = [
    { label: 'Cadastro',   to: '/cadastros', icon: Users, roles: ['Administrador'],
      children: [
          { label: 'Usuários',   to: '/cadastros/usuarios',  icon: UserCog,   roles: ['Administrador'] },
          { label: 'Filiais',    to: '/cadastros/filiais',   icon: Building2, roles: ['Administrador'] },
          { label: 'Faixas',     to: '/cadastros/faixas',    icon: Rows3,     roles: ['Administrador'] },
          { label: 'Máquinas',   to: '/cadastros/maquinas',  icon: Cog,       roles: ['Administrador'] },
          { label: 'Caminhões',  to: '/cadastros/caminhoes', icon: Truck,     roles: ['Administrador'] },
          { label: 'Lotes',      to: '/cadastros/lotes',     icon: Boxes,     roles: ['Administrador'] }
      ]
    },
    { label: 'Operações',  to: '/operacoes', icon: PackageOpen, roles: ADM_OP,
      children: [
          { label: 'Endereçamento', to: '/operacoes/enderecamento', icon: Factory,        roles: ADM_OP },
          { label: 'Recebimento',   to: '/operacoes/recebimento',   icon: PackageCheck,    roles: ADM_OP },
          { label: 'Movimentação',  to: '/operacoes/movimentacao',  icon: ArrowLeftRight,  roles: ADM_OP },
          { label: 'Separação',     to: '/operacoes/separacao',     icon: PackageMinus,    roles: ADM_OP },
          { label: 'Expedição',     to: '/operacoes/expedicao',     icon: Truck,           roles: ADM_OP }
      ]
    },
    { label: 'Inventário', to: '/inventario', icon: ClipboardList, roles: ALL_ROLES,
      children: [
          { label: 'Leitura',     to: '/inventario/leitura',     icon: ScanBarcode,   roles: ALL_ROLES },
          { label: 'Conferência', to: '/inventario/conferencia', icon: GitCompare,    roles: ALL_ADMIN },
          { label: 'Aplicar',     to: '/inventario/aplicar',     icon: CheckCircle2,  roles: ['Administrador'] },
          { label: 'Relatório',   to: '/inventario/relatorio',   icon: FileBarChart,  roles: ALL_ADMIN },
          { label: 'Gerenciar',   to: '/inventario/gerenciar',   icon: PlayCircle,   roles: ['Administrador'] }
      ]
    },
    { label: 'Gerencial',  to: '/gerencial', icon: BarChart3, roles: ALL_ADMIN,
      children: [
          { label: 'Indicadores', to: '/gerencial/indicadores', icon: LineChart,  roles: ALL_ADMIN },
          { label: 'Ocupação',    to: '/gerencial/ocupacao',    icon: LayoutGrid, roles: ALL_ADMIN },
          { label: 'Auditoria',   to: '/gerencial/auditoria',   icon: History,    roles: ALL_ADMIN }
      ]
    },
    { label: 'Relatórios', to: '/relatorios', icon: FileText, roles: ALL_ROLES,
      children: [
          { label: 'Consulta',       to: '/relatorios/consulta',      icon: Search,       roles: ALL_ROLES },
          { label: 'Movimentações', to: '/relatorios/movimentacoes',  icon: ListOrdered, roles: ALL_ADMIN },
          { label: 'Estoque Atual', to: '/relatorios/estoque',        icon: Boxes,        roles: ALL_ADMIN }
      ]
    }
];

// Filtra o menu pra role específica
function filterNav(nav, role) {
    if (!role) return [];
    return nav
        .filter(item => item.roles.includes(role))
        .map(item => item.children
            ? { ...item, children: item.children.filter(c => c.roles.includes(role)) }
            : item);
}

// ============================================================================
// Layout principal
// ============================================================================
export function Layout() {
    const [sidebarOpen, setSidebarOpen] = useState(false);

    return (
        <div className="min-h-screen bg-bg flex">
            <Sidebar className="hidden md:flex" />

            {sidebarOpen && (
                <div className="md:hidden fixed inset-0 z-40 flex">
                    <div className="fixed inset-0 bg-ink/40" onClick={() => setSidebarOpen(false)} />
                    <Sidebar className="relative flex" onNavigate={() => setSidebarOpen(false)} />
                </div>
            )}

            <div className="flex-1 flex flex-col min-w-0">
                <TopBar onMenuClick={() => setSidebarOpen(true)} />
                <main className="flex-1 pb-8">
                    <Outlet />
                </main>
                <Footer className="hidden md:block" />
            </div>
        </div>
    );
}

// ============================================================================
// Sidebar
// ============================================================================
function Sidebar({ className = '', onNavigate }) {
    const { user, logout } = useAuth();
    const { branch } = useBranch();
    const navigate = useNavigate();
    const [userMenuOpen, setUserMenuOpen] = useState(false);
    const visibleNav = filterNav(NAV, user?.role);

    return (
        <aside className={`${className} bg-sidebar-bg text-white w-64 flex-col shrink-0`}>
            <div className="px-5 py-6 border-b border-sidebar-border">
                <SidebarLogo />
            </div>

            {branch && (
                <button
                    onClick={() => { navigate('/selecionar-unidade'); onNavigate?.(); }}
                    className="mx-3 mt-3 flex items-center gap-2 px-3 py-2 rounded-lg
                               bg-sidebar-hover hover:bg-primary-700/20 border border-sidebar-border
                               transition-colors text-left"
                >
                    <Building2 className="w-4 h-4 text-primary-400 shrink-0" strokeWidth={2} />
                    <div className="flex-1 min-w-0">
                        <div className="text-xs font-bold text-white truncate">{branch.name}</div>
                        <div className="text-[10px] text-slate-400">trocar unidade</div>
                    </div>
                </button>
            )}

            <nav className="flex-1 px-3 py-4 overflow-y-auto scrollbar-none">
                <ul className="space-y-1">
                    {visibleNav.map(item => (
                        <SidebarItem key={item.to} item={item} onNavigate={onNavigate} />
                    ))}
                </ul>
            </nav>

            <div className="border-t border-sidebar-border p-3 relative">
                <button
                    onClick={() => setUserMenuOpen(o => !o)}
                    className="w-full flex items-center gap-3 px-2 py-2 rounded-lg
                               hover:bg-sidebar-hover transition-colors"
                >
                    <UserCircle2 className="w-8 h-8 shrink-0 text-slate-300" strokeWidth={1.5} />
                    <div className="flex-1 text-left min-w-0">
                        <div className="text-sm font-semibold text-white truncate">
                            {user?.user_name || 'Usuário'}
                        </div>
                        <div className="text-xs text-slate-400">
                            {user?.role || ''}
                        </div>
                    </div>
                    <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform
                                              ${userMenuOpen ? 'rotate-180' : ''}`} />
                </button>
                {userMenuOpen && (
                    <div className="absolute bottom-full left-3 right-3 mb-2 bg-white text-ink
                                    rounded-lg shadow-xl border border-border py-1">
                        <button onClick={logout}
                                className="w-full flex items-center gap-2 px-3 py-2 text-sm
                                           hover:bg-slate-100 text-left">
                            <LogOut className="w-4 h-4" />
                            Sair
                        </button>
                    </div>
                )}
            </div>

            <div className="px-4 pb-4 text-xs text-slate-500">
                Desenvolvido pela equipe Techlog
            </div>
        </aside>
    );
}

// ----------------------------------------------------------------------------
// Item do sidebar — trata pais e filhos
// ----------------------------------------------------------------------------
function SidebarItem({ item, onNavigate }) {
    const location = useLocation();
    const hasChildren = !!item.children?.length;
    const isActiveGroup = location.pathname === item.to
                        || location.pathname.startsWith(item.to + '/');

    return (
        <li>
            <NavLink
                to={item.to}
                onClick={onNavigate}
                end={!hasChildren}
                className={({ isActive }) => {
                    const active = hasChildren
                        ? location.pathname === item.to
                        : isActive;
                    return `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium
                            transition-colors
                            ${active
                                ? 'bg-primary-700 text-white shadow-sm'
                                : isActiveGroup && hasChildren
                                    ? 'text-white hover:bg-sidebar-hover'
                                    : 'text-slate-300 hover:bg-sidebar-hover hover:text-white'}`;
                }}
            >
                <item.icon className="w-5 h-5 shrink-0" strokeWidth={2} />
                <span className="flex-1 text-left">{item.label}</span>
                {hasChildren
                    ? <ChevronDown className={`w-4 h-4 transition-transform
                                                ${isActiveGroup ? 'rotate-180' : ''}
                                                opacity-70`} />
                    : <ChevronRight className="w-4 h-4 opacity-40" />}
            </NavLink>

            {hasChildren && isActiveGroup && (
                <ul className="mt-1 ml-4 space-y-0.5 border-l border-sidebar-border pl-3 pb-1">
                    {item.children.map(child => (
                        <li key={child.to}>
                            <NavLink
                                to={child.to}
                                onClick={onNavigate}
                                className={({ isActive }) =>
                                    `flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium
                                     transition-colors
                                     ${isActive
                                         ? 'bg-primary-700 text-white'
                                         : 'text-slate-300 hover:bg-sidebar-hover hover:text-white'}`
                                }
                            >
                                <child.icon className="w-4 h-4 shrink-0" strokeWidth={2.25} />
                                <span>{child.label}</span>
                            </NavLink>
                        </li>
                    ))}
                </ul>
            )}
        </li>
    );
}

// ============================================================================
// TopBar
// ============================================================================
function TopBar({ onMenuClick }) {
    const { user, logout } = useAuth();
    const { branch } = useBranch();
    const navigate = useNavigate();
    const [userMenu, setUserMenu] = useState(false);

    return (
        <header className="bg-surface border-b border-border px-4 md:px-6 py-3 flex items-center gap-3">
            <button onClick={onMenuClick}
                    className="md:hidden p-2 -ml-2 rounded-lg hover:bg-slate-100"
                    aria-label="Menu">
                <Menu className="w-6 h-6 text-ink" />
            </button>

            <div className="md:hidden">
                <CompactLogo />
            </div>

            {/* Indicador de unidade — clicável pra trocar */}
            {branch && (
                <button
                    onClick={() => navigate('/selecionar-unidade')}
                    className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-lg
                               border border-border hover:border-primary-300 hover:bg-primary-50
                               transition-colors ml-2"
                    title="Trocar unidade"
                >
                    <Building2 className="w-4 h-4 text-primary-700" strokeWidth={2} />
                    <span className="text-sm font-semibold text-ink">{branch.name}</span>
                </button>
            )}

            <div className="flex-1" />

            <button className="relative p-2 rounded-lg hover:bg-slate-100" aria-label="Notificações">
                <Bell className="w-5 h-5 text-ink" strokeWidth={2} />
                <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1
                                 bg-danger-600 text-white text-[10px] font-bold
                                 rounded-full flex items-center justify-center">
                    3
                </span>
            </button>

            <div className="hidden md:block relative">
                <button onClick={() => setUserMenu(o => !o)}
                        className="flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-lg
                                   hover:bg-slate-100 transition-colors">
                    <UserCircle2 className="w-8 h-8 text-slate-500" strokeWidth={1.5} />
                    <span className="text-sm font-semibold text-ink hidden lg:inline">
                        {user?.user_name?.split(' ')[0] || 'Usuário'}
                    </span>
                    <ChevronDown className="w-4 h-4 text-muted" />
                </button>
                {userMenu && (
                    <div className="absolute right-0 top-full mt-1 bg-white rounded-lg shadow-xl
                                    border border-border py-1 min-w-[180px] z-40">
                        <div className="px-3 py-2 border-b border-border">
                            <div className="text-sm font-semibold">{user?.user_name}</div>
                            <div className="text-xs text-muted">{user?.role}</div>
                        </div>
                        <button onClick={logout}
                                className="w-full flex items-center gap-2 px-3 py-2 text-sm
                                           hover:bg-slate-100 text-left">
                            <LogOut className="w-4 h-4" />
                            Sair
                        </button>
                    </div>
                )}
            </div>
        </header>
    );
}

function Footer({ className = '' }) {
    return (
        <footer className={`${className} px-6 py-4 border-t border-border
                             flex items-center justify-between text-xs text-muted`}>
            <div>Techlog WMS · Versão 2.0.0</div>
        </footer>
    );
}
