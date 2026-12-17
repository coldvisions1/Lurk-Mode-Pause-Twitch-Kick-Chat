(() => {
  'use strict';

  const { normalizeLang, stringsFor, STORAGE_KEY, LANG_KEY, DEFAULT_LANG } = window.__cgI18n;

  const el = {
    body: document.body,
    brandSub: document.getElementById('brandSub'),
    statusIcon: document.getElementById('statusIcon'),
    statusPill: document.getElementById('statusPill'),
    statusTitle: document.getElementById('statusTitle'),
    statusText: document.getElementById('statusText'),
    actionsGroup: document.getElementById('actionsGroup'),
    blockBtn: document.getElementById('blockBtn'),
    blockTitle: document.getElementById('blockTitle'),
    blockSub: document.getElementById('blockSub'),
    allowBtn: document.getElementById('allowBtn'),
    allowTitle: document.getElementById('allowTitle'),
    allowSub: document.getElementById('allowSub'),
    anonRow: document.getElementById('anonRow'),
    anonTitle: document.getElementById('anonTitle'),
    anonTag: document.getElementById('anonTag'),
    anonDesc: document.getElementById('anonDesc'),
    footerText: document.getElementById('footerText'),
    langSwitch: document.getElementById('langSwitch'),
    langBtns: Array.from(document.querySelectorAll('.lang-btn')),
  };

  let blocked = false;
  let lang = DEFAULT_LANG;
  let rendered = false;
  let bumpTimer = null;

  function applyLanguage() {
    const strings = stringsFor(lang);
    document.documentElement.lang = lang;
    el.brandSub.textContent = strings.popupSubtitle;
    el.actionsGroup.setAttribute('aria-label', strings.actionsAria);
    el.blockTitle.textContent = strings.blockTitle;
    el.blockSub.textContent = strings.blockSub;
    el.allowTitle.textContent = strings.allowTitle;
    el.allowSub.textContent = strings.allowSub;
    el.anonRow.setAttribute('aria-label', strings.anonTitle);
    el.anonTitle.textContent = strings.anonTitle;
    el.anonTag.textContent = strings.anonTag;
    el.anonDesc.textContent = strings.popupAnonDesc;
    el.footerText.innerHTML = strings.popupFooter;
    el.langSwitch.setAttribute('aria-label', strings.langAria);
    for (const btn of el.langBtns) {
      const btnLang = normalizeLang(btn.dataset.lang);
      const active = btnLang === lang;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
      const label = btnLang === 'ru' ? strings.langRu : strings.langEn;
      btn.title = label;
      btn.setAttribute('aria-label', label);
    }
  }

  function render(animate) {
    el.body.dataset.state = blocked ? 'blocked' : 'allowed';
    applyLanguage();

    const strings = stringsFor(lang);
    el.statusPill.textContent = blocked ? strings.pillBlocked : strings.pillAllowed;
    el.statusTitle.textContent = blocked ? strings.titleBlocked : strings.titleAllowed;
    el.statusText.textContent = blocked ? strings.popupTextBlocked : strings.popupTextAllowed;

    el.blockBtn.classList.toggle('is-active', blocked);
    el.allowBtn.classList.toggle('is-active', !blocked);
    el.blockBtn.setAttribute('aria-pressed', String(blocked));
    el.allowBtn.setAttribute('aria-pressed', String(!blocked));

    el.anonRow.dataset.on = blocked ? 'true' : 'false';

    if (animate && rendered) {
      el.statusIcon.classList.remove('bump');
      // Перезапуск CSS-анимации.
      void el.statusIcon.offsetWidth;
      el.statusIcon.classList.add('bump');
      clearTimeout(bumpTimer);
      bumpTimer = setTimeout(() => {
        el.statusIcon.classList.remove('bump');
      }, 380);
    }

    rendered = true;
    el.body.classList.add('ready');
  }

  function persist(value) {
    try {
      chrome.storage.local.set({ [STORAGE_KEY]: value }).catch(() => {});
    } catch (_) {}
  }

  function persistLang(value) {
    try {
      chrome.storage.local.set({ [LANG_KEY]: value }).catch(() => {});
    } catch (_) {}
  }

  function setBlocked(value) {
    const next = !!value;
    if (next === blocked) return;
    blocked = next;
    render(true);
    persist(blocked);
  }

  function setLang(value) {
    const next = normalizeLang(value);
    if (next === lang) return;
    lang = next;
    render(false);
    persistLang(lang);
  }

  el.blockBtn.addEventListener('click', () => setBlocked(true));
  el.allowBtn.addEventListener('click', () => setBlocked(false));
  for (const btn of el.langBtns) {
    btn.addEventListener('click', () => setLang(btn.dataset.lang));
  }

  try {
    chrome.storage.local
      .get({ [STORAGE_KEY]: false, [LANG_KEY]: DEFAULT_LANG })
      .then((res) => {
        blocked = !!res[STORAGE_KEY];
        lang = normalizeLang(res[LANG_KEY]);
        render(false);
      })
      .catch(() => {
        render(false);
      });
  } catch (_) {
    render(false);
  }

  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      let dirty = false;
      let animate = false;
      if (changes[LANG_KEY]) {
        const nextLang = normalizeLang(changes[LANG_KEY].newValue);
        if (nextLang !== lang) {
          lang = nextLang;
          dirty = true;
        }
      }
      if (changes[STORAGE_KEY]) {
        const next = !!changes[STORAGE_KEY].newValue;
        if (next !== blocked) {
          blocked = next;
          dirty = true;
          animate = true;
        }
      }
      if (dirty) render(animate);
    });
  } catch (_) {}
})();
