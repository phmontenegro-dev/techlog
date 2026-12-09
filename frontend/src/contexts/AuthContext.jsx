// ============================================================================
// src/contexts/AuthContext.jsx
// Estado de autenticação global — token, usuário, login/logout.
// ============================================================================
import { createContext, useContext, useState, useEffect } from 'react';
import { api, apiError } from '../lib/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
    const [user, setUser] = useState(() => {
        try {
            const cached = localStorage.getItem('techlog_user');
            return cached ? JSON.parse(cached) : null;
        } catch { return null; }
    });
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        // Se tem token no storage mas nem user, tenta buscar
        const token = localStorage.getItem('techlog_token');
        if (token && !user) {
            api.get('/api/auth/me')
                .then(r => {
                    setUser(r.data.user);
                    localStorage.setItem('techlog_user', JSON.stringify(r.data.user));
                })
                .catch(() => {
                    localStorage.removeItem('techlog_token');
                    localStorage.removeItem('techlog_user');
                });
        }
    }, []);

    async function login(loginStr, password) {
        setLoading(true);
        try {
            const { data } = await api.post('/api/auth/login', {
                login: loginStr,
                password
            });
            localStorage.setItem('techlog_token', data.token);
            localStorage.setItem('techlog_user', JSON.stringify(data.user));
            setUser(data.user);
            return { ok: true };
        } catch (err) {
            const { message } = apiError(err);
            return { ok: false, error: message };
        } finally {
            setLoading(false);
        }
    }

    function logout() {
        localStorage.removeItem('techlog_token');
        localStorage.removeItem('techlog_user');
        localStorage.removeItem('techlog_branch');
        setUser(null);
        window.location.href = '/login';
    }

    return (
        <AuthContext.Provider value={{ user, loading, login, logout }}>
            {children}
        </AuthContext.Provider>
    );
}

export function useAuth() {
    const ctx = useContext(AuthContext);
    if (!ctx) throw new Error('useAuth precisa estar dentro de AuthProvider');
    return ctx;
}
