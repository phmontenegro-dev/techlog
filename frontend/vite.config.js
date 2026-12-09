import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
    plugins: [react()],
    server: {
        port: 5173,
        // host: true bind em 0.0.0.0 — aceita conexões da rede local.
        // Sem isso, Vite só aceita conexões de localhost (default).
        host: true,
        proxy: {
            // No dev, o próprio Vite proxya /api pro backend.
            // Vantagem: o browser em qualquer dispositivo chama /api do
            // Vite (:5173), e o Vite (que roda no mesmo servidor do
            // backend) faz o encaminhamento — não precisa cliente saber
            // IP do backend, nem CORS, nem nada.
            '/api': {
                target: process.env.VITE_API_URL || 'http://localhost:5050',
                changeOrigin: true
            },
            '/health': {
                target: process.env.VITE_API_URL || 'http://localhost:5050',
                changeOrigin: true
            }
        }
    }
});
