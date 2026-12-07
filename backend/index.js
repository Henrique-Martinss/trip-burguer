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
// liberava o pedido. Isso não confere o valor contra o cardápio (o total
// ainda vem do navegador); essa conferência é o próximo passo.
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
    if (Math.round(valor * 100) !== valor * 100) {
        return 'O valor da transação pode ter no máximo 2 casas decimais.';
    }
    return null;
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
        const { description, transaction_amount, email } = req.body;

        const erroValor = validarValorPIX(transaction_amount);
        if (erroValor) {
            return res.status(400).json({ error: erroValor });
        }

        if (description !== undefined && (typeof description !== 'string' || description.length > 200)) {
            return res.status(400).json({ error: 'A descrição é inválida.' });
        }

        if (email !== undefined && email !== null && (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
            return res.status(400).json({ error: 'O e-mail informado é inválido.' });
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
app.listen(PORT, () => {
    console.log(`Backend PIX rodando na porta ${PORT}`);
});
