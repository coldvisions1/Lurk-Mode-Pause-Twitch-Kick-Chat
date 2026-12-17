importScripts('i18n.js');

const { I18N, normalizeLang, STORAGE_KEY, LANG_KEY, DEFAULT_LANG } = self.__cgI18n;

let currentLang = DEFAULT_LANG;

function updateTitle() {
  try {
    const strings = I18N[normalizeLang(currentLang)] || I18N[DEFAULT_LANG];
    chrome.action.setTitle({ title: strings.actionTitle });
  } catch (_) {}
}

function updateBadge(blocked) {
  try {
    chrome.action.setBadgeText({ text: blocked ? 'OFF' : '' });
    if (blocked) {
      chrome.action.setBadgeBackgroundColor({ color: '#e11d48' });
      if (chrome.action.setBadgeTextColor) {
        chrome.action.setBadgeTextColor({ color: '#ffffff' });
      }
    }
  } catch (_) {}
}

async function syncFromStorage() {
  try {
    const res = await chrome.storage.local.get({ [STORAGE_KEY]: false, [LANG_KEY]: DEFAULT_LANG });
    currentLang = normalizeLang(res[LANG_KEY]);
    updateTitle();
    updateBadge(!!res[STORAGE_KEY]);
  } catch (_) {}
}

chrome.runtime.onInstalled.addListener(syncFromStorage);
chrome.runtime.onStartup.addListener(syncFromStorage);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes[LANG_KEY]) {
    currentLang = normalizeLang(changes[LANG_KEY].newValue);
    updateTitle();
  }
  if (changes[STORAGE_KEY]) {
    updateBadge(!!changes[STORAGE_KEY].newValue);
  }
});

syncFromStorage();
