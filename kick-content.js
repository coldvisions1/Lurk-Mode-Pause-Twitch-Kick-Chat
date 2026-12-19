/*
 * Lurk Mode — Kick content script (ISOLATED world)
 *
 * 1. Рисует в Shadow DOM (тёмная тема с фирменным зелёным Kick #53fc18):
 *    - оверлей поверх поля ввода чата Kick, пока запрет включён;
 *    - маленькую кнопку-замок в окне ввода (слева от кнопки смайлов);
 *    - при запрете — кнопку-замок на месте кнопки отправки «Чат»;
 *    - модальное окно настроек (открывается из меню аватарки Kick).
 * 2. Добавляет пункт «Настройки Lurk Mode» в выпадающее меню аватарки Kick
 *    (сразу после пункта «Настройки»).
 * 3. Блокирует ввод в чат (inert, перехват событий, снятие фокуса), пока
 *    запрет включён.
 * 4. Передаёт состояние в MAIN-скрипт (kick-inject.js), который блокирует
 *    исходящие запросы отправки сообщений и показывает локальное уведомление
 *    в чате Kick.
 */
(() => {
  'use strict';

  if (window.__chatGuardKickContentLoaded) return;
  window.__chatGuardKickContentLoaded = true;

  const { I18N, normalizeLang, stringsFor, STORAGE_KEY, LANG_KEY, DEFAULT_LANG } = window.__cgI18n;

  const HOST_ID = 'chat-guard-kick-host';
  const MENU_ITEM_ID = 'chat-guard-kick-menu-item';
  const MENU_STYLE_ID = 'chat-guard-kick-menu-style';
  const NOTICE_STYLE_ID = 'chat-guard-kick-notice-style';
  const PAGE_STYLE_ID = 'chat-guard-kick-page-style';
  const BLOCKED_ROOT_CLASS = 'cg-kick-chat-guard-blocked';
  const VERSION = '1.2';
  const BRAND_ICON_URL = chrome.runtime.getURL('icons/icon128.png');

  const ICONS = {
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2.6"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/><circle cx="12" cy="16" r="1.25" fill="currentColor" stroke="none"/></svg>',
    unlock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2.6"/><path d="M8 11V7.5a4 4 0 0 1 7.63-1.7"/><circle cx="12" cy="16" r="1.25" fill="currentColor" stroke="none"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  };

  const FLAGS = {
    ru: '<svg viewBox="0 0 24 16" aria-hidden="true"><rect width="24" height="16" fill="#ffffff"/><rect y="5.33" width="24" height="5.34" fill="#0039a6"/><rect y="10.67" width="24" height="5.33" fill="#d52b1e"/></svg>',
    en: '<svg viewBox="0 0 24 16" aria-hidden="true"><rect width="24" height="16" fill="#012169"/><path d="M0 0l24 16M24 0L0 16" stroke="#ffffff" stroke-width="3.2"/><path d="M0 0l24 16M24 0L0 16" stroke="#c8102e" stroke-width="1.4"/><path d="M12 0v16M0 8h24" stroke="#ffffff" stroke-width="5.2"/><path d="M12 0v16M0 8h24" stroke="#c8102e" stroke-width="3.1"/></svg>',
  };

  // ---------------------------------------------------------------------------
  // Shadow DOM UI
  // ---------------------------------------------------------------------------

  const host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText =
    'all: initial; position: fixed; inset: 0; pointer-events: none; z-index: 2147483646; display: block;';

  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `
    <style>
      :host { all: initial; }
      *, *::before, *::after { box-sizing: border-box; }
      .is-hidden { display: none !important; }

      /* Пока открыто меню аватарки Kick, панель настроек чата или другое
         всплывающее окно сайта, не перекрываем их оверлеем и кнопкой-замком. */
      .layer.cg-kick-menu-open .overlay,
      .layer.cg-kick-menu-open .toggle {
        visibility: hidden !important;
        pointer-events: none !important;
      }

      .layer {
        position: fixed;
        inset: 0;
        pointer-events: none;
        font-family: "Inter", "Segoe UI", Roboto, Arial, sans-serif;
        -webkit-font-smoothing: antialiased;
        color: #f2f5f2;
      }

      /* ----------------------- Оверлей поверх поля ввода ---------------------- */

      .overlay {
        position: fixed;
        display: flex;
        align-items: center;
        gap: 9px;
        padding: 0 14px 0 12px;
        border-radius: 8px;
        overflow: hidden;
        pointer-events: auto;
        user-select: none;
        color: #fff;
        background:
          radial-gradient(120% 170% at 0% 0%, rgba(83, 252, 24, 0.3) 0%, rgba(83, 252, 24, 0) 55%),
          linear-gradient(135deg, rgba(6, 12, 7, 0.95) 0%, rgba(12, 32, 13, 0.95) 100%);
        -webkit-backdrop-filter: blur(10px) saturate(140%);
        backdrop-filter: blur(10px) saturate(140%);
        border: 1px solid rgba(83, 252, 24, 0.62);
        box-shadow:
          0 0 0 1px rgba(83, 252, 24, 0.15),
          0 10px 28px rgba(0, 0, 0, 0.5),
          inset 0 1px 0 rgba(255, 255, 255, 0.08);
        z-index: 2;
        animation: cg-fade-in 0.18s ease-out;
      }
      @keyframes cg-fade-in {
        from { opacity: 0; }
        to { opacity: 1; }
      }

      .lock-badge {
        flex: 0 0 auto;
        width: 28px;
        height: 28px;
        border-radius: 50%;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        color: #06120a;
        background: linear-gradient(135deg, #7dff4d 0%, #53fc18 50%, #2bbf0a 100%);
        box-shadow:
          0 2px 10px rgba(83, 252, 24, 0.45),
          inset 0 1px 0 rgba(255, 255, 255, 0.35);
      }
      .lock-badge svg { width: 15px; height: 15px; display: block; }

      .texts {
        display: flex;
        flex-direction: column;
        gap: 1px;
        min-width: 0;
        line-height: 1.2;
      }
      .title {
        font-size: 13px;
        font-weight: 700;
        letter-spacing: 0.1px;
        color: #fff;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .subtitle {
        font-size: 11px;
        font-weight: 500;
        color: rgba(208, 255, 190, 0.76);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .overlay.compact { gap: 7px; padding: 0 10px 0 9px; }
      .overlay.compact .subtitle { display: none; }
      .overlay.compact .lock-badge { width: 24px; height: 24px; }
      .overlay.compact .lock-badge svg { width: 13px; height: 13px; }
      .overlay.compact .title { font-size: 12px; }

      /* --------------- Кнопка-иконка внутри поля ввода ----------------------- */

      .toggle {
        position: fixed;
        left: 0;
        top: 0;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 28px;
        height: 28px;
        margin: 0;
        padding: 0;
        border-radius: 9px;
        border: 1px solid rgba(83, 252, 24, 0.5);
        background: rgba(83, 252, 24, 0.12);
        color: #8dff5c;
        font-family: inherit;
        cursor: pointer;
        pointer-events: auto;
        user-select: none;
        outline: none;
        box-shadow:
          inset 0 1px 0 rgba(255, 255, 255, 0.07),
          0 2px 8px rgba(0, 0, 0, 0.28);
        transition:
          background-color 0.15s ease,
          border-color 0.15s ease,
          color 0.15s ease,
          box-shadow 0.15s ease,
          transform 0.12s ease;
        z-index: 6;
      }
      .toggle-icon {
        display: inline-flex;
        width: 15px;
        height: 15px;
        flex: 0 0 auto;
      }
      .toggle-icon svg { width: 100%; height: 100%; display: block; }

      .toggle:hover {
        background: rgba(83, 252, 24, 0.28);
        border-color: #53fc18;
        color: #eaffdf;
        box-shadow:
          inset 0 1px 0 rgba(255, 255, 255, 0.12),
          0 0 0 3px rgba(83, 252, 24, 0.18);
      }
      .toggle:active { transform: scale(0.93); }
      .toggle:focus-visible {
        box-shadow:
          0 0 0 2px rgba(83, 252, 24, 0.9),
          0 2px 8px rgba(0, 0, 0, 0.28);
      }

      /* Запрет активен: кнопка-замок занимает место кнопки отправки «Чат» */
      .toggle.is-send-slot {
        border-radius: 999px;
        border: 1px solid rgba(190, 255, 160, 0.8);
        background: linear-gradient(180deg, #7dff4d 0%, #53fc18 48%, #35c40c 100%);
        color: #06120a;
        box-shadow:
          inset 0 1px 0 rgba(255, 255, 255, 0.34),
          0 2px 10px rgba(83, 252, 24, 0.4);
        animation: cg-pulse-slot 2.6s ease-in-out infinite;
      }
      .toggle.is-send-slot .toggle-icon { width: 18px; height: 18px; }
      .toggle.is-send-slot:hover {
        background: linear-gradient(180deg, #92ff68 0%, #6dff3d 48%, #53fc18 100%);
        border-color: #d6ffc2;
        color: #041006;
        box-shadow:
          inset 0 1px 0 rgba(255, 255, 255, 0.4),
          0 0 0 3px rgba(83, 252, 24, 0.26),
          0 2px 10px rgba(83, 252, 24, 0.5);
        animation: none;
      }
      @keyframes cg-pulse-slot {
        0%, 100% { box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.34), 0 0 0 0 rgba(83, 252, 24, 0), 0 2px 10px rgba(83, 252, 24, 0.4); }
        50% { box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.34), 0 0 0 4px rgba(83, 252, 24, 0.24), 0 2px 10px rgba(83, 252, 24, 0.4); }
      }

      .toggle-tip {
        position: absolute;
        right: 0;
        bottom: calc(100% + 8px);
        padding: 5px 8px;
        border-radius: 6px;
        background: #0c110d;
        border: 1px solid rgba(83, 252, 24, 0.28);
        color: #f2f5f2;
        font-size: 11.5px;
        font-weight: 600;
        line-height: 1.25;
        letter-spacing: 0.1px;
        white-space: nowrap;
        box-shadow: 0 8px 22px rgba(0, 0, 0, 0.55);
        opacity: 0;
        transform: translateY(3px);
        pointer-events: none;
        transition: opacity 0.14s ease, transform 0.14s ease;
      }
      .toggle:hover .toggle-tip,
      .toggle:focus-visible .toggle-tip {
        opacity: 1;
        transform: translateY(0);
      }

      /* ----------------------- Модальное окно настроек ------------------------ */

      .modal-layer {
        position: fixed;
        inset: 0;
        z-index: 30;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 14px;
        overflow: hidden;
        pointer-events: auto;
        background: rgba(4, 8, 5, 0.7);
        -webkit-backdrop-filter: blur(7px);
        backdrop-filter: blur(7px);
        animation: cg-fade-in 0.16s ease-out;
      }

      .settings {
        --accent: #53fc18;
        --accent-strong: #35c40c;
        --accent-soft: rgba(83, 252, 24, 0.12);
        --accent-border: rgba(83, 252, 24, 0.45);
        --accent-ring: rgba(83, 252, 24, 0.12);
        --accent-glow: rgba(83, 252, 24, 0.22);

        position: relative;
        width: min(384px, calc(100vw - 28px));
        max-height: calc(100vh - 28px);
        overflow-y: auto;
        overscroll-behavior: contain;
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 20px 18px 14px;
        border-radius: 18px;
        color: #f2f5f2;
        font-family: "Inter", "Segoe UI", Roboto, Arial, sans-serif;
        font-size: 14px;
        line-height: 1.4;
        text-align: left;
        background:
          radial-gradient(110% 80% at 100% 0%, rgba(83, 252, 24, 0.16), transparent 55%),
          radial-gradient(90% 60% at 0% 0%, rgba(83, 252, 24, 0.08), transparent 50%),
          #0a0e0b;
        border: 1px solid rgba(83, 252, 24, 0.18);
        box-shadow:
          0 28px 80px rgba(0, 0, 0, 0.7),
          0 0 0 1px rgba(0, 0, 0, 0.55),
          inset 0 1px 0 rgba(255, 255, 255, 0.06);
        animation: cg-modal-in 0.22s cubic-bezier(0.2, 0.9, 0.3, 1);
        pointer-events: auto;
        user-select: none;
        -webkit-font-smoothing: antialiased;
        scrollbar-width: thin;
        scrollbar-color: rgba(83, 252, 24, 0.5) transparent;
      }
      @keyframes cg-modal-in {
        from { opacity: 0; transform: translateY(10px) scale(0.97); }
        to { opacity: 1; transform: none; }
      }

      .settings-close {
        position: absolute;
        top: 15px;
        right: 14px;
        z-index: 3;
        width: 28px;
        height: 28px;
        margin: 0;
        padding: 0;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border-radius: 8px;
        border: 1px solid rgba(255, 255, 255, 0.09);
        background: rgba(255, 255, 255, 0.045);
        color: #b5c2b8;
        cursor: pointer;
        outline: none;
        transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease, transform 0.12s ease;
      }
      .settings-close:hover {
        background: rgba(83, 252, 24, 0.12);
        border-color: rgba(83, 252, 24, 0.35);
        color: #fff;
      }
      .settings-close:active { transform: scale(0.94); }
      .settings-close:focus-visible { box-shadow: 0 0 0 2px rgba(83, 252, 24, 0.85); }
      .settings-close svg { width: 15px; height: 15px; display: block; }

      .settings[data-state="blocked"] {
        --accent: #fb7185;
        --accent-strong: #f43f5e;
        --accent-soft: rgba(244, 63, 94, 0.15);
        --accent-border: rgba(244, 63, 94, 0.48);
        --accent-ring: rgba(244, 63, 94, 0.12);
        --accent-glow: rgba(244, 63, 94, 0.22);
      }
      .settings .header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding-right: 34px;
      }
      .settings .brand {
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .settings .brand-icon {
        width: 38px;
        height: 38px;
        border-radius: 11px;
        overflow: hidden;
        display: grid;
        place-items: center;
        flex: none;
        box-shadow: 0 6px 18px rgba(145, 71, 255, 0.35);
      }
      .settings .brand-icon img {
        width: 100%;
        height: 100%;
        display: block;
      }
      .settings .brand-text h1 {
        margin: 0;
        font-size: 16px;
        font-weight: 800;
        letter-spacing: 0.2px;
        line-height: 1.2;
      }
      .settings .brand-text p {
        margin: 2px 0 0;
        font-size: 11.5px;
        font-weight: 500;
        color: #9aa89c;
      }
      .settings .version {
        padding: 3px 7px;
        border-radius: 999px;
        font-size: 10.5px;
        font-weight: 700;
        color: #8dff5c;
        background: rgba(83, 252, 24, 0.1);
        border: 1px solid rgba(83, 252, 24, 0.26);
      }
      .settings .status-card {
        position: relative;
        overflow: hidden;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 5px;
        padding: 20px 16px 18px;
        border-radius: 16px;
        text-align: center;
        background: linear-gradient(180deg, rgba(255, 255, 255, 0.055) 0%, rgba(255, 255, 255, 0.02) 100%);
        border: 1px solid rgba(255, 255, 255, 0.09);
        box-shadow:
          0 14px 34px rgba(0, 0, 0, 0.35),
          inset 0 1px 0 rgba(255, 255, 255, 0.05);
        transition: border-color 0.25s ease, box-shadow 0.25s ease;
      }
      .settings .status-card::before {
        content: "";
        position: absolute;
        left: 50%;
        top: -110px;
        width: 280px;
        height: 200px;
        transform: translateX(-50%);
        background: radial-gradient(closest-side, var(--accent-glow), transparent 72%);
        pointer-events: none;
        transition: background 0.25s ease;
        opacity: 0.95;
      }
      .settings[data-state="blocked"] .status-card {
        border-color: rgba(244, 63, 94, 0.32);
      }
      .settings[data-state="allowed"] .status-card {
        border-color: rgba(83, 252, 24, 0.26);
      }
      .settings .status-icon {
        position: relative;
        z-index: 1;
        width: 64px;
        height: 64px;
        margin-bottom: 4px;
        border-radius: 50%;
        display: grid;
        place-items: center;
        color: var(--accent);
        background:
          radial-gradient(circle at 30% 25%, rgba(255, 255, 255, 0.16), transparent 55%),
          var(--accent-soft);
        border: 1px solid var(--accent-border);
        box-shadow:
          0 0 0 6px var(--accent-ring),
          0 10px 24px rgba(0, 0, 0, 0.35);
        transition:
          color 0.25s ease,
          border-color 0.25s ease,
          box-shadow 0.25s ease;
      }
      .settings .status-icon .icon-lock,
      .settings .status-icon .icon-unlock {
        grid-area: 1 / 1;
        display: inline-flex;
        width: 27px;
        height: 27px;
      }
      .settings .status-icon svg {
        width: 100%;
        height: 100%;
        display: block;
      }
      .settings[data-state="allowed"] .icon-lock {
        display: none;
      }
      .settings[data-state="blocked"] .icon-unlock {
        display: none;
      }
      .settings .status-icon.bump {
        animation: cg-icon-bump 0.34s cubic-bezier(0.2, 0.8, 0.2, 1);
      }
      @keyframes cg-icon-bump {
        0% { transform: scale(0.84); }
        55% { transform: scale(1.07); }
        100% { transform: scale(1); }
      }
      .settings .status-pill {
        position: relative;
        z-index: 1;
        margin-top: 4px;
        padding: 3px 9px;
        border-radius: 999px;
        font-size: 10px;
        font-weight: 800;
        letter-spacing: 0.8px;
        text-transform: uppercase;
        color: var(--accent);
        background: var(--accent-soft);
        border: 1px solid var(--accent-border);
        transition: color 0.25s ease, background-color 0.25s ease, border-color 0.25s ease;
      }
      .settings .status-card h2 {
        position: relative;
        z-index: 1;
        margin: 3px 0 0;
        font-size: 19px;
        font-weight: 800;
        letter-spacing: -0.1px;
        line-height: 1.25;
      }
      .settings .status-text {
        position: relative;
        z-index: 1;
        margin: 0;
        max-width: 268px;
        font-size: 12.5px;
        line-height: 1.45;
        color: #b4c2b7;
      }
      .settings .actions {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
      }
      .settings .action {
        position: relative;
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 10px;
        margin: 0;
        border-radius: 12px;
        border: 1px solid rgba(255, 255, 255, 0.08);
        background: rgba(255, 255, 255, 0.045);
        color: #d5dfd7;
        font-family: inherit;
        text-align: left;
        cursor: pointer;
        overflow: hidden;
        transition:
          transform 0.12s ease,
          border-color 0.16s ease,
          background-color 0.16s ease,
          box-shadow 0.16s ease,
          color 0.16s ease;
      }
      .settings .action:hover {
        background: rgba(255, 255, 255, 0.075);
        border-color: rgba(255, 255, 255, 0.16);
      }
      .settings .action:active {
        transform: scale(0.975);
      }
      .settings .action:focus-visible {
        outline: 2px solid #53fc18;
        outline-offset: 2px;
      }
      .settings .action-icon {
        flex: 0 0 auto;
        width: 32px;
        height: 32px;
        border-radius: 9px;
        display: grid;
        place-items: center;
        background: rgba(255, 255, 255, 0.06);
        transition: background-color 0.16s ease, color 0.16s ease;
      }
      .settings .action-icon svg {
        width: 18px;
        height: 18px;
        display: block;
      }
      .settings .action-text {
        display: flex;
        flex-direction: column;
        gap: 1px;
        min-width: 0;
      }
      .settings .action-text strong {
        font-size: 12.5px;
        font-weight: 700;
        line-height: 1.25;
        white-space: nowrap;
      }
      .settings .action-text small {
        font-size: 10.5px;
        line-height: 1.3;
        color: #96a399;
        white-space: nowrap;
        transition: color 0.16s ease;
      }
      .settings .action.block .action-icon {
        color: #fb7185;
      }
      .settings .action.allow .action-icon {
        color: #7dff4d;
      }
      .settings .action.block.is-active {
        color: #ffe4e6;
        background: linear-gradient(135deg, rgba(244, 63, 94, 0.22), rgba(190, 24, 93, 0.12));
        border-color: rgba(244, 63, 94, 0.55);
        box-shadow:
          0 8px 22px rgba(244, 63, 94, 0.18),
          inset 0 1px 0 rgba(255, 255, 255, 0.08);
      }
      .settings .action.block.is-active .action-icon {
        color: #fda4af;
        background: rgba(244, 63, 94, 0.22);
      }
      .settings .action.block.is-active .action-text small {
        color: #fda4af;
      }
      .settings .action.allow.is-active {
        color: #e9ffdf;
        background: linear-gradient(135deg, rgba(83, 252, 24, 0.2), rgba(43, 191, 10, 0.08));
        border-color: rgba(83, 252, 24, 0.55);
        box-shadow:
          0 8px 22px rgba(83, 252, 24, 0.15),
          inset 0 1px 0 rgba(255, 255, 255, 0.08);
      }
      .settings .action.allow.is-active .action-icon {
        color: #9dff6f;
        background: rgba(83, 252, 24, 0.18);
      }
      .settings .action.allow.is-active .action-text small {
        color: #9dff6f;
      }
      .settings .anon-row {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 11px 12px;
        border-radius: 12px;
        background: rgba(255, 255, 255, 0.035);
        border: 1px solid rgba(255, 255, 255, 0.07);
        transition: border-color 0.2s ease, background-color 0.2s ease;
      }
      .settings .anon-row[data-on="true"] {
        border-color: rgba(244, 63, 94, 0.3);
        background: rgba(244, 63, 94, 0.07);
      }
      .settings .anon-text {
        flex: 1 1 auto;
        min-width: 0;
      }
      .settings .anon-title {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: 12.5px;
        font-weight: 700;
        color: #f2f5f2;
      }
      .settings .anon-tag {
        padding: 1.5px 6px;
        border-radius: 999px;
        font-size: 9px;
        font-weight: 800;
        letter-spacing: 0.6px;
        text-transform: uppercase;
        color: #8dff5c;
        background: rgba(83, 252, 24, 0.12);
        border: 1px solid rgba(83, 252, 24, 0.3);
      }
      .settings .anon-desc {
        margin-top: 3px;
        font-size: 11px;
        line-height: 1.4;
        color: #96a399;
      }
      .settings .switch {
        position: relative;
        flex: 0 0 auto;
        width: 40px;
        height: 22px;
        border-radius: 999px;
        background: #2f3a32;
        box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.45);
        transition: background-color 0.2s ease, box-shadow 0.2s ease;
      }
      .settings .switch-knob {
        position: absolute;
        top: 3px;
        left: 3px;
        width: 16px;
        height: 16px;
        border-radius: 50%;
        background: #d7e0d9;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.45);
        transition:
          transform 0.22s cubic-bezier(0.3, 1.3, 0.5, 1),
          background-color 0.2s ease;
      }
      .settings .anon-row[data-on="true"] .switch {
        background: linear-gradient(135deg, #fb7185, #e11d48);
        box-shadow:
          0 0 12px rgba(244, 63, 94, 0.35),
          inset 0 1px 2px rgba(0, 0, 0, 0.2);
      }
      .settings .anon-row[data-on="true"] .switch-knob {
        transform: translateX(18px);
        background: #fff;
      }
      .settings .footer {
        display: flex;
        align-items: flex-start;
        gap: 7px;
        font-size: 11px;
        line-height: 1.45;
        color: #8a978d;
      }
      .settings .footer b {
        color: #c6d2c8;
        font-weight: 600;
      }
      .settings .footer .dot {
        flex: 0 0 auto;
        width: 6px;
        height: 6px;
        margin-top: 4px;
        border-radius: 50%;
        background: #53fc18;
        box-shadow: 0 0 8px rgba(83, 252, 24, 0.8);
      }

      .settings .lang-switch {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        margin-top: -6px;
      }
      .settings .lang-btn {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        height: 24px;
        margin: 0;
        padding: 0 9px 0 7px;
        border-radius: 999px;
        border: 1px solid rgba(255, 255, 255, 0.1);
        background: rgba(255, 255, 255, 0.045);
        color: #96a399;
        font-family: inherit;
        font-size: 10.5px;
        font-weight: 700;
        letter-spacing: 0.4px;
        line-height: 1;
        cursor: pointer;
        transition:
          background-color 0.15s ease,
          border-color 0.15s ease,
          color 0.15s ease,
          box-shadow 0.15s ease,
          transform 0.12s ease;
      }
      .settings .lang-btn:hover {
        background: rgba(83, 252, 24, 0.1);
        border-color: rgba(83, 252, 24, 0.3);
        color: #f2f5f2;
      }
      .settings .lang-btn:active { transform: scale(0.96); }
      .settings .lang-btn:focus-visible {
        outline: 2px solid #53fc18;
        outline-offset: 2px;
      }
      .settings .lang-btn.is-active {
        color: #eaffdf;
        background: rgba(83, 252, 24, 0.14);
        border-color: rgba(83, 252, 24, 0.55);
        box-shadow: 0 0 0 2px rgba(83, 252, 24, 0.12);
      }
      .settings .lang-flag {
        flex: 0 0 auto;
        display: inline-flex;
        width: 16px;
        height: 11px;
        border-radius: 2.5px;
        overflow: hidden;
        box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.2);
      }
      .settings .lang-flag svg {
        width: 100%;
        height: 100%;
        display: block;
      }
      .settings .lang-code {
        display: inline-block;
        line-height: 1;
        transform: translateY(-0.5px);
      }

      @media (prefers-reduced-motion: reduce) {
        .overlay, .modal-layer, .settings { animation: none; }
        .toggle, .toggle-tip, .settings .action, .settings .switch, .settings .switch-knob,
        .settings .status-icon, .settings .status-card, .settings .anon-row, .settings .lang-btn {
          transition: none;
        }
        .toggle.is-send-slot { animation: none; }
        .settings .status-icon.bump { animation: none; }
      }
    </style>
    <div class="layer">
      <div class="overlay is-hidden" role="status" aria-live="polite">
        <span class="lock-badge">${ICONS.lock}</span>
        <span class="texts">
          <span class="title">Chat blocked</span>
          <span class="subtitle">Anonymous mode · can't post</span>
        </span>
      </div>

      <button class="toggle is-hidden" type="button" aria-pressed="false">
        <span class="toggle-icon">${ICONS.lock}</span>
        <span class="toggle-tip" aria-hidden="true">Block chat</span>
      </button>

      <div class="modal-layer is-hidden" role="presentation">
        <section class="settings" role="dialog" aria-modal="true" aria-labelledby="cgSettingsTitle" data-state="allowed">
          <button class="settings-close" type="button" aria-label="Close settings" title="Close (Esc)">
            ${ICONS.close}
          </button>

          <header class="header">
            <div class="brand">
              <div class="brand-icon" aria-hidden="true"><img src="${BRAND_ICON_URL}" alt=""></div>
              <div class="brand-text">
                <h1>Lurk Mode</h1>
                <p>Pause Kick chat</p>
              </div>
            </div>
            <span class="version">v${VERSION}</span>
          </header>

          <main class="status-card">
            <div class="status-icon" aria-hidden="true">
              <span class="icon-lock">${ICONS.lock}</span>
              <span class="icon-unlock">${ICONS.unlock}</span>
            </div>
            <div class="status-pill">Allowed</div>
            <h2 class="settings-title" id="cgSettingsTitle">Chat is open</h2>
            <p class="status-text">You can currently type in Kick chat. You are chatting from your own account.</p>
          </main>

          <div class="actions" role="group" aria-label="Chat access control">
            <button class="action block" type="button" aria-pressed="false">
              <span class="action-icon" aria-hidden="true">${ICONS.lock}</span>
              <span class="action-text">
                <strong>Block</strong>
                <small>don't post in chat</small>
              </span>
            </button>
            <button class="action allow is-active" type="button" aria-pressed="true">
              <span class="action-icon" aria-hidden="true">${ICONS.unlock}</span>
              <span class="action-text">
                <strong>Allow</strong>
                <small>post again</small>
              </span>
            </button>
          </div>

          <section class="anon-row" data-on="false" aria-label="Anonymous chat">
            <div class="anon-text">
              <div class="anon-title">
                <span class="anon-title-text">Anonymous chat</span>
                <span class="anon-tag">auto</span>
              </div>
              <div class="anon-desc">
                When blocked, outgoing messages are not sent and chat stays read-only — you are just watching.
              </div>
            </div>
            <div class="switch" aria-hidden="true"><span class="switch-knob"></span></div>
          </section>

          <footer class="footer">
            <span class="dot" aria-hidden="true"></span>
            <span class="footer-text">Works on <b>kick.com</b> · state shared across Twitch and Kick</span>
          </footer>

          <div class="lang-switch" role="group" aria-label="Interface language">
            <button class="lang-btn" type="button" data-lang="ru" aria-pressed="false" title="Русский" aria-label="Русский">
              <span class="lang-flag" aria-hidden="true">${FLAGS.ru}</span>
              <span class="lang-code">rus</span>
            </button>
            <button class="lang-btn is-active" type="button" data-lang="en" aria-pressed="true" title="English" aria-label="English">
              <span class="lang-flag" aria-hidden="true">${FLAGS.en}</span>
              <span class="lang-code">eng</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  `;

  const layerEl = shadow.querySelector('.layer');
  const overlay = shadow.querySelector('.overlay');
  const overlayTitle = shadow.querySelector('.overlay .title');
  const overlaySubtitle = shadow.querySelector('.overlay .subtitle');
  const toggleBtn = shadow.querySelector('.toggle');
  const toggleIcon = shadow.querySelector('.toggle-icon');
  const toggleTip = shadow.querySelector('.toggle-tip');
  const modalLayer = shadow.querySelector('.modal-layer');
  const settings = shadow.querySelector('.settings');
  const settingsClose = shadow.querySelector('.settings-close');
  const brandSub = settings.querySelector('.brand-text p');
  const setIcon = settings.querySelector('.status-icon');
  const setPill = settings.querySelector('.status-pill');
  const setTitle = settings.querySelector('.settings-title');
  const setText = settings.querySelector('.status-text');
  const actionsGroup = settings.querySelector('.actions');
  const setBlockBtn = settings.querySelector('.action.block');
  const setBlockTitle = settings.querySelector('.action.block strong');
  const setBlockSub = settings.querySelector('.action.block small');
  const setAllowBtn = settings.querySelector('.action.allow');
  const setAllowTitle = settings.querySelector('.action.allow strong');
  const setAllowSub = settings.querySelector('.action.allow small');
  const setAnonRow = settings.querySelector('.anon-row');
  const anonTitleText = settings.querySelector('.anon-title-text');
  const anonTag = settings.querySelector('.anon-tag');
  const anonDesc = settings.querySelector('.anon-desc');
  const footerText = settings.querySelector('.footer .footer-text');
  const langSwitch = settings.querySelector('.lang-switch');
  const langBtns = Array.from(settings.querySelectorAll('.lang-btn'));

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------

  let blocked = false;
  let lang = DEFAULT_LANG;
  let inputEl = null;
  let barEl = null;
  let inertedBar = null;
  let hostMounted = false;
  let settingsOpen = false;
  let kickMenuOpen = false;
  let kickPanelOpen = false;
  let settingsRendered = false;
  let settingsBumpTimer = null;

  function mountHost() {
    if (hostMounted && host.isConnected) return;
    const parent = document.documentElement || document.body;
    if (!parent) return;
    parent.appendChild(host);
    hostMounted = true;
  }

  mountHost();
  if (document.readyState === 'loading') {
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        mountHost();
        scan();
      },
      { once: true }
    );
  }

  // ---------------------------------------------------------------------------
  // Модальное окно настроек
  // ---------------------------------------------------------------------------

  function t(key) {
    return stringsFor(lang)[key];
  }

  function applyStaticLanguage() {
    overlayTitle.textContent = t('overlayTitle');
    overlaySubtitle.textContent = t('overlaySubtitle');
    toggleTip.textContent = blocked ? t('toggleTipBlocked') : t('toggleTipAllowed');
    toggleBtn.setAttribute(
      'aria-label',
      blocked ? t('kickToggleAriaBlocked') : t('kickToggleAriaAllowed')
    );
    settingsClose.setAttribute('aria-label', t('closeAria'));
    settingsClose.title = t('closeTitle');
    brandSub.textContent = t('kickSubtitle');
    actionsGroup.setAttribute('aria-label', t('actionsAria'));
    setBlockTitle.textContent = t('blockTitle');
    setBlockSub.textContent = t('blockSub');
    setAllowTitle.textContent = t('allowTitle');
    setAllowSub.textContent = t('allowSub');
    setAnonRow.setAttribute('aria-label', t('anonTitle'));
    anonTitleText.textContent = t('anonTitle');
    anonTag.textContent = t('anonTag');
    anonDesc.textContent = t('kickAnonDesc');
    footerText.innerHTML = t('kickFooter');
    langSwitch.setAttribute('aria-label', t('langAria'));
    for (const btn of langBtns) {
      const btnLang = normalizeLang(btn.dataset.lang);
      const active = btnLang === lang;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
      const label = btnLang === 'ru' ? t('langRu') : t('langEn');
      btn.title = label;
      btn.setAttribute('aria-label', label);
    }
    updateMenuLabel();
    updateMenuIndicator();
  }

  function renderSettings(animate) {
    applyStaticLanguage();
    settings.dataset.state = blocked ? 'blocked' : 'allowed';

    setPill.textContent = blocked ? t('pillBlocked') : t('pillAllowed');
    setTitle.textContent = blocked ? t('titleBlocked') : t('titleAllowed');
    setText.textContent = blocked ? t('kickTextBlocked') : t('kickTextAllowed');

    setBlockBtn.classList.toggle('is-active', blocked);
    setAllowBtn.classList.toggle('is-active', !blocked);
    setBlockBtn.setAttribute('aria-pressed', String(blocked));
    setAllowBtn.setAttribute('aria-pressed', String(!blocked));

    setAnonRow.dataset.on = blocked ? 'true' : 'false';

    if (animate && settingsRendered) {
      setIcon.classList.remove('bump');
      // Перезапуск CSS-анимации.
      void setIcon.offsetWidth;
      setIcon.classList.add('bump');
      clearTimeout(settingsBumpTimer);
      settingsBumpTimer = setTimeout(() => {
        setIcon.classList.remove('bump');
      }, 380);
    }

    settingsRendered = true;
  }

  function closeKickUserMenu() {
    // 1. Пробуем закрыть меню аватарки Kick клавишей Escape.
    try {
      const target = document.activeElement || document.body || document.documentElement;
      target.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          code: 'Escape',
          keyCode: 27,
          which: 27,
          bubbles: true,
          cancelable: true,
        })
      );
    } catch (_) {}

    // 2. Запасной вариант — клик «мимо меню» (Radix DismissableLayer).
    setTimeout(() => {
      try {
        const target = document.body || document.documentElement;
        if (!target) return;
        target.dispatchEvent(
          new PointerEvent('pointerdown', {
            bubbles: true,
            cancelable: true,
            composed: true,
            pointerType: 'mouse',
            isPrimary: true,
          })
        );
        target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, composed: true }));
        target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, composed: true }));
        target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
      } catch (_) {}
    }, 0);
  }

  function openSettings() {
    if (!settingsOpen) {
      settingsOpen = true;
      modalLayer.classList.remove('is-hidden');
      renderSettings(false);
      requestAnimationFrame(() => {
        try {
          settingsClose.focus({ preventScroll: true });
        } catch (_) {}
      });
    }
    closeKickUserMenu();
  }

  function closeSettings() {
    if (!settingsOpen) return;
    settingsOpen = false;
    modalLayer.classList.add('is-hidden');
    try {
      const ae = shadow.activeElement;
      if (ae && typeof ae.blur === 'function') ae.blur();
    } catch (_) {}
  }

  settingsClose.addEventListener('click', (event) => {
    event.stopPropagation();
    closeSettings();
  });

  modalLayer.addEventListener('click', (event) => {
    if (event.target === modalLayer) closeSettings();
  });

  // Клики внутри окна не должны доходить до Kick (но backdrop-клик — закрывает).
  settings.addEventListener('mousedown', (event) => event.stopPropagation());
  settings.addEventListener('pointerdown', (event) => event.stopPropagation());

  document.addEventListener(
    'keydown',
    (event) => {
      if (!settingsOpen || !event.isTrusted) return;
      if (event.key === 'Escape' || event.keyCode === 27) {
        event.preventDefault();
        event.stopImmediatePropagation();
        closeSettings();
        return;
      }
      // Focus trap: Tab / Shift+Tab не выпускают фокус из окна настроек.
      if (event.key === 'Tab' || event.keyCode === 9) {
        let focusables = [];
        try {
          focusables = Array.from(
            settings.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')
          ).filter((el) => !el.disabled && el.getClientRects().length > 0);
        } catch (_) {}
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        let active = null;
        try {
          active = shadow.activeElement;
        } catch (_) {}
        if (event.shiftKey) {
          if (!active || active === first || !settings.contains(active)) {
            event.preventDefault();
            try {
              last.focus({ preventScroll: true });
            } catch (_) {}
          }
        } else if (!active || active === last || !settings.contains(active)) {
          event.preventDefault();
          try {
            first.focus({ preventScroll: true });
          } catch (_) {}
        }
      }
    },
    true
  );

  setBlockBtn.addEventListener('click', () => {
    if (!blocked) {
      setBlocked(true);
      persistBlocked(true);
    }
  });

  setAllowBtn.addEventListener('click', () => {
    if (blocked) {
      setBlocked(false);
      persistBlocked(false);
    }
  });

  // ---------------------------------------------------------------------------
  // Пункт «Настройки Lurk Mode» в меню аватарки Kick
  // ---------------------------------------------------------------------------

  const MENU_CSS = `
    #${MENU_ITEM_ID} {
      cursor: pointer;
    }
    #${MENU_ITEM_ID} .cg-kick-menu-label {
      min-width: 0;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    #${MENU_ITEM_ID} .cg-kick-menu-dot {
      display: none;
      flex: 0 0 auto;
      width: 7px;
      height: 7px;
      margin-left: auto;
      border-radius: 50%;
      background: #ff5c6c;
      box-shadow: 0 0 7px rgba(255, 92, 108, 0.9);
    }
    #${MENU_ITEM_ID}.cg-is-blocked .cg-kick-menu-dot {
      display: inline-block;
    }
    #${MENU_ITEM_ID}:focus-visible {
      outline: 2px solid #53fc18;
      outline-offset: -2px;
    }
  `;

  const SETTINGS_LABEL_RE = /^(Настройки|Settings|Paramètres|Einstellungen|Configuración|Ajustes|Configurações|Impostazioni|Ustawienia|Ayarlar|Nastavení|Nastavenia|Beállítások|Inställningar|Indstillinger|Asetukset|Innstillinger|Pengaturan|การตั้งค่า|设置|設定|설정|Налаштування|Setări|Ρυθμίσεις|הגדרות|الإعدادات|تنظیمات)$/i;

  function ensureMenuStyle() {
    let styleEl = document.getElementById(MENU_STYLE_ID);
    if (styleEl && styleEl.isConnected) return;
    styleEl = document.createElement('style');
    styleEl.id = MENU_STYLE_ID;
    styleEl.textContent = MENU_CSS;
    (document.head || document.documentElement).appendChild(styleEl);
  }

  function normalizeMenuText(el) {
    return ((el && el.textContent) || '').replace(/\s+/g, ' ').trim();
  }

  function isElementVisible(el) {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function findOpenKickMenuRoots() {
    const roots = [];
    const add = (el) => {
      if (!el || roots.indexOf(el) !== -1) return;
      try {
        if (el.closest && el.closest('#' + HOST_ID)) return;
      } catch (_) {}
      const r = el.getBoundingClientRect();
      if (r.width < 80 || r.height < 60) return;
      roots.push(el);
    };
    try {
      document.querySelectorAll('[data-radix-menu-content], [role="menu"]').forEach(add);
    } catch (_) {}
    try {
      // Всплывающее меню профиля в новом варианте навигации — Radix Popover
      // или Reka UI (data-scope/data-part). Тултипы и hover-карточки сюда не
      // попадают — они не должны влиять на видимость плашки.
      document
        .querySelectorAll(
          '[data-radix-popper-content-wrapper], [data-scope="popover"][data-part="content"], [data-scope="dropdown-menu"][data-part="content"]'
        )
        .forEach(add);
    } catch (_) {}
    return roots;
  }

  function findSettingsEntryInRoot(root) {
    let found = null;
    let nodes;
    try {
      nodes = root.querySelectorAll('[role="menuitem"], a, button');
    } catch (_) {
      return null;
    }
    for (const node of nodes) {
      if (!node || (node.closest && node.closest('#' + MENU_ITEM_ID))) continue;
      if (!isElementVisible(node)) continue;
      const text = normalizeMenuText(node);
      let match = SETTINGS_LABEL_RE.test(text);
      if (!match && node.matches && node.matches('a[href]')) {
        const href = node.getAttribute('href') || '';
        if (/\/settings\/profile\/?$/i.test(href) || /^\/settings\/?$/i.test(href)) match = true;
      }
      if (!match) continue;
      if (node.matches && (node.matches('a, button') || node.matches('[role="menuitem"]'))) {
        found = node;
      }
    }
    return found;
  }

  function findKickMenuSettingsRef() {
    for (const root of findOpenKickMenuRoots()) {
      const entry = findSettingsEntryInRoot(root);
      if (!entry) continue;
      let menuitem = null;
      try {
        menuitem = entry.closest('[role="menuitem"]');
      } catch (_) {}
      if (menuitem && menuitem !== root && root.contains(menuitem)) {
        // Radix DropdownMenu: вставляем соседний [role="menuitem"] в тот же список.
        return { ref: menuitem, kind: 'menuitem' };
      }
      return { ref: entry, kind: 'control' };
    }
    return null;
  }

  function createKickMenuItem(info) {
    const ref = info.ref;
    let el;
    try {
      el = ref.cloneNode(false);
    } catch (_) {
      return null;
    }
    el.id = MENU_ITEM_ID;
    try {
      el.classList.add('cg-kick-menu-item');
    } catch (_) {}
    // Убираем навигацию/состояние исходного пункта.
    for (const attr of [
      'href',
      'target',
      'rel',
      'aria-current',
      'aria-expanded',
      'aria-controls',
      'data-state',
      'data-highlighted',
      'disabled',
      'name',
      'value',
      'for',
    ]) {
      try {
        el.removeAttribute(attr);
      } catch (_) {}
    }
    if (el.tagName === 'A') el.setAttribute('role', 'button');
    if (!el.hasAttribute('role')) el.setAttribute('role', 'menuitem');
    if (el.tagName === 'BUTTON') el.setAttribute('type', 'button');
    el.setAttribute('tabindex', '0');
    el.setAttribute('aria-label', t('menuLabel'));
    el.setAttribute('data-chat-guard', 'kick-menu');

    // Содержимое: иконка-замок фирменного зелёного Kick + подпись + индикатор.
    el.innerHTML = '';
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('width', '16');
    icon.setAttribute('height', '16');
    icon.setAttribute('fill', 'none');
    icon.setAttribute('stroke', 'currentColor');
    icon.setAttribute('stroke-width', '2.1');
    icon.setAttribute('stroke-linecap', 'round');
    icon.setAttribute('stroke-linejoin', 'round');
    icon.setAttribute('aria-hidden', 'true');
    icon.setAttribute('style', 'width:16px;height:16px;flex:0 0 auto;color:#53fc18;');
    icon.innerHTML =
      '<rect x="4" y="11" width="16" height="10" rx="2.6"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/><circle cx="12" cy="16" r="1.25" fill="currentColor" stroke="none"/>';

    const label = document.createElement('span');
    label.className = 'cg-kick-menu-label';
    label.textContent = t('menuLabel');

    const dot = document.createElement('span');
    dot.className = 'cg-kick-menu-dot';
    dot.setAttribute('aria-hidden', 'true');

    el.appendChild(icon);
    el.appendChild(label);
    el.appendChild(dot);

    el.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      openSettings();
    });

    el.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ' || event.keyCode === 13 || event.keyCode === 32) {
        event.preventDefault();
        event.stopPropagation();
        openSettings();
      }
    });

    return el;
  }

  function updateMenuIndicator() {
    const el = document.getElementById(MENU_ITEM_ID);
    if (!el) return;
    el.classList.toggle('cg-is-blocked', blocked);
    el.title = blocked ? t('menuTitleBlocked') : '';
  }

  function updateMenuLabel() {
    const el = document.getElementById(MENU_ITEM_ID);
    if (!el) return;
    const label = el.querySelector('.cg-kick-menu-label');
    if (label) label.textContent = t('menuLabel');
    el.setAttribute('aria-label', t('menuLabel'));
  }

  function injectMenuItem() {
    const existing = document.getElementById(MENU_ITEM_ID);
    if (existing) {
      if (existing.isConnected) {
        updateMenuIndicator();
        return existing;
      }
      try {
        existing.remove();
      } catch (_) {}
    }

    const info = findKickMenuSettingsRef();
    if (!info) return null;

    ensureMenuStyle();
    const el = createKickMenuItem(info);
    if (!el) return null;

    try {
      info.ref.insertAdjacentElement('afterend', el);
    } catch (_) {
      return null;
    }

    updateMenuIndicator();
    return el;
  }

  function isInPopperWrapper(el) {
    try {
      return !!(el.closest && el.closest('[data-reka-popper-content-wrapper], [data-radix-popper-content-wrapper], [data-floating-ui-portal]'));
    } catch (_) {
      return false;
    }
  }

  // Видимое ли окно/панель Kick (не наше, не скрытое стилями и не за экраном).
  function isVisibleKickDialog(el) {
    if (!el || !el.isConnected) return false;
    try {
      if (el.closest('#' + HOST_ID) || el.closest('[inert]') || el.closest('[aria-hidden="true"]')) return false;
    } catch (_) {}
    if (el.getAttribute('data-state') === 'closed') return false;
    let cs = null;
    try {
      cs = window.getComputedStyle(el);
    } catch (_) {}
    if (!cs || cs.display === 'none' || cs.visibility === 'hidden') return false;
    if (parseFloat(cs.opacity || '1') < 0.05) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 80 || r.height < 40) return false;
    const vw = window.innerWidth || document.documentElement.clientWidth || 0;
    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
    if (vw && (r.right <= 0 || r.left >= vw)) return false;
    if (vh && (r.bottom <= 0 || r.top >= vh)) return false;
    return true;
  }

  // Пересекает ли открытое меню аватарки Kick область чата (поле ввода с
  // кнопкой-замком). В новом дизайне меню выпадает сверху и поле ввода не
  // задевает — тогда плашку и замок не прячем. Если окно низкое и меню всё же
  // наезжает на чат — прячем, чтобы не перекрывать пункты меню.
  function isKickMenuCoveringChat() {
    let roots = [];
    try {
      roots = findOpenKickMenuRoots();
    } catch (_) {
      roots = [];
    }
    if (!roots.length) return false;
    let barRect = null;
    try {
      const bar = barEl && barEl.isConnected ? barEl : document.getElementById('chat-input-wrapper');
      if (bar) barRect = bar.getBoundingClientRect();
    } catch (_) {}
    if (!barRect || barRect.width <= 0 || barRect.height <= 0) return true;
    const zone = {
      left: barRect.left,
      top: barRect.top - 4,
      right: barRect.right + 60,
      bottom: barRect.bottom + 4,
    };
    for (const root of roots) {
      if (!root || !root.isConnected) continue;
      let cs = null;
      try {
        cs = window.getComputedStyle(root);
      } catch (_) {}
      if (!cs || cs.display === 'none' || cs.visibility === 'hidden') continue;
      if (parseFloat(cs.opacity || '1') < 0.05) continue;
      const r = root.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      if (r.left < zone.right && r.right > zone.left && r.top < zone.bottom && r.bottom > zone.top) return true;
    }
    return false;
  }

  // Открыта ли панель настроек чата (кнопка-шестерёнка) или другая
  // раскрывающаяся панель Kick, которая перекрывает чат.
  function isKickChatPanelOpen() {
    let footerRect = null;
    try {
      const footer = document.getElementById('chatroom-footer');
      if (footer) footerRect = footer.getBoundingClientRect();
    } catch (_) {}

    const overlapsFooterX = (r) => {
      if (!footerRect) return true;
      return r.right > footerRect.left && r.left < footerRect.right;
    };

    // Вариант 1: карточки [data-card] > [data-expanded] (правила чата и т.п.).
    try {
      const cards = document.querySelectorAll('[data-card]');
      for (const card of cards) {
        if (card.closest && card.closest('#' + HOST_ID)) continue;
        let expanded = null;
        try {
          expanded = card.querySelector(':scope > [data-expanded]');
        } catch (_) {
          expanded = null;
        }
        if (!expanded || expanded.hasAttribute('inert')) continue;
        const r = card.getBoundingClientRect();
        if (r.width < 80 || r.height < 20) continue;
        if (overlapsFooterX(r)) return true;
      }
    } catch (_) {}

    // Вариант 2: панель с id="chat-settings-panel" (старый/портальный вариант).
    try {
      const panel = document.getElementById('chat-settings-panel');
      if (panel && !(panel.closest && panel.closest('#' + HOST_ID))) {
        const r = panel.getBoundingClientRect();
        if (r.width >= 80 && r.height >= 20 && overlapsFooterX(r)) return true;
      }
    } catch (_) {}

    // Вариант 3 (новый дизайн Kick, «next»): панель настроек чата — это
    // role="dialog" без aria-modal, отрисованная поверх нижней части колонки
    // чата (пересекает футер). Меню аватарки и прочие поповеры в поппер-
    // обёртках сюда не попадают, а модальные окна обрабатываются отдельно.
    try {
      if (footerRect) {
        const nodes = document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
        for (const el of nodes) {
          if (isInPopperWrapper(el)) continue;
          if (el.getAttribute('aria-modal') === 'true') continue;
          if (!isVisibleKickDialog(el)) continue;
          const r = el.getBoundingClientRect();
          if (r.right > footerRect.left && r.left < footerRect.right && r.bottom > footerRect.top && r.top < footerRect.bottom) {
            return true;
          }
        }
      }
    } catch (_) {}

    return false;
  }

  // Открыто ли на сайте модальное окно Kick (например, вход по клику на
  // шестерёнку или смайлы под гостем). Пока окно открыто, оверлей не должен
  // висеть поверх его подложки.
  function isKickModalOpen() {
    try {
      const nodes = document.querySelectorAll(
        '[role="dialog"][aria-modal="true"], [role="alertdialog"][data-state="open"], [data-scope="dialog"][data-part="content"]'
      );
      for (const el of nodes) {
        if (isInPopperWrapper(el)) continue;
        if (!isVisibleKickDialog(el)) continue;
        return true;
      }
    } catch (_) {}
    return false;
  }

  // ---------------------------------------------------------------------------
  // Поиск поля ввода и панели ввода Kick
  // ---------------------------------------------------------------------------

  const INPUT_SELECTORS = [
    '#chat-input-wrapper [data-testid="chat-input"][contenteditable="true"]',
    '[data-testid="chat-input"][contenteditable="true"]',
    '#chat-input-wrapper .editor-input[contenteditable="true"]',
    '#chat-input-wrapper [contenteditable="true"]',
    '[data-lexical-editor="true"][contenteditable="true"]',
    '[contenteditable="true"][role="textbox"]',
  ];

  function findChatInput() {
    for (const selector of INPUT_SELECTORS) {
      let nodes;
      try {
        nodes = document.querySelectorAll(selector);
      } catch (_) {
        continue;
      }
      for (const el of nodes) {
        if (el.closest && el.closest('#' + HOST_ID)) continue;
        if (isElementVisible(el)) return el;
      }
    }
    return null;
  }

  function pickBar(input) {
    if (!input) return null;
    try {
      const wrapper = input.closest('#chat-input-wrapper');
      if (wrapper && wrapper !== document.body && wrapper !== document.documentElement) {
        const r = wrapper.getBoundingClientRect();
        if (r.width > 60 && r.height > 0 && r.height <= 220) return wrapper;
      }
    } catch (_) {}

    // Запасной вариант: поднимаемся вверх, пока контейнер компактный.
    let el = input.parentElement;
    let best = input.parentElement || input;
    for (let depth = 0; depth < 8 && el && el !== document.body && el !== document.documentElement; depth++) {
      const r = el.getBoundingClientRect();
      if (r.height > 180) break;
      if (r.width > 60) best = el;
      if (el.id === 'chat-input-wrapper') return el;
      el = el.parentElement;
    }
    return best || input;
  }

  function getSendButton() {
    try {
      return document.getElementById('send-message-button');
    } catch (_) {
      return null;
    }
  }

  function findGearButton(bar) {
    if (!bar) return null;
    let scope = bar;
    for (let i = 0; i < 7 && scope && scope.parentElement; i++) {
      scope = scope.parentElement;
      if (scope === document.body || scope === document.documentElement) break;
      let svg = null;
      try {
        svg = scope.querySelector('button svg[data-ds-icon="Settings"]');
      } catch (_) {}
      if (svg) {
        const btn = svg.closest && svg.closest('button');
        if (btn && isElementVisible(btn)) return btn;
      }
    }
    return null;
  }

  // Прямоугольник места под кнопку-замок (вместо кнопки отправки «Чат»).
  // В старом дизайне кнопка отправки занимает фиксированную ширину и скрыта
  // через visibility:hidden; в новом дизайне Kick она схлопнута в w-0, пока
  // поле пустое, но её правый край и высота по-прежнему совпадают со слотом.
  function getSendSlotRect(bar) {
    const vw = window.innerWidth || document.documentElement.clientWidth || 0;
    const maxRight = vw > 0 ? vw - 4 : Infinity;
    const btn = getSendButton();
    if (btn) {
      const r = btn.getBoundingClientRect();
      if (r.height >= 14 && r.width >= 20) {
        // Кнопка может ещё анимироваться по ширине — держим слот не уже высоты.
        const w = Math.min(Math.max(r.width, r.height), 120);
        const right = Math.min(r.right, maxRight);
        if (w === r.width && right === r.right) return r;
        return {
          left: right - w,
          top: r.top,
          width: w,
          height: r.height,
          right: right,
          bottom: r.bottom,
        };
      }
      if (r.height >= 14) {
        const h = Math.max(Math.round(r.height), 32);
        const right = Math.min(Math.max(r.right, r.left), maxRight);
        return {
          left: right - h,
          top: r.top,
          width: h,
          height: r.height,
          right: right,
          bottom: r.top + r.height,
        };
      }
    }
    // Запасной вариант: правый край строки ввода (по шестерёнке, которая
    // находится вне поля ввода и не сдвигается нашим резервом).
    const barRect = bar ? bar.getBoundingClientRect() : null;
    const gear = findGearButton(bar);
    const refRight = gear && gear.right > 0 ? gear.right : barRect ? barRect.right + rowReservePx : 0;
    if (refRight > 0) {
      const top = barRect && barRect.height >= 14 ? barRect.top : gear ? gear.top : 0;
      const h = barRect && barRect.height >= 14 ? Math.max(Math.round(barRect.height), 32) : gear ? Math.max(Math.round(gear.height), 32) : 32;
      const right = Math.min(refRight, maxRight);
      return {
        left: right - h,
        top: top,
        width: h,
        height: h,
        right: right,
        bottom: top + h,
      };
    }
    return null;
  }

  function getEmoteRect(bar) {
    if (!bar) return null;
    let btn = null;
    try {
      btn = bar.querySelector(
        'button:has(svg[data-ds-icon="Smile"]), button[aria-label="Смайлы"], button[aria-label="Emotes"], button[aria-label="Emoji"]'
      );
    } catch (_) {
      btn = null;
    }
    if (!btn) {
      try {
        const btns = Array.from(bar.querySelectorAll('button')).filter((b) => {
          const r = b.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && r.width <= 64;
        });
        // Последняя кнопка внутри поля ввода Kick — выбор смайлов/эмодзи.
        btn = btns.length ? btns[btns.length - 1] : null;
      } catch (_) {
        btn = null;
      }
    }
    if (!btn) return null;
    const r = btn.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? r : null;
  }

  // Освобождаем в редакторе место под нашу кнопку-замок (сдвигаем контент
  // влево через padding-right у обёртки редактора).
  let reservePadEl = null;
  let reservePrev = null;
  let reserveApplied = '';

  function restoreEditorReserve() {
    if (reservePadEl) {
      try {
        if (reservePrev && reservePrev.value) {
          reservePadEl.style.setProperty('padding-right', reservePrev.value, reservePrev.priority || '');
        } else {
          reservePadEl.style.removeProperty('padding-right');
        }
      } catch (_) {}
    }
    reservePadEl = null;
    reservePrev = null;
    reserveApplied = '';
  }

  function findEditorPadTarget() {
    if (!inputEl) return null;
    const parent = inputEl.parentElement;
    if (!parent || parent === barEl || parent === document.body || parent === document.documentElement) return null;
    const r = parent.getBoundingClientRect();
    if (r.width > 60 && r.height > 0 && r.height <= 220) return parent;
    return null;
  }

  function setEditorReserve(px) {
    const el = findEditorPadTarget();
    const val = Math.max(0, Math.round(px || 0));
    if (!el || val <= 0) {
      restoreEditorReserve();
      return;
    }
    if (el !== reservePadEl) {
      restoreEditorReserve();
      reservePadEl = el;
      reservePrev = {
        value: el.style.getPropertyValue('padding-right'),
        priority: el.style.getPropertyPriority('padding-right'),
      };
    }
    const key = String(val);
    if (reserveApplied === key) return;
    reserveApplied = key;
    try {
      el.style.setProperty('padding-right', key + 'px', 'important');
    } catch (_) {}
  }

  // В новом дизайне Kick кнопка отправки при пустом поле схлопнута в 0px,
  // и строка ввода занимает всю ширину. Когда блокировка включена, кнопка-
  // замок встаёт на место кнопки отправки — резервируем ей место справа,
  // сжимая колонку с полем ввода (как это делает сама Kick, когда в поле
  // появляется текст и показывается кнопка отправки).
  let rowReserveEl = null;
  let rowReservePrev = null;
  let rowReservePx = 0;

  function restoreRowReserve() {
    if (rowReserveEl && rowReservePrev) {
      try {
        if (rowReservePrev.value) {
          rowReserveEl.style.setProperty('margin-right', rowReservePrev.value, rowReservePrev.priority || '');
        } else {
          rowReserveEl.style.removeProperty('margin-right');
        }
      } catch (_) {}
    }
    rowReserveEl = null;
    rowReservePrev = null;
    rowReservePx = 0;
  }

  function applyRowReserve(bar, slot) {
    const parent = bar ? bar.parentElement : null;
    const sendBtn = getSendButton();
    const row = parent ? parent.parentElement : null;
    // Сжимаем только ту колонку, которая является flex-соседом кнопки отправки.
    const eligible = !!(slot && parent && row && sendBtn && row.contains(sendBtn) && !parent.contains(sendBtn));
    if (!eligible) {
      restoreRowReserve();
      return;
    }
    if (rowReserveEl && rowReserveEl !== parent) restoreRowReserve();

    const barRect = bar.getBoundingClientRect();
    const gap = 8;
    const targetRight = slot.left - gap;
    // Ширина поля без учёта нашего резерва (компенсируем применённый margin).
    const naturalRight = barRect.right + rowReservePx;
    const needed = Math.max(0, Math.min(200, Math.round(naturalRight - targetRight)));
    if (needed <= 0) {
      restoreRowReserve();
      return;
    }
    if (rowReserveEl !== parent) {
      rowReserveEl = parent;
      rowReservePrev = {
        value: parent.style.getPropertyValue('margin-right'),
        priority: parent.style.getPropertyPriority('margin-right'),
      };
      rowReservePx = 0;
    }
    if (rowReservePx === needed) return;
    rowReservePx = needed;
    try {
      parent.style.setProperty('margin-right', needed + 'px', 'important');
    } catch (_) {}
  }

  // Кик рисует placeholder отдельным абсолютным div'ом рядом с полем ввода.
  // Укорачиваем длинную надпись «Отправить сообщение» до «Отправить соо...»
  // и добавляем ellipsis, чтобы текст никогда не заезжал под нашу кнопку.
  let placeholderEl = null;
  let placeholderFull = '';
  let placeholderAppliedText = '';

  function findPlaceholderEl() {
    const padEl = findEditorPadTarget();
    if (!padEl) return null;
    let el = null;
    try {
      el = padEl.querySelector(':scope > div.pointer-events-none');
    } catch (_) {}
    if (!el) {
      for (const child of padEl.children) {
        if (child === inputEl) continue;
        if (child.getAttribute && child.getAttribute('contenteditable') === 'true') continue;
        if ((child.textContent || '').trim()) {
          el = child;
          break;
        }
      }
    }
    return el;
  }

  function shortenKickPlaceholderText(raw) {
    const text = String(raw || '').replace(/\s+/g, ' ').trim();
    if (/^Отправить сообщение$/i.test(text)) return 'Отправить соо...';
    if (/^Send a message$/i.test(text)) return 'Send a mes...';
    if (/^Send message$/i.test(text)) return 'Send messa...';
    return null;
  }

  function truncateKickPlaceholder() {
    const el = findPlaceholderEl();
    if (!el) {
      placeholderEl = null;
      placeholderFull = '';
      placeholderAppliedText = '';
      return;
    }
    const current = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (el !== placeholderEl) {
      placeholderEl = el;
      placeholderFull = el.dataset.cgFullPlaceholder || '';
      placeholderAppliedText = '';
    }
    if (!placeholderFull || (current && current !== placeholderAppliedText && current !== placeholderFull)) {
      placeholderFull = current;
      el.dataset.cgFullPlaceholder = current;
    }
    const short = shortenKickPlaceholderText(placeholderFull);
    const target = short || placeholderFull;
    if (target && current !== target) {
      el.textContent = target;
    }
    placeholderAppliedText = target;
    try {
      el.style.setProperty('white-space', 'nowrap', 'important');
      el.style.setProperty('overflow', 'hidden', 'important');
      el.style.setProperty('text-overflow', 'ellipsis', 'important');
      el.style.setProperty('max-width', 'calc(100% - 48px)', 'important');
    } catch (_) {}
  }

  // ---------------------------------------------------------------------------
  // Блокировка ввода
  // ---------------------------------------------------------------------------

  function applyBarInert(target) {
    if (inertedBar && inertedBar !== target) {
      try {
        inertedBar.removeAttribute('inert');
      } catch (_) {}
      inertedBar = null;
    }
    if (target && !target.hasAttribute('inert')) {
      target.setAttribute('inert', '');
      inertedBar = target;
    }
  }

  function releaseBarInert() {
    if (!inertedBar) return;
    try {
      inertedBar.removeAttribute('inert');
    } catch (_) {}
    inertedBar = null;
  }

  function blurBarFocus() {
    const ae = document.activeElement;
    if (!ae || !barEl) return;
    if (ae === barEl || barEl.contains(ae)) {
      if (typeof ae.blur === 'function') {
        try {
          ae.blur();
        } catch (_) {}
      }
    }
  }

  function targetInBar(event) {
    if (!barEl) return false;
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target];
    for (const node of path) {
      if (node === host) return false; // наша кнопка/оверлей в Shadow DOM
      if (node === barEl) return true;
      if (node === document || node === window) break;
      if (node instanceof Element && node.getAttribute) {
        if (node.id === 'send-message-button') return true;
        const testid = node.getAttribute('data-testid');
        if (testid === 'chat-input' || testid === 'send-message-button') return true;
        if (node.classList && node.classList.contains('editor-input')) return true;
      }
    }
    return false;
  }

  const BLOCKED_EVENTS = [
    'keydown',
    'keypress',
    'beforeinput',
    'input',
    'paste',
    'drop',
    'cut',
    'compositionstart',
    'compositionupdate',
    'textInput',
    'click',
    'mousedown',
    'pointerdown',
    'touchstart',
  ];

  function onBlockedEvent(event) {
    if (!blocked) return;
    if (!targetInBar(event)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  for (const type of BLOCKED_EVENTS) {
    document.addEventListener(type, onBlockedEvent, true);
  }

  document.addEventListener(
    'focusin',
    (event) => {
      if (!blocked) return;
      if (!targetInBar(event)) return;
      const target = event.target;
      if (target && typeof target.blur === 'function') {
        try {
          target.blur();
        } catch (_) {}
      }
    },
    true
  );

  function enforceState() {
    if (blocked && barEl) {
      applyBarInert(barEl);
      blurBarFocus();
    } else if (!blocked) {
      releaseBarInert();
    }
  }

  // ---------------------------------------------------------------------------
  // Обновление состояния / UI
  // ---------------------------------------------------------------------------

  // Пока запрет активен, прячем кнопку отправки «Чат» (место в разметке
  // остаётся — туда встаёт наша кнопка-замок).
  const PAGE_CSS = `
    html.${BLOCKED_ROOT_CLASS} #send-message-button,
    html.${BLOCKED_ROOT_CLASS} button#send-message-button {
      visibility: hidden !important;
      pointer-events: none !important;
    }
  `;

  function ensurePageStyle() {
    let styleEl = document.getElementById(PAGE_STYLE_ID);
    if (!styleEl || !styleEl.isConnected) {
      styleEl = document.createElement('style');
      styleEl.id = PAGE_STYLE_ID;
      styleEl.textContent = PAGE_CSS;
      (document.head || document.documentElement).appendChild(styleEl);
    }
    const root = document.documentElement;
    if (root) root.classList.toggle(BLOCKED_ROOT_CLASS, blocked);
  }

  function applyUi(animateSettings) {
    ensurePageStyle();
    toggleBtn.classList.toggle('is-send-slot', blocked);
    toggleBtn.setAttribute('aria-pressed', String(blocked));
    toggleIcon.innerHTML = blocked ? ICONS.unlock : ICONS.lock;
    overlay.classList.toggle('is-hidden', !blocked || !uiShown);
    renderSettings(animateSettings !== false);
    updateMenuIndicator();
    positionUi();
  }

  function setBlocked(next, options) {
    next = !!next;
    if (next === blocked) return;
    blocked = next;
    // Запоминаем, сколько нативных строк с таким текстом уже есть в чате,
    // до того как MAIN-скрипт вставит новое уведомление.
    const noticeKind = next ? 'blocked' : 'allowed';
    pendingNoticeBaselines[noticeKind] = countNativeNotices(noticeTextFor(noticeKind));
    const animate = !options || options.animateSettings !== false;
    applyUi(animate);
    enforceState();
    broadcastToMain();
  }

  function persistBlocked(value) {
    try {
      chrome.storage.local.set({ [STORAGE_KEY]: value }).catch(() => {});
    } catch (_) {}
  }

  function persistLang(value) {
    try {
      chrome.storage.local.set({ [LANG_KEY]: value }).catch(() => {});
    } catch (_) {}
  }

  // ---------------------------------------------------------------------------
  // Локальное уведомление в чате (фолбэк, если нативный рендер не сработал)
  // ---------------------------------------------------------------------------

  // Тексты локальных уведомлений (совпадают с kick-inject.js).
  const NOTICE_TEXTS = {
    en: {
      blocked: I18N.en.kickNoticeBlocked,
      allowed: I18N.en.kickNoticeAllowed,
    },
    ru: {
      blocked: I18N.ru.kickNoticeBlocked,
      allowed: I18N.ru.kickNoticeAllowed,
    },
  };
  const noticeTexts = new Set([
    NOTICE_TEXTS.en.blocked,
    NOTICE_TEXTS.en.allowed,
    NOTICE_TEXTS.ru.blocked,
    NOTICE_TEXTS.ru.allowed,
  ]);

  function noticeTextFor(kind) {
    const table = NOTICE_TEXTS[normalizeLang(lang)] || NOTICE_TEXTS.en;
    return (table[kind] || NOTICE_TEXTS.en[kind]) || '';
  }

  const NOTICE_FALLBACK_CSS = `
    /* Уведомление Lurk Mode — полупрозрачное и ненавязчивое, как системное
       «Добро пожаловать в чат»: и нативная строка чата, и DOM-фолбэк. */
    .cg-kick-chat-notice {
      display: flex !important;
      align-items: flex-start !important;
      gap: 6px !important;
      padding: 5px 12px !important;
      margin: 0 !important;
      font-family: "Inter", "Segoe UI", Roboto, Arial, sans-serif !important;
      font-size: 13px !important;
      font-weight: 400 !important;
      line-height: 20px !important;
      color: #f2f5f2 !important;
      text-align: left !important;
      word-break: break-word !important;
      overflow-wrap: anywhere !important;
      background: transparent !important;
      border: 0 !important;
      box-sizing: border-box !important;
      opacity: 0.62 !important;
    }
    .cg-kick-chat-notice-native {
      opacity: 0.62 !important;
    }
    .cg-kick-chat-notice .cg-kick-chat-notice-badge {
      flex: 0 0 auto !important;
      width: 18px !important;
      height: 18px !important;
      margin-top: 1px !important;
      border-radius: 5px !important;
      display: inline-flex !important;
      align-items: center !important;
      justify-content: center !important;
      color: #06120a !important;
      background: linear-gradient(135deg, #7dff4d 0%, #53fc18 50%, #2bbf0a 100%) !important;
      box-shadow: 0 2px 8px rgba(83, 252, 24, 0.3) !important;
    }
    .cg-kick-chat-notice .cg-kick-chat-notice-badge svg {
      width: 11px !important;
      height: 11px !important;
      display: block !important;
    }
    .cg-kick-chat-notice .cg-kick-chat-notice-body {
      min-width: 0 !important;
    }
    .cg-kick-chat-notice .cg-kick-chat-notice-name {
      color: #53fc18 !important;
      font-weight: 700 !important;
    }
    .cg-kick-chat-notice .cg-kick-chat-notice-sep {
      color: #f2f5f2 !important;
    }
    .cg-kick-chat-notice .cg-kick-chat-notice-text {
      color: #f2f5f2 !important;
    }
  `;

  function ensureNoticeStyle() {
    let styleEl = document.getElementById(NOTICE_STYLE_ID);
    if (styleEl && styleEl.isConnected) return;
    styleEl = document.createElement('style');
    styleEl.id = NOTICE_STYLE_ID;
    styleEl.textContent = NOTICE_FALLBACK_CSS;
    (document.head || document.documentElement).appendChild(styleEl);
  }

  function markNativeNotices() {
    try {
      ensureNoticeStyle();
      const root = document.getElementById('chatroom-messages');
      if (!root) return;
      const nodes = root.querySelectorAll('[data-index]');
      for (const node of nodes) {
        if (node.classList.contains('cg-kick-chat-notice-native')) continue;
        const content = node.textContent || '';
        for (const text of noticeTexts) {
          if (text && content.includes(text)) {
            node.classList.add('cg-kick-chat-notice-native');
            break;
          }
        }
      }
    } catch (_) {}
  }

  function countNativeNotices(text) {
    let count = 0;
    try {
      const root = document.getElementById('chatroom-messages');
      if (!root) return 0;
      let nodes = root.querySelectorAll('[data-index]');
      for (const node of nodes) {
        if ((node.textContent || '').includes(text)) {
          count++;
          node.classList.add('cg-kick-chat-notice-native');
        }
      }
    } catch (_) {}
    return count;
  }

  function appendFallbackNotice(text, seq, attempt) {
    const root = document.getElementById('chatroom-messages');
    if (!root) {
      if ((attempt || 0) < 8) {
        setTimeout(() => appendFallbackNotice(text, seq, (attempt || 0) + 1), 350);
      }
      return null;
    }

    try {
      const existing = root.querySelectorAll('[data-chat-guard-notice]');
      for (const el of existing) {
        if (seq && el.getAttribute('data-chat-guard-seq') === String(seq)) {
          return { line: el };
        }
        if (!seq && (el.textContent || '').includes(text)) return { line: el };
      }
    } catch (_) {}

    ensureNoticeStyle();

    const line = document.createElement('div');
    line.className = 'cg-kick-chat-notice';
    line.setAttribute('role', 'group');
    line.setAttribute('data-chat-guard-notice', '1');
    if (seq) line.setAttribute('data-chat-guard-seq', String(seq));

    const badge = document.createElement('span');
    badge.className = 'cg-kick-chat-notice-badge';
    badge.setAttribute('aria-hidden', 'true');
    badge.innerHTML = ICONS.lock;

    const body = document.createElement('span');
    body.className = 'cg-kick-chat-notice-body';

    const name = document.createElement('span');
    name.className = 'cg-kick-chat-notice-name';
    name.textContent = 'Lurk Mode';

    const sep = document.createElement('span');
    sep.className = 'cg-kick-chat-notice-sep';
    sep.textContent = ': ';

    const msg = document.createElement('span');
    msg.className = 'cg-kick-chat-notice-text';
    msg.textContent = text;

    body.appendChild(name);
    body.appendChild(sep);
    body.appendChild(msg);
    line.appendChild(badge);
    line.appendChild(body);

    // Вставляем в виртуализированный список сообщений Kick как абсолютную
    // строку в конец и временно увеличиваем высоту контейнера.
    let inner = null;
    let prevHeight = '';
    let prevHeightPriority = '';
    try {
      const first = root.firstElementChild;
      if (first && first.classList && first.classList.contains('no-scrollbar')) inner = first;
    } catch (_) {}

    try {
      if (inner) {
        prevHeight = inner.style.getPropertyValue('height');
        prevHeightPriority = inner.style.getPropertyPriority('height');
        const currentHeight = parseFloat(prevHeight) || inner.scrollHeight || 0;
        line.style.position = 'absolute';
        line.style.left = '0';
        line.style.right = '0';
        line.style.top = '0';
        line.style.transform = `translateY(${currentHeight}px)`;
        inner.appendChild(line);
        const lh = line.offsetHeight || 48;
        inner.style.setProperty('height', currentHeight + lh + 4 + 'px', 'important');
        root.scrollTop = root.scrollHeight;
      } else {
        root.appendChild(line);
        root.scrollTop = root.scrollHeight;
      }
    } catch (_) {
      return null;
    }

    return { line, inner, prevHeight, prevHeightPriority };
  }

  function removeFallbackNotice(info) {
    if (!info) return;
    try {
      if (info.line) info.line.remove();
    } catch (_) {}
    try {
      if (info.inner) {
        if (info.prevHeight) info.inner.style.setProperty('height', info.prevHeight, info.prevHeightPriority || '');
        else info.inner.style.removeProperty('height');
      }
    } catch (_) {}
  }

  // Сколько нативных строк с таким текстом было в чате до переключения режима.
  const pendingNoticeBaselines = Object.create(null);

  // MAIN-скрипт отправляет синтетический push в чат и сразу уведомляет нас.
  // Если через 1.3 c нативная строка в чате не появилась — дорисовываем её сами.
  // Если позже нативная строка всё же отрисуется, фолбэк убираем.
  function handleChatNotice(data) {
    const text = typeof data.text === 'string' ? data.text : '';
    if (!text) return;
    ensureNoticeStyle();
    noticeTexts.add(text);
    const seq = Number(data.seq) || 0;
    const kind = typeof data.kind === 'string' ? data.kind : '';
    let baseline;
    if (kind && Object.prototype.hasOwnProperty.call(pendingNoticeBaselines, kind)) {
      baseline = pendingNoticeBaselines[kind];
      delete pendingNoticeBaselines[kind];
    } else {
      baseline = countNativeNotices(text);
    }
    let fallbackInfo = null;

    const nativeArrived = () => {
      if (countNativeNotices(text) > baseline) {
        if (fallbackInfo) {
          removeFallbackNotice(fallbackInfo);
          fallbackInfo = null;
        }
        return true;
      }
      return false;
    };

    setTimeout(() => {
      if (nativeArrived()) return;
      fallbackInfo = appendFallbackNotice(text, seq, 0);
      setTimeout(() => {
        nativeArrived();
      }, 1400);
      setTimeout(() => {
        nativeArrived();
      }, 3200);
    }, 1300);
  }

  // ---------------------------------------------------------------------------
  // Связь с MAIN-скриптом (kick-inject.js)
  // ---------------------------------------------------------------------------

  function broadcastToMain() {
    try {
      const noticeTable = NOTICE_TEXTS[normalizeLang(lang)] || NOTICE_TEXTS.en;
      const strings = stringsFor(lang);
      window.postMessage(
        {
          source: 'chat-guard',
          type: 'state',
          blocked,
          lang,
          notices: {
            blocked: noticeTable.blocked,
            allowed: noticeTable.allowed,
            blockedMessage: strings.kickBlockedMessage,
          },
        },
        '*'
      );
    } catch (_) {}
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== 'chat-guard-main') return;
    if (data.type === 'ready') {
      broadcastToMain();
      return;
    }
    if (data.type === 'notice') handleChatNotice(data);
  });

  broadcastToMain();

  try {
    chrome.storage.local
      .get({ [STORAGE_KEY]: false, [LANG_KEY]: DEFAULT_LANG })
      .then((res) => {
        lang = normalizeLang(res[LANG_KEY]);
        applyStaticLanguage();
        broadcastToMain();
        setBlocked(!!res[STORAGE_KEY]);
      })
      .catch(() => {});
  } catch (_) {}

  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      let langChanged = false;
      if (changes[LANG_KEY]) {
        const nextLang = normalizeLang(changes[LANG_KEY].newValue);
        if (nextLang !== lang) {
          lang = nextLang;
          langChanged = true;
        }
      }
      if (changes[STORAGE_KEY]) {
        setBlocked(!!changes[STORAGE_KEY].newValue);
      }
      if (langChanged) {
        renderSettings(false);
        broadcastToMain();
      }
    });
  } catch (_) {}

  toggleBtn.addEventListener('click', () => {
    const next = !blocked;
    setBlocked(next);
    persistBlocked(next);
  });

  for (const btn of langBtns) {
    btn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const next = normalizeLang(btn.dataset.lang);
      if (next === lang) return;
      lang = next;
      renderSettings(false);
      broadcastToMain();
      persistLang(lang);
    });
  }

  // ---------------------------------------------------------------------------
  // Позиционирование UI и сканирование DOM
  // ---------------------------------------------------------------------------

  let lastOverlayBox = '';
  let lastTogglePos = '';
  let uiShown = false;
  let barBorderRadius = '8px';
  let lastBarForLook = null;

  const TOGGLE_SIZE = 28;
  const TOGGLE_GAP = 4;

  function rectVisible(r) {
    if (!r || r.width < 40 || r.height < 8) return false;
    const vw = window.innerWidth || document.documentElement.clientWidth || 0;
    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
    return r.right > 0 && r.bottom > 0 && r.left < vw && r.top < vh;
  }

  function refreshBarLook() {
    if (barEl === lastBarForLook) return;
    lastBarForLook = barEl;
    if (!barEl) return;
    try {
      const br = window.getComputedStyle(barEl).borderRadius;
      barBorderRadius = br && br !== '0px' ? br : '8px';
      overlay.style.borderRadius = barBorderRadius;
    } catch (_) {
      barBorderRadius = '8px';
    }
  }

  function positionUi() {
    mountHost();

    // Прячем оверлей и кнопку, пока открыто меню аватарки Kick, панель
    // настроек чата или модальное окно сайта.
    layerEl.classList.toggle('cg-kick-menu-open', (kickMenuOpen || kickPanelOpen) && !settingsOpen);

    const bar = barEl && barEl.isConnected ? barEl : null;
    refreshBarLook();

    // В новом дизайне Kick кнопка отправки схлопнута, пока поле пустое.
    // Освобождаем место под кнопку-замок до замера поля ввода, чтобы
    // оверлей не заезжал под неё.
    let sendSlot = null;
    if (blocked && bar) {
      sendSlot = getSendSlotRect(bar);
      applyRowReserve(bar, sendSlot);
    } else {
      restoreRowReserve();
    }

    const rect = bar ? bar.getBoundingClientRect() : null;
    const visible = rectVisible(rect);

    if (!visible) {
      restoreRowReserve();
      if (uiShown || !overlay.classList.contains('is-hidden') || !toggleBtn.classList.contains('is-hidden')) {
        overlay.classList.add('is-hidden');
        toggleBtn.classList.add('is-hidden');
        uiShown = false;
      }
      if (!blocked) restoreEditorReserve();
      return;
    }

    uiShown = true;
    toggleBtn.classList.remove('is-hidden');
    overlay.classList.toggle('is-hidden', !blocked);

    // --- Оверлей по размеру поля ввода ---
    if (blocked) {
      const key = `${Math.round(rect.left)}|${Math.round(rect.top)}|${Math.round(rect.width)}|${Math.round(rect.height)}`;
      if (key !== lastOverlayBox) {
        lastOverlayBox = key;
        overlay.style.left = `${Math.round(rect.left)}px`;
        overlay.style.top = `${Math.round(rect.top)}px`;
        overlay.style.width = `${Math.round(rect.width)}px`;
        overlay.style.height = `${Math.round(rect.height)}px`;
      }
      const compact = rect.width < 260 || rect.height < 36;
      overlay.classList.toggle('compact', compact);
    }

    // --- Кнопка-замок ---
    // Пока запрет активен — занимает место кнопки отправки «Чат» (справа
    // внизу, рядом с шестерёнкой). Пока запрета нет — маленькая иконка
    // внутри поля ввода, слева от кнопки смайлов.
    let left;
    let top;
    let width = 0;
    let height = 0;
    let placedAtSend = false;

    if (blocked) {
      restoreEditorReserve();
      if (sendSlot) {
        left = Math.round(sendSlot.left);
        top = Math.round(sendSlot.top);
        width = Math.round(sendSlot.width);
        height = Math.round(sendSlot.height);
        placedAtSend = true;
      }
    } else {
      restoreRowReserve();
    }

    if (!placedAtSend) {
      const emoteRect = getEmoteRect(bar);
      if (emoteRect) {
        left = Math.round(emoteRect.left - TOGGLE_GAP - TOGGLE_SIZE);
        top = Math.round(emoteRect.top + (emoteRect.height - TOGGLE_SIZE) / 2);
      } else {
        left = Math.round(rect.right - 8 - TOGGLE_SIZE);
        top = Math.round(rect.top + (rect.height - TOGGLE_SIZE) / 2);
      }

      if (left < rect.left + 8) {
        left = Math.round(rect.right - 8 - TOGGLE_SIZE);
        top = Math.round(rect.top + (rect.height - TOGGLE_SIZE) / 2);
      }
      if (top < rect.top + 2) top = Math.round(rect.top + 2);
      if (top + TOGGLE_SIZE > rect.bottom - 2) top = Math.round(rect.bottom - 2 - TOGGLE_SIZE);
      if (rect.height < TOGGLE_SIZE) top = Math.round(rect.top + (rect.height - TOGGLE_SIZE) / 2);

      // Освобождаем место в редакторе под нашу кнопку.
      const padEl = findEditorPadTarget();
      if (padEl) {
        const pr = padEl.getBoundingClientRect();
        const needed = Math.max(0, Math.ceil(pr.right - (left - TOGGLE_GAP)));
        setEditorReserve(needed);
      } else {
        restoreEditorReserve();
      }
    }

    const key = `${left}|${top}|${width}|${height}`;
    if (key !== lastTogglePos) {
      lastTogglePos = key;
      toggleBtn.style.left = `${left}px`;
      toggleBtn.style.top = `${top}px`;
      toggleBtn.style.width = width ? `${width}px` : '';
      toggleBtn.style.height = height ? `${height}px` : '';
    }
  }

  function scan() {
    mountHost();

    // Пункт настроек в меню аватарки Kick.
    try {
      injectMenuItem();
    } catch (_) {}
    try {
      kickMenuOpen = isKickMenuCoveringChat();
    } catch (_) {
      kickMenuOpen = false;
    }
    try {
      kickPanelOpen = isKickChatPanelOpen() || isKickModalOpen();
    } catch (_) {
      kickPanelOpen = false;
    }
    markNativeNotices();

    let current = inputEl;
    if (current && (!current.isConnected || !isElementVisible(current))) current = null;
    if (!current) current = findChatInput();

    if (current !== inputEl) {
      inputEl = current;
      barEl = inputEl ? pickBar(inputEl) : null;
      lastBarForLook = null;
      lastOverlayBox = '';
      lastTogglePos = '';
      restoreEditorReserve();
      restoreRowReserve();
    } else if (inputEl) {
      const nextBar = pickBar(inputEl);
      if (nextBar && nextBar !== barEl) {
        barEl = nextBar;
        lastBarForLook = null;
        lastOverlayBox = '';
        lastTogglePos = '';
        restoreEditorReserve();
        restoreRowReserve();
      }
    }

    if (!inputEl) {
      barEl = null;
      restoreEditorReserve();
      restoreRowReserve();
    }

    try {
      truncateKickPlaceholder();
    } catch (_) {}

    enforceState();
    positionUi();
  }

  // Сканируем не чаще ~5 раз в секунду, даже если чат активно обновляется.
  let scanScheduled = false;
  let lastScanAt = 0;

  function scheduleScan() {
    if (scanScheduled) return;
    scanScheduled = true;
    const wait = Math.max(0, 200 - (performance.now() - lastScanAt));
    setTimeout(() => {
      scanScheduled = false;
      lastScanAt = performance.now();
      requestAnimationFrame(scan);
    }, wait);
  }

  scan();
  lastScanAt = performance.now();

  try {
    const observer = new MutationObserver(scheduleScan);
    observer.observe(document.documentElement || document, {
      childList: true,
      subtree: true,
    });
  } catch (_) {}

  setInterval(scan, 500);

  window.addEventListener('resize', positionUi, { passive: true });
  window.addEventListener('scroll', positionUi, { passive: true, capture: true });
  window.addEventListener('popstate', scheduleScan);
  window.addEventListener('hashchange', scheduleScan);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) scan();
  });

  function tick() {
    if (blocked && barEl && barEl.isConnected) {
      applyBarInert(barEl);
      blurBarFocus();
    } else if (!blocked) {
      releaseBarInert();
    }
    positionUi();
    requestAnimationFrame(tick);
  }

  requestAnimationFrame(tick);
})();
