// ============================================================================
// operationConfig.js — fonte única de verdade sobre os 5 tipos de operação.
//
// Cada tipo declara:
//   - campos exigidos no início (start) e no fim (finalize) — batem 1:1
//     com REQUIRED.start/finalize do backend (operationDraftModel.js)
//   - ícone e descrição pra UI
//
// FIELD_META mapeia cada nome de campo pro tipo de controle (texto ou
// select) e de onde vêm as opções — permite renderizar os forms de forma
// genérica em vez de 5 formulários hard-coded.
// ============================================================================
import {
    Factory, Truck as TruckIcon, ArrowLeftRight, PackageMinus, PackageCheck
} from 'lucide-react';

export const OPERATION_TYPES = ['ENDERECAMENTO', 'RECEBIMENTO', 'MOVIMENTACAO', 'SEPARACAO', 'EXPEDICAO'];

export const OPERATION_CONFIG = {
    ENDERECAMENTO: {
        label: 'Endereçamento',
        subtitle: 'Produção → faixa',
        icon: Factory,
        color: 'text-primary-700 bg-primary-50 border-primary-200',
        startFields: ['op_doc', 'machine_id'],
        finalizeFields: ['street_destination_id']
    },
    RECEBIMENTO: {
        label: 'Recebimento',
        subtitle: 'Entrada de carga → faixa',
        icon: PackageCheck,
        color: 'text-match bg-green-50 border-green-200',
        startFields: ['nf_doc', 'truck_id'],
        finalizeFields: ['street_destination_id']
    },
    MOVIMENTACAO: {
        label: 'Movimentação',
        subtitle: 'Faixa → faixa',
        icon: ArrowLeftRight,
        color: 'text-over bg-orange-50 border-orange-200',
        startFields: ['street_origin_id'],
        finalizeFields: ['street_destination_id']
    },
    SEPARACAO: {
        label: 'Separação',
        subtitle: 'Faixa → máquina',
        icon: PackageMinus,
        color: 'text-ink bg-slate-100 border-slate-200',
        startFields: ['street_origin_id'],
        finalizeFields: ['machine_id', 'op_doc']
    },
    EXPEDICAO: {
        label: 'Expedição',
        subtitle: 'Faixa → caminhão',
        icon: TruckIcon,
        color: 'text-under bg-danger-50 border-danger-500/30',
        startFields: ['street_origin_id'],
        finalizeFields: ['truck_id', 'nf_doc']
    }
};

// Metadados de cada campo — controla como ele é renderizado no form
export const FIELD_META = {
    op_doc: { label: 'Ordem de Produção (OP)', type: 'text', placeholder: 'Ex: OP-1234' },
    nf_doc: { label: 'Nota Fiscal (NF)', type: 'text', placeholder: 'Ex: NF-9876' },
    machine_id: { label: 'Máquina', type: 'select', source: 'machines' },
    truck_id: { label: 'Caminhão', type: 'select', source: 'trucks' },
    street_origin_id: { label: 'Faixa de origem', type: 'select', source: 'streets' },
    street_destination_id: { label: 'Faixa de destino', type: 'select', source: 'streets' }
};
