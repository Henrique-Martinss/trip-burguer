#!/usr/bin/env node
/* ============================================================
   TRIP BURGUER — Gerador de SEO do cardápio
   ------------------------------------------------------------
   Lê o cardápio real do Firestore (coleção "produtos", leitura
   pública) e grava duas coisas nos HTMLs estáticos:

   1. Um bloco JSON-LD "Menu" (schema.org) em index.html e
      marmitas.html — é o que o Google usa para entender o
      cardápio e poder mostrar pratos e preços na busca.
   2. Os cards do cardápio em HTML estático dentro de cada grid
      (mesma marcação que js/render.js gera) — assim o texto dos
      pratos e preços existe no HTML inicial, mesmo sem JavaScript.
      Quando o site carrega, o JS substitui pelo conteúdo ao vivo
      do Firestore, então o visitante sempre vê o cardápio atual.

   COMO MANTER ATUALIZADO
   ----------------------
   Rode de novo sempre que o cardápio mudar no Firestore:
       node scripts/gerar-seo-cardapio.js
   (Também existe um workflow do GitHub Actions que roda sozinho
   todo domingo e abre o commit com a atualização, se houver.)

   O script usa apenas a chave pública do Firebase (a mesma que já
   está em script.js e é entregue a todo visitante do site). Não
   usa segredos nem credenciais de conta de serviço. Se a leitura
   do Firestore falhar, o script PARA sem alterar nenhum arquivo.
   ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCRIPT_JS = path.join(ROOT, 'script.js');

// Categorias -> { página, id do grid, nome da seção no JSON-LD }
const CATEGORIAS = {
  hamburgueres: { pagina: 'index.html', grid: 'hamburgueresGrid', secao: 'Hambúrgueres' },
  xis:          { pagina: 'index.html', grid: 'xisGrid',          secao: 'Xis' },
  porcoes:      { pagina: 'index.html', grid: 'porcoesGrid',      secao: 'Porções' },
  bebidas:      { pagina: 'index.html', grid: 'bebidasGrid',      secao: 'Bebidas' },
  marmitas:     { pagina: 'marmitas.html', grid: 'marmitasGrid',  secao: 'Marmitas' },
};

const JSONLD_INICIO = '<!-- SEO-CARDAPIO-JSONLD-INICIO -->';
const JSONLD_FIM    = '<!-- SEO-CARDAPIO-JSONLD-FIM -->';
// Marcadores dos cards são únicos por grid — sem isso, a segunda
// categoria substituiria o conteúdo da primeira no mesmo arquivo.
function marcadoresGrid(gridId) {
  return {
    inicio: `<!-- SEO-CARDAPIO-ESTATICO-${gridId}-INICIO -->`,
    fim: `<!-- SEO-CARDAPIO-ESTATICO-${gridId}-FIM -->`,
  };
}
const IMG_PLACEHOLDER = 'https://placehold.co/400x300/141414/555555?text=Sem+Foto';

function lerConfigFirebase() {
  const src = fs.readFileSync(SCRIPT_JS, 'utf8');
  const apiKey = (src.match(/apiKey:\s*"([^"]+)"/) || [])[1];
  const projectId = (src.match(/projectId:\s*"([^"]+)"/) || [])[1];
  if (!apiKey || !projectId) {
    throw new Error('Não encontrei apiKey/projectId em script.js');
  }
  return { apiKey, projectId };
}

function valorFirestore(v) {
  if (!v || typeof v !== 'object') return null;
  if ('stringValue' in v) return v.stringValue;
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('booleanValue' in v) return v.booleanValue === true || v.booleanValue === 'true';
  if ('timestampValue' in v) return v.timestampValue;
  return null;
}

async function buscarProdutos({ apiKey, projectId }) {
  const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/produtos`;
  let produtos = [];
  let pageToken = '';
  do {
    const url = `${base}?pageSize=100&key=${encodeURIComponent(apiKey)}${pageToken ? `&pageToken=${pageToken}` : ''}`;
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Firestore respondeu HTTP ${res.status} ao listar produtos`);
    }
    const data = await res.json();
    for (const doc of data.documents || []) {
      const f = {};
      for (const [k, v] of Object.entries(doc.fields || {})) f[k] = valorFirestore(v);
      produtos.push({
        id: doc.name.split('/').pop(),
        nome: f.nome || '',
        descricao: f.descricao || '',
        preco: typeof f.preco === 'number' ? f.preco : 0,
        categoria: f.categoria || '',
        ordem: typeof f.ordem === 'number' ? f.ordem : 0,
        esgotado: !!f.esgotado,
        tag: f.tag || '',
        tagColor: f.tagColor || '#8C2493',
        imagemUrl: f.imagemUrl || '',
      });
    }
    pageToken = data.nextPageToken || '';
  } while (pageToken);
  return produtos;
}

// Mesma ordem que js/render.js usa: disponíveis por ordem, esgotados no fim.
function ordenar(produtos) {
  const disp = produtos.filter(p => !p.esgotado).sort((a, b) => a.ordem - b.ordem);
  const esg = produtos.filter(p => p.esgotado).sort((a, b) => a.ordem - b.ordem);
  return [...disp, ...esg];
}

function esc(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatarBRL(valor) {
  return Number(valor).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Replica a marcação de TB_renderCard (js/render.js) para o card
// estático ter exatamente o mesmo visual e o mesmo botão "Adicionar".
function cardHtml(p) {
  const esgotado = !!p.esgotado;
  const isBebida = p.categoria === 'bebidas';
  const tagHtml = p.tag
    ? `<span class="burguer-tag" style="background-color:${esc(p.tagColor)}">${esc(p.tag)}</span>`
    : '';
  const overlayHtml = esgotado
    ? `<div class="esgotado-overlay"><span class="esgotado-badge">ESGOTADO</span></div>`
    : '';
  const imgSrc = p.imagemUrl ? esc(p.imagemUrl) : IMG_PLACEHOLDER;
  const addBtnHtml = esgotado
    ? `<button class="btn-add-cart btn-esgotado" disabled>Indisponível</button>`
    : `<button class="btn-add-cart"
         data-id="${esc(p.id)}"
         data-nome="${esc(p.nome)}"
         data-preco="${p.preco}"
         data-cat="${esc(p.categoria)}"
         onclick="adicionarAoCarrinho(this)">
         🛒 Adicionar
       </button>`;

  let descHtml = '';
  if (!isBebida && p.descricao) {
    if (p.descricao.length > 70) {
      descHtml = `
        <div class="burguer-desc-wrap">
          <p class="burguer-desc">${esc(p.descricao)}</p>
          <button class="btn-ver-mais" onclick="TB_toggleDesc(this)">▼ ver mais</button>
        </div>`;
    } else {
      descHtml = `<p class="burguer-desc">${esc(p.descricao)}</p>`;
    }
  }

  return `
    <article class="burguer-card${esgotado ? ' card-esgotado' : ''}${isBebida ? ' bebida-card' : ''}">
      <div class="burguer-image">
        <img src="${imgSrc}" alt="${esc(p.nome)}" loading="lazy">
        ${tagHtml}
        ${overlayHtml}
      </div>
      <div class="burguer-content">
        <h3 class="burguer-name">${esc(p.nome)}</h3>
        ${descHtml}
        <div class="burguer-footer">
          <span class="burguer-price">R$ ${formatarBRL(p.preco)}</span>
          ${addBtnHtml}
        </div>
      </div>
    </article>`;
}

function menuJsonLd(nome, secoes) {
  const menu = {
    '@context': 'https://schema.org',
    '@type': 'Menu',
    name: nome,
    hasMenuSection: secoes.map(s => ({
      '@type': 'MenuSection',
      name: s.nome,
      hasMenuItem: s.itens.map(p => {
        const item = {
          '@type': 'MenuItem',
          name: p.nome,
          offers: {
            '@type': 'Offer',
            price: p.preco,
            priceCurrency: 'BRL',
            availability: p.esgotado
              ? 'https://schema.org/OutOfStock'
              : 'https://schema.org/InStock',
          },
        };
        if (p.descricao) item.description = p.descricao;
        return item;
      }),
    })),
  };
  return `<script type="application/ld+json">\n${JSON.stringify(menu, null, 2)}\n</script>`;
}

// Substitui o conteúdo entre dois marcadores; se os marcadores não
// existirem, insere o bloco após a âncora (regex) informada.
function upsertMarcado(html, inicio, fim, conteudoNovo, ancora) {
  const i = html.indexOf(inicio);
  const f = html.indexOf(fim);
  if (i !== -1 && f !== -1 && f > i) {
    return html.slice(0, i + inicio.length) + '\n' + conteudoNovo + '\n' + html.slice(f);
  }
  if ((i === -1) !== (f === -1)) {
    throw new Error(`Marcadores desencontrados: só um de "${inicio}" / "${fim}" existe`);
  }
  const m = html.match(ancora);
  if (!m) throw new Error(`Âncora não encontrada para inserir bloco ${inicio}`);
  const pos = m.index + m[0].length;
  return html.slice(0, pos) + '\n' + inicio + '\n' + conteudoNovo + '\n' + fim + html.slice(pos);
}

// Substitui o conteúdo interno de um grid (entre os marcadores próprios
// daquele grid) ou preenche um grid vazio pela primeira vez.
function upsertGrid(html, gridId, cardsHtml) {
  const { inicio, fim } = marcadoresGrid(gridId);
  const i = html.indexOf(inicio);
  const f = html.indexOf(fim);
  if (i !== -1 && f !== -1 && f > i) {
    return html.slice(0, i + inicio.length) + '\n' + cardsHtml + '\n' + html.slice(f);
  }
  if ((i === -1) !== (f === -1)) {
    throw new Error(`Marcadores desencontrados no grid #${gridId}`);
  }
  const vazio = new RegExp(`(<div class="cardapio-grid" id="${gridId}">)\\s*</div>`);
  const m = html.match(vazio);
  if (!m) {
    throw new Error(`Grid vazio #${gridId} não encontrado (nem marcadores, nem div vazia)`);
  }
  return html.replace(vazio, `$1\n${inicio}\n${cardsHtml}\n${fim}\n</div>`);
}

async function main() {
  const config = lerConfigFirebase();
  const produtos = await buscarProdutos(config);
  if (produtos.length === 0) {
    throw new Error('Firestore retornou 0 produtos — abortando sem alterar arquivos');
  }

  const porCategoria = {};
  for (const p of produtos) {
    if (!CATEGORIAS[p.categoria]) continue;
    (porCategoria[p.categoria] = porCategoria[p.categoria] || []).push(p);
  }
  for (const cat of Object.keys(porCategoria)) porCategoria[cat] = ordenar(porCategoria[cat]);

  const paginas = {
    'index.html': { nomeMenu: 'Cardápio Trip Burguer', categorias: ['hamburgueres', 'xis', 'porcoes', 'bebidas'] },
    'marmitas.html': { nomeMenu: 'Cardápio de Marmitas — Trip Burguer', categorias: ['marmitas'] },
  };

  for (const [arquivo, spec] of Object.entries(paginas)) {
    const caminho = path.join(ROOT, arquivo);
    let html = fs.readFileSync(caminho, 'utf8');

    // 1. JSON-LD do cardápio (após o primeiro bloco ld+json da página).
    const secoes = spec.categorias
      .filter(cat => (porCategoria[cat] || []).length > 0)
      .map(cat => ({ nome: CATEGORIAS[cat].secao, itens: porCategoria[cat] }));
    const jsonLd = menuJsonLd(spec.nomeMenu, secoes);
    html = upsertMarcado(
      html, JSONLD_INICIO, JSONLD_FIM, jsonLd,
      /<script type="application\/ld\+json">[\s\S]*?<\/script>/
    );

    // 2. Cards estáticos dentro de cada grid.
    for (const cat of spec.categorias) {
      const itens = porCategoria[cat] || [];
      const cards = itens.map(cardHtml).join('');
      html = upsertGrid(html, CATEGORIAS[cat].grid, cards);
    }

    fs.writeFileSync(caminho, html, 'utf8');
    const resumo = spec.categorias.map(c => `${c}=${(porCategoria[c] || []).length}`).join(', ');
    console.log(`✓ ${arquivo}: JSON-LD + cards estáticos atualizados (${resumo})`);
  }

  console.log(`✓ Total: ${produtos.length} produtos do Firestore`);
}

main().catch(err => {
  console.error('ERRO: ' + err.message);
  console.error('Nenhum arquivo foi alterado.');
  process.exit(1);
});
