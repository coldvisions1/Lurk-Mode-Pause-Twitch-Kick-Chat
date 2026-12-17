/*
 * Lurk Mode — MAIN world (document_start)
 *
 * Патчит WebSocket до того, как загрузится код Twitch. Пока включён запрет
 * (blocked = true), подключение к IRC-чату Twitch переводится в анонимный
 * режим justinfan:
 *   - PASS oauth:...  -> PASS SCHMOOPIIE
 *   - NICK <ник>      -> NICK justinfanXXXXX
 *   - PRIVMSG ...     -> отбрасывается (анонимный пользователь всё равно
 *                        не имеет права писать)
 * Остальные WebSocket-соединения (PubSub, видео и т.д.) не трогаем.
 *
 * Дополнительно Lurk Mode показывает в чате локальное уведомление от
 * псевдо-пользователя «Lurk Mode» (видит только сам пользователь):
 * синтетическое IRC-сообщение PRIVMSG доставляется в чат Twitch через
 * MessageEvent на сокете чата и рисуется нативным интерфейсом Twitch.
 * Если нативное отображение не сработало, content.js дорисовывает
 * уведомление в DOM чата (фолбэк).
 */
(() => {
  'use strict';

  if (window.__chatGuardInjected) return;
  window.__chatGuardInjected = true;

  const OriginalWebSocket = window.WebSocket;
  if (typeof OriginalWebSocket !== 'function') return;

  // Тексты по умолчанию (английский). Актуальные тексты для выбранного языка
  // приходят из content-скрипта в сообщении state (i18n.js в MAIN-мире не грузим).
  const DEFAULT_NOTICES = {
    blocked: '[Anonymous chat] Block is on — chat is connected anonymously, posting is disabled.',
    allowed: '[Anonymous chat] Block is off — normal chat mode, you can post again.',
  };

  const chatSockets = new Set();
  let anonymous = false;
  let lang = 'en';
  const notices = {
    blocked: DEFAULT_NOTICES.blocked,
    allowed: DEFAULT_NOTICES.allowed,
  };
  let channel = '';
  let roomId = '';
  let pendingNotice = null;
  let flushTimer = null;
  let noticeSeq = 0;

  function isChatHost(url) {
    try {
      const host = new URL(String(url), location.href).hostname.toLowerCase();
      return (
        host === 'irc-ws.chat.twitch.tv' ||
        host === 'irc.chat.twitch.tv' ||
        host === 'chat.twitch.tv' ||
        host.endsWith('.chat.twitch.tv')
      );
    } catch (_) {
      return false;
    }
  }

  function looksLikeIrcLogin(data) {
    return (
      typeof data === 'string' &&
      /(^|\r\n)(CAP\s+REQ|PASS\s+|NICK\s+|JOIN\s+#)/.test(data)
    );
  }

  function randomAnonNick() {
    return 'justinfan' + Math.floor(10000 + Math.random() * 80000);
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
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  function rememberChannel(ws, value) {
    if (!value) return;
    const ch = String(value).toLowerCase();
    if (ws) ws.__cgChannel = ch;
    if (ch) channel = ch;
  }

  // ---------------------------------------------------------------------------
  // Перехват исходящих данных (анонимный режим)
  // ---------------------------------------------------------------------------

  function rewriteForAnonymous(ws, payload) {
    if (!ws.__cgAnonNick) ws.__cgAnonNick = randomAnonNick();

    const lines = payload.split('\r\n');
    const out = [];

    for (const line of lines) {
      if (!line) continue;

      if (/^PASS\s+/i.test(line)) {
        out.push('PASS SCHMOOPIIE');
      } else if (/^NICK\s+/i.test(line)) {
        out.push('NICK ' + ws.__cgAnonNick);
      } else if (/^PRIVMSG\s+/i.test(line)) {
        // В анонимном режиме исходящие сообщения не отправляем.
        continue;
      } else {
        out.push(line);
      }
    }

    return out.join('\r\n');
  }

  // ---------------------------------------------------------------------------
  // Локальное уведомление в чате (синтетический PRIVMSG)
  // ---------------------------------------------------------------------------

  function inspectServerData(ws, data) {
    if (typeof data !== 'string' || !data) return;

    const roomMatch = data.match(/room-id=(\d+)/);
    if (roomMatch) roomId = roomMatch[1];

    if (/(?:^|\s)(?:ROOMSTATE|USERSTATE|GLOBALUSERSTATE)\s/.test(data)) {
      ws.__cgLive = true;
    }
  }

  function pickLiveSocket() {
    let fallback = null;
    for (const ws of chatSockets) {
      // Только настоящие IRC-сокеты чата: в chatSockets попадают и другие
      // WebSocket'ы Twitch (например, PubSub hermes), им отправлять нельзя.
      if (!ws.__cgIsChat || ws.readyState !== OriginalWebSocket.OPEN) continue;
      if (!ws.__cgChannel) continue;
      if (ws.__cgLive) return ws;
      // Если ROOMSTATE почему-то не распознали — берём сокет, который уже
      // явно живёт больше полутора секунд.
      if (!fallback && Date.now() - (ws.__cgOpenAt || 0) > 1500) fallback = ws;
    }
    return fallback;
  }

  function noticeText(kind) {
    return notices[kind] || DEFAULT_NOTICES[kind] || '';
  }

  function buildNoticeLine(ws, kind) {
    const text = noticeText(kind);
    const ch = ws.__cgChannel || channel || 'chat';
    const nick = 'lurkmode';
    const tags = [
      'badge-info=',
      'badges=',
      'color=#a970ff',
      'display-name=Lurk\\sMode',
      'emotes=',
      'flags=',
      'id=' + makeUuid(),
      'mod=0',
      roomId ? 'room-id=' + roomId : 'room-id=0',
      'subscriber=0',
      'tmi-sent-ts=' + Date.now(),
      'turbo=0',
      'user-id=424242',
      'user-type=',
    ].join(';');
    return '@' + tags + ' :' + nick + '!' + nick + '@' + nick + '.tmi.twitch.tv PRIVMSG #' + ch + ' :' + text;
  }

  function dispatchNotice(ws, kind, seq) {
    if (!ws || ws.readyState !== OriginalWebSocket.OPEN) return false;
    try {
      const line = buildNoticeLine(ws, kind);
      ws.dispatchEvent(new MessageEvent('message', { data: line }));
      lastNotice = { kind: kind, text: noticeText(kind), seq: seq, at: Date.now() };
      return true;
    } catch (_) {
      return false;
    }
  }

  let lastNotice = null;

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
    return kind === 'blocked' ? anonymous === true : anonymous === false;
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
    // Даём Twitch обработать ROOMSTATE/USERSTATE и только потом добавляем
    // сообщение, чтобы оно гарантированно попало в ленту чата.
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
  // Патч WebSocket
  // ---------------------------------------------------------------------------

  class ChatGuardWebSocket extends OriginalWebSocket {
    constructor(url, protocols) {
      if (protocols === undefined) super(url);
      else super(url, protocols);

      this.__cgUrl = String(url);
      this.__cgIsChat = isChatHost(url);
      this.__cgAnonNick = null;
      this.__cgChannel = '';
      this.__cgLive = false;
      this.__cgOpenAt = 0;

      chatSockets.add(this);
      this.addEventListener('open', () => {
        this.__cgOpenAt = Date.now();
      });
      this.addEventListener('close', () => {
        chatSockets.delete(this);
      });
      this.addEventListener('message', (event) => {
        try {
          inspectServerData(this, event.data);
        } catch (_) {}
      });
    }

    send(data) {
      try {
        if (typeof data === 'string' && (this.__cgIsChat || looksLikeIrcLogin(data))) {
          this.__cgIsChat = true;

          // Запоминаем канал, к которому подключается чат.
          let m = data.match(/JOIN\s+#([a-zA-Z0-9_]+)/i);
          if (m) rememberChannel(this, m[1]);
          m = data.match(/PRIVMSG\s+#([a-zA-Z0-9_]+)/i);
          if (m) rememberChannel(this, m[1]);

          if (anonymous) {
            const rewritten = rewriteForAnonymous(this, data);
            if (!rewritten) return; // нечего отправлять (например, PRIVMSG)
            data = rewritten;
          }
        }
      } catch (_) {
        // В случае любой ошибки отправляем данные как есть.
      }

      return super.send(data);
    }
  }

  try {
    Object.defineProperty(ChatGuardWebSocket, 'name', { value: 'WebSocket' });
  } catch (_) {}

  try {
    Object.defineProperty(window, 'WebSocket', {
      configurable: true,
      writable: true,
      value: ChatGuardWebSocket,
    });
  } catch (_) {
    window.WebSocket = ChatGuardWebSocket;
  }

  function closeChatSockets() {
    for (const ws of Array.from(chatSockets)) {
      if (!ws.__cgIsChat && !isChatHost(ws.__cgUrl)) continue;
      try {
        if (
          ws.readyState === OriginalWebSocket.CONNECTING ||
          ws.readyState === OriginalWebSocket.OPEN
        ) {
          // Нестандартный код 4001: Twitch воспринимает закрытие как обрыв
          // соединения и переподключает чат уже в нужном режиме.
          ws.close(4001, 'chat-guard');
        }
      } catch (_) {}
    }
  }

  function setAnonymous(value) {
    const next = !!value;
    if (next === anonymous) return;
    anonymous = next;

    // Уже открытое соединение было авторизовано под аккаунтом (или наоборот,
    // анонимно). Закрываем чат-сокеты, чтобы Twitch переподключил их заново:
    // новые соединения пройдут через rewriteForAnonymous при anonymous = true.
    closeChatSockets();

    // Показываем локальное уведомление в чате после переподключения.
    queueNotice(next ? 'blocked' : 'allowed');
  }

  function applyState(data) {
    if (data.lang === 'ru' || data.lang === 'en') lang = data.lang;
    const incoming = data.notices;
    if (incoming && typeof incoming === 'object') {
      if (typeof incoming.blocked === 'string' && incoming.blocked) notices.blocked = incoming.blocked;
      if (typeof incoming.allowed === 'string' && incoming.allowed) notices.allowed = incoming.allowed;
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== 'chat-guard' || data.type !== 'state') return;
    applyState(data);
    setAnonymous(!!data.blocked);
  });

  // Небольшой служебный объект для диагностики (не влияет на работу).
  window.__chatGuardMain = {
    get anonymous() {
      return anonymous;
    },
    get lang() {
      return lang;
    },
    get chatSockets() {
      return Array.from(chatSockets).filter((ws) => ws.__cgIsChat).length;
    },
    get lastNotice() {
      return lastNotice;
    },
    showNotice: queueNotice,
  };

  // Сообщаем content-скрипту, что готовы принимать состояние.
  try {
    window.postMessage({ source: 'chat-guard-main', type: 'ready' }, '*');
  } catch (_) {}
})();
