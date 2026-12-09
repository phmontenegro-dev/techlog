// ============================================================================
// pages/reports/ProductLookup.jsx
//
// Consulta de cadastro de produto (db_sb1). O colaborador digita parte da
// descrição ou o código; a busca vai ao backend (ILIKE) e retorna cards
// com todas as informações do produto.
//
// Debounce curto pra não bater no backend a cada tecla mas manter
// responsividade — o usuário digita 3-4 letras e já tem retorno.
// ============================================================================
import { useEffect, useState, useRef } from 'react';
import { Search, Package, MapPin, Layers, Ruler, Copy } from 'lucide-react';
import { api, apiError } from '../../lib/api';
import { Card, Input, useToast } from '../../components/ui';
import { ReportsTabs } from './ReportsTabs';

const DEBOUNCE_MS = 300;
const MIN_CHARS   = 2;

export function ProductLookup() {
    const toast                     = useToast();
    const [q, setQ]                 = useState('');
    const [products, setProducts]   = useState([]);
    const [loading, setLoading]     = useState(false);
    const [hint, setHint]           = useState('');
    const debounceRef               = useRef(null);

    useEffect(() => {
        clearTimeout(debounceRef.current);

        const trimmed = q.trim();
        if (trimmed.length < MIN_CHARS) {
            setProducts([]);
            setHint(trimmed ? `Digite pelo menos ${MIN_CHARS} caracteres.` : '');
            return;
        }

        debounceRef.current = setTimeout(() => {
            setLoading(true);
            api.get('/api/reports/product-lookup', { params: { q: trimmed } })
                .then(r => {
                    setProducts(r.data.products || []);
                    setHint(r.data.total === 0 ? 'Nenhum produto encontrado.' : '');
                })
                .catch(err => {
                    setProducts([]);
                    toast.error(apiError(err).message);
                })
                .finally(() => setLoading(false));
        }, DEBOUNCE_MS);

        return () => clearTimeout(debounceRef.current);
    }, [q]);

    return (
        <>
            <ReportsTabs />

            <div className="mb-6">
                <label className="block text-sm font-semibold text-ink mb-2">
                    Buscar produto
                </label>
                <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
                    <Input
                        autoFocus
                        value={q}
                        onChange={e => setQ(e.target.value)}
                        placeholder="Descrição ou código do produto…"
                        className="pl-9"
                    />
                </div>
                <p className="text-xs text-muted mt-1.5">
                    Busca por descrição ou código do produto. Mínimo {MIN_CHARS} caracteres.
                </p>
            </div>

            {loading && (
                <div className="text-center py-8 text-muted text-sm">Buscando…</div>
            )}

            {!loading && hint && (
                <div className="text-center py-8 text-muted text-sm">{hint}</div>
            )}

            {!loading && products.length > 0 && (
                <>
                    <div className="text-xs text-muted mb-3">
                        {products.length} produto(s) encontrado(s)
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {products.map(p => (
                            <ProductCard key={p.id} product={p} toast={toast} />
                        ))}
                    </div>
                </>
            )}
        </>
    );
}

function ProductCard({ product, toast }) {
    async function handleCopy() {
        const code = product.cod_produto;
        if (!code) return;
        try {
            // API moderna (funciona em https e localhost)
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(code);
            } else {
                // Fallback pra contextos http sem clipboard API
                const ta = document.createElement('textarea');
                ta.value = code;
                ta.style.position = 'fixed';
                ta.style.opacity  = '0';
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                document.body.removeChild(ta);
            }
            toast.success(`Código ${code} copiado.`);
        } catch (err) {
            toast.error('Não foi possível copiar. Copie manualmente.');
        }
    }

    return (
        <div
            onClick={handleCopy}
            title="Clique pra copiar o código do produto"
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleCopy(); } }}
            className="cursor-pointer transition-all rounded-xl
                       hover:shadow-md active:scale-[0.99]
                       focus:outline-none focus:ring-2 focus:ring-primary-500"
        >
            <Card className="p-4 hover:border-primary-400">
                <div className="flex items-start gap-3 mb-3">
                    <div className="mt-0.5 p-2 rounded-lg bg-primary-50 text-primary-700">
                        <Package className="w-5 h-5" strokeWidth={2.25} />
                    </div>
                    <div className="min-w-0 flex-1">
                        <div className="text-sm font-bold text-ink leading-tight">
                            {product.desc_produto || <span className="text-muted italic">Sem descrição</span>}
                        </div>
                        <div className="font-mono text-xs text-muted mt-0.5 flex items-center gap-1.5">
                            {product.cod_produto}
                            <Copy className="w-3 h-3 opacity-60" strokeWidth={2.5} />
                        </div>
                    </div>
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs">
                    <InfoTile
                        icon={Ruler}
                        label="UM"
                        value={product.un_produto || '—'}
                    />
                    <InfoTile
                        icon={MapPin}
                        label="Endereço"
                        value={formatFlag(product.cntr_endereco)}
                    />
                    <InfoTile
                        icon={Layers}
                        label="Lote"
                        value={formatFlag(product.cntr_lote)}
                    />
                </div>
            </Card>
        </div>
    );
}

function InfoTile({ icon: Icon, label, value }) {
    return (
        <div className="bg-slate-50 rounded-md p-2 flex flex-col items-center gap-0.5">
            <div className="flex items-center gap-1 text-muted uppercase text-[10px] font-semibold tracking-wide">
                <Icon className="w-3 h-3" strokeWidth={2.5} />
                {label}
            </div>
            <div className="text-sm font-bold text-ink">{value}</div>
        </div>
    );
}

// Formata os flags do Protheus (S/N/L) em algo legível.
function formatFlag(v) {
    if (!v) return '—';
    const norm = String(v).trim().toUpperCase();
    if (norm === 'S') return 'Sim';
    if (norm === 'N') return 'Não';
    if (norm === 'L') return 'Lote+Val';
    return norm;
}