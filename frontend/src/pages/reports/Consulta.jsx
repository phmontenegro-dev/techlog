// ============================================================================
// Relatório — Consulta. Duas buscas simples pra chão de fábrica:
//   1. Digita o lote → última posição/evento conhecido (mesmo que já
//      tenha saído do estoque — rastreabilidade completa).
//   2. Escolhe a faixa → lotes que estão lá agora.
//
// Aberta pra Operador também (diferente de Movimentações/Estoque Atual,
// que são só Admin/Consulta) — é ferramenta de consulta rápida, não
// relatório gerencial.
// ============================================================================
import { useEffect, useState } from 'react';
import {
    Search, ScanBarcode, Rows3, MapPin, PackageX, Boxes, Clock
} from 'lucide-react';
import { api, apiError } from '../../lib/api';
import { Card, Button, Input, Select, useToast } from '../../components/ui';
import { useBranch } from '../../contexts/BranchContext';
import { ReportsTabs } from './ReportsTabs';

const MOV_LABELS = {
    ENDERECAMENTO: 'Endereçamento',
    RECEBIMENTO: 'Recebimento',
    MOVIMENTACAO: 'Movimentação',
    SEPARACAO: 'Separação',
    EXPEDICAO: 'Expedição',
    INVENTARIO: 'Inventário'
};

export function Consulta() {
    const toast = useToast();
    const { branch } = useBranch();

    return (
        <div className="space-y-5">
            <ReportsTabs />
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <LotLookupCard branch={branch} toast={toast} />
                <StreetLookupCard branch={branch} toast={toast} />
            </div>
        </div>
    );
}

// ============================================================================
// Busca por lote
// ============================================================================
function LotLookupCard({ branch, toast }) {
    const [batch, setBatch] = useState('');
    const [results, setResults] = useState(null);
    const [loading, setLoading] = useState(false);
    const [searched, setSearched] = useState(false);

    async function onSearch(e) {
        e.preventDefault();
        if (!batch.trim()) return toast.warning('Digite o lote pra buscar.');
        setLoading(true);
        setSearched(true);
        try {
            const { data } = await api.get('/api/reports/lot-lookup', {
                params: { branch_id: branch.id, batch: batch.trim() }
            });
            setResults(data.results || []);
        } catch (err) {
            toast.error(apiError(err).message);
            setResults([]);
        } finally {
            setLoading(false);
        }
    }

    return (
        <Card padding="md">
            <h2 className="text-sm font-bold text-ink mb-1 flex items-center gap-2">
                <ScanBarcode className="w-4 h-4 text-primary-700" />
                Buscar por lote
            </h2>
            <p className="text-xs text-muted mb-4">
                Digite o lote (ou parte dele) pra ver a última posição conhecida.
            </p>

            <form onSubmit={onSearch} className="flex gap-2 mb-4">
                <div className="flex-1">
                    <Input
                        placeholder="Ex: LOTE_A"
                        icon={Search}
                        value={batch}
                        onChange={e => setBatch(e.target.value)}
                        autoComplete="off"
                    />
                </div>
                <Button type="submit" variant="primary" loading={loading}>
                    Buscar
                </Button>
            </form>

            {searched && !loading && results?.length === 0 && (
                <div className="text-center py-8 text-sm text-muted">
                    <PackageX className="w-8 h-8 mx-auto mb-2 text-muted" strokeWidth={1.5} />
                    Nenhum lote encontrado com esse código.
                </div>
            )}

            {results && results.length > 0 && (
                <div className="space-y-2">
                    {results.map((r, i) => <LotResultRow key={i} r={r} />)}
                </div>
            )}
        </Card>
    );
}

function LotResultRow({ r }) {
    const inStock = !!r.street_name;
    return (
        <div className={`rounded-lg border p-3 ${inStock ? 'bg-green-50 border-green-200' : 'bg-slate-50 border-slate-200'}`}>
            <div className="flex items-center justify-between mb-1">
                <div>
                    <div className="text-sm font-bold text-ink">{r.batch}</div>
                    <div className="font-mono text-xs text-muted">{r.product}</div>
                </div>
                <div className="text-right">
                    <div className="text-sm font-bold text-ink tabular-nums">
                        {parseFloat(r.quantity)} <span className="text-xs font-semibold text-muted">{r.unit || 'KG'}</span>
                    </div>
                </div>
            </div>
            {inStock ? (
                <div className="flex items-center gap-1.5 text-xs font-semibold text-match mt-2">
                    <MapPin className="w-3.5 h-3.5" />
                    Está na faixa {r.street_name}{r.zone ? ` · ${r.zone}` : ''}
                </div>
            ) : (
                <div className="flex items-center gap-1.5 text-xs font-semibold text-over mt-2">
                    <PackageX className="w-3.5 h-3.5" />
                    Não está mais em estoque — último evento: {MOV_LABELS[r.mov_type] || r.mov_type}
                </div>
            )}
            <div className="flex items-center gap-1.5 text-[11px] text-muted mt-1">
                <Clock className="w-3 h-3" />
                {formatDate(r.moved_at)} por {r.last_moved_by}
            </div>
        </div>
    );
}

// ============================================================================
// Busca por faixa
// ============================================================================
function StreetLookupCard({ branch, toast }) {
    const [streets, setStreets] = useState([]);
    const [streetId, setStreetId] = useState('');
    const [lots, setLots] = useState(null);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        if (!branch) return;
        api.get('/api/streets', { params: { branch_id: branch.id } })
            .then(r => setStreets(r.data.streets || []))
            .catch(err => toast.error(apiError(err).message));
        // eslint-disable-next-line
    }, [branch]);

    useEffect(() => {
        if (!streetId) { setLots(null); return; }
        setLoading(true);
        api.get('/api/reports/street-lots', { params: { street_id: streetId } })
            .then(r => setLots(r.data.lots || []))
            .catch(err => toast.error(apiError(err).message))
            .finally(() => setLoading(false));
    }, [streetId]);

    const totalQty = (lots || []).reduce((s, l) => s + parseFloat(l.quantity || 0), 0);

    return (
        <Card padding="md">
            <h2 className="text-sm font-bold text-ink mb-1 flex items-center gap-2">
                <Rows3 className="w-4 h-4 text-primary-700" />
                Buscar por faixa
            </h2>
            <p className="text-xs text-muted mb-4">
                Escolha a faixa pra ver os lotes que estão lá agora.
            </p>

            <Select value={streetId} onChange={e => setStreetId(e.target.value)} className="mb-4">
                <option value="">Selecione a faixa</option>
                {streets.map(s => (
                    <option key={s.id} value={s.id}>
                        {s.street_name}{s.zone ? ` · ${s.zone}` : ''}
                    </option>
                ))}
            </Select>

            {loading && <div className="text-center py-8 text-sm text-muted">Carregando…</div>}

            {!loading && streetId && lots?.length === 0 && (
                <div className="text-center py-8 text-sm text-muted">
                    <Boxes className="w-8 h-8 mx-auto mb-2 text-muted" strokeWidth={1.5} />
                    Nenhum lote nessa faixa no momento.
                </div>
            )}

            {!loading && lots && lots.length > 0 && (
                <>
                    <div className="flex items-center justify-between text-xs font-semibold text-muted mb-2 px-1">
                        <span>{lots.length} {lots.length === 1 ? 'lote' : 'lotes'}</span>
                        <span>Total: {totalQty.toLocaleString('pt-BR')}</span>
                    </div>
                    <div className="space-y-2">
                        {lots.map((l, i) => (
                            <div key={i} className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-lg p-3">
                                <div>
                                    <div className="text-sm font-bold text-ink">{l.batch}</div>
                                    <div className="font-mono text-xs text-muted">{l.product}</div>
                                </div>
                                <div className="text-right">
                                    <div className="text-sm font-bold text-ink tabular-nums">
                                        {parseFloat(l.quantity)} <span className="text-xs font-semibold text-muted">{l.unit || 'KG'}</span>
                                    </div>
                                    <div className="text-[10px] text-muted">{formatDate(l.moved_at)}</div>
                                </div>
                            </div>
                        ))}
                    </div>
                </>
            )}
        </Card>
    );
}

function formatDate(iso) {
    return new Date(iso).toLocaleString('pt-BR', {
        day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
    });
}
