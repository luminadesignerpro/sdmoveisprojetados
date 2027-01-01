// Service Worker PWA – SD Móveis Projetados v9.5.104 (Envio de assinatura pelo WhatsApp Business 85985749686 + visualizar e corrigir salvamento de Alterar Senha da Empresa)
const CACHE_NAME = 'sdmoveisprojetados-v9.5.186';
const ASSETS = [
  '/',
  '/index.html',
  '/confirmar.html',
  '/banner.jpg',
  '/banner_moveis.jpg',
  '/logo_moveis.jpg',
  '/icsee_icon.png',
  '/cliente.html',
  '/funcionario.html',
  '/assinar.html',
  '/alarme.wav',
  '/manifest.json',
  '/manifest-material.json',
  '/icon-192.png',
  '/icon-512.png',
  '/pdf-lib.min.js',
  '/pdf.min.js'
];

// ── Variáveis de controle do alarme de ponto ──
let _alarmesPonto = [];
let _nomeColaborador = 'Colaborador';
let _alarmeIntervalId = null;
let _ultimasNotificacoesEnviadas = {}; // evita duplicidade no mesmo minuto

// ══════════════════════════════════════════════
//  INSTALL & ACTIVATE
// ══════════════════════════════════════════════
self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS).catch((err) => console.log('Aviso cache install:', err));
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      );
    }).then(() => self.clients.claim())
  );
});

// ══════════════════════════════════════════════
//  FETCH – Stale-While-Revalidate & Cache-First
//  Garante 0ms de tela preta no celular (offline & 4G lento)
// ══════════════════════════════════════════════
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);

  // 1. Não intercepta rotas de API do backend / Vercel
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) {
    return;
  }

  // 2. DOCUMENTOS & NAVEGAÇÃO HTML: Stale-While-Revalidate
  // Retorna imediatamente o HTML do cache (0ms tela preta) e atualiza em background
  const isDoc = event.request.mode === 'navigate' ||
    event.request.destination === 'document' ||
    url.pathname === '/' ||
    url.pathname.endsWith('.html');

  if (isDoc) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        const fetchPromise = fetch(event.request)
          .then((networkResponse) => {
            if (networkResponse && networkResponse.status === 200) {
              const clone = networkResponse.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
            }
            return networkResponse;
          })
          .catch(() => null);

        if (cached) {
          // Atualiza o cache silenciosamente em background
          event.waitUntil(fetchPromise);
          return cached;
        }

        // Se ainda não estava no cache, aguarda a rede (ou fallback do index.html)
        return fetchPromise.then((netRes) => netRes || caches.match('/index.html') || caches.match('/'));
      })
    );
    return;
  }

  // 3. ARQUIVOS ESTÁTICOS (JS, CSS, Imagens, Fontes, Áudio, Ícones): Cache-First
  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;

      return fetch(event.request)
        .then((response) => {
          if (response && response.status === 200) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return response;
        })
        .catch(() => null);
    })
  );
});

// ══════════════════════════════════════════════
//  ALARME DA AGENDA – Tela fechada / 2º plano
// ══════════════════════════════════════════════
let _alarmesAgenda = [];
let _agendaToquePadrao = 'classic';
let _agendaIntervalId = null;
let _agendaIdbHidratado = false;

function _abrirAgendaSwIDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('No IDB'));
    const req = indexedDB.open('sdmoveis_agenda_sw_db', 1);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('state')) {
        db.createObjectStore('state');
      }
    };
    req.onsuccess = (e) => resolve(e.target.result);
    req.onerror = () => reject(req.error);
  });
}

async function _salvarAgendaSwIDB(alarmes, toquePadrao) {
  try {
    const db = await _abrirAgendaSwIDB();
    await new Promise((resolve) => {
      const tx = db.transaction('state', 'readwrite');
      tx.objectStore('state').put({ alarmes: alarmes || [], toquePadrao: toquePadrao || 'classic' }, 'agenda_alarmes');
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch (_) { }
}

async function _carregarAgendaSwIDB() {
  if (_agendaIdbHidratado) return;
  _agendaIdbHidratado = true;
  try {
    const db = await _abrirAgendaSwIDB();
    await new Promise((resolve) => {
      const tx = db.transaction('state', 'readonly');
      const req = tx.objectStore('state').get('agenda_alarmes');
      req.onsuccess = () => {
        if (req.result && Array.isArray(req.result.alarmes)) {
          _alarmesAgenda = req.result.alarmes;
          _agendaToquePadrao = req.result.toquePadrao || 'classic';
        }
        resolve();
      };
      req.onerror = () => resolve();
    });
  } catch (_) { }
}

async function verificarAlarmesAgenda() {
  await _carregarAgendaSwIDB();
  if (!_alarmesAgenda || !_alarmesAgenda.length) return;

  const agoraMs = Date.now();
  let alterou = false;

  for (const ev of _alarmesAgenda) {
    if (!ev || ev.concluido || ev.notificado || !ev.data) continue;
    if (ev.adiado_ate && agoraMs < ev.adiado_ate) continue;

    const ant = (ev.notificar_minutos !== undefined && ev.notificar_minutos !== null && ev.notificar_minutos !== '')
      ? Number(ev.notificar_minutos)
      : 30;
    if (ant === -1) continue;

    const pData = String(ev.data).split('-').map(Number);
    const pHora = String(ev.hora || '09:00').split(':').map(Number);
    if (pData.length !== 3 || pHora.length < 2) continue;

    const dtComp = new Date(pData[0], pData[1] - 1, pData[2], pHora[0], pHora[1], 0).getTime();
    if (isNaN(dtComp)) continue;

    const diffMin = (dtComp - agoraMs) / 60000;
    if (diffMin <= ant && diffMin >= -120) {
      ev.notificado = true;
      alterou = true;

      const diffRound = Math.round(diffMin);
      const tempoMsg = diffRound <= 0
        ? 'É agora no horário!'
        : diffRound < 60
          ? `Faltam ${diffRound} minuto(s)!`
          : `Falta aprox. ${Math.round(diffRound / 60)} hora(s)!`;

      const cliente = ev.cliente || 'Cliente';
      const tipo = ev.tipo || 'Atendimento';

      try {
        await self.registration.showNotification(`⏰ ALARME: ${tipo} - ${cliente}`, {
          body: `${tempoMsg} Horário: ${ev.hora || ''} | Local: ${ev.end || 'A combinar'}\nToque para abrir ou desligar o alarme.`,
          icon: '/icon-192.png',
          badge: '/icon-192.png',
          tag: 'alarme-sdmoveis-' + ev.id,
          requireInteraction: true,
          renotify: true,
          silent: false,
          vibrate: [1000, 350, 1000, 350, 1000, 350, 1800],
          actions: [
            { action: 'parar_alarme', title: '🔕 Desligar' },
            { action: 'adiar_5', title: '💤 Adiar 5 min' }
          ],
          data: {
            url: '/index.html?abrirAlarme=' + encodeURIComponent(String(ev.id)),
            tipo: 'agenda',
            agendamentoId: String(ev.id),
            diffMinutos: diffRound
          }
        });
      } catch (_) { }

      try {
        const cls = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const c of cls) {
          c.postMessage({ action: 'agendaAlarmeDisparar', id: String(ev.id), diffMinutos: diffRound });
        }
      } catch (_) { }
    }
  }

  if (alterou) {
    await _salvarAgendaSwIDB(_alarmesAgenda, _agendaToquePadrao);
  }
}

self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'sdmoveis-verificar-alarmes') {
    event.waitUntil(Promise.all([verificarAlarmesAgenda(), verificarMensagensFuncionariosSW()]));
  }
});

// ══════════════════════════════════════════════
//  MESSAGE – Recebe alarmes da página
// ══════════════════════════════════════════════
self.addEventListener('message', (event) => {
  const data = event.data || {};

  if (data.action === 'configurarAlarmesAgenda') {
    _alarmesAgenda = Array.isArray(data.alarmes) ? data.alarmes : [];
    _agendaToquePadrao = data.toquePadrao || 'classic';
    _agendaIdbHidratado = true;
    _salvarAgendaSwIDB(_alarmesAgenda, _agendaToquePadrao);
    if (_agendaIntervalId !== null) {
      clearInterval(_agendaIntervalId);
      _agendaIntervalId = null;
    }
    if (_alarmesAgenda.length > 0) {
      _agendaIntervalId = setInterval(verificarAlarmesAgenda, 15000);
      verificarAlarmesAgenda();
    }
    return;
  }

  if (data.action === 'ativarAlarmeMsgsFuncionarios') {
    _iniciarMonitorMsgsFuncionariosSW();
    return;
  }

  if (data.action === 'dispararAlarmeMsgFuncionario') {
    self.registration.showNotification(data.titulo || '👷💬 Nova Mensagem de Funcionário!', {
      body: data.corpo || 'Toque para visualizar a mensagem no sistema.',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: 'msg-func-' + Date.now(),
      requireInteraction: true,
      renotify: true,
      silent: false,
      vibrate: [1000, 300, 1000, 300, 1000],
      data: { url: '/index.html?abrirMsgsFuncs=1', tipo: 'msg_funcionario' }
    });
    return;
  }

  if (data.action === 'configurarAlarmesPonto') {
    // Alarme do Ponto desativado conforme solicitado
    _alarmesPonto = [];
    if (_alarmeIntervalId !== null) {
      clearInterval(_alarmeIntervalId);
      _alarmeIntervalId = null;
    }
    return;
  }

  if (data.action === 'desativarAlarmes') {
    _alarmesPonto = [];
    if (_alarmeIntervalId !== null) {
      clearInterval(_alarmeIntervalId);
      _alarmeIntervalId = null;
    }
  }
});

// ══════════════════════════════════════════════
//  VERIFICAÇÃO DOS ALARMES – roda a cada 30s
// ══════════════════════════════════════════════
function verificarAlarmesPonto() {
  // Alarme do Ponto desativado conforme solicitado
  return;
  if (!_alarmesPonto || _alarmesPonto.length === 0) return;

  const agora = new Date();
  const horaAtual = agora.getHours();
  const minAtual = agora.getMinutes();
  const diaSemana = agora.getDay(); // 0=Dom, 1=Seg … 6=Sáb

  _alarmesPonto.forEach((alarme) => {
    if (!alarme || !alarme.hora) return;

    // Verifica dias permitidos
    const diasPermitidos = Array.isArray(alarme.dias) ? alarme.dias : [1, 2, 3, 4, 5]; // padrão seg-sex
    if (!diasPermitidos.includes(diaSemana)) return;

    // Converte hora do alarme (HH:MM) para comparação
    const [hAlarm, mAlarm] = (alarme.hora || '00:00').split(':').map(Number);

    // Notifica 5 minutos antes
    const totalMinAtual = horaAtual * 60 + minAtual;
    const totalMinAlarme = hAlarm * 60 + mAlarm - 5;

    if (totalMinAtual !== totalMinAlarme) return;

    // Chave única por alarme + minuto exato (evita duplicidade)
    const chave = `${alarme.hora}_${agora.toDateString()}`;
    if (_ultimasNotificacoesEnviadas[chave]) return;
    _ultimasNotificacoesEnviadas[chave] = true;

    // Dispara a notificação de ponto
    self.registration.showNotification(`⏰ Hora de Bater Ponto – ${alarme.label || alarme.hora}`, {
      body: `${_nomeColaborador}, faltam 5 minutos para ${alarme.label || 'bater o ponto'} (${alarme.hora}). Abra o app e registre!`,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: `ponto-${alarme.hora}`,
      requireInteraction: true,
      vibrate: [300, 100, 300, 100, 300],
      actions: [
        { action: 'abrir', title: '📱 Abrir App' },
        { action: 'dispensar', title: 'Dispensar' }
      ]
    });
  });
}

// ══════════════════════════════════════════════
//  NOTIFICATION CLICK
// ══════════════════════════════════════════════
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const ndata = (event.notification && event.notification.data) ? event.notification.data : {};

  if (event.action === 'dispensar') return;

  if (event.action === 'parar_alarme') {
    event.waitUntil((async () => {
      if (ndata.agendamentoId) {
        await _carregarAgendaSwIDB();
        const ev = _alarmesAgenda.find(x => String(x.id) === String(ndata.agendamentoId));
        if (ev) {
          ev.notificado = true;
          delete ev.adiado_ate;
          await _salvarAgendaSwIDB(_alarmesAgenda, _agendaToquePadrao);
        }
      }
      const cls = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const c of cls) {
        c.postMessage({ action: 'agendaAlarmeParar', id: ndata.agendamentoId || '' });
      }
    })());
    return;
  }

  if (event.action === 'adiar_5') {
    event.waitUntil((async () => {
      if (ndata.agendamentoId) {
        await _carregarAgendaSwIDB();
        const ev = _alarmesAgenda.find(x => String(x.id) === String(ndata.agendamentoId));
        if (ev) {
          ev.notificado = false;
          ev.adiado_ate = Date.now() + 5 * 60000;
          await _salvarAgendaSwIDB(_alarmesAgenda, _agendaToquePadrao);
        }
      }
      const cls = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const c of cls) {
        c.postMessage({ action: 'agendaAlarmeAdiar', id: ndata.agendamentoId || '', minutos: 5 });
      }
    })());
    return;
  }

  const targetUrl = ndata.url || '/funcionario.html';
  const isAgenda = ndata.tipo === 'agenda';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (isAgenda && client.url && client.url.includes('funcionario')) continue;
        if ('focus' in client) {
          if (isAgenda && ndata.agendamentoId) {
            client.postMessage({ action: 'agendaAlarmeDisparar', id: ndata.agendamentoId, diffMinutos: ndata.diffMinutos || 0 });
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});

// ══════════════════════════════════════════════
//  ALARME DE MENSAGENS DOS FUNCIONÁRIOS (TELA FECHADA / BACKGROUND)
// ══════════════════════════════════════════════
const NTFY_PORTAL_SW = 'sdvidros_portal_notificacoes';
let _msgFuncsIntervalId = null;
let _msgFuncsVistosSW = new Set();

async function verificarMensagensFuncionariosSW() {
  try {
    const resp = await fetch(`https://ntfy.sh/${NTFY_PORTAL_SW}/json?poll=1&since=30m`, { cache: 'no-store' });
    if (!resp.ok) return;
    const txt = await resp.text();
    if (!txt) return;
    const lines = txt.split('\n').filter(Boolean);
    for (const line of lines) {
      try {
        const row = JSON.parse(line);
        if (row.event !== 'message' || !row.message) continue;
        const ev = JSON.parse(row.message);
        const ehMsgFunc = ev && (
          ev.tipo === 'falta_funcionario' ||
          ev.tipo === 'mensagem_funcionario' ||
          ev.tipo === 'msg_funcionario' ||
          ev.remetente === 'funcionario'
        );
        if (!ehMsgFunc) continue;
        const msgKey = String(ev.faltaId || ev.msgId || ev.id || row.id || '');
        if (!msgKey || _msgFuncsVistosSW.has(msgKey)) continue;
        _msgFuncsVistosSW.add(msgKey);

        const nomeF = ev.funcionario || ev.colaborador || 'Funcionário';
        const titulo = ev.tipo === 'falta_funcionario'
          ? `🚫 Falta/Aviso: ${nomeF}`
          : `👷💬 Mensagem de ${nomeF}`;
        const corpo = ev.justificativa || ev.texto || ev.mensagem || 'Nova mensagem no Portal dos Funcionários.';

        await self.registration.showNotification(titulo, {
          body: corpo,
          icon: '/icon-192.png',
          badge: '/icon-192.png',
          tag: 'msg-func-' + msgKey,
          requireInteraction: true,
          renotify: true,
          silent: false,
          vibrate: [1000, 300, 1000, 300, 1000],
          data: { url: '/index.html?abrirMsgsFuncs=1', tipo: 'msg_funcionario' }
        });

        const cls = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const c of cls) {
          c.postMessage({ action: 'msgFuncAlarmeDisparar', titulo, corpo });
        }
      } catch (_) { }
    }
  } catch (_) { }
}

function _iniciarMonitorMsgsFuncionariosSW() {
  if (_msgFuncsIntervalId !== null) clearInterval(_msgFuncsIntervalId);
  verificarMensagensFuncionariosSW();
  _msgFuncsIntervalId = setInterval(verificarMensagensFuncionariosSW, 20000);
}
_iniciarMonitorMsgsFuncionariosSW();

// Recarrega alarmes da Agenda do IndexedDB caso o SW acorde após suspensão
_carregarAgendaSwIDB().then(() => {
  if (_alarmesAgenda && _alarmesAgenda.length > 0) {
    if (_agendaIntervalId !== null) clearInterval(_agendaIntervalId);
    _agendaIntervalId = setInterval(verificarAlarmesAgenda, 15000);
    verificarAlarmesAgenda();
  }
}).catch(() => { });
