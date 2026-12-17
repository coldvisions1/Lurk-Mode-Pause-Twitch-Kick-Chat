/*
 * Lurk Mode - Kick MAIN world (document_start)
 *
 * 1. Пока запрет активен, блокирует исходящие сообщения чата Kick:
 *      - POST /api/v2/messages/send/{chatroomId}             (старый API);
 *      - POST /api/v1/channels/{channelId}/chat/messages[/reply]
 *        на web.kick.com                                     (новый API);
 *      - на всякий случай — publish в chatrooms.* по WebSocket.
 *    Перехватываются fetch, XMLHttpRequest, navigator.sendBeacon и
 *    WebSocket.prototype.send.
 *
 * 2. Патчит WebSocket, чтобы найти realtime-сокет Kick (Centrifuge,
 *    wss://realtime.*.platform.kick.com/connection/websocket) и показать
 *    в чате локальное уведомление от псевдо-пользователя «Lurk Mode»
 *    (видит только сам пользователь). Уведомление доставляется как
 *    синтетический push ChatMessageEvent в подписанный канал
 *    chatrooms.<id>.v2 и рисуется нативным интерфейсом Kick.
 *    Если нативный рендер не сработал, kick-content.js дорисовывает
 *    уведомление поверх списка сообщений (фолбэк).
 */
(() => {
  'use strict';

  if (window.__chatGuardKickInjected) return;
  window.__chatGuardKickInjected = true;

  // Тексты по умолчанию (английский). Актуальные тексты для выбранного языка
  // приходят из content-скрипта в сообщении state (i18n.js в MAIN-мире не грузим).
  const DEFAULT_NOTICES = {
    blocked: '[Anonymous chat] Block is on — sending messages is blocked, chat is read-only.',
    allowed: '[Anonymous chat] Block is off — normal chat mode, you can post again.',
  };
  const DEFAULT_BLOCKED_MESSAGE = 'Lurk Mode: sending messages is blocked';

  let blocked = false;
  let lang = 'en';
  const notices = {
    blocked: DEFAULT_NOTICES.blocked,
    allowed: DEFAULT_NOTICES.allowed,
  };
  let blockedMessageText = DEFAULT_BLOCKED_MESSAGE;
  let lastNotice = null;
  let lastBlocked = null;
  let blockedSends = 0;

  // ---------------------------------------------------------------------------
  // Определение запросов отправки сообщений
  // ---------------------------------------------------------------------------

  function parseUrl(url) {
    try {
      return new URL(String(url), location.href);
    } catch (_) {
      return null;
    }
  }

  function isKickHost(host) {
    const h = String(host || '').toLowerCase();
    return h === 'kick.com' || h.endsWith('.kick.com');
  }

  function isSendMessageRequest(url, method) {
    const u = parseUrl(url);
    if (!u || !isKickHost(u.hostname)) return false;
    const m = String(method || 'GET').toUpperCase();
    if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return false;
    const p = u.pathname;
    // Старый REST API: POST https://kick.com/api/v2/messages/send/{chatroomId}
    if (/^\/api\/v2\/messages\/send\/[^/]+\/?$/i.test(p)) return true;
    // Новый API: POST https://web.kick.com/api/v1/channels/{channelId}/chat/messages[/reply]
    if (/^\/api\/v1\/channels\/[^/]+\/chat\/messages(\/[^/]+\/reply)?\/?$/i.test(p)) return true;
    // Возможные legacy-варианты.
    if (/^\/api\/v2\/chatrooms\/[^/]+\/messages\/?$/i.test(p) && m === 'POST') return true;
    return false;
  }

  function noteBlockedSend(url, method, transport) {
    blockedSends++;
    lastBlocked = {
      url: String(url || ''),
      method: String(method || '').toUpperCase(),
      transport: transport || '',
      at: Date.now(),
    };
  }

  function blockedMessage() {
    return blockedMessageText || DEFAULT_BLOCKED_MESSAGE;
  }

  function noticeText(kind) {
    return notices[kind] || DEFAULT_NOTICES[kind] || '';
  }

  function makeBlockedResponse() {
    const body = JSON.stringify({
      message: blockedMessage(),
      status: { error: 'chat_guard_blocked' },
    });
    try {
      return new Response(body, {
        status: 403,
        statusText: 'Forbidden',
        headers: { 'Content-Type': 'application/json' },
      });
    } catch (_) {
      return null;
    }
  }

  // ---------------------------------------------------------------------------
  // fetch
  // ---------------------------------------------------------------------------

  const originalFetch = window.fetch;
  if (typeof originalFetch === 'function') {
    try {
      window.fetch = function chatGuardFetch(input, init) {
        try {
          let url = '';
          let method = 'GET';
          if (typeof Request !== 'undefined' && input instanceof Request) {
            url = input.url;
            method = (init && init.method) || input.method || 'GET';
          } else if (input && typeof input === 'object' && typeof input.url === 'string') {
            url = input.url;
            method = (init && init.method) || 'GET';
          } else {
            url = String(input == null ? '' : input);
            method = (init && init.method) || 'GET';
          }
          if (blocked && isSendMessageRequest(url, method)) {
            noteBlockedSend(url, method, 'fetch');
            const fake = makeBlockedResponse();
            if (fake) return Promise.resolve(fake);
            return Promise.reject(new TypeError(blockedMessage()));
          }
        } catch (_) {}
        return originalFetch.apply(this, arguments);
      };
    } catch (_) {}
  }

  // ---------------------------------------------------------------------------
  // XMLHttpRequest
  // ---------------------------------------------------------------------------

  try {
    const XHR = window.XMLHttpRequest;
    if (XHR && XHR.prototype) {
      const origOpen = XHR.prototype.open;
      const origSend = XHR.prototype.send;
      XHR.prototype.open = function chatGuardXhrOpen(method, url) {
        try {
          this.__cgMethod = method;
          this.__cgUrl = url;
        } catch (_) {}
        return origOpen.apply(this, arguments);
      };
      XHR.prototype.send = function chatGuardXhrSend() {
        try {
          if (blocked && isSendMessageRequest(this.__cgUrl, this.__cgMethod)) {
            noteBlockedSend(this.__cgUrl, this.__cgMethod, 'xhr');
            const self = this;
            setTimeout(() => {
              try {
                self.dispatchEvent(new ProgressEvent('error'));
                self.dispatchEvent(new ProgressEvent('loadend'));
              } catch (_) {}
            }, 0);
            return;
          }
        } catch (_) {}
        return origSend.apply(this, arguments);
      };
    }
  } catch (_) {}

  // ---------------------------------------------------------------------------
  // navigator.sendBeacon
  // ---------------------------------------------------------------------------

  try {
    if (navigator && typeof navigator.sendBeacon === 'function') {
      const origBeacon = navigator.sendBeacon.bind(navigator);
      const patched = function chatGuardSendBeacon(url, data) {
        try {
          if (blocked && isSendMessageRequest(url, 'POST')) {
            noteBlockedSend(url, 'POST', 'beacon');
            return true;
          }
        } catch (_) {}
        return origBeacon(url, data);
      };
      try {
        Object.defineProperty(navigator, 'sendBeacon', {
          configurable: true,
          writable: true,
          value: patched,
        });
      } catch (_) {
        navigator.sendBeacon = patched;
      }
    }
  } catch (_) {}

  // ---------------------------------------------------------------------------
  // WebSocket: realtime-сокет Kick (Centrifuge) + блокировка publish
  // ---------------------------------------------------------------------------

  const OriginalWebSocket = window.WebSocket;
  if (typeof OriginalWebSocket !== 'function') {
    window.__chatGuardMain = {
      get anonymous() {
        return blocked;
      },
      get lang() {
        return lang;
      },
      get blockedSends() {
        return blockedSends;
      },
      get lastBlocked() {
        return lastBlocked;
      },
      showNotice: queueNotice,
    };
    return;
  }

  const realtimeSockets = new Set();

  function isRealtimeHost(url) {
    try {
      const host = new URL(String(url), location.href).hostname.toLowerCase();
      return (
        host === 'realtime.kick.com' ||
        host.endsWith('.realtime.kick.com') ||
        host.endsWith('.platform.kick.com') ||
        host === 'platform.kick.com'
      );
    } catch (_) {
      return false;
    }
  }

  function splitFrames(data) {
    if (typeof data !== 'string' || !data) return [];
    // Centrifuge поверх JSON шлёт несколько JSON-команд в одном кадре,
    // разделяя их переводом строки.
    return data
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function isChatRoomChannel(channel) {
    return /^chatrooms\.\d+\.v2$/.test(String(channel || ''));
  }

  function roomIdFromChannel(channel) {
    const m = String(channel || '').match(/^chatrooms\.(\d+)\.v2$/);
    return m ? m[1] : '';
  }

  function makeUuid() {
    const b = new Uint8Array(16);
    try {
      (window.crypto || window.msCrypto).getRandomValues(b);
    } catch (_) {
      for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
    }
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
    return (
      h.slice(0, 8) +
      '-' +
      h.slice(8, 12) +
      '-' +
      h.slice(12, 16) +
      '-' +
      h.slice(16, 20) +
      '-' +
      h.slice(20)
    );
  }

  function inspectIncoming(ws, data) {
    for (const line of splitFrames(data)) {
      let msg;
      try {
        msg = JSON.parse(line);
      } catch (_) {
        continue;
      }
      if (!msg || typeof msg !== 'object') continue;
      ws.__cgLastMessageAt = Date.now();

      if (msg.id != null && msg.subscribe && ws.__cgSubIds && ws.__cgSubIds.has(String(msg.id))) {
        const ch = ws.__cgSubIds.get(String(msg.id));
        if (isChatRoomChannel(ch)) {
          ws.__cgChannels.add(ch);
          ws.__cgChatRoomId = roomIdFromChannel(ch);
          ws.__cgLive = true;
        }
      }

      if (msg.push && typeof msg.push.channel === 'string') {
        const ch = msg.push.channel;
        if (isChatRoomChannel(ch)) {
          ws.__cgChannels.add(ch);
          ws.__cgChatRoomId = roomIdFromChannel(ch);
          ws.__cgLive = true;
        }
      }
    }
  }

  class ChatGuardKickWebSocket extends OriginalWebSocket {
    constructor(url, protocols) {
      if (protocols === undefined) super(url);
      else super(url, protocols);

      this.__cgUrl = String(url);
      this.__cgIsRealtime = isRealtimeHost(url);
      this.__cgChannels = new Set();
      this.__cgSubIds = new Map();
      this.__cgChatRoomId = '';
      this.__cgLive = false;
      this.__cgOpenAt = 0;
      this.__cgLastMessageAt = 0;

      if (this.__cgIsRealtime) {
        realtimeSockets.add(this);
        this.addEventListener('open', () => {
          this.__cgOpenAt = Date.now();
        });
        this.addEventListener('close', () => {
          realtimeSockets.delete(this);
        });
        this.addEventListener('message', (event) => {
          try {
            inspectIncoming(this, event.data);
          } catch (_) {}
        });
      }
    }

    send(data) {
      try {
        if (typeof data === 'string' && this.__cgIsRealtime) {
          const lines = splitFrames(data);
          const out = [];
          let changed = false;

          for (const line of lines) {
            let msg = null;
            try {
              msg = JSON.parse(line);
            } catch (_) {
              out.push(line);
              continue;
            }

            if (msg && typeof msg === 'object') {
              const sub = msg.subscribe;
              if (sub && typeof sub.channel === 'string') {
                const ch = sub.channel;
                if (isChatRoomChannel(ch)) {
                  this.__cgChannels.add(ch);
                  this.__cgChatRoomId = roomIdFromChannel(ch);
                  if (msg.id != null) this.__cgSubIds.set(String(msg.id), ch);
                }
              }

              // Если Kick когда-нибудь начнёт отправлять сообщения через
              // publish в chatrooms.*, блокируем и их.
              if (
                blocked &&
                msg.publish &&
                typeof msg.publish.channel === 'string' &&
                /^chatrooms\.\d+/.test(msg.publish.channel)
              ) {
                noteBlockedSend('ws://publish/' + msg.publish.channel, 'PUBLISH', 'ws');
                changed = true;
                continue;
              }
            }

            out.push(line);
          }

          if (changed) {
            if (!out.length) return;
            data = out.join('\n');
          }
        }
      } catch (_) {
        // В случае любой ошибки отправляем данные как есть.
      }

      return super.send(data);
    }
  }

  try {
    Object.defineProperty(ChatGuardKickWebSocket, 'name', { value: 'WebSocket' });
  } catch (_) {}

  try {
    Object.defineProperty(window, 'WebSocket', {
      configurable: true,
      writable: true,
      value: ChatGuardKickWebSocket,
    });
  } catch (_) {
    window.WebSocket = ChatGuardKickWebSocket;
  }

  // ---------------------------------------------------------------------------
  // Локальное уведомление в чате (синтетический push ChatMessageEvent)
  // ---------------------------------------------------------------------------

  let pendingNotice = null;
  let flushTimer = null;
  let noticeSeq = 0;
  let noticeChain = Promise.resolve();

  function buildNoticePayload(ws, kind) {
    const roomId = ws.__cgChatRoomId || roomIdFromChannel(Array.from(ws.__cgChannels)[0] || '');
    if (!roomId) return null;
    const text = noticeText(kind);
    const message = {
      id: makeUuid(),
      chatroom_id: Number(roomId) || 0,
      content: text,
      type: 'message',
      created_at: new Date().toISOString(),
      sender: {
        id: 424242,
        username: 'Lurk Mode',
        slug: 'lurkmode',
        identity: { color: '#53fc18', badges: [], badges_v2: [] },
      },
      metadata: { message_ref: String(Date.now()) },
    };
    const push = {
      push: {
        channel: 'chatrooms.' + roomId + '.v2',
        pub: {
          data: {
            event: 'App\\Events\\ChatMessageEvent',
            data: JSON.stringify(message),
          },
          tags: { event: 'App\\Events\\ChatMessageEvent' },
        },
      },
    };
    return JSON.stringify(push);
  }

  function pickLiveSocket() {
    let fallback = null;
    for (const ws of realtimeSockets) {
      if (!ws.__cgIsRealtime || ws.readyState !== OriginalWebSocket.OPEN) continue;
      if (!ws.__cgChannels || ws.__cgChannels.size === 0) continue;
      if (ws.__cgLive) return ws;
      if (!fallback && Date.now() - (ws.__cgOpenAt || 0) > 1500) fallback = ws;
    }
    return fallback;
  }

  function dispatchNotice(ws, kind, seq) {
    if (!ws || ws.readyState !== OriginalWebSocket.OPEN) return false;
    try {
      const payload = buildNoticePayload(ws, kind);
      if (!payload) return false;
      ws.dispatchEvent(new MessageEvent('message', { data: payload }));
      lastNotice = { kind: kind, text: noticeText(kind), seq: seq, at: Date.now() };
      return true;
    } catch (_) {
      return false;
    }
  }

  function stopFlushTimer() {
    if (flushTimer !== null) {
      clearInterval(flushTimer);
      flushTimer = null;
    }
  }

  function startFlushTimer() {
    if (flushTimer !== null) return;
    flushTimer = setInterval(flushPendingNotice, 300);
  }

  function stateMatches(kind) {
    return kind === 'blocked' ? blocked === true : blocked === false;
  }

  function queueNotice(kind) {
    if (!DEFAULT_NOTICES[kind]) return;
    pendingNotice = { kind: kind, expires: Date.now() + 15000 };
    startFlushTimer();
  }

  function flushPendingNotice() {
    if (!pendingNotice) {
      stopFlushTimer();
      return;
    }
    if (Date.now() > pendingNotice.expires) {
      pendingNotice = null;
      stopFlushTimer();
      return;
    }
    const ws = pickLiveSocket();
    if (!ws) return;

    const kind = pendingNotice.kind;
    pendingNotice = null;
    stopFlushTimer();

    const seq = ++noticeSeq;
    // Небольшая задержка: даём React/Kick обработать текущие сообщения и
    // подписку на канал перед вставкой уведомления.
    setTimeout(() => {
      if (dispatchNotice(ws, kind, seq)) {
        try {
          window.postMessage(
            { source: 'chat-guard-main', type: 'notice', kind: kind, seq: seq, text: noticeText(kind) },
            '*'
          );
        } catch (_) {}
      } else if (!pendingNotice && stateMatches(kind)) {
        // Сокет закрылся до отправки — попробуем ещё раз на новом соединении.
        queueNotice(kind);
      }
    }, 250);
  }

  // ---------------------------------------------------------------------------
  // Состояние
  // ---------------------------------------------------------------------------

  function setBlocked(value) {
    const next = !!value;
    if (next === blocked) return;
    blocked = next;
    queueNotice(next ? 'blocked' : 'allowed');
  }

  function applyState(data) {
    if (data.lang === 'ru' || data.lang === 'en') lang = data.lang;
    const incoming = data.notices;
    if (incoming && typeof incoming === 'object') {
      if (typeof incoming.blocked === 'string' && incoming.blocked) notices.blocked = incoming.blocked;
      if (typeof incoming.allowed === 'string' && incoming.allowed) notices.allowed = incoming.allowed;
      if (typeof incoming.blockedMessage === 'string' && incoming.blockedMessage) {
        blockedMessageText = incoming.blockedMessage;
      }
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== 'chat-guard' || data.type !== 'state') return;
    applyState(data);
    setBlocked(!!data.blocked);
  });

  // Служебный объект для диагностики (не влияет на работу).
  window.__chatGuardMain = {
    get anonymous() {
      return blocked;
    },
    get lang() {
      return lang;
    },
    get chatSockets() {
      return Array.from(realtimeSockets).filter(
        (ws) => ws.readyState === OriginalWebSocket.OPEN && ws.__cgChannels && ws.__cgChannels.size > 0
      ).length;
    },
    get channels() {
      const out = [];
      for (const ws of realtimeSockets) {
        if (ws.__cgChannels) out.push(...Array.from(ws.__cgChannels));
      }
      return out;
    },
    get blockedSends() {
      return blockedSends;
    },
    get lastBlocked() {
      return lastBlocked;
    },
    get lastNotice() {
      return lastNotice;
    },
    showNotice: (kind) => queueNotice(kind || (blocked ? 'blocked' : 'allowed')),
  };

  // Сообщаем content-скрипту, что готовы принимать состояние.
  try {
    window.postMessage({ source: 'chat-guard-main', type: 'ready' }, '*');
  } catch (_) {}
})();
