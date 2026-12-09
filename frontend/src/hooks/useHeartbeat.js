// ============================================================================
// hooks/useHeartbeat.js
//
// Faz ping periódico no backend enquanto o usuário está logado. Backend
// atualiza db_user.last_seen_at, que alimenta a tela de "Usuários ativos".
//
// - Intervalo: 2 min (HEARTBEAT_MS). Bem menos tráfego que polling agressivo.
// - Só ativa se `user` está setado (evita ping antes do login ou depois do logout).
// - Se a aba fica em segundo plano por muito tempo, o ping falha silencioso —
//   ao voltar, próximo tick reativa. Tolerância de 5min no backend cobre isso.
// - Se der 401 (token expirou), o interceptor global do api já cuida.
//
// Uso: chamar useHeartbeat() dentro de um componente que só monta quando
// o app já tem contexto de auth (ex: dentro do App após AuthProvider).
// ============================================================================
import { useEffect } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';

const HEARTBEAT_MS = 2 * 60 * 1000;   // 2 minutos

export function useHeartbeat() {
    const { user } = useAuth();

    useEffect(() => {
        if (!user) return;   // sem usuário, sem heartbeat

        // Ping imediato ao montar (garante last_seen atualizado logo após login)
        api.post('/api/auth/heartbeat').catch(() => { /* silencioso */ });

        const id = setInterval(() => {
            api.post('/api/auth/heartbeat').catch(() => { /* silencioso */ });
        }, HEARTBEAT_MS);

        return () => clearInterval(id);
    }, [user]);
}
