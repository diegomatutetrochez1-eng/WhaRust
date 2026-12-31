# WhaRust

Cliente de escritorio para WhatsApp Web hecho con Rust y Tauri v2. Carga `https://web.whatsapp.com/` en el webview del sistema (WebView2 en Windows) y añade bandeja, notificaciones nativas, varias cuentas, bloqueo con contraseña, descargas y actualizaciones.

Licencia MIT. Solo se publica para Windows; el código de Linux y macOS se conserva y `check.yml` lo sigue compilando.

## Identidad

| Dato | Valor | Dónde se define |
|---|---|---|
| Nombre visible | `WhaRust` | `productName` en `src-tauri/tauri.conf.json`, y textos en el código |
| Identificador | `com.diegomatute.wharust` | `identifier` en `tauri.conf.json` |
| Ejecutable / crate | `wharust.exe` / `wharust`, `wharust_lib` | `src-tauri/Cargo.toml` |
| Versión | la misma en los dos archivos | `Cargo.toml` y `tauri.conf.json` |
| Repo de actualizaciones | `diegomatutetrochez1-eng/WhaRust` | `REPO` y `ASSET_PREFIX` en `src-tauri/src/updater.rs` |

- **No cambies el identificador** sin una migración: decide las carpetas de datos, la instancia única y el AUMID de las notificaciones, así que cambiarlo cierra la sesión de WhatsApp.
- El segundo segmento del identificador (`diegomatute`) es el editor que muestran los instaladores.
- Conserva `LICENSE` completo, con todos sus avisos de copyright: la licencia MIT lo exige. Los instaladores lo incluyen (`bundle.resources`).
- Los `#123` de los comentarios son referencias históricas, no issues de este repo.

## Datos en Windows

| Ruta | Contenido |
|---|---|
| `%APPDATA%\com.diegomatute.wharust\` | `settings.json`, `accounts.json`, `app-lock.json`, `update-state.json`, `deleted-messages.json`, estado de ventanas |
| `%APPDATA%\com.diegomatute.wharust\profiles\<id>\` | Perfil WebView2 de cada cuenta adicional |
| `%APPDATA%\com.diegomatute.wharust\management\` | Perfil WebView2 de las páginas propias (ajustes, shell) |
| `%LOCALAPPDATA%\com.diegomatute.wharust\` | Perfil WebView2 de la cuenta `default` e iconos de notificación |
| `%LOCALAPPDATA%\WhaRust\logs\wharust.log` | Registro de la sesión actual (el anterior, en `wharust.previous.log`) |

Las rutas salen de `app.path()` (identificador), salvo la del registro, que está fija en `dlog.rs`. El registro nunca debe contener mensajes, nombres ni archivos.

## Arquitectura

```
WhatsApp Web (origen remoto, webview wa-<cuenta>)
   │  scripts inyectados: src-tauri/resources/*.js
   │  invoke(): solo los comandos de capabilities/main-remote.json
   ▼
Núcleo Rust (src-tauri/src) ──► bandeja, toasts, descargas, bloqueo, actualizador
   ▲
   │  invoke(): capabilities/settings.json, lock.json, shell.json
Páginas locales (settings-ui: ajustes, bloqueo, shell)
```

No hay framework ni empaquetador de frontend: `settings-ui/` es HTML/CSS/JS plano servido como `frontendDist`, con `window.__TAURI__`.

### Rust (`src-tauri/src/`)

- **Arranque**: `main.rs` llama a `lib.rs::run()`, que registra los plugins (single-instance va primero), los comandos y el `setup`: ajustes, registro, AUMID, reinicio pendiente del bloqueo, cuentas, ventana inicial, bandeja y actualizador. Las demás cuentas se crean más tarde (`open_deferred_accounts`).
- **Ventanas**: `window.rs` construye los webviews, inyecta los scripts, y gestiona navegación, permisos y arrastrar archivos. `sessions.rs` aloja todas las cuentas en una sola ventana (siempre en Windows), con separar/acoplar y suspensión por inactividad.
- **Cuentas y ajustes**: `accounts.rs`, `settings.rs`, `accountphoto.rs`, `appicon.rs`, `theme.rs`, `appearance.rs`, `proxy.rs`. Todo se guarda con `jsonfile.rs` (escritura atómica y copia `.bak`).
- **IPC**: `commands.rs` (ajustes, cuentas, bloqueo, actualizaciones), `integration.rs` (adaptador del encabezado de WhatsApp) y `clipboard.rs`.
- **Notificaciones**: `notify.rs` decide y entrega; `native_icon.rs`, `notif_icon.rs`, `sound.rs`, `aumid.rs`, `unread.rs`, `badge.rs` y `tray.rs` lo completan.
- **Bloqueo**: `applock.rs` (configuración, Argon2id), `lock.rs` (estado, ventana, límite de intentos) y `biometric/` (Windows Hello, Touch ID, polkit). Protege el acceso a las ventanas; no cifra los datos.
- **Actualizaciones**: `updater.rs` (motor sin tipos de Tauri) y `update_service.rs` (programación e interfaz). Solo instala archivos cuyo SHA-256 figure en `SHA256SUMS`.
- **Resto**: `downloads.rs`, `links.rs` (`whatsapp://`, `wa.me`), `opener.rs`, `issues.rs`, `i18n.rs`, `memory.rs`, `ui_health.rs`, `accent.rs`, `dlog.rs`.
- **Solo Linux**: `gpu.rs`, `decorations.rs`. **Solo macOS**: `menubar.rs`, `keys.rs`, `scrollbars.rs`.
- **`smoke.rs`**: prueba nativa de Windows, solo en debug, con `WHARUST_SMOKE=1` y un identificador aislado.

### Scripts inyectados (`src-tauri/resources/`)

`bridge.js` (notificaciones, no leídos, descargas, archivos soltados), `integration.js` (selector de cuentas y engranaje), `privacy.js` (difuminado), `appearance.js` (tema visual), `peek.js` (vista previa de chats), `keep-deleted.js` (antieliminación), `status-save.js` (guardar estados), `sidebar-resize.js`, `upsell.js`, `suppress-web-notification-sounds.js` y `media.js` (solo Linux). Rust y JavaScript se comunican con globales `window.__wharust*`: renómbralos siempre en ambos lados.

### Temas visuales

Tres ajustes globales, válidos para todas las cuentas: `chat_theme` (`original`, `amoled`, `minimal`, `midnight`), `accent_color` (`#rrggbb`, o vacío para el del tema) y `font_scale` (80 a 140 %).

- `appearance.rs` genera el CSS y `resources/appearance.js` lo pone en la página. Al crear el webview va en el script inicial; al cambiar un ajuste, `window::apply_appearance` lo envía a las cuentas abiertas.
- El CSS redefine las variables de WhatsApp (`--WDS-*` y las antiguas sin prefijo), nunca sus clases, que cambian en cada versión. Si WhatsApp renombra una variable, esa parte vuelve a su color original.
- Con todo por defecto no se inyecta CSS. Solo llegan a la página constantes y valores saneados: no pases texto libre de los ajustes.
- Los presets fuerzan el tema nativo oscuro. Los tonos derivados del acento se ajustan por contraste, y una prueba lo comprueba.
- **Preset nuevo**: añádelo a `PRESETS`, a `settings-ui/index.html` (tarjeta con `data-accent`), a `style.css` (vista previa) y a `i18n.js`.

### Vista previa de chats

`resources/peek.js` muestra una tarjeta con los últimos mensajes al dejar el cursor sobre un chat. Ajustes: `chat_peek` y `chat_peek_ms` (300 a 2000); `window::apply_peek` los envía a las cuentas abiertas.

- **No debe dejar rastro**: no abre el chat, no lo marca como leído, no escribe en la base y no usa la red. Por eso solo llama a `getMessageTable().between(…)` y a `messageFromDbRow`, que extrae el texto sobre una copia de la fila. `msgFindBefore`, `queryChatVisibleMessageHelper` y `loadEarlierMsgs` sí escriben o piden historial: no los uses.
- Depende de módulos internos de WhatsApp (`WAWebSchemaMessage`, `WAWebDBMessageUtils`, `WAWebDBMessageSerialization`, `WAWebCollections`, `WAWebChatGetters`) y de la propiedad `chat` de React en cada fila. Si cambian, la tarjeta no aparece y el registro lo indica con `peek:`.
- No se muestra en chats bloqueados, en canales ni con el desenfoque de privacidad activo.

### Mensajes eliminados y estados

`resources/keep-deleted.js` (`keep_deleted`) y `resources/status-save.js` (`status_save`); `window::apply_keep` envía los cambios.

- **Antieliminación**: WhatsApp ya guarda lo recibido, cifrado, en el perfil de la cuenta. El script envuelve `window.__d` y descarta la orden de borrado donde se aplicaría: `WAWebDBProcessRevokeMsgs` (base de datos), `WAWebGetMsgUpdatesActionsUtils` (chat abierto) y `WAWebStatusCollection.handleUpdate` (estados). Va después de `upsell.js`, que usa la misma técnica, y se encadena a él.
- `deleted.rs` guarda en `deleted-messages.json` solo el identificador de cada mensaje y si lo borró un administrador. No guardes ahí textos, nombres ni números: el archivo no está cifrado.
- **Se aplican como siempre** los borrados propios, los de canales, los que WhatsApp rechazaría y los de medios de una sola vez. Estos últimos no se conservan ni se pueden guardar: quien los envía cuenta con ello. No añadas esa función.
- Ante cualquier duda o error, el borrado se aplica. El registro lo indica con `keep:`.
- **Guardar estado** toma la foto o el vídeo en pantalla y usa la descarga normal (`downloads.rs`). Si el vídeo se está transmitiendo, recurre a `WAWebFileSaver`.

### Ventanas (etiquetas)

`main` (ventana principal), `wa-<id>` (webview de cada cuenta), `detached-*` (cuenta separada), `shell-*` (controles locales), `lock` (bloqueo) y `settings` (ajustes). Las capabilities se asignan por etiqueta.

## Reglas al modificar

- **La página de WhatsApp no es de confianza.** No le des comandos de cuentas, ajustes ni contraseñas. Los comandos sensibles comprueban además en Rust el origen (`is_remote`) y el bloqueo (`require_unlocked`).
- **Comando nuevo**: regístralo en `lib.rs`, en `build.rs`, en el archivo de `capabilities/` que corresponda y en `ipc_acl_tests.rs`.
- **Texto visible**: se escribe en portugués (idioma fuente) y se traduce. Rust usa `tr("…")` con su entrada en `i18n.rs`; las páginas usan `settings-ui/i18n.js`. Idiomas: `pt-BR`, `en`, `es`, `ar`, `id`, `tr`. Una prueba falla si falta el inglés.
- **Código de un solo sistema**: protégelo con `cfg`, porque clippy trata el código muerto como error en los tres sistemas.
- **`src-tauri/windows/installer.nsi`** es la plantilla de Tauri con dos cambios; lee `src-tauri/windows/README.md` antes de actualizar el CLI.
- **Dependencias fijadas**: `tauri`, `webview2-com` y `windows` deben coincidir con las versiones que usa `wry`.

## Comandos

Requiere Rust estable, Visual Studio C++ Build Tools y `cargo install tauri-cli --version "^2.0" --locked`.

```powershell
cargo tauri dev      # desarrollo
cargo tauri build    # .exe, NSIS y MSI en src-tauri\target\release\
```

Comprobaciones, las mismas que `check.yml` (los comandos de cargo, desde `src-tauri`):

```powershell
cargo fmt --check
cargo clippy --locked -- -D warnings
cargo test --locked
```

Las pruebas JavaScript no tienen dependencias: `node <archivo>.test.mjs`, o `node --test` para `privacy`, `appearance`, `peek`, `keep-deleted`, `status-save`, `sidebar-resize`, `upsell`, `media-audio` y `tests/`. La lista completa está en `check.yml`. `scripts/test-ui.ps1`, `test-shell.ps1` y `test-adapter.ps1` prueban la interfaz con Playwright.

Antes de probar una compilación, cierra WhaRust desde la bandeja: solo se ejecuta una instancia y cerrar la ventana la deja abierta.

## Workflows (`.github/workflows/`)

| Archivo | Cuándo | Qué hace |
|---|---|---|
| `check.yml` | push y pull request | fmt, clippy, compilación y pruebas en Windows, Linux y macOS |
| `release.yml` | push de un tag `v*`, o manual | Compila y publica los instaladores de Windows |
| `smoke-windows.yml` | manual | Instala una versión publicada y la prueba hasta el QR |
| `flatpak.yml` | manual | Compila el Flatpak; no se publica |

### Publicar una versión

1. Sube la versión en `Cargo.toml` y `tauri.conf.json` y ejecuta `cargo check` para actualizar `Cargo.lock`.
2. Opcional: escribe las notas en `docs/release-notes/v<versión>.md`.
3. Haz commit y después `git tag v<versión>` y `git push origin master v<versión>`.

El workflow falla si el tag no coincide con la versión. Publica `*_x64_en-US.msi`, `*_x64-setup.exe`, `*_x64-setup-offline.exe` (incluye WebView2), `*_arm64-setup.exe` y `SHA256SUMS`. No cambies esos nombres: el actualizador los busca. Los instaladores no están firmados.
