# Trip Burguer

Site da Trip Burguer, hamburgueria delivery em Caxias do Sul (RS). Primeiro projeto real com cliente de Henrique Martins.

O site tem o cardápio completo (hambúrgueres, xis, porções, bebidas e marmitas). O cliente monta o pedido e paga via Pix, direto pelo site.

## Demonstração

- Site no ar: https://www.tripburguer.com.br
- Versão no GitHub Pages: https://henrique-martinss.github.io/trip-burguer/

## Como funciona

- **Frontend:** site estático em HTML, CSS e JavaScript. O cardápio é carregado ao vivo do Firestore, e o HTML também traz uma versão estática do cardápio para os buscadores.
- **Backend:** API em Node.js com Express, hospedada no Render. Valida o valor do Pix e recalcula o total do pedido no servidor a partir dos preços do Firestore, antes de gerar a cobrança no Mercado Pago.
- **Pagamentos:** Pix via Mercado Pago.
- **Dados:** Cloud Firestore (produtos, pedidos, avaliações e configurações).

## Tecnologias

- HTML, CSS e JavaScript
- Node.js + Express
- Firebase (Firestore e Auth)
- Mercado Pago (Pix)

## Como rodar localmente

Frontend (site estático):

```bash
python3 -m http.server
```

Backend (pasta `backend/`):

```bash
cd backend
npm install
npm start
```

O backend precisa de um arquivo `.env` (veja o `.env.example`) com as credenciais do Mercado Pago e do Firebase. Sem ele, o site abre, mas a criação do Pix não funciona.

## Estrutura

- `index.html` — página principal com o cardápio
- `marmitas.html` — página das marmitas
- `js/` e `script.js` — código do site
- `backend/` — API de Pix (Express)
- `scripts/gerar-seo-cardapio.js` — regenera o cardápio estático do HTML a partir do Firestore
