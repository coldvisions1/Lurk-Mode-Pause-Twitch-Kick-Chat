<p align="center">
  <img src="screenshots/icon-128.png" width="96" height="96" alt="Lurk Mode icon">
</p>

# Lurk Mode: Pause Twitch & Kick Chat

**English** | [Русский](#русский)

<p align="center">
  <img src="screenshots/promo-1400x560.png" width="100%" alt="Lurk Mode — stop typing, just watch. Chat pause for Twitch and Kick">
</p>

Lurk Mode: Pause Chat on Twitch & Kick

Self-ban from sending messages in Twitch and Kick chats. Perfect when you're tired of chatting and just want to watch a stream in peace.

If you're tired and want a break from chatting on Twitch or Kick, this extension is perfect for you.
Sometimes you just want to relax with your favorite stream in the background, but you feel the urge to jump into a chat argument or say something you might regret. This extension blocks the chat input box on Twitch and Kick, helping you take a breather and switch to a peaceful lurk mode.

**How it works:**

- **One-click activation:** Turn on the block whenever you feel like taking a break from chat.
- **No accidental messages:** The input box is locked, saving you from impulsive comments and arguments.
- **Dual-platform support:** Works seamlessly on both Twitch and Kick.
- **Full focus on content:** You can still read the chat, so you won't miss anything, without wasting energy on typing.

Enjoy watching streams and save your nerves!

The interface is available in **English** (default) and **Russian** — switch languages with the small flag buttons under the footer in the popup or in the settings window on Twitch and Kick. The choice is saved and synced across the popup, both modals and all tabs.

## Screenshots

| Twitch | Kick |
| :---: | :---: |
| [![Take a break from Twitch chat](screenshots/twitch.png)](screenshots/twitch.png) | [![Works on Kick too](screenshots/kick.png)](screenshots/kick.png) |
| [![Settings right where you chat](screenshots/settings-menu.png)](screenshots/settings-menu.png) | [![No more messages you'll regret](screenshots/blocked-chat.png)](screenshots/blocked-chat.png) |

<p align="center">
  <img src="screenshots/promo-440x280.png" width="440" alt="Lurk Mode — chat pause for Twitch and Kick">
</p>

## Features

- **Read-only chat.** The input box is covered by a neat "Chat blocked" overlay, and the send button is hidden — a pulsing lock button takes its place. Typing is blocked on several levels: `inert` on the input panel, interception of keyboard/paste/click events, and blurring the field. On Kick, `fetch`, `XMLHttpRequest`, `navigator.sendBeacon` and `WebSocket.send` are also intercepted: while the block is on, message-sending requests are dropped and never reach Kick's servers.
- **Lock button right in the input bar.**
  - When the block is off — a small icon button inside the input box: purple on Twitch, to the left of the Bits/Cheer and emote buttons; green on Kick (`#53fc18`), to the left of the emote button. On Kick the input placeholder is shortened to "Send a mes..." / "Отправить соо..." and truncated with an ellipsis so the button never overlaps the text. Clicking it turns the block on.
  - When the block is on — a lock pill takes the place of the send button: on Twitch the "Chat" button (bottom right, next to the chat settings gear), on Kick the "Chat" button in the same spot. Clicking it returns to normal mode.
  On narrow input boxes the overlay label is hidden automatically.
- **Settings in the avatar menu.** In the account dropdown menu, right after "Settings", a **"Lurk Mode settings"** item appears with a lock icon. It opens the settings window right on the page — with the same status card, "Block" / "Allow" buttons and "Anonymous chat" switch as in the popup. Twitch uses the purple theme, Kick uses a dark-green theme in Kick's brand style. On Kick both avatar-menu variants (Radix DropdownMenu and Popover in the new navigation) are supported. When the block is on, the menu item shows a red dot. The window closes via the close button, a backdrop click or `Esc`. The overlay and the lock button in the input bar hide whenever they would cover a menu or panel: on Twitch — while the avatar menu or the chat-settings balloon (the gear button, including nested pages like "Chat appearance") is open; on Kick — while Kick's chat-settings panel (the gear button) or another chat panel / site dialog is open, or when the avatar menu overlaps the input bar. In Kick's new design the avatar menu opens above the input, so the "Chat blocked" overlay stays visible.
- **Local chat notice.** When the block is turned on or off, a semi-transparent line from the pseudo-user **Lurk Mode** appears in the chat feed (only you can see it) — in the same calm style as the native "Welcome to chat" message:
  - Twitch: `[Anonymous chat] Block is on — chat is connected anonymously, posting is disabled.` / `[Anonymous chat] Block is off — normal chat mode, you can post again.`
  - Kick: `[Anonymous chat] Block is on — sending messages is blocked, chat is read-only.` / `[Anonymous chat] Block is off — normal chat mode, you can post again.`
  With the interface set to Russian, the notices are shown in Russian. On Twitch the notice is rendered by the native chat UI (via a synthetic IRC `PRIVMSG` that is never sent anywhere); on Kick via a synthetic `ChatMessageEvent` push into the realtime channel `chatrooms.<id>.v2`. If native rendering doesn't work, the extension draws the line in the chat DOM itself and removes it once the native line appears.
- **Extension popup.** A large status card, two "Block" / "Allow" buttons, an anonymous-chat indicator, and language buttons; texts are shared by Twitch and Kick.
- **Anonymous chat (automatic while blocked).**
  - Twitch: the chat `WebSocket` is patched before its scripts load: `PASS oauth:…` is replaced with `PASS SCHMOOPIIE`, `NICK …` with `NICK justinfanXXXXX`, and outgoing `PRIVMSG` frames are dropped. Chat stays readable, but you don't appear in the viewer list and can't send messages.
  - Kick: chat remains readable as usual (guest realtime token), but sending is fully blocked at the request level — the tab works in read-only mode.
- **Sync.** The state is stored in `chrome.storage.local` (key `chatBlocked`) and shared across all Twitch and Kick tabs, the avatar menu and the popup; changes apply instantly without reloading the page (on Twitch the chat socket reconnects automatically). The interface language is stored in the same storage under `uiLang` (`en` / `ru`).
- **Icon badge.** While the block is on, the extension icon shows a red `OFF` badge.

## Download and install

**Ready-to-install build:** [`dist/lurk-mode-v1.2.zip`](dist/lurk-mode-v1.2.zip) — or grab the latest ZIP from [Releases](../../releases/latest).

1. Download the ZIP and unpack it into any folder.
2. Open `chrome://extensions/`.
3. Enable **Developer mode** (toggle in the top right).
4. Click **Load unpacked** and select the unpacked folder (the one containing `manifest.json`).
5. Open or refresh a `twitch.tv` or `kick.com` tab.

The whole source code is in this repository, and `manifest.json` lives in the repository root — so you can also clone the repo (or download its source ZIP) and load it via **Load unpacked** directly, without building anything.

## Build

There is no transpiling step: the extension is plain JavaScript and the build simply packages the runtime files.

```powershell
pwsh ./build.ps1
# or on Windows PowerShell 5.1:
powershell -NoProfile -ExecutionPolicy Bypass -File .\build.ps1
```

The script checks that every file referenced by `manifest.json` is included, writes `dist/lurk-mode-v<version>.zip` with `manifest.json` at the archive root, and prints the SHA-256 of the archive.

The same script runs in GitHub Actions (`.github/workflows/build.yml`):

- every push and pull request builds the ZIP and uploads it as the `lurk-mode-extension` workflow artifact;
- pushing a `v*` tag (for example `git tag v1.2 && git push origin v1.2`) publishes a GitHub Release with the ZIP attached.

## Changelog

### v1.2

- Twitch: the chat-settings menu (the gear button at the bottom of chat) is no longer covered by the "Chat blocked" overlay — the overlay and the lock button hide while the chat-settings balloon is open (including nested pages such as "Chat appearance") and return as soon as it closes.

### v1.1

- Adapted the Kick integration to Kick's updated chat design: while the block is on, the unlock button now takes the place of the send button at the right edge of the input row instead of sliding off-screen.
- Clicking the gear (chat settings) or opening another Kick chat panel / site dialog no longer gets covered by the "Chat blocked" overlay — the overlay and lock button hide while those panels are open. In the new Kick design the chat-settings panel is a non-modal `role="dialog"` anchored over the chat footer, which is now detected.
- The Kick avatar menu no longer makes the overlay disappear: it opens above the input bar and doesn't intersect it, so the overlay and lock button stay visible. They hide only if the open menu actually overlaps the chat input area (for example in a very short window). Tooltips and hover cards don't affect the overlay.

## Usage

- Click the lock button in the message input box, open "Lurk Mode settings" in the avatar menu, or click "Block" in the extension popup.
- To be able to post again — click the green lock, "Allow" in the settings window/popup, or "Allow chat".
- On Twitch, switching the mode reconnects chat (usually 1–3 seconds); after reconnecting, the notice from Lurk Mode appears in chat. If chat doesn't reconnect on its own — just refresh the page, the state is kept. On Kick everything applies instantly.
- To change the interface language, click the **rus** or **eng** button under the footer (in the popup or in the settings window on Twitch/Kick). The choice is saved for all tabs.

## Files

| File | Purpose |
| --- | --- |
| `manifest.json` | Manifest V3, content script wiring for Twitch and Kick |
| `i18n.js` | Shared localization dictionary (English / Russian), loaded before every script |
| `inject.js` | Twitch, MAIN world, `document_start`: `WebSocket` patch for anonymous IRC connection and local chat notices |
| `content.js` | Twitch, ISOLATED world: overlay, lock button, input blocking, avatar-menu item, settings window, notice fallback, state sync, language switcher |
| `kick-inject.js` | Kick, MAIN world, `document_start`: message-send blocking (`fetch`, XHR, `sendBeacon`, `WebSocket.send`), realtime socket patch and local chat notices on Kick |
| `kick-content.js` | Kick, ISOLATED world: overlay and lock button in Kick's green style, input blocking, input placeholder shortening, avatar-menu item, settings window, notice fallback, state sync, language switcher |
| `popup.html` / `popup.css` / `popup.js` | Extension popup |
| `background.js` | Service worker: `OFF` badge on the icon, localized toolbar tooltip |
| `icons/` | Icons 16/32/48/128 px |
| `screenshots/` | Promo images and screenshots used in this README and store listings |
| `build.ps1` | Build script: validates `manifest.json` references and packs the runtime files into `dist/lurk-mode-v<version>.zip` |
| `.github/workflows/build.yml` | GitHub Actions: builds the ZIP artifact on push/PR and publishes a GitHub Release on `v*` tags |
| `dist/lurk-mode-v1.2.zip` | Prebuilt extension package ready to unpack and load in Chrome |

## Notes

- Twitch: the extension runs on `https://www.twitch.tv/*` (including popout chat and embedded chat). Kick: on `https://kick.com/*` and `https://www.kick.com/*`.
- Send blocking on Kick only applies while the block is on and only to message-sending requests: `POST /api/v2/messages/send/{chatroomId}` and `POST https://web.kick.com/api/v1/channels/{channelId}/chat/messages` (including `/reply`). Reading chat, GET requests and other Kick features are untouched.
- Twitch and Kick markup can change: input field, panel, send button and menu lookups use fallback selectors (Twitch: `.chat-wysiwyg-input-box`, `.chat-input__textarea`, `[data-a-target="chat-send-button"]`, etc.; Kick: `#chat-input-wrapper`, `[data-testid="chat-input"]`, `#send-message-button`, `#chatroom-messages`, both avatar-menu variants).
- On Kick, "anonymous mode" means reading chat without being able to send: your Kick account stays in the UI, but outgoing messages don't go out.
- The chat notice exists only locally: it's never sent to Twitch or Kick and is invisible to other viewers.

---

# Русский

Lurk Mode: Пауза в чате Twitch и Kick

Самозапрет на сообщения в чате Twitch и Kick. Идеально, если устал от общения и хочешь просто спокойно посмотреть стрим.

Если ты устал и хочешь отдохнуть от общения на Twitch или Kick, это расширение отлично тебе подойдет.
Иногда хочется просто расслабиться на фоне любимого стрима, но рука сама тянется ввязаться в спор в чате или написать лишнее. Расширение блокирует поле ввода сообщений на Twitch и Kick, помогая тебе взять паузу и перейти в спокойный режим зрителя (lurk mode).

**Как это работает:**

- **Включается в один клик:** активируй блокировку, когда чувствуешь, что пора отдохнуть от чата.
- **Никаких случайных сообщений:** поле ввода блокируется, спасая от импульсивных комментариев и ссор.
- **Поддержка двух платформ:** работает одновременно на Twitch и Kick.
- **Полный фокус на контенте:** ты по-прежнему видишь чат, но больше не тратишь энергию на переписки.

Смотри стримы с удовольствием и береги нервы!

## Установка

1. Скачай [`dist/lurk-mode-v1.2.zip`](dist/lurk-mode-v1.2.zip) или ZIP со страницы [Releases](../../releases/latest).
2. Распакуй архив в любую папку.
3. Открой `chrome://extensions/` и включи **Режим разработчика**.
4. Нажми **Загрузить распакованное расширение** и выбери папку, где лежит `manifest.json`.
5. Открой или обнови вкладку `twitch.tv` или `kick.com`.

Интерфейс расширения работает на русском и английском: язык переключается кнопками **rus** / **eng** под футером в попапе и в окне настроек. Состояние блокировки общее для Twitch и Kick и синхронизируется между всеми вкладками.

## История изменений

### v1.2

- Twitch: меню настроек чата (кнопка-шестерёнка внизу чата) больше не перекрывается плашкой «Чат заблокирован» — пока открыт balloon настроек (включая вложенные страницы вроде «Внешний вид чата»), оверлей и кнопка-замок скрыты и возвращаются сразу после закрытия меню.

### v1.1

- Расширение адаптировано к обновлённому дизайну чата Kick: при активной блокировке кнопка разблокировки теперь встаёт на место кнопки отправки у правого края строки ввода и больше не уезжает за экран.
- Клик по шестерёнке (настройки чата) и другие панели/окна Kick больше не перекрываются плашкой «Чат заблокирован» — пока они открыты, оверлей и кнопка-замок скрываются. В новом дизайне Kick панель настроек чата — это немодальный `role="dialog"`, прижатый к футеру чата; теперь он определяется корректно.
- Меню аватарки Kick больше не заставляет плашку пропадать: в новом дизайне оно открывается выше поля ввода и не пересекает его, поэтому оверлей и кнопка-замок остаются на месте. Они скрываются, только если открытое меню реально перекрывает область ввода (например, в очень низком окне). Тултипы и hover-карточки на видимость плашки не влияют.
