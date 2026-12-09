// ============================================================================
// src/lib/api.js
// Cliente axios com token JWT injetado automaticamente.
// Em produção usa VITE_API_URL, em dev usa /api (via proxy do Vite).
// ============================================================================
import axios from 'axios';

const baseURL = import.meta.env.VITE_API_URL
    ? `${import.meta.env.VITE_API_URL}`
    : '';

export const api = axios.create({
    baseURL,
    headers: { 'Content-Type': 'application/json' }
});

// Injeta token em toda request
api.interceptors.request.use(config => {
    const token = localStorage.getItem('techlog_token');
    if (token) config.headers.Authorization = `Bearer ${token}`;
    return config;
});

// Detecta 401 e desloga
api.interceptors.response.use(
    r => r,
    err => {
        if (err.response?.status === 401) {
            localStorage.removeItem('techlog_token');
            localStorage.removeItem('techlog_user');
            // Só redireciona se não estivermos já no login
            if (!window.location.pathname.startsWith('/login')) {
                window.location.href = '/login';
            }
        }
        return Promise.reject(err);
    }
);

/**
 * Extrai mensagem de erro amigável de qualquer response Axios.
 * Prioriza { code, error } vindo do backend, cai pra genéricos como fallback.
 */
export function apiError(err) {
    if (err.response?.data?.error) {
        return { message: err.response.data.error, code: err.response.data.code || null };
    }
    if (err.message === 'Network Error') {
        return { message: 'Sem conexão com o servidor.', code: 'network' };
    }
    return { message: err.message || 'Erro desconhecido.', code: 'unknown' };
}
