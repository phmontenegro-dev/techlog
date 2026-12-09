// ============================================================================
// Placeholder — usada nas abas ainda não construídas.
// ============================================================================
import { Construction } from 'lucide-react';
import { useLocation } from 'react-router-dom';

export function Placeholder() {
    const { pathname } = useLocation();
    const name = pathname.slice(1).replace(/^./, c => c.toUpperCase());
    return (
        <div className="max-w-4xl mx-auto p-4 md:p-8">
            <div className="bg-surface rounded-2xl border border-border p-12 text-center">
                <div className="inline-flex bg-primary-50 rounded-2xl p-4 mb-4">
                    <Construction className="w-10 h-10 text-primary-700" strokeWidth={1.5} />
                </div>
                <h1 className="text-2xl font-bold text-ink mb-2">{name}</h1>
                <p className="text-muted max-w-md mx-auto">
                    Essa área ainda está sendo construída. A gente vem aqui logo depois
                    de fechar a tela de inventário — mesma linguagem visual, mesmos
                    controles.
                </p>
            </div>
        </div>
    );
}
