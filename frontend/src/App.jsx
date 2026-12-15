// ============================================================================
// App — router principal + providers globais (auth, filial, toast).
//
// Guard triplo:
//   - RequireAuth: exige login
//   - RequireBranch: exige unidade selecionada (redireciona pra tela de
//                    seleção se ainda não escolheu, preservando destino)
//   - RoleGate: exige role específica pra ver a rota
//
// AppRoutes fica DENTRO do AuthProvider — necessário pro useHeartbeat
// (que usa useAuth) funcionar. Chamar useHeartbeat direto em App() dá
// erro porque nesse nível o contexto ainda não existe.
// ============================================================================
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { BranchProvider, useBranch } from './contexts/BranchContext';
import { ToastProvider } from './components/ui';
import { Layout } from './components/layout/Layout';
import { Login } from './pages/Login';
import { SelectLocation } from './pages/SelectLocation';
import { Placeholder } from './pages/Placeholder';
import { ManageCycles }     from './pages/inventory/ManageCycles';

import { InventoryLayout }   from './pages/inventory';
import { Reading }           from './pages/inventory/Reading';
import { Conference }        from './pages/inventory/Conference';
import { ConferenceDetail }  from './pages/inventory/ConferenceDetail';
import { Apply }             from './pages/inventory/Apply';
import { Report }            from './pages/inventory/Report';

import { CadastroLayout } from './pages/cadastros';
import { Users }    from './pages/cadastros/Users';
import { Branches } from './pages/cadastros/Branches';
import { Streets }  from './pages/cadastros/Streets';
import { Machines } from './pages/cadastros/Machines';
import { Trucks }   from './pages/cadastros/Trucks';
import { Batches }  from './pages/cadastros/Batches';

import { OperationsHub } from './pages/operations/OperationsHub';
import { OperationFlow } from './pages/operations/OperationFlow';

import { GerencialLayout } from './pages/gerencial';
import { Indicadores } from './pages/gerencial/Indicadores';
import { Ocupacao }    from './pages/gerencial/Ocupacao';
import { Auditoria }   from './pages/gerencial/Auditoria';

import { ReportsLayout }  from './pages/reports';
import { Consulta }       from './pages/reports/Consulta';
import { ProductLookup }  from './pages/reports/ProductLookup';
import { Movements }      from './pages/reports/Movements';
import { CurrentStock }   from './pages/reports/CurrentStock';
import { ActiveUsers }    from './pages/reports/ActiveUsers';
//import { ProtheusImport } from './pages/reports/ProtheusImport';

import { useHeartbeat } from './hooks/useHeartbeat';


function RequireAuth({ children }) {
    const { user } = useAuth();
    const location = useLocation();
    if (!user) return <Navigate to="/login" state={{ from: location.pathname }} replace />;
    return children;
}

function RequireBranch({ children }) {
    const { branch } = useBranch();
    const location = useLocation();
    if (!branch) return <Navigate to="/selecionar-unidade" state={{ from: location.pathname }} replace />;
    return children;
}

function RoleGate({ allow, children }) {
    const { user } = useAuth();
    if (!user) return null;
    if (allow.includes(user.role)) return children;
    return <Navigate to="/inventario/leitura" replace />;
}

// Operador só tem Consulta dentro de Relatórios — index precisa saber disso
// pra não mandar ele pra uma sub-rota que o RoleGate vai barrar de novo.
function ReportsIndexRedirect() {
    const { user } = useAuth();
    if (user?.role === 'Operador') return <Navigate to="consulta" replace />;
    return <Navigate to="movimentacoes" replace />;
}

const ADMIN     = ['Administrador'];
const ADM_CONS  = ['Administrador', 'Consulta'];
const ADM_OP    = ['Administrador', 'Operador'];
const ALL_ROLES = ['Administrador', 'Operador', 'Consulta'];


// ----------------------------------------------------------------------------
// AppRoutes — precisa estar DENTRO dos providers pra hooks como useHeartbeat
// (que consome useAuth) funcionarem. Chamar esses hooks em App() diretamente
// dispara erro porque naquele escopo os contexts ainda não foram montados.
// ----------------------------------------------------------------------------
function AppRoutes() {
    useHeartbeat();

    return (
        <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/selecionar-unidade" element={
                <RequireAuth><SelectLocation /></RequireAuth>} />

            <Route element={
                <RequireAuth><RequireBranch><Layout /></RequireBranch></RequireAuth>}>
                <Route path="/" element={<Navigate to="/operacoes" replace />} />

                <Route path="/inventario" element={<InventoryLayout />}>
                    <Route index element={<Navigate to="leitura" replace />} />
                    <Route path="leitura" element={<Reading />} />

                    <Route path="conferencia" element={
                        <RoleGate allow={ADM_CONS}><Conference /></RoleGate>} />
                    <Route path="conferencia/:streetId" element={
                        <RoleGate allow={ADM_CONS}><ConferenceDetail /></RoleGate>} />
                    <Route path="aplicar" element={
                        <RoleGate allow={ADMIN}><Apply /></RoleGate>} />
                    <Route path="relatorio" element={
                        <RoleGate allow={ADM_CONS}><Report /></RoleGate>} />
                    <Route path="gerenciar" element={
                        <RoleGate allow={ADMIN}><ManageCycles /></RoleGate>} />
                </Route>

                <Route path="/cadastros" element={
                    <RoleGate allow={ADMIN}><CadastroLayout /></RoleGate>}>
                    <Route index element={<Navigate to="usuarios" replace />} />
                    <Route path="usuarios"  element={<Users />} />
                    <Route path="filiais"   element={<Branches />} />
                    <Route path="faixas"    element={<Streets />} />
                    <Route path="maquinas"  element={<Machines />} />
                    <Route path="caminhoes" element={<Trucks />} />
                    <Route path="lotes"     element={<Batches />} />
                </Route>

                <Route path="/operacoes" element={
                    <RoleGate allow={ADM_OP}><OperationsHub /></RoleGate>} />
                <Route path="/operacoes/:type" element={
                    <RoleGate allow={ADM_OP}><OperationFlow /></RoleGate>} />

                <Route path="/gerencial" element={
                    <RoleGate allow={ADM_CONS}><GerencialLayout /></RoleGate>}>
                    <Route index element={<Navigate to="indicadores" replace />} />
                    <Route path="indicadores" element={<Indicadores />} />
                    <Route path="ocupacao"    element={<Ocupacao />} />
                    <Route path="auditoria"   element={<Auditoria />} />
                </Route>

                <Route path="/relatorios" element={
                    <RoleGate allow={ALL_ROLES}><ReportsLayout /></RoleGate>}>
                    <Route index element={<ReportsIndexRedirect />} />
                    <Route path="consulta" element={<Consulta />} />
                    <Route path="produto"  element={<ProductLookup />} />
                    <Route path="movimentacoes" element={
                        <RoleGate allow={ADM_CONS}><Movements /></RoleGate>} />
                    <Route path="estoque" element={
                        <RoleGate allow={ADM_CONS}><CurrentStock /></RoleGate>} />
                    <Route path="usuarios" element={
                        <RoleGate allow={ADMIN}><ActiveUsers /></RoleGate>} />
                </Route>
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
    );
}


export default function App() {
    return (
        <AuthProvider>
            <BranchProvider>
                <ToastProvider>
                    <AppRoutes />
                </ToastProvider>
            </BranchProvider>
        </AuthProvider>
    );
}