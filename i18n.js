/*
 * Lurk Mode — shared localization dictionary (English default, Russian selectable).
 *
 * Loaded before popup.js, content.js, inject.js, kick-content.js and kick-inject.js.
 * Exposes a read-only `globalThis.__cgI18n` object in whichever world it runs in
 * (extension page, ISOLATED content script world, MAIN world, service worker).
 */
(() => {
  'use strict';

  const DEFAULT_LANG = 'en';
  const STORAGE_KEY = 'chatBlocked';
  const LANG_KEY = 'uiLang';

  const I18N = {
    en: {
      // Brand / subtitles
      popupSubtitle: 'Pause Twitch & Kick chat',
      twitchSubtitle: 'Pause Twitch chat',
      kickSubtitle: 'Pause Kick chat',

      // Status
      pillBlocked: 'Blocked',
      pillAllowed: 'Allowed',
      titleBlocked: 'Chat is blocked',
      titleAllowed: 'Chat is open',
      popupTextBlocked: "You can't post in chat. Outgoing messages aren't sent — chat is read-only.",
      popupTextAllowed: 'You can currently type in Twitch and Kick chat. You are chatting from your own account.',
      twitchTextBlocked: "You can't post in chat. Chat is connected anonymously — you are not in the viewer list.",
      twitchTextAllowed: 'You can currently type in Twitch chat. You are chatting from your own account.',
      kickTextBlocked: "You can't post in chat. Sending messages is blocked, chat is read-only.",
      kickTextAllowed: 'You can currently type in Kick chat. You are chatting from your own account.',

      // Actions
      actionsAria: 'Chat access control',
      blockTitle: 'Block',
      blockSub: "don't post in chat",
      allowTitle: 'Allow',
      allowSub: 'post again',

      // Anonymous row
      anonTitle: 'Anonymous chat',
      anonTag: 'auto',
      popupAnonDesc: 'When blocked, chat is read-only: anonymous on Twitch (justinfan), no message sending on Kick.',
      twitchAnonDesc: 'When blocked, chat connects anonymously (justinfan): you are not in the user list and outgoing messages are not sent.',
      kickAnonDesc: 'When blocked, outgoing messages are not sent and chat stays read-only — you are just watching.',

      // Footers
      popupFooter: 'Works on <b>twitch.tv</b> and <b>kick.com</b> · state is shared across all tabs',
      twitchFooter: 'Works on <b>twitch.tv</b> · state shared across Twitch and Kick',
      kickFooter: 'Works on <b>kick.com</b> · state shared across Twitch and Kick',

      // Overlay / toggle
      overlayTitle: 'Chat blocked',
      overlaySubtitle: "Anonymous mode · can't post",
      toggleTipBlocked: 'Allow chat',
      toggleTipAllowed: 'Block chat',
      twitchToggleAriaBlocked: 'Allow posting in Twitch chat (normal connection)',
      twitchToggleAriaAllowed: 'Block posting in Twitch chat (anonymous mode)',
      kickToggleAriaBlocked: 'Allow posting in Kick chat (normal mode)',
      kickToggleAriaAllowed: 'Block posting in Kick chat (anonymous mode)',

      // Modal / menu
      closeAria: 'Close settings',
      closeTitle: 'Close (Esc)',
      menuLabel: 'Lurk Mode settings',
      menuTitleBlocked: 'Chat is blocked — anonymous mode',

      // Language switcher
      langAria: 'Interface language',
      langEn: 'English',
      langRu: 'Русский',

      // Local chat notices
      twitchNoticeBlocked: '[Anonymous chat] Block is on — chat is connected anonymously, posting is disabled.',
      twitchNoticeAllowed: '[Anonymous chat] Block is off — normal chat mode, you can post again.',
      kickNoticeBlocked: '[Anonymous chat] Block is on — sending messages is blocked, chat is read-only.',
      kickNoticeAllowed: '[Anonymous chat] Block is off — normal chat mode, you can post again.',

      // Kick blocked request response / rejection message
      kickBlockedMessage: 'Lurk Mode: sending messages is blocked',

      // Toolbar action title
      actionTitle: 'Lurk Mode: Pause Twitch & Kick Chat',
    },

    ru: {
      // Brand / subtitles
      popupSubtitle: 'Пауза в чате Twitch и Kick',
      twitchSubtitle: 'Пауза в чате Twitch',
      kickSubtitle: 'Пауза в чате Kick',

      // Status
      pillBlocked: 'Заблокировано',
      pillAllowed: 'Разрешено',
      titleBlocked: 'Чат заблокирован',
      titleAllowed: 'Чат свободен',
      popupTextBlocked: 'Писать в чат нельзя. Исходящие сообщения не отправляются — чат доступен только для чтения.',
      popupTextAllowed: 'Ввод в чат Twitch и Kick сейчас доступен. Вы пишете под своим аккаунтом.',
      twitchTextBlocked: 'Писать в чат нельзя. Чат подключён анонимно — вас нет в списке зрителей.',
      twitchTextAllowed: 'Ввод в чат Twitch сейчас доступен. Вы в чате под своим аккаунтом.',
      kickTextBlocked: 'Писать в чат нельзя. Отправка сообщений заблокирована, чат доступен только для чтения.',
      kickTextAllowed: 'Ввод в чат Kick сейчас доступен. Вы в чате под своим аккаунтом.',

      // Actions
      actionsAria: 'Управление доступом к чату',
      blockTitle: 'Запретить',
      blockSub: 'не писать в чат',
      allowTitle: 'Разрешить',
      allowSub: 'снова писать',

      // Anonymous row
      anonTitle: 'Анонимный чат',
      anonTag: 'авто',
      popupAnonDesc: 'При запрете чат работает только на чтение: на Twitch — анонимно (justinfan), на Kick — без отправки сообщений.',
      twitchAnonDesc: 'При запрете чат подключается анонимно (justinfan): вас нет в списке пользователей, а исходящие сообщения не отправляются.',
      kickAnonDesc: 'При запрете исходящие сообщения не отправляются, а чат остаётся доступным для чтения — вы в нём как наблюдатель.',

      // Footers
      popupFooter: 'Работает на <b>twitch.tv</b> и <b>kick.com</b> · состояние общее для всех вкладок',
      twitchFooter: 'Работает на <b>twitch.tv</b> · состояние общее для Twitch и Kick',
      kickFooter: 'Работает на <b>kick.com</b> · состояние общее для Twitch и Kick',

      // Overlay / toggle
      overlayTitle: 'Чат заблокирован',
      overlaySubtitle: 'Анонимный режим · писать нельзя',
      toggleTipBlocked: 'Разрешить чат',
      toggleTipAllowed: 'Запретить чат',
      twitchToggleAriaBlocked: 'Разрешить писать в чат Twitch (обычное подключение)',
      twitchToggleAriaAllowed: 'Запретить писать в чат Twitch (анонимный режим)',
      kickToggleAriaBlocked: 'Разрешить писать в чат Kick (обычный режим)',
      kickToggleAriaAllowed: 'Запретить писать в чат Kick (анонимный режим)',

      // Modal / menu
      closeAria: 'Закрыть настройки',
      closeTitle: 'Закрыть (Esc)',
      menuLabel: 'Настройки Lurk Mode',
      menuTitleBlocked: 'Чат заблокирован — анонимный режим',

      // Language switcher
      langAria: 'Язык интерфейса',
      langEn: 'Английский',
      langRu: 'Русский',

      // Local chat notices
      twitchNoticeBlocked: '[Анонимный чат] Запрет активен — чат подключён анонимно, писать нельзя.',
      twitchNoticeAllowed: '[Анонимный чат] Запрет снят — обычный режим чата, можно писать.',
      kickNoticeBlocked: '[Анонимный чат] Запрет активен — отправка сообщений заблокирована, чат доступен только для чтения.',
      kickNoticeAllowed: '[Анонимный чат] Запрет снят — обычный режим чата, можно писать.',

      // Kick blocked request response / rejection message
      kickBlockedMessage: 'Lurk Mode: отправка сообщений заблокирована',

      // Toolbar action title
      actionTitle: 'Lurk Mode: Пауза в чате Twitch и Kick',
    },
  };

  function normalizeLang(value) {
    return value === 'ru' ? 'ru' : DEFAULT_LANG;
  }

  function stringsFor(lang) {
    return I18N[normalizeLang(lang)];
  }

  const api = {
    DEFAULT_LANG,
    STORAGE_KEY,
    LANG_KEY,
    I18N,
    normalizeLang,
    stringsFor,
  };

  try {
    Object.defineProperty(globalThis, '__cgI18n', {
      value: api,
      configurable: true,
      writable: false,
      enumerable: false,
    });
  } catch (_) {
    try {
      globalThis.__cgI18n = api;
    } catch (_) {}
  }
})();
