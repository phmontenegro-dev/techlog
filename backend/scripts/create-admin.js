#!/usr/bin/env node
// ============================================================================
// scripts/create-admin.js
//
// Cria (ou reseta) um ADMIN FANTASMA — um usuário Administrador com
// id_totvs = NULL, ou seja, sem vínculo com o Protheus.
//
// Este é o único jeito de nascer o primeiro usuário do sistema. Depois
// dele criado, todos os outros usuários DEVEM ser cadastrados via
// POST /api/users, com validação contra db_sys.
//
// USO:
//   Interativo:
//     npm run create-admin
//
//   Não-interativo (CI/automação):
//     ADMIN_LOGIN=admin \
//     ADMIN_NAME="Administrador do Sistema" \
//     ADMIN_PASSWORD=senhaSegura123 \
//       npm run create-admin
// ============================================================================
require('dotenv').config();
const readline  = require('readline');
const UserModel = require('../models/userModel');

function ask(question, { hidden = false } = {}) {
    return new Promise((resolve) => {
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
        if (hidden) {
            rl.question(question, (a) => { rl.close(); resolve(a); });
            rl._writeToOutput = (s) => rl.output.write(s.includes('\n') ? s : '*');
        } else {
            rl.question(question, (a) => { rl.close(); resolve(a); });
        }
    });
}

(async () => {
    try {
        console.log('\n========================================');
        console.log(' Bootstrap do admin fantasma — Techlog v2');
        console.log('========================================\n');

        const login = (process.env.ADMIN_LOGIN
                     || await ask('Login (ex: admin ou seu.nome): ')).trim();
        const name  = (process.env.ADMIN_NAME
                     || await ask('Nome completo:                 ')).trim();
        const pass  = process.env.ADMIN_PASSWORD
                     || await ask('Senha (mín 6 caracteres):      ', { hidden: true });

        if (!login || !name || !pass) {
            console.error('\n❌ Todos os campos são obrigatórios.');
            process.exit(1);
        }
        if (pass.length < 6) {
            console.error('\n❌ A senha deve ter ao menos 6 caracteres.');
            process.exit(1);
        }
        if (!/^[a-z0-9._-]+$/i.test(login)) {
            console.error('\n❌ Login só pode conter letras, números, ponto, underscore e hífen.');
            process.exit(1);
        }

        const r = await UserModel.upsertGhostAdmin({
            user_totvs: login.toLowerCase(),
            user_name:  name,
            password:   pass
        });

        const acao = r.created ? 'criado' : 'atualizado';
        console.log(`\n✅ Admin fantasma ${acao}:`);
        console.log(`   id:    ${r.id}`);
        console.log(`   login: ${r.user_totvs}`);
        console.log(`   name:  ${r.user_name}`);
        console.log(`   role:  ${r.user_role}`);
        console.log('\n📝 Este é um usuário fantasma (id_totvs = NULL).');
        console.log('   Ele NÃO existe no Protheus e serve apenas para bootstrap.');
        console.log('   Use-o para logar e cadastrar os demais usuários via /api/users.');
        process.exit(0);
    } catch (err) {
        console.error('\n❌ Erro:', err.message);
        process.exit(1);
    }
})();
