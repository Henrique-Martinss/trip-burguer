/* ============================================================
   TRIP BURGUER — Admin Panel JavaScript
   ============================================================ */

let adminCatAtual = 'hamburgueres';
let deletarIdPendente = null;

let unsubscribeProdutos = null;
let unsubscribeStats   = null;
let unsubscribePedidos  = null;
let unsubscribeAvaliacoes = null;
let unsubscribeHorarios = null;
let unsubscribeConfig = null;
let _horarioStatusAdmin = { aberturaManual: null };
let _produtosCache = {};   // id -> produto (para editar/excluir sem interpolar no onclick)
let _avaliacoesCache = {}; // id -> avaliação
let _listaAtual = [];      // produtos na ordem exibida na aba atual
let _intervaloStatus = null;

// Escapa qualquer dado vindo do Firestore antes de entrar no innerHTML
const esc = s => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// Traduz os erros mais comuns do Firebase para português simples
function erroAmigavel(e) {
  const codigo = (e && e.code) || '';
  if (codigo === 'permission-denied' || codigo === 'storage/unauthorized')
    return 'sem permissão para fazer isso. Saia e entre de novo; se continuar, avise o suporte.';
  if (codigo === 'unavailable' || codigo === 'storage/retry-limit-exceeded' || codigo === 'auth/network-request-failed')
    return 'sem conexão com a internet. Confira a rede e tente de novo.';
  if (codigo === 'auth/invalid-credential' || codigo === 'auth/user-not-found' || codigo === 'auth/wrong-password')
    return 'email ou senha incorretos.';
  if (codigo === 'auth/too-many-requests')
    return 'muitas tentativas seguidas. Espere um pouco e tente de novo.';
  if (codigo === 'auth/invalid-email')
    return 'esse email não parece válido.';
  return 'algo deu errado. Tente de novo; se continuar, avise o suporte.';
}

function avisarErroLeitura() {
  adminToast('⚠️ Não consegui carregar agora. Não cadastre de novo, atualize a página.');
}

// ========== INIT ==========
document.addEventListener('DOMContentLoaded', () => {
  // Se o Firebase não responder, avisar em vez de deixar a tela em branco
  const avisoCarregamento = setTimeout(() => {
    const carregando = document.getElementById('carregandoAdmin');
    if (carregando && carregando.style.display !== 'none') {
      carregando.innerHTML = '<p>⚠️ Está demorando para carregar.<br>Confira sua internet e atualize a página.</p>';
    }
  }, 10000);

  // Escutar o estado de autenticação do Firebase
  fbAuth.onAuthStateChanged(user => {
    clearTimeout(avisoCarregamento);
    document.getElementById('carregandoAdmin').style.display = 'none';
    if (user) {
      mostrarPainel();
    } else {
      document.getElementById('loginScreen').style.display = 'flex';
      document.getElementById('adminPanel').style.display  = 'none';
    }
  });

  // Enter para logar
  document.getElementById('loginSenha').addEventListener('keydown', e => {
    if (e.key === 'Enter') adminFazerLogin();
  });
  document.getElementById('loginEmail').addEventListener('keydown', e => {
    if (e.key === 'Enter') adminFazerLogin();
  });
});

// ========== LOGIN ==========
async function adminFazerLogin() {
  const email = document.getElementById('loginEmail').value.trim();
  const senha = document.getElementById('loginSenha').value;
  const erro  = document.getElementById('loginErro');
  const btnLogin = document.getElementById('btnLogin');

  erro.textContent = '';

  if (!email) { erro.textContent = 'Digite o email.'; return; }
  if (!senha) { erro.textContent = 'Digite a senha.'; return; }

  btnLogin.disabled = true;
  btnLogin.textContent = 'Entrando...';

  try {
    await TB_fazerLogin(email, senha);
    // onAuthStateChanged cuidará de mostrar o painel
  } catch (e) {
    erro.textContent = 'Não consegui entrar: ' + erroAmigavel(e);
    document.getElementById('loginSenha').value = '';
    document.getElementById('loginSenha').focus();
  } finally {
    btnLogin.disabled = false;
    btnLogin.textContent = 'Entrar';
  }
}

async function adminEsqueciSenha() {
  const email = document.getElementById('loginEmail').value.trim();
  const erro  = document.getElementById('loginErro');
  if (!email) {
    erro.textContent = 'Digite seu email no campo acima e clique de novo em "Esqueci minha senha".';
    document.getElementById('loginEmail').focus();
    return;
  }
  try {
    await TB_resetSenha(email);
    erro.textContent = '';
    adminToast('📧 Enviamos um link para trocar a senha para ' + email + '. Confira a caixa de entrada e o spam.');
  } catch (e) {
    erro.textContent = 'Não consegui enviar o link: ' + erroAmigavel(e);
  }
}

function adminToggleSenha() {
  const input = document.getElementById('loginSenha');
  const btn = document.getElementById('btnToggleSenha');
  
  if (input.type === 'password') {
    input.type = 'text';
    btn.textContent = '🙈';
    btn.setAttribute('aria-label', 'Esconder senha');
    btn.setAttribute('title', 'Esconder senha');
  } else {
    input.type = 'password';
    btn.textContent = '👁️';
    btn.setAttribute('aria-label', 'Mostrar senha');
    btn.setAttribute('title', 'Mostrar senha');
  }
}
function adminLogout() {
  if (unsubscribeProdutos) unsubscribeProdutos();
  if (unsubscribeStats) unsubscribeStats();
  if (unsubscribePedidos) unsubscribePedidos();
  if (unsubscribeAvaliacoes) unsubscribeAvaliacoes();
  if (unsubscribeHorarios) unsubscribeHorarios();
  if (unsubscribeConfig) unsubscribeConfig();
  unsubscribeProdutos = null;
  unsubscribeStats    = null;
  unsubscribePedidos  = null;
  unsubscribeAvaliacoes = null;
  unsubscribeHorarios = null;
  unsubscribeConfig = null;
  
  TB_fazerLogout();
  document.getElementById('adminPanel').style.display  = 'none';
  document.getElementById('loginScreen').style.display = 'flex';
  document.getElementById('loginSenha').value = '';
}

function mostrarPainel() {
  document.getElementById('loginScreen').style.display = 'none';
  document.getElementById('adminPanel').style.display  = 'flex';
  
  const savedTab = localStorage.getItem('tb_admin_active_tab') || 'produtos';
  adminNavegar(savedTab);
  
  iniciarStatsListener();
  adminInitPedidos();
  iniciarConfigListener();
  adminInitConfig();
}

function iniciarConfigListener() {
  if (unsubscribeConfig) return;
  unsubscribeConfig = TB_listenConfig(config => {
    const toggle = document.getElementById('toggleMostrarAvaliacoes');
    if(toggle) toggle.checked = config.mostrarAvaliacoes !== false;

    const inputSalada = document.getElementById('inputValorSalada');
    if(inputSalada && config.valorSalada !== undefined && document.activeElement !== inputSalada) {
      inputSalada.value = config.valorSalada;
    }
  }, avisarErroLeitura);
}

// ========== NAVEGAÇÃO SIDEBAR ==========
function adminNavegar(secao) {
  localStorage.setItem('tb_admin_active_tab', secao);

  document.getElementById('sidebarBtnProdutos').classList.toggle('active', secao === 'produtos');
  document.getElementById('sidebarBtnPedidos').classList.toggle('active', secao === 'pedidos');
  document.getElementById('sidebarBtnAvaliacoes').classList.toggle('active', secao === 'avaliacoes');
  document.getElementById('sidebarBtnConfig').classList.toggle('active', secao === 'config');

  document.getElementById('panelProdutos').style.display = secao === 'produtos' ? '' : 'none';
  document.getElementById('panelPedidos').style.display  = secao === 'pedidos'  ? '' : 'none';
  document.getElementById('panelAvaliacoes').style.display = secao === 'avaliacoes' ? '' : 'none';
  document.getElementById('panelConfig').style.display = secao === 'config' ? '' : 'none';

  if (secao === 'produtos' && !unsubscribeProdutos) {
    carregarAba(adminCatAtual);
  }
  
  if (secao === 'avaliacoes' && !unsubscribeAvaliacoes) {
    adminInitAvaliacoes();
  }

  if (secao === 'config') {
    adminInitConfig();
  }
}

// ========== ABAS / CATEGORIAS ==========
function adminMudarAba(btn) {
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  carregarAba(btn.dataset.cat);
}

const NOMES_CAT = {
  hamburgueres: '🍔 Hambúrgueres',
  xis:          '🌮 Xis',
  combos:       '🍔🍟 Combos',
  porcoes:      '🍟 Porções',
  molhos:       '🫙 Molhos',
  bebidas:      '🥤 Bebidas',
  marmitas:     '🍱 Marmitas'
};

const NOMES_CAT_TEXTO = {
  hamburgueres: 'Hambúrgueres', xis: 'Xis', combos: 'Combos', porcoes: 'Porções',
  molhos: 'Molhos', bebidas: 'Bebidas', marmitas: 'Marmitas'
};

function carregarAba(cat) {
  adminCatAtual = cat;
  document.getElementById('adminSectionTitle').textContent = NOMES_CAT[cat] || cat;

  const grid    = document.getElementById('adminGrid');
  grid.innerHTML = '<div class="admin-empty"><span class="admin-empty-icon">⏳</span><p>Carregando…</p></div>';

  if (unsubscribeProdutos) {
    unsubscribeProdutos();
  }

  unsubscribeProdutos = TB_listenProdutos(cat, produtos => {
    produtos.forEach(p => { _produtosCache[p.id] = p; });
    if (produtos.length === 0) {
      _listaAtual = [];
      grid.innerHTML = `
        <div class="admin-empty">
          <span class="admin-empty-icon">📭</span>
          <p>Nenhum produto nesta categoria.</p>
          <p class="admin-empty-sub">Clique em "+ Adicionar Produto" para começar.</p>
        </div>`;
      return;
    }

    // Ordenar: disponíveis por ordem, esgotados no final
    const disp = produtos.filter(p => !p.esgotado);
    const esgo = produtos.filter(p =>  p.esgotado);
    const lista = [...disp, ...esgo];
    _listaAtual = lista;

    grid.innerHTML = lista.map((p, i) => adminCardHTML(p, i, lista.length)).join('');
  }, avisarErroLeitura);
}

async function adminMoverProduto(id, direcao) {
  const i = _listaAtual.findIndex(p => p.id === id);
  const j = i + direcao;
  if (i < 0 || j < 0 || j >= _listaAtual.length) return;
  const novaOrdem = [..._listaAtual];
  [novaOrdem[i], novaOrdem[j]] = [novaOrdem[j], novaOrdem[i]];
  try {
    await Promise.all(novaOrdem.map((p, idx) =>
      (p.ordem ?? idx) === idx ? null : TB_updateProduto(p.id, { ordem: idx })));
    adminToast(direcao < 0 ? '⬆️ Produto subiu na lista.' : '⬇️ Produto desceu na lista.');
  } catch (e) {
    adminToast('❌ Não consegui reordenar: ' + erroAmigavel(e));
  }
}

function adminCardHTML(p, posicao, total) {
  const imgSrc = p.imagemUrl || 'https://placehold.co/400x300/141414/555555?text=Sem+Foto';
  const tagHtml = p.tag
    ? `<span class="admin-card-tag" style="background:${esc(p.tagColor || '#8C2493')}">${esc(p.tag)}</span>`
    : '';
  const statusHtml = p.esgotado
    ? `<span class="admin-card-status status-esgo">⛔ Esgotado</span>`
    : `<span class="admin-card-status status-ok">✅ Disponível</span>`;
  const toggleBtn = p.esgotado
    ? `<button class="btn-admin-action btn-disponivel" onclick="adminToggleEsgotado('${esc(p.id)}', false)">✅ Disponível</button>`
    : `<button class="btn-admin-action btn-esgo"     onclick="adminToggleEsgotado('${esc(p.id)}', true)">⛔ Esgotar</button>`;
  const btnSubir = `<button class="btn-admin-action btn-mover" aria-label="Subir ${esc(p.nome)} na lista" title="Subir na lista" ${posicao === 0 ? 'disabled' : ''} onclick="adminMoverProduto('${esc(p.id)}', -1)">⬆️</button>`;
  const btnDescer = `<button class="btn-admin-action btn-mover" aria-label="Descer ${esc(p.nome)} na lista" title="Descer na lista" ${posicao === total - 1 ? 'disabled' : ''} onclick="adminMoverProduto('${esc(p.id)}', 1)">⬇️</button>`;

  return `
    <div class="admin-card${p.esgotado ? ' admin-card-esgotado' : ''}" id="card-${esc(p.id)}">
      <img class="admin-card-img" src="${esc(imgSrc)}" alt="${esc(p.nome)}" loading="lazy">
      <div class="admin-card-body">
        ${tagHtml}
        <div class="admin-card-nome">${esc(p.nome)}</div>
        <div class="admin-card-desc">${esc(p.descricao)}</div>
        <div class="admin-card-preco">R$ ${TB_formatBRL(p.preco)}</div>
        ${statusHtml}
        <div class="admin-card-actions">
          <button class="btn-admin-action btn-editar"  onclick="adminAbrirModalPorId('${esc(p.id)}')">✏️ Editar</button>
          ${toggleBtn}
          ${btnSubir}
          ${btnDescer}
          <button class="btn-admin-action btn-deletar" aria-label="Excluir ${esc(p.nome)}" title="Excluir" onclick="adminAbrirDeletePorId('${esc(p.id)}')">🗑️</button>
        </div>
      </div>
    </div>`;
}

// ========== STATS ==========
function iniciarStatsListener() {
  if (unsubscribeStats) return;
  unsubscribeStats = TB_listenAllProdutos(todos => {
    const hamb   = todos.filter(p => p.categoria === 'hamburgueres').length;
    const xis    = todos.filter(p => p.categoria === 'xis').length;
    const beb    = todos.filter(p => p.categoria === 'bebidas').length;
    const marm   = todos.filter(p => p.categoria === 'marmitas').length;
    const comb   = todos.filter(p => p.categoria === 'combos').length;
    const porc   = todos.filter(p => p.categoria === 'porcoes').length;
    const molhos = todos.filter(p => p.categoria === 'molhos').length;
    const esgo   = todos.filter(p => p.esgotado).length;

    document.getElementById('statTotal').textContent  = todos.length;
    document.getElementById('statHamb').textContent   = hamb;
    document.getElementById('statXis').textContent    = xis;
    document.getElementById('statBeb').textContent    = beb;
    document.getElementById('statMarm').textContent   = marm;
    if (document.getElementById('statComb'))   document.getElementById('statComb').textContent   = comb;
    if (document.getElementById('statPorc'))   document.getElementById('statPorc').textContent   = porc;
    if (document.getElementById('statMolhos')) document.getElementById('statMolhos').textContent = molhos;
    document.getElementById('statEsgo').textContent   = esgo;
  }, avisarErroLeitura);
}

// ========== PEDIDOS ==========
function adminInitPedidos() {
  if (unsubscribePedidos) return;
  unsubscribePedidos = TB_listenPedidos(pedidos => {
    renderPedidosKanban(pedidos);

    // Badge na sidebar
    const naoEntregues = pedidos.filter(p => p.status !== 'entregue').length;
    const badge = document.getElementById('pedidosBadge');
    badge.style.display = naoEntregues > 0 ? 'inline' : 'none';
    badge.textContent = naoEntregues;
  }, avisarErroLeitura);
}

function renderPedidosKanban(pedidos) {
  const recebidos   = pedidos.filter(p => p.status === 'recebido');
  const preparando  = pedidos.filter(p => p.status === 'preparando');
  const prontos     = pedidos.filter(p => p.status === 'pronto');
  const entregues   = pedidos.filter(p => p.status === 'entregue');

  document.getElementById('countRecebido').textContent  = recebidos.length;
  document.getElementById('countPreparando').textContent = preparando.length;
  if(document.getElementById('countPronto')) document.getElementById('countPronto').textContent = prontos.length;
  document.getElementById('countEntregue').textContent  = entregues.length;

  document.getElementById('listaRecebido').innerHTML  = recebidos.length  ? recebidos.map(p  => pedidoCardHTML(p)).join('') : '<p class="pedido-vazio">Nenhum pedido.</p>';
  document.getElementById('listaPreparando').innerHTML = preparando.length ? preparando.map(p => pedidoCardHTML(p)).join('') : '<p class="pedido-vazio">Nenhum pedido.</p>';
  if(document.getElementById('listaPronto')) document.getElementById('listaPronto').innerHTML = prontos.length ? prontos.map(p => pedidoCardHTML(p)).join('') : '<p class="pedido-vazio">Nenhum pedido.</p>';
  document.getElementById('listaEntregue').innerHTML  = entregues.length  ? entregues.map(p  => pedidoCardHTML(p)).join('') : '<p class="pedido-vazio">Nenhum pedido.</p>';
}

function pedidoPagamentoHTML(p) {
  const pag = p.pagamento || {};
  if (pag.metodo === 'pix') {
    const confirmado = pag.confirmado === true || p.pixConfirmado === true || pag.status === 'confirmado' || pag.status === 'approved';
    const aguardando = pag.confirmado === false || pag.status === 'pendente' || pag.status === 'pending';
    const selo = confirmado
      ? ' <span class="pedido-pix-ok">✅ PIX confirmado</span>'
      : aguardando
        ? ' <span class="pedido-pix-aguardando">⏳ aguardando confirmação</span>'
        : '';
    return `<div class="pedido-card-pagamento">💠 Pagamento: <strong>PIX</strong>${selo}</div>`;
  }
  if (pag.metodo === 'dinheiro') {
    const troco = pag.troco
      ? ` — troco para <strong>R$ ${esc(pag.troco)}</strong>`
      : ' — sem troco';
    return `<div class="pedido-card-pagamento">💵 Pagamento: <strong>Dinheiro na entrega</strong>${troco}</div>`;
  }
  if (pag.metodo === 'cartao') {
    return `<div class="pedido-card-pagamento">💳 Pagamento: <strong>Cartão na entrega</strong></div>`;
  }
  return `<div class="pedido-card-pagamento">💰 Pagamento: não informado</div>`;
}

function pedidoCardHTML(p) {
  const hora = p.criadoEm && p.criadoEm.toDate
    ? p.criadoEm.toDate().toLocaleString('pt-BR', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' })
    : 'Agora';

  const end = p.endereco
    ? `${esc(p.endereco.rua)}, ${esc(p.endereco.numero)} — ${esc(p.endereco.bairro)}${p.endereco.referencia ? ' (' + esc(p.endereco.referencia) + ')' : ''}`
    : 'Endereço não informado';

  const itensHtml = (p.itens || []).map(i =>
    `<li><span>${esc(i.qty)}x ${esc(i.nome)}</span><span>R$ ${TB_formatBRL(i.preco * i.qty)}</span></li>`
  ).join('');

  const obsHtml = p.observacao
    ? `<div class="pedido-card-obs">📝 ${esc(p.observacao)}</div>`
    : '';

  const actionsHtml = p.status === 'recebido'
    ? `<button class="btn-status btn-status-preparar" onclick="adminMudarStatusPedido('${esc(p.id)}','preparando')">👨‍🍳 Iniciar Preparo</button>
       <button class="btn-status btn-status-entregar" style="background:#5c5c5c;color:#fff;" onclick="adminMudarStatusPedido('${esc(p.id)}','pronto')">🛎️ Marcar Pronto</button>`
    : p.status === 'preparando'
    ? `<button class="btn-status btn-status-entregar" style="background:#d97706;color:#fff;" onclick="adminMudarStatusPedido('${esc(p.id)}','pronto')">🛎️ Marcar Pronto</button>
       <button class="btn-status btn-status-recebido" onclick="adminMudarStatusPedido('${esc(p.id)}','recebido')">↩ Voltar a Recebido</button>`
    : p.status === 'pronto'
    ? `<button class="btn-status btn-status-entregar" onclick="adminMudarStatusPedido('${esc(p.id)}','entregue')">✅ Marcar Entregue</button>
       <button class="btn-status btn-status-recebido" onclick="adminMudarStatusPedido('${esc(p.id)}','preparando')">↩ Voltar a Preparando</button>`
    : `<button class="btn-status btn-status-recebido" onclick="adminMudarStatusPedido('${esc(p.id)}','recebido')">↩ Reabrir Pedido</button>
       <button class="btn-status" style="background:#b91c1c;color:#fff;margin-top:0.5rem;" onclick="adminDeletarPedido('${esc(p.id)}')">🗑️ Arquivar/Excluir</button>`;

  return `
    <div class="pedido-card">
      <div class="pedido-card-id">#${esc(String(p.id).substring(0,8).toUpperCase())}</div>
      <div class="pedido-card-hora">${esc(hora)}</div>
      <div class="pedido-card-endereco">📍 ${end}</div>
      <ul class="pedido-card-itens">${itensHtml}</ul>
      ${obsHtml}
      ${pedidoPagamentoHTML(p)}
      <div class="pedido-card-total">Total: R$ ${TB_formatBRL(p.total || 0)}</div>
      <div class="pedido-card-actions">${actionsHtml}</div>
    </div>`;
}

async function adminMudarStatusPedido(id, novoStatus) {
  try {
    await TB_updatePedidoStatus(id, novoStatus);
    const labels = { recebido: '📬 Voltou para Recebido', preparando: '👨‍🍳 Em preparo!', pronto: '🛎️ Pedido pronto!', entregue: '✅ Pedido entregue!' };
    adminToast(labels[novoStatus] || 'Status atualizado');
  } catch (e) {
    adminToast('❌ Não consegui atualizar o status: ' + erroAmigavel(e));
  }
}

async function adminDeletarPedido(id) {
  if (!confirm('Deseja realmente arquivar/excluir este pedido da lista?')) return;
  try {
    await TB_deletePedido(id);
    adminToast('🗑️ Pedido arquivado/excluído com sucesso.');
  } catch (e) {
    adminToast('❌ Não consegui arquivar o pedido: ' + erroAmigavel(e));
  }
}

// ========== MODAL ADD/EDIT ==========
let fotoUrl = null;
let _fotoUploadToken = 0;

function adminAbrirModalPorId(id) {
  const produto = _produtosCache[id];
  if (!produto) { avisarErroLeitura(); return; }
  adminAbrirModal(produto);
}

function adminAtualizarLabelDescricao() {
  const categoria = document.getElementById('inputCategoria').value;
  const opcional = categoria === 'bebidas' || categoria === 'molhos';
  document.getElementById('labelDescricao').textContent =
    opcional ? 'Descrição (opcional)' : 'Descrição *';
}

function adminAtualizarBotaoRemoverFoto() {
  const btn = document.getElementById('btnRemoverFoto');
  if (btn) btn.style.display = fotoUrl ? '' : 'none';
}

function adminRemoverFoto() {
  _fotoUploadToken++;
  fotoUrl = '';
  const preview = document.getElementById('fotoPreview');
  const holder  = document.getElementById('fotoPlaceholder');
  preview.src = '';
  preview.style.display = 'none';
  holder.style.display = 'flex';
  document.getElementById('inputFoto').value = '';
  adminAtualizarBotaoRemoverFoto();
  adminToast('🗑️ Foto removida. Salve o produto para confirmar.');
}

function adminAbrirModal(produto) {
  _fotoUploadToken++;
  fotoUrl = null;
  const isEdit = !!produto;

  document.getElementById('adminModalTitulo').textContent = isEdit ? 'Editar Produto' : 'Adicionar Produto';
  document.getElementById('editId').value         = isEdit ? produto.id : '';
  document.getElementById('inputNome').value      = isEdit ? produto.nome : '';
  document.getElementById('inputPreco').value     = isEdit ? produto.preco : '';
  document.getElementById('inputDesc').value      = isEdit ? produto.descricao : '';
  document.getElementById('inputCategoria').value = isEdit ? produto.categoria : adminCatAtual;
  document.getElementById('inputTag').value       = isEdit ? (produto.tag || '') : '';
  document.getElementById('inputTagColor').value  = isEdit ? (produto.tagColor || '#8C2493') : '#8C2493';
  document.getElementById('inputEsgotado').checked = isEdit ? !!produto.esgotado : false;

  // Preview da foto
  const preview  = document.getElementById('fotoPreview');
  const holder   = document.getElementById('fotoPlaceholder');
  if (isEdit && produto.imagemUrl) {
    preview.src           = produto.imagemUrl;
    preview.style.display = 'block';
    holder.style.display  = 'none';
    fotoUrl = produto.imagemUrl; // manter existente se não trocar
  } else {
    preview.src           = '';
    preview.style.display = 'none';
    holder.style.display  = 'flex';
  }

  adminAtualizarLabelDescricao();
  adminAtualizarBotaoRemoverFoto();
  const btnSalvar = document.getElementById('btnSalvar');
  btnSalvar.disabled = false;
  btnSalvar.textContent = 'Salvar Produto';
  document.getElementById('adminModalOverlay').classList.add('active');
}

function adminFecharModal() {
  _fotoUploadToken++;
  document.getElementById('adminModalOverlay').classList.remove('active');
  document.getElementById('inputFoto').value = '';
  fotoUrl = null;
}

// Reduz a foto no navegador (máx. 1200px, JPEG) para foto de celular não ser rejeitada
async function comprimirImagem(file) {
  const bitmap = await createImageBitmap(file);
  const maiorLado = Math.max(bitmap.width, bitmap.height);
  const escala = maiorLado > 1200 ? 1200 / maiorLado : 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * escala);
  canvas.height = Math.round(bitmap.height * escala);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  if (bitmap.close) bitmap.close();
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  if (!blob) throw new Error('Não foi possível processar a imagem');
  const nomeBase = String(file.name || 'foto').replace(/\.[^.]+$/, '');
  return new File([blob], nomeBase + '.jpg', { type: 'image/jpeg' });
}

async function adminPreviewFoto(input) {
  const file = input.files[0];
  if (!file) return;

  if (!file.type || !file.type.startsWith('image/')) {
    adminToast('⚠️ Esse arquivo não é uma foto. Escolha uma imagem (JPG, PNG ou WebP).');
    input.value = '';
    return;
  }

  const token = ++_fotoUploadToken;
  const fotoAnterior = fotoUrl;
  const btn = document.getElementById('btnSalvar');
  btn.disabled = true;
  btn.textContent = 'Enviando foto…';

  try {
    let arquivo = file;
    try {
      arquivo = await comprimirImagem(file);
    } catch (e) {
      // Formato que o navegador não sabe reduzir: tenta subir o original
      arquivo = file;
    }
    const url = await TB_uploadImagem(arquivo);
    if (token !== _fotoUploadToken) return; // modal fechou ou trocou de foto no meio
    fotoUrl = url;
    const preview = document.getElementById('fotoPreview');
    const holder  = document.getElementById('fotoPlaceholder');
    preview.src           = url;
    preview.style.display = 'block';
    holder.style.display  = 'none';
    adminAtualizarBotaoRemoverFoto();
    adminToast('📷 Foto enviada!');
  } catch (e) {
    if (token !== _fotoUploadToken) return;
    fotoUrl = fotoAnterior;
    adminToast('❌ Não consegui enviar a foto: ' + erroAmigavel(e) + ' A foto anterior foi mantida.');
  } finally {
    if (token === _fotoUploadToken) {
      btn.disabled = false;
      btn.textContent = 'Salvar Produto';
    }
    input.value = '';
  }
}

async function adminSalvarProduto() {
  const id        = document.getElementById('editId').value;
  const nome      = document.getElementById('inputNome').value.trim();
  const precoRaw  = document.getElementById('inputPreco').value;
  const descricao = document.getElementById('inputDesc').value.trim();
  const categoria = document.getElementById('inputCategoria').value;
  const tag       = document.getElementById('inputTag').value.trim().toUpperCase();
  const tagColor  = document.getElementById('inputTagColor').value;
  const esgotado  = document.getElementById('inputEsgotado').checked;

  // Validação
  if (!nome)     { adminToast('⚠️ Digite o nome do produto.'); return; }
  if (!precoRaw) { adminToast('⚠️ Digite o preço.'); return; }
  if (!descricao && categoria !== 'bebidas' && categoria !== 'molhos') {
    adminToast('⚠️ Digite a descrição.'); return;
  }

  const preco = parseFloat(String(precoRaw).replace(',', '.'));
  if (isNaN(preco) || preco <= 0) { adminToast('⚠️ O preço precisa ser maior que zero.'); return; }

  const btn = document.getElementById('btnSalvar');
  btn.disabled = true;
  btn.textContent = 'Salvando…';

  try {
    const dados = { nome, preco, descricao, categoria, tag, tagColor, esgotado, imagemUrl: fotoUrl || '' };

    const nomeCategoria = NOMES_CAT_TEXTO[categoria] || categoria;
    if (id) {
      const original = _produtosCache[id];
      if (original && original.categoria !== categoria) {
        const todos = await TB_getProdutos(categoria);
        dados.ordem = todos.reduce((max, p) => Math.max(max, p.ordem ?? -1), -1) + 1;
      }
      await TB_updateProduto(id, dados);
      adminToast(`✅ Produto atualizado em ${nomeCategoria}!`);
    } else {
      const todos = await TB_getProdutos(categoria);
      dados.ordem = todos.reduce((max, p) => Math.max(max, p.ordem ?? -1), -1) + 1;
      await TB_addProduto(dados);
      adminToast(`✅ Produto adicionado em ${nomeCategoria}!`);
    }

    adminFecharModal();
    // Atualização da UI é automática pelo onSnapshot
  } catch (e) {
    adminToast('❌ Não consegui salvar: ' + erroAmigavel(e));
  } finally {
    btn.disabled = false;
    btn.textContent = 'Salvar Produto';
  }
}

// ========== TOGGLE ESGOTADO ==========
async function adminToggleEsgotado(id, esgotado) {
  try {
    await TB_updateProduto(id, { esgotado });
    adminToast(esgotado ? '⛔ Produto marcado como esgotado!' : '✅ Produto disponível novamente!');
    // Atualização automática pelo onSnapshot
  } catch (e) {
    adminToast('❌ Não consegui mudar: ' + erroAmigavel(e));
  }
}

// ========== DELETE ==========
function adminAbrirDeletePorId(id) {
  const produto = _produtosCache[id];
  deletarIdPendente = id;
  document.getElementById('deleteNome').textContent = produto ? `"${produto.nome}"` : 'este produto';
  document.getElementById('deleteOverlay').classList.add('active');
}

function adminFecharDelete() {
  deletarIdPendente = null;
  document.getElementById('deleteOverlay').classList.remove('active');
}

async function adminConfirmarDelete() {
  if (!deletarIdPendente) return;
  try {
    await TB_deleteProduto(deletarIdPendente);
    adminToast('🗑️ Produto excluído.');
    adminFecharDelete();
    // Atualização automática pelo onSnapshot
  } catch (e) {
    adminToast('❌ Não consegui excluir: ' + erroAmigavel(e));
  }
}

// Fechar modais ao clicar no overlay
document.addEventListener('click', e => {
  if (e.target.id === 'adminModalOverlay') adminFecharModal();
  if (e.target.id === 'deleteOverlay')     adminFecharDelete();
  if (e.target.id === 'modalAvaliacaoOverlay') adminFecharModalAvaliacao();
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { 
    adminFecharModal(); 
    adminFecharDelete(); 
    adminFecharModalAvaliacao();
  }
});

// ========== TOAST ==========
let toastTimer;
function adminToast(msg) {
  const t = document.getElementById('adminToast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3000);
}

// ========== AVALIAÇÕES E CONFIG ==========
function adminInitAvaliacoes() {

  if (unsubscribeAvaliacoes) return;
  unsubscribeAvaliacoes = TB_listenAvaliacoes(avaliacoes => {
    avaliacoes.forEach(av => { _avaliacoesCache[av.id] = av; });
    renderAvaliacoesGrid(avaliacoes);
  }, avisarErroLeitura);
}

async function adminToggleMostrarAvaliacoes(checkbox) {
  try {
    await TB_saveConfig({ mostrarAvaliacoes: checkbox.checked });
    adminToast(checkbox.checked ? '✅ Avaliações visíveis no site!' : '⛔ Avaliações ocultas no site!');
  } catch (e) {
    adminToast('❌ Não consegui mudar: ' + erroAmigavel(e));
  }
}

async function adminSalvarValorSalada() {
  const input = document.getElementById('inputValorSalada');
  const valor = parseFloat(String(input.value).replace(',', '.'));
  if (isNaN(valor) || valor <= 0) {
    adminToast('⚠️ O valor da salada precisa ser maior que zero.');
    return;
  }
  
  try {
    await TB_saveConfig({ valorSalada: valor });
    adminToast('✅ Valor da salada atualizado com sucesso!');
  } catch (e) {
    adminToast('❌ Não consegui salvar: ' + erroAmigavel(e));
  }
}

function renderAvaliacoesGrid(avaliacoes) {
  const grid = document.getElementById('avaliacoesGrid');
  if (avaliacoes.length === 0) {
    grid.innerHTML = '<div class="admin-empty"><span class="admin-empty-icon">⭐</span><p>Nenhuma avaliação cadastrada.</p></div>';
    return;
  }

  grid.innerHTML = avaliacoes.map(av => {
    const nota = Math.max(0, Math.min(5, parseInt(av.estrelas, 10) || 0));
    const estrelas = '★'.repeat(nota) + '☆'.repeat(5 - nota);
    return `
      <div class="admin-card">
        <div class="admin-card-body">
          <div class="avaliacao-estrelas">${estrelas}</div>
          <div class="admin-card-nome">${esc(av.autor)}</div>
          <div class="admin-card-desc avaliacao-texto">"${esc(av.texto)}"</div>
          <div class="admin-card-actions avaliacao-acoes">
            <button class="btn-admin-action btn-editar" onclick="adminAbrirModalAvaliacaoPorId('${esc(av.id)}')">✏️ Editar</button>
            <button class="btn-admin-action btn-deletar" aria-label="Excluir avaliação de ${esc(av.autor)}" onclick="adminDeletarAvaliacao('${esc(av.id)}')">🗑️ Excluir</button>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function adminAbrirModalAvaliacaoPorId(id) {
  const av = _avaliacoesCache[id];
  if (!av) { avisarErroLeitura(); return; }
  adminAbrirModalAvaliacao(av);
}

function adminAbrirModalAvaliacao(av) {
  const isEdit = !!av;
  document.getElementById('modalAvaliacaoTitulo').textContent = isEdit ? 'Editar Avaliação' : 'Adicionar Avaliação';
  document.getElementById('editAvaliacaoId').value = isEdit ? av.id : '';
  document.getElementById('inputAvaliacaoAutor').value = isEdit ? av.autor : '';
  document.getElementById('inputAvaliacaoTexto').value = isEdit ? av.texto : '';
  document.getElementById('inputAvaliacaoEstrelas').value = isEdit ? av.estrelas : '5';
  
  document.getElementById('modalAvaliacaoOverlay').classList.add('active');
}

function adminFecharModalAvaliacao() {
  document.getElementById('modalAvaliacaoOverlay').classList.remove('active');
}

async function adminSalvarAvaliacao() {
  const id = document.getElementById('editAvaliacaoId').value;
  const autor = document.getElementById('inputAvaliacaoAutor').value.trim();
  const texto = document.getElementById('inputAvaliacaoTexto').value.trim();
  const estrelas = parseInt(document.getElementById('inputAvaliacaoEstrelas').value, 10);

  if (!autor) { adminToast('⚠️ Digite o nome do cliente.'); return; }
  if (!texto) { adminToast('⚠️ Digite o depoimento.'); return; }

  const btn = document.getElementById('btnSalvarAvaliacao');
  btn.disabled = true;
  btn.textContent = 'Salvando…';

  try {
    if (id) {
      await TB_updateAvaliacao(id, { autor, texto, estrelas });
      adminToast('✅ Avaliação atualizada!');
    } else {
      await TB_addAvaliacao({ autor, texto, estrelas });
      adminToast('✅ Avaliação adicionada!');
    }
    adminFecharModalAvaliacao();
  } catch (e) {
    adminToast('❌ Não consegui salvar: ' + erroAmigavel(e));
  } finally {
    btn.disabled = false;
    btn.textContent = 'Salvar Avaliação';
  }
}

async function adminDeletarAvaliacao(id) {
  if (!confirm('Deseja realmente excluir esta avaliação?')) return;
  try {
    await TB_deleteAvaliacao(id);
    adminToast('🗑️ Avaliação excluída.');
  } catch (e) {
    adminToast('❌ Não consegui excluir: ' + erroAmigavel(e));
  }
}

// ============================================================
// CONFIGURAÇÕES — HORÁRIOS
// ============================================================

function adminInitConfig() {
  if (!unsubscribeHorarios) {
    unsubscribeHorarios = TB_listenHorarioStatus(status => {
      _horarioStatusAdmin = status;
      atualizarStatusHorarioUI();
    }, avisarErroLeitura);
  }
  if (!_intervaloStatus) {
    _intervaloStatus = setInterval(atualizarStatusHorarioUI, 60000);
  }
  atualizarStatusHorarioUI();
}

function atualizarStatusHorarioUI() {
  const faixa = document.getElementById('faixaManual');
  if (faixa) {
    if (_horarioStatusAdmin.aberturaManual === true) {
      faixa.style.display = '';
      faixa.textContent = '🟢 A loja está ABERTA manualmente. Ela continua aberta fora do horário até você voltar ao Modo Automático em Configurações.';
    } else if (_horarioStatusAdmin.aberturaManual === false) {
      faixa.style.display = '';
      faixa.textContent = '🔴 A loja está FECHADA manualmente. Ela continua fechada mesmo no horário de funcionamento até você voltar ao Modo Automático em Configurações.';
    } else {
      faixa.style.display = 'none';
    }
  }

  const statusDiv = document.getElementById('statusHorarioDiv');
  if (!statusDiv) return;

  const statusAberto = TB_verificarSeAberto(_horarioStatusAdmin);
  
  if (_horarioStatusAdmin.aberturaManual === true) {
    statusDiv.innerHTML = '🟢 <strong>ABERTO MANUALMENTE</strong>';
    statusDiv.style.color = '#4caf50';
  } else if (_horarioStatusAdmin.aberturaManual === false) {
    statusDiv.innerHTML = '🔴 <strong>FECHADO MANUALMENTE</strong>';
    statusDiv.style.color = '#CC2200';
  } else {
    // Modo automático
    if (statusAberto.aberto) {
      statusDiv.innerHTML = `🟢 <strong>ABERTO</strong> (${statusAberto.periodo})`;
      statusDiv.style.color = '#4caf50';
    } else {
      const proximoHorario = obterProximoHorarioAbertura();
      statusDiv.innerHTML = `🔴 <strong>FECHADO</strong> — ${proximoHorario}`;
      statusDiv.style.color = '#CC2200';
    }
  }
}

async function adminAbrirManualmente() {
  try {
    await TB_saveHorarioStatus({ aberturaManual: true });
    adminToast('🟢 Loja ABERTA manualmente!');
  } catch (e) {
    adminToast('❌ Não consegui abrir: ' + erroAmigavel(e));
  }
}

async function adminFecharManualmente() {
  if (!confirm('Fechar a loja agora? Ela fica fechada até você voltar ao automático.')) return;
  try {
    await TB_saveHorarioStatus({ aberturaManual: false });
    adminToast('🔴 Loja FECHADA manualmente!');
  } catch (e) {
    adminToast('❌ Não consegui fechar: ' + erroAmigavel(e));
  }
}

async function adminRestaurarAuto() {
  try {
    await TB_saveHorarioStatus({ aberturaManual: null });
    adminToast('⚙️ Voltado ao modo AUTOMÁTICO!');
  } catch (e) {
    adminToast('❌ Não consegui mudar: ' + erroAmigavel(e));
  }
}
