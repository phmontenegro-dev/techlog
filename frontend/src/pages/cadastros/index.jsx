// ============================================================================
// CadastroLayout — wrapper das sub-telas de cadastro.
// Mesmo padrão do InventoryLayout: cabeçalho comum + Outlet. Navegação entre
// sub-telas via sidebar (desktop) ou hamburger-drawer (mobile).
// ============================================================================
import { Outlet } from 'react-router-dom';

export function CadastroLayout() {
    return (
        <div className="max-w-6xl mx-auto p-4 md:p-8 pb-8">
            <div className="mb-6">
                <h1 className="text-2xl md:text-3xl font-bold text-ink">Cadastro</h1>
                <div className="mt-1 text-sm text-muted">
                    <span>Início</span>
                    <span className="mx-1.5">/</span>
                    <span className="text-primary-700 font-medium">Cadastro</span>
                </div>
            </div>
            <Outlet />
        </div>
    );
}
