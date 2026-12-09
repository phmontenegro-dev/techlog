/** @type {import('tailwindcss').Config} */
export default {
    content: ['./index.html', './src/**/*.{js,jsx}'],
    theme: {
        // Sobrescrevendo (não estendendo) a escala de borderRadius — quase
        // reto em tudo, visual mais sóbrio/industrial (inspirado no Montrix).
        // 'full' fica de fora (Tailwind mantém 9999px), preservando os
        // poucos elementos que precisam ser círculos de verdade (spinner,
        // bolinha de status, badge de notificação).
        borderRadius: {
            none: '0px',
            sm:   '2px',
            DEFAULT: '2px',
            md:   '2px',
            lg:   '3px',
            xl:   '3px',
            '2xl': '4px',
            '3xl': '4px',
            full: '9999px'
        },
        extend: {
            colors: {
                // Techlog blue — puxado do logo do mockup
                primary: {
                    50:  '#EFF6FF',
                    100: '#DBEAFE',
                    200: '#BFDBFE',
                    400: '#60A5FA',
                    500: '#3B82F6',
                    600: '#2563EB',
                    700: '#1D4ED8',   // ← tom principal
                    800: '#1E40AF',
                    900: '#1E3A8A'
                },
                // Sidebar navy — bem escuro, contraste alto com texto branco
                sidebar: {
                    bg:     '#0F172A',
                    hover:  '#1E293B',
                    border: '#334155'
                },
                // Vermelho de alerta — "Sem etiqueta" e badge
                danger: {
                    50:  '#FEF2F2',
                    500: '#EF4444',
                    600: '#DC2626',
                    700: '#B91C1C'
                },
                // Sinalização de divergência (contagem × B8)
                match: '#16A34A',    // verde: contagem bateu com B8
                under: '#DC2626',    // vermelho: contou menos que B8
                over:  '#EA580C',    // laranja: contou mais que B8
                // Base
                ink:     '#0F172A',
                muted:   '#64748B',
                bg:      '#F8FAFC',
                surface: '#FFFFFF',
                border:  '#E2E8F0'
            },
            fontFamily: {
                sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif']
            },
            boxShadow: {
                card: '0 1px 3px rgba(15, 23, 42, 0.06), 0 1px 2px rgba(15, 23, 42, 0.04)',
                'card-hover': '0 4px 12px rgba(15, 23, 42, 0.08)'
            }
        }
    },
    plugins: []
};
