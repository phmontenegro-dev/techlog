// ============================================================================
// src/contexts/BranchContext.jsx
// Unidade (filial) selecionada na sessão atual. Persiste em localStorage
// pra sobreviver a refresh, mas é limpa no logout — trocar de usuário
// sempre passa pela tela de seleção de novo.
// ============================================================================
import { createContext, useContext, useState } from 'react';

const BranchContext = createContext(null);

export function BranchProvider({ children }) {
    const [branch, setBranchState] = useState(() => {
        try {
            const cached = localStorage.getItem('techlog_branch');
            return cached ? JSON.parse(cached) : null;
        } catch { return null; }
    });

    function setBranch(b) {
        setBranchState(b);
        if (b) localStorage.setItem('techlog_branch', JSON.stringify(b));
        else localStorage.removeItem('techlog_branch');
    }

    function clearBranch() {
        setBranch(null);
    }

    return (
        <BranchContext.Provider value={{ branch, setBranch, clearBranch }}>
            {children}
        </BranchContext.Provider>
    );
}

export function useBranch() {
    const ctx = useContext(BranchContext);
    if (!ctx) throw new Error('useBranch precisa estar dentro de BranchProvider');
    return ctx;
}
