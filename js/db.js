/* ============================================================
   TRIP BURGUER — Camada de Dados (Data Layer)
   🔥 FIRESTORE ATIVADO: Todos os dados armazenados no Cloud Firestore
   ============================================================ */

const TB_COLLECTION_PRODUTOS = 'produtos';
const TB_COLLECTION_CONFIG   = 'config';
const TB_COLLECTION_PEDIDOS  = 'pedidos';
const TB_COLLECTION_AVALIACOES = 'avaliacoes';

// ============================================================
// CRUD DE PRODUTOS — FIRESTORE
// ============================================================

async function TB_getProdutos(categoria) {
  try {
    let query = firestoreDB.collection(TB_COLLECTION_PRODUTOS);
    if (categoria) {
      query = query.where('categoria', '==', categoria);
    }
    // Removido query.orderBy('ordem', 'asc') para evitar erro de índice composto no Firestore
    const snap = await query.get();
    
    // Obter os dados e ordenar localmente (JavaScript)
    let produtos = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    produtos.sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0));
    
    return produtos;
  } catch (e) {
    console.error('❌ TB_getProdutos erro:', e);
    return [];
  }
}

// ============================================================
// REALTIME FOLLOWERS
// ============================================================

function TB_listenProdutos(categoria, callback, onError) {
  let query = firestoreDB.collection(TB_COLLECTION_PRODUTOS);
  if (categoria) {
    query = query.where('categoria', '==', categoria);
  }
  
  return query.onSnapshot(snap => {
    let produtos = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    produtos.sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0));
    callback(produtos);
  }, error => {
    console.error('❌ TB_listenProdutos erro:', error);
    if (onError) onError(error);
  });
}

function TB_listenAllProdutos(callback, onError) {
  return firestoreDB.collection(TB_COLLECTION_PRODUTOS).onSnapshot(snap => {
    let produtos = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    callback(produtos);
  }, error => {
    console.error('❌ TB_listenAllProdutos erro:', error);
    if (onError) onError(error);
  });
}

async function TB_addProduto(produto) {
  try {
    const docRef = await firestoreDB.collection(TB_COLLECTION_PRODUTOS).add({
      ...produto,
      criadoEm: new Date(),
      atualizadoEm: new Date()
    });
    return { id: docRef.id, ...produto };
  } catch (e) {
    console.error('❌ TB_addProduto erro:', e);
    throw e;
  }
}

async function TB_updateProduto(id, dados) {
  try {
    await firestoreDB.collection(TB_COLLECTION_PRODUTOS).doc(id).update({
      ...dados,
      atualizadoEm: new Date()
    });
    return { id, ...dados };
  } catch (e) {
    console.error('❌ TB_updateProduto erro:', e);
    throw e;
  }
}

async function TB_deleteProduto(id) {
  try {
    await firestoreDB.collection(TB_COLLECTION_PRODUTOS).doc(id).delete();
  } catch (e) {
    console.error('❌ TB_deleteProduto erro:', e);
    throw e;
  }
}

// ============================================================
// UPLOAD DE IMAGEM — FIREBASE STORAGE
// ============================================================
async function TB_uploadImagem(file) {
  try {
    if (!file) throw new Error('Nenhum arquivo selecionado');
    
    const timestamp = Date.now();
    const nomeLimpo = String(file.name || 'foto.jpg')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9._-]/g, '-')
      .replace(/-+/g, '-');
    const nomeArquivo = `${timestamp}_${nomeLimpo}`;
    const storageRef = fbStorage.ref(`produtos/${nomeArquivo}`);
    
    // Upload do arquivo
    await storageRef.put(file);
    
    // Obter URL de download
    const downloadURL = await storageRef.getDownloadURL();
    return downloadURL;
  } catch (e) {
    console.error('❌ TB_uploadImagem erro:', e);
    throw e;
  }
}

// ============================================================
// AUTENTICAÇÃO DO ADMIN
// 🔥 FIREBASE AUTHENTICATION ATIVADO
// ============================================================
async function TB_fazerLogin(email, senha) {
  try {
    await fbAuth.signInWithEmailAndPassword(email, senha);
    return true;
  } catch (error) {
    console.error('❌ Erro no login:', error.message);
    throw error; // Lança o erro para tratar a mensagem na UI
  }
}

async function TB_fazerLogout() {
  try {
    await fbAuth.signOut();
  } catch (error) {
    console.error('❌ Erro ao fazer logout:', error);
  }
}

async function TB_resetSenha(email) {
  await fbAuth.sendPasswordResetEmail(email);
}

// ============================================================
// CONFIGURAÇÃO DO SITE — FIRESTORE
// ============================================================
function TB_listenConfig(callback, onError) {
  return firestoreDB.collection(TB_COLLECTION_CONFIG).doc('site')
    .onSnapshot(snap => {
      const config = snap.exists ? snap.data() : { whatsapp: '5554999381351', mostrarAvaliacoes: true, valorSalada: 5.00 };
      callback(config);
    }, error => {
      console.error('❌ TB_listenConfig erro:', error);
      if (onError) onError(error);
    });
}

async function TB_saveConfig(config) {
  try {
    await firestoreDB.collection(TB_COLLECTION_CONFIG).doc('site').set(config, { merge: true });
  } catch (e) {
    console.error('❌ TB_saveConfig erro:', e);
    throw e;
  }
}

// ============================================================
// HORÁRIO DE FUNCIONAMENTO — FIRESTORE
// ============================================================

async function TB_getHorarioStatus() {
  try {
    const snap = await firestoreDB.collection(TB_COLLECTION_CONFIG).doc('horarios').get();
    return snap.exists ? snap.data() : { aberturaManual: null };
  } catch (e) {
    console.error('❌ TB_getHorarioStatus erro:', e);
    return { aberturaManual: null };
  }
}

function TB_listenHorarioStatus(callback, onError) {
  return firestoreDB.collection(TB_COLLECTION_CONFIG).doc('horarios')
    .onSnapshot(snap => {
      const status = snap.exists ? snap.data() : { aberturaManual: null };
      callback(status);
    }, error => {
      console.error('❌ TB_listenHorarioStatus erro:', error);
      if (onError) onError(error);
    });
}

async function TB_saveHorarioStatus(status) {
  try {
    await firestoreDB.collection(TB_COLLECTION_CONFIG).doc('horarios').set(status, { merge: true });
  } catch (e) {
    console.error('❌ TB_saveHorarioStatus erro:', e);
    throw e;
  }
}

/**
 * Verifica se a loja está aberta (considerando horário automático e controle manual)
 * @param {Object} statusManual - Status do controle manual (se houver)
 * @returns {Object} { aberto: boolean, motivo: string }
 */
function TB_verificarSeAberto(statusManual = null) {
  // Se está fechado manualmente, retorna false
  if (statusManual && statusManual.aberturaManual === false) {
    return { aberto: false, motivo: 'Loja fechada manualmente' };
  }

  // Se está aberto manualmente, retorna true
  if (statusManual && statusManual.aberturaManual === true) {
    return { aberto: true, motivo: 'Loja aberta manualmente' };
  }

  // Caso contrário, verifica o horário automático
  return verificarSeAberto();
}

// ============================================================
// AVALIAÇÕES — FIRESTORE
// ============================================================

function TB_listenAvaliacoes(callback, onError) {
  return firestoreDB.collection(TB_COLLECTION_AVALIACOES)
    .onSnapshot(snap => {
      let avaliacoes = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      // Ordenar por data (mais recentes primeiro)
      avaliacoes.sort((a, b) => {
        const ta = a.criadoEm && a.criadoEm.toMillis ? a.criadoEm.toMillis() : Date.now();
        const tb = b.criadoEm && b.criadoEm.toMillis ? b.criadoEm.toMillis() : Date.now();
        return tb - ta;
      });
      callback(avaliacoes);
    }, error => {
      console.error('❌ TB_listenAvaliacoes erro:', error);
      if (onError) onError(error);
    });
}

async function TB_addAvaliacao(avaliacao) {
  try {
    const docRef = await firestoreDB.collection(TB_COLLECTION_AVALIACOES).add({
      ...avaliacao,
      criadoEm: firebase.firestore.FieldValue.serverTimestamp()
    });
    return { id: docRef.id, ...avaliacao };
  } catch (e) {
    console.error('❌ TB_addAvaliacao erro:', e);
    throw e;
  }
}

async function TB_updateAvaliacao(id, dados) {
  try {
    await firestoreDB.collection(TB_COLLECTION_AVALIACOES).doc(id).update({
      ...dados,
      atualizadoEm: firebase.firestore.FieldValue.serverTimestamp()
    });
  } catch (e) {
    console.error('❌ TB_updateAvaliacao erro:', e);
    throw e;
  }
}

async function TB_deleteAvaliacao(id) {
  try {
    await firestoreDB.collection(TB_COLLECTION_AVALIACOES).doc(id).delete();
  } catch (e) {
    console.error('❌ TB_deleteAvaliacao erro:', e);
    throw e;
  }
}

// ============================================================
// GERENCIAMENTO DE PEDIDOS — FIRESTORE
// ============================================================

async function TB_addPedido(pedido) {
  try {
    const docRef = await firestoreDB.collection(TB_COLLECTION_PEDIDOS).add({
      ...pedido,
      status: 'recebido', // recebido, preparando, entregue
      criadoEm: firebase.firestore.FieldValue.serverTimestamp()
    });
    return { id: docRef.id, ...pedido, status: 'recebido' };
  } catch (e) {
    console.error('❌ TB_addPedido erro:', e);
    throw e;
  }
}

function TB_listenPedidos(callback, onError) {
  return firestoreDB.collection(TB_COLLECTION_PEDIDOS)
    .onSnapshot(snap => {
      let pedidos = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      // Ordenar do mais recente para o mais antigo localmente
      pedidos.sort((a, b) => {
        const ta = a.criadoEm && a.criadoEm.toMillis ? a.criadoEm.toMillis() : Date.now();
        const tb = b.criadoEm && b.criadoEm.toMillis ? b.criadoEm.toMillis() : Date.now();
        return tb - ta;
      });
      callback(pedidos);
    }, error => {
      console.error('❌ TB_listenPedidos erro:', error);
      if (onError) onError(error);
    });
}

async function TB_updatePedidoStatus(id, novoStatus) {
  try {
    await firestoreDB.collection(TB_COLLECTION_PEDIDOS).doc(id).update({
      status: novoStatus,
      atualizadoEm: firebase.firestore.FieldValue.serverTimestamp()
    });
  } catch (e) {
    console.error('❌ TB_updatePedidoStatus erro:', e);
    throw e;
  }
}

async function TB_deletePedido(id) {
  try {
    await firestoreDB.collection(TB_COLLECTION_PEDIDOS).doc(id).delete();
  } catch (e) {
    console.error('❌ TB_deletePedido erro:', e);
    throw e;
  }
}
