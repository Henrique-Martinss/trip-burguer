require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { MercadoPagoConfig, Payment } = require('mercadopago');

const app = express();

// No Render, o app fica atrás de um proxy: sem isso, req.ip seria o IP do
// proxy e o limite de tentativas seria compartilhado por todos os clientes.
app.set('trust proxy', 1);

// CORS restrito ao site oficial. Requisições sem Origin (ex.: health checks)
// continuam permitidas; o CORS sozinho não protege contra chamadas diretas,
// por isso o valor e a frequência também são validados abaixo.
const ALLOWED_ORIGINS = [
    'https://www.tripburguer.com.br',
    'https://tripburguer.com.br',
];
app.use(cors({
    origin: (origin, callback) => {
        if (!origin || ALLOWED_ORIGINS.includes(origin)) return callback(null, true);
        return callback(new Error('Origem não permitida pelo CORS.'));
    },
}));
app.use(express.json({ limit: '10kb' }));

// Configurar o client do Mercado Pago
const client = new MercadoPagoConfig({ accessToken: process.env.MP_ACCESS_TOKEN || 'TEST-TOKEN' });
const payment = new Payment(client);

// ---- Limites de segurança do PIX ----
// O valor precisa ser um número válido: maior que zero, até R$ 5.000,00 e com
// no máximo 2 casas decimais. Antes, qualquer valor enviado pelo navegador
// era aceito — inclusive R$ 0,01 ou negativo — e o pagamento "aprovado"
// liberava o pedido. A Fase 1 barra valores absurdos; a Fase 2 (abaixo)
// confere o valor contra os preços oficiais do Firestore.
const VALOR_MAXIMO_PIX = 5000;

function validarValorPIX(valor) {
    if (typeof valor !== 'number' || !Number.isFinite(valor)) {
        return 'O valor da transação deve ser um número.';
    }
    if (valor <= 0) {
        return 'O valor da transação deve ser maior que zero.';
    }
    if (valor > VALOR_MAXIMO_PIX) {
        return `O valor da transação não pode passar de R$ ${VALOR_MAXIMO_PIX.toFixed(2)}.`;
    }
    // No máximo 2 casas decimais. Comparação com tolerância: em ponto
    // flutuante, 35.02 * 100 dá 3502.0000000000005, e a comparação exata
    // rejeitaria valores legítimos de 2 casas. A tolerância (1e-6) é
    // muito menor que meio centavo, então 3 casas decimais seguem barradas.
    if (Math.abs(valor * 100 - Math.round(valor * 100)) > 1e-6) {
        return 'O valor da transação pode ter no máximo 2 casas decimais.';
    }
    return null;
}

// ---- Fase 2: conferência do total no servidor ----
// O navegador envia os itens do carrinho com o ID do produto no Firestore
// (campo `produtoId`), a quantidade e se o adicional de salada foi marcado
// (campo `salada`). O total é recalculado aqui a partir dos preços oficiais
// (coleção `produtos` + `config/site.valorSalada`) e o valor enviado é
// rejeitado se divergir. Assim, adulterar o total no navegador não adianta.
//
// Autenticação no Firestore (firebase-admin): precisa de uma conta de
// serviço. Configure UMA das variáveis no Render:
//   FIREBASE_SERVICE_ACCOUNT = JSON da chave da conta de serviço, ou
//   GOOGLE_APPLICATION_CREDENTIALS = caminho do arquivo da chave.
// Sem nenhuma delas, a conferência fica DESATIVADA e o endpoint segue
// apenas com a validação da Fase 1 (o PIX continua funcionando, mas sem
// a conferência do total). Isso é intencional: sem a credencial, travar
// o PIX quebraria as vendas até alguém configurar a conta de serviço.
// O aviso abaixo aparece no log do Render enquanto a Fase 2 estiver off.
let _adminApp = null;
let _adminFirestore = null;
let _firestoreDb = null;
let _avisoFase2Exibido = false;

function inicializarFirestore() {
    let appSdk = null;
    let firestoreSdk = null;
    try {
        appSdk = require('firebase-admin/app');
        firestoreSdk = require('firebase-admin/firestore');
    } catch (e) {
        console.warn('[PIX Fase 2] firebase-admin não instalado; conferência do total desativada.');
        return null;
    }
    try {
        const projectId = process.env.FIREBASE_PROJECT_ID || 'trip-burguer';
        if (process.env.FIREBASE_SERVICE_ACCOUNT) {
            const credenciais = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
            _adminApp = appSdk.initializeApp({
                credential: appSdk.cert(credenciais),
                projectId: process.env.FIREBASE_PROJECT_ID || credenciais.project_id || projectId,
            });
        } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
            _adminApp = appSdk.initializeApp({
                credential: appSdk.applicationDefault(),
                projectId,
            });
        } else {
            console.warn('[PIX Fase 2] Nenhuma credencial do Firestore configurada (FIREBASE_SERVICE_ACCOUNT ou GOOGLE_APPLICATION_CREDENTIALS). Conferência do total DESATIVADA — o PIX segue apenas com a validação da Fase 1.');
            return null;
        }
        _adminFirestore = firestoreSdk;
        return firestoreSdk.getFirestore(_adminApp);
    } catch (e) {
        console.error('[PIX Fase 2] Falha ao inicializar o Firestore:', e.message);
        return null;
    }
}

_firestoreDb = inicializarFirestore();
if (_firestoreDb) {
    console.log('[PIX Fase 2] Conferência do total ATIVADA (preços do Firestore).');
}

const ITENS_MAXIMOS_POR_PEDIDO = 100;
const QTD_MAXIMA_POR_ITEM = 100;
const TOLERANCIA_CENTAVOS = 1; // R$ 0,01 de diferença por arredondamento

// Valida a estrutura dos itens enviados pelo navegador. Não confere preços
// (isso é o recálculo abaixo); só garante que o pedido está bem formado.
function validarItensPedido(itens) {
    if (!Array.isArray(itens) || itens.length === 0) {
        return 'O pedido precisa ter ao menos um item.';
    }
    if (itens.length > ITENS_MAXIMOS_POR_PEDIDO) {
        return 'O pedido tem itens demais.';
    }
    for (const item of itens) {
        if (!item || typeof item !== 'object') {
            return 'Item do pedido inválido.';
        }
        if (typeof item.produtoId !== 'string' || !item.produtoId.trim()) {
            return 'Item do pedido sem identificação do produto. Recarregue a página e tente novamente.';
        }
        if (!Number.isInteger(item.qty) || item.qty < 1 || item.qty > QTD_MAXIMA_POR_ITEM) {
            return 'Quantidade inválida em um item do pedido.';
        }
        if (item.salada !== undefined && typeof item.salada !== 'boolean') {
            return 'Informação de adicional inválida.';
        }
    }
    return null;
}

// Busca os preços oficiais dos produtos no Firestore.
// Retorna um Map: id do documento -> { preco, esgotado }.
async function buscarPrecosProdutos(ids) {
    const precos = new Map();
    const resultados = await Promise.all(
        ids.map(id => _firestoreDb.collection('produtos').doc(id).get())
    );
    resultados.forEach((snap, i) => {
        if (snap.exists) precos.set(ids[i], snap.data());
    });
    return precos;
}

// Busca o valor do adicional de salada (config/site.valorSalada).
// Retorna o valor em reais ou null quando não for possível determinar.
async function buscarValorSalada() {
    const snap = await _firestoreDb.collection('config').doc('site').get();
    const valor = snap.exists ? snap.data().valorSalada : undefined;
    return (typeof valor === 'number' && Number.isFinite(valor) && valor >= 0) ? valor : null;
}

// Recalcula o total do pedido em centavos a partir dos preços oficiais.
// Função pura (sem acesso ao Firestore) para facilitar testes.
// Retorna { totalCentavos } ou { erro }.
function recalcularTotalPedido(itens, precosPorId, valorSalada) {
    let totalCentavos = 0;
    for (const item of itens) {
        const produto = precosPorId.get(item.produtoId);
        if (!produto) {
            return { erro: 'Um dos produtos do pedido não foi encontrado no cardápio. Recarregue a página e tente novamente.' };
        }
        if (produto.esgotado) {
            return { erro: 'Um dos produtos do pedido está esgotado. Recarregue a página e tente novamente.' };
        }
        if (typeof produto.preco !== 'number' || !Number.isFinite(produto.preco) || produto.preco <= 0) {
            return { erro: 'Não foi possível validar o preço de um dos produtos. Tente novamente.' };
        }
        let precoUnitCentavos = Math.round(produto.preco * 100);
        if (item.salada) {
            if (valorSalada === null || valorSalada === undefined) {
                return { erro: 'Não foi possível validar o adicional de salada. Tente novamente.' };
            }
            precoUnitCentavos += Math.round(valorSalada * 100);
        }
        totalCentavos += precoUnitCentavos * item.qty;
    }
    return { totalCentavos };
}

// ---- Limite de tentativas (anti-spam) ----
// Sem dependências novas: controla em memória quantas criações de PIX cada
// IP fez na janela atual. Evita que alguém dispare criações em massa.
const PIX_RATE_LIMIT_JANELA_MS = 60 * 1000; // 1 minuto
const PIX_RATE_LIMIT_MAX = 10; // criações por IP por minuto
const pixTentativasPorIP = new Map();

function pixRateLimit(req, res, next) {
    const agora = Date.now();
    const ip = req.ip || req.socket.remoteAddress || 'desconhecido';
    const tentativas = (pixTentativasPorIP.get(ip) || []).filter(t => agora - t < PIX_RATE_LIMIT_JANELA_MS);
    if (tentativas.length >= PIX_RATE_LIMIT_MAX) {
        return res.status(429).json({ error: 'Muitas tentativas. Aguarde um minuto e tente novamente.' });
    }
    tentativas.push(agora);
    pixTentativasPorIP.set(ip, tentativas);
    next();
}

app.post('/api/pix/create', pixRateLimit, async (req, res) => {
    try {
        let { description, transaction_amount, email, itens } = req.body;

        const erroValor = validarValorPIX(transaction_amount);
        if (erroValor) {
            return res.status(400).json({ error: erroValor });
        }

        const erroItens = validarItensPedido(itens);
        if (erroItens) {
            return res.status(400).json({ error: erroItens });
        }

        if (description !== undefined && (typeof description !== 'string' || description.length > 200)) {
            return res.status(400).json({ error: 'A descrição é inválida.' });
        }

        if (email !== undefined && email !== null && (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
            return res.status(400).json({ error: 'O e-mail informado é inválido.' });
        }

        // Fase 2: recalcula o total no servidor a partir dos preços oficiais.
        // Se o valor enviado divergir do recalculado, o pedido é rejeitado —
        // o valor cobrado é sempre o do cardápio, nunca o do navegador.
        if (_firestoreDb) {
            try {
                const ids = [...new Set(itens.map(i => i.produtoId))];
                const precos = await buscarPrecosProdutos(ids);
                const precisaSalada = itens.some(i => i.salada);
                const valorSalada = precisaSalada ? await buscarValorSalada() : null;
                const recalculado = recalcularTotalPedido(itens, precos, valorSalada);
                if (recalculado.erro) {
                    return res.status(400).json({ error: recalculado.erro });
                }
                const enviadoCentavos = Math.round(transaction_amount * 100);
                if (Math.abs(enviadoCentavos - recalculado.totalCentavos) > TOLERANCIA_CENTAVOS) {
                    console.error('[PIX Fase 2] Total divergente: enviado', (enviadoCentavos / 100).toFixed(2), 'recalculado', (recalculado.totalCentavos / 100).toFixed(2));
                    return res.status(400).json({ error: 'O valor do pedido não confere com o cardápio. Recarregue a página e tente novamente.' });
                }
                // Cobra o total recalculado (o do cardápio), não o enviado.
                transaction_amount = recalculado.totalCentavos / 100;
            } catch (e) {
                // Falha transitória ao ler o Firestore (rede, permissão, etc.):
                // segue com a validação da Fase 1 para não travar as vendas.
                // O erro fica no log para investigação.
                console.error('[PIX Fase 2] Falha ao conferir preços no Firestore; seguindo com validação básica:', e.message);
            }
        } else if (!_avisoFase2Exibido) {
            _avisoFase2Exibido = true;
            console.warn('[PIX Fase 2] Conferência do total desativada (sem credencial do Firestore). Configure FIREBASE_SERVICE_ACCOUNT para ativar.');
        }

        const paymentData = {
            body: {
                transaction_amount: transaction_amount,
                description: description || 'Pedido Trip Burguer',
                payment_method_id: 'pix',
                payer: {
                    email: email || 'cliente@tripburguer.com',
                },
            }
        };

        const result = await payment.create(paymentData);

        const pixData = result.point_of_interaction?.transaction_data;

        if (!pixData) {
            throw new Error('Dados do PIX não retornaram da API.');
        }

        return res.json({
            qr_code: pixData.qr_code, // Código copia e cola
            qr_code_base64: pixData.qr_code_base64, // Imagem base64
            payment_id: result.id
        });

    } catch (error) {
        console.error('Erro ao gerar Pix:', error);
        return res.status(500).json({ error: 'Erro ao gerar pagamento PIX.' });
    }
});

// Verificar status de um pagamento PIX
app.get('/api/pix/status/:payment_id', async (req, res) => {
    try {
        const { payment_id } = req.params;
        if (!/^\d+$/.test(payment_id)) {
            return res.status(400).json({ error: 'ID de pagamento inválido.' });
        }
        const result = await payment.get({ id: payment_id });
        return res.json({
            status: result.status,           // 'pending', 'approved', 'cancelled', 'rejected'
            status_detail: result.status_detail
        });
    } catch (error) {
        console.error('Erro ao verificar status PIX:', error);
        return res.status(500).json({ error: 'Erro ao verificar pagamento.' });
    }
});

const PORT = process.env.PORT || 3000;
if (require.main === module) {
    app.listen(PORT, () => {
        console.log(`Backend PIX rodando na porta ${PORT}`);
    });
}

// Exportado para testes locais (não usado em produção).
module.exports = { app, validarValorPIX, validarItensPedido, recalcularTotalPedido };
// Permite injetar um Firestore falso nos testes locais sem credencial real.
module.exports.__setFirestoreDb = (db) => { _firestoreDb = db; };
