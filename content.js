/*
 * Lurk Mode — content script (ISOLATED world)
 *
 * 1. Рисует в Shadow DOM:
 *    - оверлей поверх поля ввода чата Twitch, пока запрет включён;
 *    - маленькую кнопку-иконку прямо в окне «Отправить сообщение»
 *      (слева от кнопок Bits/Cheer и выбора смайликов);
 *    - модальное окно настроек (открывается из меню аватарки Twitch).
 * 2. Добавляет пункт «Настройки Lurk Mode» в выпадающее меню аватарки Twitch
 *    (рядом с «Настройки», как это делает ReYohoho Twitch Emotes).
 * 3. Блокирует ввод в чат всеми доступными способами (inert, перехват событий,
 *    снятие фокуса), пока запрет включён.
 * 4. Передаёт состояние в MAIN-скрипт (inject.js), который переводит
 *    IRC-подключение к чату в анонимный режим justinfan и показывает
 *    локальное уведомление в чате.
 */
(() => {
  'use strict';

  if (window.__chatGuardContentLoaded) return;
  window.__chatGuardContentLoaded = true;

  const { I18N, normalizeLang, stringsFor, STORAGE_KEY, LANG_KEY, DEFAULT_LANG } = window.__cgI18n;

  const HOST_ID = 'chat-guard-host';
  const MENU_ITEM_ID = 'chat-guard-menu-item-wrap';
  const MENU_STYLE_ID = 'chat-guard-menu-style';
  const NOTICE_STYLE_ID = 'chat-guard-notice-style';
  const PAGE_STYLE_ID = 'chat-guard-page-style';
  const BLOCKED_ROOT_CLASS = 'cg-chat-guard-blocked';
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

      /* Пока открыто меню аватарки или всплывающее меню настроек чата Twitch
         (шестерёнка), не перекрываем их оверлеем и кнопкой-замком. */
      .layer.cg-menu-open .overlay,
      .layer.cg-menu-open .toggle {
        visibility: hidden !important;
        pointer-events: none !important;
      }

      .layer {
        position: fixed;
        inset: 0;
        pointer-events: none;
        font-family: "Roobert", "Inter", "Segoe UI", Roboto, Arial, sans-serif;
        -webkit-font-smoothing: antialiased;
        color: #efeff1;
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
          radial-gradient(120% 170% at 0% 0%, rgba(145, 71, 255, 0.32) 0%, rgba(145, 71, 255, 0) 55%),
          linear-gradient(135deg, rgba(20, 16, 30, 0.95) 0%, rgba(38, 19, 70, 0.95) 100%);
        -webkit-backdrop-filter: blur(10px) saturate(140%);
        backdrop-filter: blur(10px) saturate(140%);
        border: 1px solid rgba(145, 71, 255, 0.62);
        box-shadow:
          0 0 0 1px rgba(145, 71, 255, 0.15),
          0 10px 28px rgba(0, 0, 0, 0.5),
          inset 0 1px 0 rgba(255, 255, 255, 0.09);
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
        color: #fff;
        background: linear-gradient(135deg, #a970ff 0%, #7c3aed 55%, #5c16c5 100%);
        box-shadow:
          0 2px 10px rgba(145, 71, 255, 0.55),
          inset 0 1px 0 rgba(255, 255, 255, 0.3);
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
        color: rgba(220, 205, 255, 0.74);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .overlay.compact { gap: 7px; padding: 0 10px 0 9px; }
      .overlay.compact .subtitle { display: none; }
      .overlay.compact .lock-badge { width: 24px; height: 24px; }
      .overlay.compact .lock-badge svg { width: 13px; height: 13px; }
      .overlay.compact .title { font-size: 12px; }

      /* --------------- Кнопка-иконка внутри окна «Отправить сообщение» -------- */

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
        border-radius: 8px;
        border: 1px solid rgba(145, 71, 255, 0.55);
        background: rgba(145, 71, 255, 0.16);
        color: #c9acff;
        font-family: inherit;
        cursor: pointer;
        pointer-events: auto;
        user-select: none;
        outline: none;
        box-shadow:
          inset 0 1px 0 rgba(255, 255, 255, 0.08),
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
        background: rgba(145, 71, 255, 0.36);
        border-color: #a970ff;
        color: #fff;
        box-shadow:
          inset 0 1px 0 rgba(255, 255, 255, 0.12),
          0 0 0 3px rgba(145, 71, 255, 0.2);
      }
      .toggle:active { transform: scale(0.93); }
      .toggle:focus-visible {
        box-shadow:
          0 0 0 2px rgba(169, 112, 255, 0.9),
          0 2px 8px rgba(0, 0, 0, 0.28);
      }

      .toggle.is-allow {
        border-color: rgba(52, 211, 153, 0.8);
        background: rgba(7, 40, 31, 0.92);
        color: #6ee7b7;
        animation: cg-pulse 2.6s ease-in-out infinite;
      }
      .toggle.is-allow:hover {
        background: rgba(9, 62, 47, 0.98);
        border-color: #34d399;
        color: #fff;
        box-shadow:
          inset 0 1px 0 rgba(255, 255, 255, 0.12),
          0 0 0 3px rgba(52, 211, 153, 0.24);
        animation: none;
      }
      @keyframes cg-pulse {
        0%, 100% { box-shadow: 0 0 0 0 rgba(52, 211, 153, 0), 0 2px 8px rgba(0, 0, 0, 0.28); }
        50% { box-shadow: 0 0 0 4px rgba(52, 211, 153, 0.2), 0 2px 8px rgba(0, 0, 0, 0.28); }
      }

      /* Запрет активен: кнопка-замок занимает место кнопки отправки «Чат» */
      .toggle.is-send-slot {
        border-radius: 999px;
        border: 1px solid rgba(110, 231, 183, 0.75);
        background: linear-gradient(180deg, #10b981 0%, #059669 100%);
        color: #fff;
        box-shadow:
          inset 0 1px 0 rgba(255, 255, 255, 0.24),
          0 2px 10px rgba(16, 185, 129, 0.38);
        animation: cg-pulse-slot 2.6s ease-in-out infinite;
      }
      .toggle.is-send-slot .toggle-icon { width: 16px; height: 16px; }
      .toggle.is-send-slot:hover {
        background: linear-gradient(180deg, #34d399 0%, #10b981 100%);
        border-color: #6ee7b7;
        color: #fff;
        box-shadow:
          inset 0 1px 0 rgba(255, 255, 255, 0.28),
          0 0 0 3px rgba(52, 211, 153, 0.28),
          0 2px 10px rgba(16, 185, 129, 0.45);
        animation: none;
      }
      @keyframes cg-pulse-slot {
        0%, 100% { box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.24), 0 0 0 0 rgba(52, 211, 153, 0), 0 2px 10px rgba(16, 185, 129, 0.38); }
        50% { box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.24), 0 0 0 4px rgba(52, 211, 153, 0.24), 0 2px 10px rgba(16, 185, 129, 0.38); }
      }

      .toggle-tip {
        position: absolute;
        right: 0;
        bottom: calc(100% + 8px);
        padding: 5px 8px;
        border-radius: 6px;
        background: #18181b;
        border: 1px solid rgba(255, 255, 255, 0.14);
        color: #efeff1;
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
        background: rgba(6, 6, 8, 0.68);
        -webkit-backdrop-filter: blur(7px);
        backdrop-filter: blur(7px);
        animation: cg-fade-in 0.16s ease-out;
      }

      .settings {
        --accent: #34d399;
        --accent-strong: #10b981;
        --accent-soft: rgba(52, 211, 153, 0.13);
        --accent-border: rgba(52, 211, 153, 0.42);
        --accent-ring: rgba(52, 211, 153, 0.1);
        --accent-glow: rgba(52, 211, 153, 0.2);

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
        color: #efeff1;
        font-family: "Roobert", "Inter", "Segoe UI", Roboto, Arial, sans-serif;
        font-size: 14px;
        line-height: 1.4;
        text-align: left;
        background:
          radial-gradient(110% 80% at 100% 0%, rgba(145, 71, 255, 0.18), transparent 55%),
          radial-gradient(90% 60% at 0% 0%, rgba(145, 71, 255, 0.1), transparent 50%),
          #0e0e10;
        border: 1px solid rgba(255, 255, 255, 0.12);
        box-shadow:
          0 28px 80px rgba(0, 0, 0, 0.7),
          0 0 0 1px rgba(0, 0, 0, 0.55),
          inset 0 1px 0 rgba(255, 255, 255, 0.06);
        animation: cg-modal-in 0.22s cubic-bezier(0.2, 0.9, 0.3, 1);
        pointer-events: auto;
        user-select: none;
        -webkit-font-smoothing: antialiased;
        scrollbar-width: thin;
        scrollbar-color: rgba(145, 71, 255, 0.55) transparent;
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
        color: #b9b5c9;
        cursor: pointer;
        outline: none;
        transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease, transform 0.12s ease;
      }
      .settings-close:hover {
        background: rgba(255, 255, 255, 0.1);
        border-color: rgba(255, 255, 255, 0.18);
        color: #fff;
      }
      .settings-close:active { transform: scale(0.94); }
      .settings-close:focus-visible { box-shadow: 0 0 0 2px rgba(145, 71, 255, 0.85); }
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
        color: #a6a3b3;
      }
      .settings .version {
        padding: 3px 7px;
        border-radius: 999px;
        font-size: 10.5px;
        font-weight: 700;
        color: #a68cff;
        background: rgba(145, 71, 255, 0.12);
        border: 1px solid rgba(145, 71, 255, 0.25);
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
        border-color: rgba(52, 211, 153, 0.26);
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
        color: #b8b4c8;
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
        color: #d3d1dc;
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
        outline: 2px solid #9147ff;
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
        color: #9d99ad;
        white-space: nowrap;
        transition: color 0.16s ease;
      }
      .settings .action.block .action-icon {
        color: #fb7185;
      }
      .settings .action.allow .action-icon {
        color: #34d399;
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
        color: #d1fae5;
        background: linear-gradient(135deg, rgba(16, 185, 129, 0.2), rgba(5, 150, 105, 0.1));
        border-color: rgba(52, 211, 153, 0.5);
        box-shadow:
          0 8px 22px rgba(16, 185, 129, 0.16),
          inset 0 1px 0 rgba(255, 255, 255, 0.08);
      }
      .settings .action.allow.is-active .action-icon {
        color: #6ee7b7;
        background: rgba(52, 211, 153, 0.2);
      }
      .settings .action.allow.is-active .action-text small {
        color: #6ee7b7;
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
        color: #efeff1;
      }
      .settings .anon-tag {
        padding: 1.5px 6px;
        border-radius: 999px;
        font-size: 9px;
        font-weight: 800;
        letter-spacing: 0.6px;
        text-transform: uppercase;
        color: #a68cff;
        background: rgba(145, 71, 255, 0.14);
        border: 1px solid rgba(145, 71, 255, 0.28);
      }
      .settings .anon-desc {
        margin-top: 3px;
        font-size: 11px;
        line-height: 1.4;
        color: #9c98ad;
      }
      .settings .switch {
        position: relative;
        flex: 0 0 auto;
        width: 40px;
        height: 22px;
        border-radius: 999px;
        background: #393742;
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
        background: #d7d4df;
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
        color: #918d9f;
      }
      .settings .footer b {
        color: #b9b5c9;
        font-weight: 600;
      }
      .settings .footer .dot {
        flex: 0 0 auto;
        width: 6px;
        height: 6px;
        margin-top: 4px;
        border-radius: 50%;
        background: #9147ff;
        box-shadow: 0 0 8px rgba(145, 71, 255, 0.8);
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
        color: #a6a3b3;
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
        background: rgba(255, 255, 255, 0.09);
        border-color: rgba(255, 255, 255, 0.2);
        color: #efeff1;
      }
      .settings .lang-btn:active { transform: scale(0.96); }
      .settings .lang-btn:focus-visible {
        outline: 2px solid #9147ff;
        outline-offset: 2px;
      }
      .settings .lang-btn.is-active {
        color: #fff;
        background: rgba(145, 71, 255, 0.22);
        border-color: rgba(169, 112, 255, 0.7);
        box-shadow: 0 0 0 2px rgba(145, 71, 255, 0.14);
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
        .toggle.is-allow { animation: none; }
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
                <p>Pause Twitch chat</p>
              </div>
            </div>
            <span class="version">v1.2</span>
          </header>

          <main class="status-card">
            <div class="status-icon" aria-hidden="true">
              <span class="icon-lock">${ICONS.lock}</span>
              <span class="icon-unlock">${ICONS.unlock}</span>
            </div>
            <div class="status-pill">Allowed</div>
            <h2 class="settings-title" id="cgSettingsTitle">Chat is open</h2>
            <p class="status-text">You can currently type in Twitch chat. You are chatting from your own account.</p>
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
                When blocked, chat connects anonymously (justinfan): you are not in the user list and outgoing messages are not sent.
              </div>
            </div>
            <div class="switch" aria-hidden="true"><span class="switch-knob"></span></div>
          </section>

          <footer class="footer">
            <span class="dot" aria-hidden="true"></span>
            <span class="footer-text">Works on <b>twitch.tv</b> · state shared across Twitch and Kick</span>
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
  let userMenuOpen = false;
  let chatSettingsOpen = false;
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
  // Модальное окно настроек (как попап, только внутри Twitch)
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
      blocked ? t('twitchToggleAriaBlocked') : t('twitchToggleAriaAllowed')
    );
    settingsClose.setAttribute('aria-label', t('closeAria'));
    settingsClose.title = t('closeTitle');
    brandSub.textContent = t('twitchSubtitle');
    actionsGroup.setAttribute('aria-label', t('actionsAria'));
    setBlockTitle.textContent = t('blockTitle');
    setBlockSub.textContent = t('blockSub');
    setAllowTitle.textContent = t('allowTitle');
    setAllowSub.textContent = t('allowSub');
    setAnonRow.setAttribute('aria-label', t('anonTitle'));
    anonTitleText.textContent = t('anonTitle');
    anonTag.textContent = t('anonTag');
    anonDesc.textContent = t('twitchAnonDesc');
    footerText.innerHTML = t('twitchFooter');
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
    setText.textContent = blocked ? t('twitchTextBlocked') : t('twitchTextAllowed');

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

  function closeTwitchUserMenu() {
    // 1. Пробуем закрыть нативное меню аватарки клавишей Escape.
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

    // 2. Запасной вариант — клик «мимо меню» (React-обработчик click outside).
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
    closeTwitchUserMenu();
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

  // Клики внутри окна не должны доходить до Twitch (но backdrop-клик — закрывает).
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
  // Пункт «Настройки Lurk Mode» в меню аватарки Twitch
  // ---------------------------------------------------------------------------

  const MENU_CSS = `
    #${MENU_ITEM_ID} {
      position: relative !important;
      width: 100% !important;
      margin: 0;
      padding: 0;
    }
    #${MENU_ITEM_ID} .cg-menu-link {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      padding: 8px 10px;
      margin: 0;
      border-radius: var(--border-radius-medium, 6px);
      color: inherit;
      font-family: inherit;
      font-size: 13.5px;
      font-weight: 600;
      line-height: 1.4;
      text-align: left;
      text-decoration: none;
      cursor: pointer;
      outline: none;
      transition: background-color 0.1s ease;
    }
    #${MENU_ITEM_ID} .cg-menu-link:hover,
    #${MENU_ITEM_ID} .cg-menu-link:focus-visible {
      color: inherit;
      text-decoration: none;
      background-color: var(--color-background-interactable-hover, rgba(255, 255, 255, 0.1));
    }
    #${MENU_ITEM_ID} .cg-menu-link:focus-visible {
      box-shadow: inset 0 0 0 1px var(--color-focus-alt, #a970ff);
    }
    #${MENU_ITEM_ID} .cg-menu-icon {
      flex: 0 0 auto;
      width: 20px;
      height: 20px;
      border-radius: 6px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: #fff;
      background: linear-gradient(135deg, #a970ff 0%, #7c3aed 55%, #5c16c5 100%);
      box-shadow:
        0 2px 8px rgba(145, 71, 255, 0.35),
        inset 0 1px 0 rgba(255, 255, 255, 0.25);
    }
    #${MENU_ITEM_ID} .cg-menu-icon svg {
      width: 12px;
      height: 12px;
      display: block;
    }
    #${MENU_ITEM_ID} .cg-menu-label {
      flex: 0 1 auto;
      min-width: 0;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    #${MENU_ITEM_ID} .cg-menu-state {
      flex: 0 0 auto;
      display: none;
      width: 7px;
      height: 7px;
      margin-left: auto;
      border-radius: 50%;
      background: #fb7185;
      box-shadow: 0 0 7px rgba(251, 113, 133, 0.9);
    }
    #${MENU_ITEM_ID}.cg-is-blocked .cg-menu-state {
      display: block;
    }
  `;

  const MENU_LINK_SELECTORS = [
    'a[data-a-target="settings-dropdown-link"]',
    'a[data-test-selector="user-menu-dropdown__settings-link"]',
    'a[href="https://www.twitch.tv/settings/profile"]',
    'a[href="/settings/profile"]',
    'button[data-a-target="language-dropdown-link"]',
  ];

  function ensureMenuStyle() {
    let styleEl = document.getElementById(MENU_STYLE_ID);
    if (styleEl && styleEl.isConnected) return;
    styleEl = document.createElement('style');
    styleEl.id = MENU_STYLE_ID;
    styleEl.textContent = MENU_CSS;
    (document.head || document.documentElement).appendChild(styleEl);
  }

  function isUserMenuLink(link, selector) {
    // Селекторы по href могут встретиться и вне меню (например, в настройках
    // профиля), поэтому для них требуем «менюшный» контекст или текст
    // «Настройки»/«Settings» и отсутствие внутри <main>.
    if (/\[href=/.test(selector)) {
      if (link.closest && link.closest('main')) return false;
      const text = (link.textContent || '').replace(/\s+/g, ' ').trim();
      if (!/^(Настройки|Settings)$/i.test(text)) return false;
    }
    return true;
  }

  function findUserMenuSettingsWrapper() {
    for (const selector of MENU_LINK_SELECTORS) {
      let nodes;
      try {
        nodes = document.querySelectorAll(selector);
      } catch (_) {
        continue;
      }
      for (const link of nodes) {
        if (link.closest && link.closest('#' + MENU_ITEM_ID)) continue;
        if (!isUserMenuLink(link, selector)) continue;
        const wrapper = link.closest && link.closest('div');
        if (!wrapper) continue;
        if (wrapper === document.body || wrapper === document.documentElement) continue;
        // Уже вставленный пункт не должен быть вложен внутрь этого wrapper'а.
        if (wrapper.querySelector && wrapper.querySelector('#' + MENU_ITEM_ID)) continue;
        return wrapper;
      }
    }
    return null;
  }

  function updateMenuIndicator() {
    const wrap = document.getElementById(MENU_ITEM_ID);
    if (!wrap) return;
    wrap.classList.toggle('cg-is-blocked', blocked);
    wrap.title = blocked ? t('menuTitleBlocked') : '';
  }

  function updateMenuLabel() {
    const wrap = document.getElementById(MENU_ITEM_ID);
    if (!wrap) return;
    const label = wrap.querySelector('.cg-menu-label');
    if (label) label.textContent = t('menuLabel');
    const link = wrap.querySelector('.cg-menu-link');
    if (link) link.setAttribute('aria-label', t('menuLabel'));
  }

  function injectMenuItem() {
    const existing = document.getElementById(MENU_ITEM_ID);
    if (existing) {
      if (existing.isConnected) return existing;
      try {
        existing.remove();
      } catch (_) {}
    }

    const wrapper = findUserMenuSettingsWrapper();
    if (!wrapper) return null;

    ensureMenuStyle();

    const menuLabel = t('menuLabel');
    const wrap = document.createElement('div');
    wrap.id = MENU_ITEM_ID;
    wrap.innerHTML =
      '<a class="cg-menu-link" href="#" role="menuitem" tabindex="0" data-a-target="chat-guard-settings-link" ' +
      'data-test-selector="user-menu-dropdown__chat-guard-settings-link" aria-label="' + menuLabel + '">' +
      '<span class="cg-menu-icon" aria-hidden="true">' +
      ICONS.lock +
      '</span>' +
      '<span class="cg-menu-label">' + menuLabel + '</span>' +
      '<span class="cg-menu-state" aria-hidden="true"></span>' +
      '</a>';

    const link = wrap.firstElementChild;

    link.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      openSettings();
    });

    link.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ' || event.keyCode === 13 || event.keyCode === 32) {
        event.preventDefault();
        event.stopPropagation();
        openSettings();
      }
    });

    try {
      wrapper.insertAdjacentElement('afterend', wrap);
    } catch (_) {
      return null;
    }

    updateMenuIndicator();
    return wrap;
  }

  // Открыто ли меню аватарки Twitch (в нём же живёт наш пункт настроек).
  // Пока меню открыто, оверлей и кнопка-замок прячутся, чтобы не перекрывать
  // настройки Twitch.
  function isUserMenuOpen() {
    const injected = document.getElementById(MENU_ITEM_ID);
    if (injected && injected.isConnected && isElementVisible(injected)) return true;
    for (const selector of MENU_LINK_SELECTORS) {
      let nodes;
      try {
        nodes = document.querySelectorAll(selector);
      } catch (_) {
        continue;
      }
      for (const link of nodes) {
        if (link.closest && link.closest('#' + MENU_ITEM_ID)) continue;
        if (!isElementVisible(link)) continue;
        if (!isUserMenuLink(link, selector)) continue;
        return true;
      }
    }
    return false;
  }

  // Открыто ли всплывающее меню настроек чата Twitch (кнопка-шестерёнка).
  // Оно рисуется поверх поля ввода: balloon с data-a-target="chat-settings-balloon"
  // (внутри — .chat-settings__popover). Вложенные страницы настроек («Внешний
  // вид чата» и т.п.) остаются внутри того же balloon.
  function isChatSettingsOpen() {
    for (const selector of ['[data-a-target="chat-settings-balloon"]', '.chat-settings__popover']) {
      let nodes;
      try {
        nodes = document.querySelectorAll(selector);
      } catch (_) {
        continue;
      }
      for (const el of nodes) {
        if (!el || !el.isConnected) continue;
        if (el.closest && el.closest('#' + HOST_ID)) continue;
        if (!isElementVisible(el)) continue;
        try {
          const cs = window.getComputedStyle(el);
          if (!cs || cs.display === 'none' || cs.visibility === 'hidden') continue;
          if (parseFloat(cs.opacity || '1') < 0.05) continue;
        } catch (_) {}
        return true;
      }
    }
    return false;
  }

  // ---------------------------------------------------------------------------
  // Поиск поля ввода и панели ввода Twitch
  // ---------------------------------------------------------------------------

  const INPUT_SELECTORS = [
    '.chat-wysiwyg-input-box [contenteditable="true"][data-a-target="chat-input"]',
    '.chat-wysiwyg-input-box [role="textbox"][contenteditable="true"]',
    'div[data-a-target="chat-input"][contenteditable="true"]',
    '.chat-input__textarea [contenteditable="true"]',
    '.chat-input [contenteditable="true"]',
    'textarea[data-a-target="chat-input"]',
    '.chat-wysiwyg-input-box textarea',
    '.chat-input textarea',
  ];

  function isElementVisible(el) {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function findChatInput() {
    for (const selector of INPUT_SELECTORS) {
      let nodes;
      try {
        nodes = document.querySelectorAll(selector);
      } catch (_) {
        continue;
      }
      for (const el of nodes) {
        if (isElementVisible(el)) return el;
      }
    }
    return null;
  }

  function pickBar(input) {
    // 1. Реальная разметка Twitch (2024–2026): скруглённый блок ввода
    //    .chat-wysiwyg-input-box (поле ввода + зарезервированное место под иконки).
    const known = [
      '.chat-wysiwyg-input-box',
      '.chat-input__textarea',
      '[data-a-target="chat-input-container"]',
      '.chat-input',
    ];
    for (const selector of known) {
      const el = input.closest(selector);
      if (el && el !== document.body && el !== document.documentElement) {
        const r = el.getBoundingClientRect();
        if (r.width > 60 && r.height > 0 && r.height <= 220) return el;
      }
    }

    // 2. Запасной вариант: поднимаемся вверх, пока контейнер компактный.
    let el = input.parentElement;
    let best = input.parentElement || input;
    for (let depth = 0; depth < 10 && el && el !== document.body && el !== document.documentElement; depth++) {
      const r = el.getBoundingClientRect();
      if (r.height > 180) break;
      if (r.width > 60) best = el;
      if (
        r.height <= 180 &&
        el.querySelector &&
        el.querySelector(
          '[data-test-selector="chat-input-buttons-container"], [data-a-target="chat-send-button"]'
        )
      ) {
        return el;
      }
      el = el.parentElement;
    }
    return best || input;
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
      if (node === barEl) return true;
      if (node === document || node === window) break;
      if (node instanceof Element && node.getAttribute) {
        const target = node.getAttribute('data-a-target');
        if (target === 'chat-input' || target === 'chat-send-button') return true;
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

  // Пока запрет активен, прячем кнопку отправки «Чат» (visually, чтобы её
  // место осталось в разметке — туда встаёт кнопка-замок). Класс на <html>
  // и CSS не трогают DOM React.
  const PAGE_CSS = `
    html.${BLOCKED_ROOT_CLASS} [data-a-target="chat-send-button"],
    html.${BLOCKED_ROOT_CLASS} button[data-a-target="chat-send-button"] {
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
    toggleBtn.classList.toggle('is-allow', blocked);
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

  const NOTICE_TEXTS = {
    en: {
      blocked: I18N.en.twitchNoticeBlocked,
      allowed: I18N.en.twitchNoticeAllowed,
    },
    ru: {
      blocked: I18N.ru.twitchNoticeBlocked,
      allowed: I18N.ru.twitchNoticeAllowed,
    },
  };
  const noticeTexts = new Set([
    NOTICE_TEXTS.en.blocked,
    NOTICE_TEXTS.en.allowed,
    NOTICE_TEXTS.ru.blocked,
    NOTICE_TEXTS.ru.allowed,
  ]);

  const NOTICE_FALLBACK_CSS = `
    /* Уведомление Lurk Mode — полупрозрачное и ненавязчивое, как системное
       «Добро пожаловать в чат»: и нативная строка чата, и DOM-фолбэк. */
    .cg-chat-notice {
      display: flex !important;
      align-items: flex-start !important;
      gap: 5px !important;
      padding: 5px 20px 5px 10px !important;
      margin: 0 !important;
      font-family: inherit !important;
      font-size: 13px !important;
      font-weight: 400 !important;
      line-height: 20px !important;
      color: #efeff1 !important;
      text-align: left !important;
      word-break: break-word !important;
      overflow-wrap: anywhere !important;
      background: transparent !important;
      border: 0 !important;
      opacity: 0.62 !important;
    }
    .chat-line__message.cg-chat-notice-native {
      opacity: 0.62 !important;
    }
    .cg-chat-notice .cg-chat-notice-badge {
      flex: 0 0 auto !important;
      width: 18px !important;
      height: 18px !important;
      margin-top: 1px !important;
      border-radius: 5px !important;
      display: inline-flex !important;
      align-items: center !important;
      justify-content: center !important;
      color: #fff !important;
      background: linear-gradient(135deg, #a970ff 0%, #7c3aed 55%, #5c16c5 100%) !important;
      box-shadow: 0 2px 8px rgba(145, 71, 255, 0.35) !important;
    }
    .cg-chat-notice .cg-chat-notice-badge svg {
      width: 11px !important;
      height: 11px !important;
      display: block !important;
    }
    .cg-chat-notice .cg-chat-notice-body {
      min-width: 0 !important;
    }
    .cg-chat-notice .cg-chat-notice-name {
      color: #a970ff !important;
      font-weight: 700 !important;
    }
    .cg-chat-notice .cg-chat-notice-sep {
      color: #efeff1 !important;
    }
    .cg-chat-notice .cg-chat-notice-text {
      color: #efeff1 !important;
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
      const lines = document.querySelectorAll('.chat-line__message');
      for (const line of lines) {
        if (line.classList.contains('cg-chat-notice-native')) continue;
        const content = line.textContent || '';
        for (const text of noticeTexts) {
          if (text && content.includes(text)) {
            line.classList.add('cg-chat-notice-native');
            break;
          }
        }
      }
    } catch (_) {}
  }

  function countNativeNotices(text) {
    let count = 0;
    try {
      const lines = document.querySelectorAll('.chat-line__message');
      for (const line of lines) {
        if ((line.textContent || '').includes(text)) {
          count++;
          line.classList.add('cg-chat-notice-native');
        }
      }
    } catch (_) {}
    return count;
  }

  function findMessageContainer() {
    try {
      return (
        document.querySelector('[data-test-selector="chat-scrollable-area__message-container"]') ||
        document.querySelector('[role="log"].chat-scrollable-area__message-container') ||
        document.querySelector('[data-a-target="chat-scroller"] [role="log"]')
      );
    } catch (_) {
      return null;
    }
  }

  function appendFallbackNotice(text, seq, attempt) {
    const container = findMessageContainer();
    if (!container) {
      if ((attempt || 0) < 8) {
        setTimeout(() => appendFallbackNotice(text, seq, (attempt || 0) + 1), 350);
      }
      return null;
    }

    try {
      const existing = container.querySelectorAll('[data-chat-guard-notice]');
      for (const el of existing) {
        if (seq && el.getAttribute('data-chat-guard-seq') === String(seq)) return el;
        if (!seq && (el.textContent || '').includes(text)) return el;
      }
    } catch (_) {}

    ensureNoticeStyle();

    const scroller = container.closest('.scrollable-area') || container.parentElement;
    let wasAtBottom = true;
    try {
      if (scroller) {
        wasAtBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 90;
      }
    } catch (_) {}

    const line = document.createElement('div');
    line.className = 'cg-chat-notice';
    line.setAttribute('role', 'group');
    line.setAttribute('data-chat-guard-notice', '1');
    if (seq) line.setAttribute('data-chat-guard-seq', String(seq));

    const badge = document.createElement('span');
    badge.className = 'cg-chat-notice-badge';
    badge.setAttribute('aria-hidden', 'true');
    badge.innerHTML = ICONS.lock;

    const body = document.createElement('span');
    body.className = 'cg-chat-notice-body';

    const name = document.createElement('span');
    name.className = 'cg-chat-notice-name';
    name.textContent = 'Lurk Mode';

    const sep = document.createElement('span');
    sep.className = 'cg-chat-notice-sep';
    sep.textContent = ': ';

    const msg = document.createElement('span');
    msg.className = 'cg-chat-notice-text';
    msg.textContent = text;

    body.appendChild(name);
    body.appendChild(sep);
    body.appendChild(msg);
    line.appendChild(badge);
    line.appendChild(body);

    try {
      container.appendChild(line);
    } catch (_) {
      return null;
    }

    if (wasAtBottom && scroller) {
      try {
        scroller.scrollTop = scroller.scrollHeight;
      } catch (_) {}
    }
    return line;
  }

  // MAIN-скрипт отправляет синтетический PRIVMSG в чат и сразу уведомляет нас.
  // Если через 1.3 c нативная строка в чате не появилась — дорисовываем её сами.
  // Если позже нативная строка всё же отрисуется, фолбэк убираем, чтобы
  // уведомление не задвоилось.
  function handleChatNotice(data) {
    const text = typeof data.text === 'string' ? data.text : '';
    if (!text) return;
    ensureNoticeStyle();
    noticeTexts.add(text);
    const seq = Number(data.seq) || 0;
    const baseline = countNativeNotices(text);
    let fallbackEl = null;

    const nativeArrived = () => {
      if (countNativeNotices(text) > baseline) {
        if (fallbackEl) {
          try {
            fallbackEl.remove();
          } catch (_) {}
          fallbackEl = null;
        }
        return true;
      }
      return false;
    };

    setTimeout(() => {
      if (nativeArrived()) return;
      fallbackEl = appendFallbackNotice(text, seq, 0);
      setTimeout(() => {
        nativeArrived();
      }, 1400);
      setTimeout(() => {
        nativeArrived();
      }, 3200);
    }, 1300);
  }

  // ---------------------------------------------------------------------------
  // Связь с MAIN-скриптом (inject.js) — анонимный режим чата
  // ---------------------------------------------------------------------------

  function broadcastToMain() {
    try {
      const noticeTable = NOTICE_TEXTS[normalizeLang(lang)] || NOTICE_TEXTS.en;
      window.postMessage(
        {
          source: 'chat-guard',
          type: 'state',
          blocked,
          lang,
          notices: { blocked: noticeTable.blocked, allowed: noticeTable.allowed },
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
  let lastPadReset = null;

  const TOGGLE_SIZE = 28;
  const TOGGLE_GAP = 6;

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

  // Кнопки Bits/Cheer и выбора смайликов — соседи .chat-wysiwyg-input-box
  // внутри .chat-input__textarea. Ищем их в пределах панели ввода.
  function getAnchorRects(bar) {
    if (!bar) return [];
    const scopes = [];
    const area = bar.closest('.chat-input__textarea') || bar.parentElement;
    if (area) scopes.push(area);
    scopes.push(bar);
    let best = [];
    for (const scope of scopes) {
      const rects = [];
      let nodes;
      try {
        nodes = scope.querySelectorAll(
          'button[data-a-target="bits-button"], button[data-a-target="emote-picker-button"]'
        );
      } catch (_) {
        nodes = [];
      }
      for (const node of nodes) {
        if (!node || node.closest('#' + HOST_ID)) continue;
        const r = node.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) rects.push(r);
      }
      if (rects.length > best.length) best = rects;
    }
    return best;
  }

  // Прямоугольник кнопки отправки «Чат» (она скрыта через visibility:hidden,
  // поэтому её место в разметке сохраняется). Ищем кнопку, ближайшую к полю ввода.
  function getSendSlotRect(bar) {
    const br = bar ? bar.getBoundingClientRect() : null;
    let best = null;
    let bestDist = Infinity;
    let nodes;
    try {
      nodes = document.querySelectorAll(
        'button[data-a-target="chat-send-button"], [data-a-target="chat-send-button"]'
      );
    } catch (_) {
      nodes = [];
    }
    for (const node of nodes) {
      if (!node || (node.closest && node.closest('#' + HOST_ID))) continue;
      const r = node.getBoundingClientRect();
      if (r.width < 24 || r.height < 16) continue;
      const dist = br
        ? Math.abs(r.left + r.width / 2 - (br.left + br.width / 2)) + Math.abs(r.bottom - br.bottom)
        : 0;
      if (dist < bestDist) {
        bestDist = dist;
        best = r;
      }
    }
    return best;
  }

  // Освобождаем в редакторе место под нашу кнопку: Twitch резервирует справа
  // 65px под свои иконки; сдвигаем правый padding обёртки редактора.
  function ensureEditorReserve(bar, toggleLeft) {
    if (!bar) return;
    let padEl = null;
    try {
      padEl = bar.querySelector(':scope > div[style*="padding-inline"]');
    } catch (_) {}
    if (!padEl) {
      try {
        padEl = bar.querySelector(':scope > div[style*="padding"]');
      } catch (_) {}
    }
    if (!padEl) {
      const first = bar.firstElementChild;
      if (first && first.tagName === 'DIV' && first.querySelector('[data-a-target="chat-input"]')) padEl = first;
      else if (first && first.tagName === 'DIV' && first.querySelector('[contenteditable="true"]')) padEl = first;
    }
    if (!padEl) return;

    try {
      const pr = padEl.getBoundingClientRect();
      const needed = Math.max(0, Math.ceil(pr.right - (toggleLeft - TOGGLE_GAP)));
      const current = parseFloat(window.getComputedStyle(padEl).paddingRight) || 0;
      if (current + 0.5 < needed) {
        padEl.style.setProperty('padding-inline-end', needed + 'px', 'important');
      }
    } catch (_) {}
  }

  function positionUi() {
    mountHost();

    // Прячем оверлей и кнопку, пока открыто меню аватарки или меню настроек
    // чата (шестерёнка) Twitch.
    layerEl.classList.toggle('cg-menu-open', (userMenuOpen || chatSettingsOpen) && !settingsOpen);

    const bar = barEl && barEl.isConnected ? barEl : null;
    refreshBarLook();
    const rect = bar ? bar.getBoundingClientRect() : null;
    const visible = rectVisible(rect);

    if (!visible) {
      if (uiShown || !overlay.classList.contains('is-hidden') || !toggleBtn.classList.contains('is-hidden')) {
        overlay.classList.add('is-hidden');
        toggleBtn.classList.add('is-hidden');
        uiShown = false;
      }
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
    // Пока запрет активен, она занимает место кнопки отправки «Чат»
    // (справа внизу, рядом с шестерёнкой). Пока запрета нет — маленькая
    // иконка слева от кнопок Bits и смайликов внутри поля ввода.
    let left;
    let top;
    let width = 0;
    let height = 0;
    let placedAtSend = false;

    if (blocked) {
      const sendRect = getSendSlotRect(bar);
      if (sendRect) {
        left = Math.round(sendRect.left);
        top = Math.round(sendRect.top);
        width = Math.round(sendRect.width);
        height = Math.round(sendRect.height);
        placedAtSend = true;
      }
    }

    if (!placedAtSend) {
      const anchors = getAnchorRects(bar);
      if (anchors.length) {
        let minLeft = Infinity;
        let sumCenterY = 0;
        for (const r of anchors) {
          if (r.left < minLeft) minLeft = r.left;
          sumCenterY += r.top + r.height / 2;
        }
        const centerY = sumCenterY / anchors.length;
        left = Math.round(minLeft - TOGGLE_GAP - TOGGLE_SIZE);
        top = Math.round(centerY - TOGGLE_SIZE / 2);
      } else {
        // Если кнопки Twitch ещё не отрисованы — встаём на их обычное место.
        left = Math.round(rect.right - 65 - TOGGLE_GAP - TOGGLE_SIZE);
        top = Math.round(rect.top + (rect.height - TOGGLE_SIZE) / 2);
      }

      if (left < rect.left + 8) {
        left = Math.round(rect.right - 8 - TOGGLE_SIZE);
        top = Math.round(rect.top + (rect.height - TOGGLE_SIZE) / 2);
      }
      if (top < rect.top + 2) top = Math.round(rect.top + 2);
      if (top + TOGGLE_SIZE > rect.bottom - 2) top = Math.round(rect.bottom - 2 - TOGGLE_SIZE);
      if (rect.height < TOGGLE_SIZE) top = Math.round(rect.top + (rect.height - TOGGLE_SIZE) / 2);

      ensureEditorReserve(bar, left);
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

    // Пункт настроек в меню аватарки Twitch.
    try {
      injectMenuItem();
    } catch (_) {}
    userMenuOpen = isUserMenuOpen();
    try {
      chatSettingsOpen = isChatSettingsOpen();
    } catch (_) {
      chatSettingsOpen = false;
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
    } else if (inputEl) {
      const nextBar = pickBar(inputEl);
      if (nextBar && nextBar !== barEl) {
        barEl = nextBar;
        lastBarForLook = null;
        lastOverlayBox = '';
        lastTogglePos = '';
      }
    }

    if (!inputEl) barEl = null;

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
