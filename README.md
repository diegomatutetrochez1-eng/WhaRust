<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" width="112" alt="Icono de WhaRust">
</p>

<h1 align="center">WhaRust</h1>

<p align="center">
  <b>Cliente de escritorio ligero para WhatsApp Web en Windows, hecho con Rust y Tauri v2.</b><br>
  Temas visuales, vista previa de chats, antieliminación, descarga de estados y varias cuentas a la vez.
</p>

<p align="center">
  <a href="https://github.com/diegomatutetrochez1-eng/WhaRust/actions/workflows/check.yml"><img src="https://github.com/diegomatutetrochez1-eng/WhaRust/actions/workflows/check.yml/badge.svg" alt="Estado de las comprobaciones"></a>
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-0078D4" alt="Windows 10 y 11">
  <img src="https://img.shields.io/badge/Rust%20%2B%20Tauri%20v2-CE422B" alt="Rust y Tauri v2">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licencia-MIT-21c063" alt="Licencia MIT"></a>
</p>

![WhaRust con WhatsApp Web abierto](docs/media/principal.png)

> **Proyecto no oficial.** WhaRust no está afiliado a WhatsApp ni a Meta. Muestra la página `web.whatsapp.com` en el webview del sistema.

## Contenido

- [Funciones](#funciones)
- [Capturas](#capturas)
- [Instalación](#instalación)
- [Primeros pasos](#primeros-pasos)
- [Preguntas frecuentes](#preguntas-frecuentes)
- [Privacidad](#privacidad)
- [Limitaciones](#limitaciones)
- [Desarrollo](#desarrollo)
- [Contribuidores y tecnologías](#contribuidores-y-tecnologías)
- [Licencia](#licencia)

## Funciones

### Aspecto

- **Temas visuales**: Original, AMOLED negro puro, Dark Minimal y Azul nocturno.
- **Color de acento** a tu elección y **tamaño de letra** del 80 al 140 %.
- **Icono propio**, tamaño de la página y ancho de la lista de chats.

### Chats y estados

- **Vista previa de chats**: deja el cursor sobre un chat y aparece una tarjeta con los últimos mensajes, sin abrirlo ni marcarlo como leído.
- **Antieliminación**: si alguien borra un mensaje o un estado, sigue en su sitio con la etiqueta «Eliminado por el remitente».
- **Guardar estado**: un botón en el visor guarda la foto o el vídeo en tu carpeta de descargas.
- **Desenfoque de privacidad**: oculta mensajes, nombres y fotos. Se configura con `Ctrl+Mayús+P`.

### Escritorio

- **Varias cuentas** a la vez, cada una con su sesión aislada.
- **Bloqueo** con contraseña o Windows Hello.
- **Notificaciones nativas**, contador de no leídos, volumen propio y horario de no molestar.
- **Bandeja del sistema**, inicio con Windows y atajo global para mostrar u ocultar la ventana.
- **Descargas** con carpeta propia y extracción opcional de los ZIP.
- **Proxy** SOCKS5 o HTTP.
- **Actualizaciones** desde los Releases de este repositorio, comprobadas con SHA-256.
- **Seis idiomas**: español, inglés, portugués, árabe, indonesio y turco.

## Capturas

Las capturas de la aplicación son reales. Los chats se han difuminado para proteger la privacidad.

### Temas

| AMOLED negro puro | Dark Minimal | Azul nocturno |
|---|---|---|
| ![Tema AMOLED](docs/media/tema-amoled.png) | ![Tema Dark Minimal](docs/media/tema-minimal.png) | ![Tema Azul nocturno](docs/media/tema-azul.png) |

### Ajustes

| Temas, color y letra | Vista previa, antieliminación y estados |
|---|---|
| ![Ajustes de apariencia de WhaRust](docs/media/ajustes.png) | ![Interruptores de vista previa, mensajes eliminados y estados](docs/media/ajustes-chats.png) |

### Vista previa, antieliminación y estados

Estas tres imágenes son demostraciones con contactos y mensajes inventados.

| Vista previa de un chat | Mensaje eliminado | Guardar estado |
|---|---|---|
| ![Tarjeta con los últimos mensajes de un chat](docs/media/vista-previa.png) | ![Mensajes con la etiqueta Eliminado por el remitente](docs/media/eliminado.png) | ![Botón Guardar estado en el visor](docs/media/guardar-estado.png) |

## Instalación

Necesitas Windows 10 u 11 con WebView2, que Windows 11 ya incluye.

### Con instalador

Los instaladores (`.exe` y `.msi`) se publican en [Releases](https://github.com/diegomatutetrochez1-eng/WhaRust/releases). Si aún no hay ninguna versión, compílalo desde el código.

No están firmados, así que Windows puede mostrar un aviso de SmartScreen al abrirlos.

### Desde el código

Necesitas [Rust](https://rustup.rs) estable y las [herramientas de compilación de C++ de Visual Studio](https://visualstudio.microsoft.com/visual-cpp-build-tools/).

```powershell
git clone https://github.com/diegomatutetrochez1-eng/WhaRust
cd WhaRust
cargo install tauri-cli --version "^2.0" --locked
cargo tauri build
```

El programa queda en `src-tauri\target\release\wharust.exe`, y los instaladores en `src-tauri\target\release\bundle\`.

## Primeros pasos

1. Abre WhaRust. Aparece el código QR de WhatsApp Web.
2. En el teléfono, entra en **WhatsApp → Dispositivos vinculados → Vincular un dispositivo** y escanea el código.
3. La sesión queda guardada para la próxima vez.
4. Abre los ajustes con el engranaje del encabezado. Los temas, la vista previa, la antieliminación y el botón de estados están en **Apariencia**.

Al cerrar la ventana, WhaRust sigue en la bandeja del sistema. Puedes cambiarlo en los ajustes.

## Preguntas frecuentes

### ¿La vista previa marca los mensajes como leídos?

No abre el chat ni envía la confirmación de lectura: lee los mensajes que WhatsApp Web ya tiene en tu equipo.

### ¿La antieliminación recupera mensajes antiguos?

No. Conserva los que se eliminen mientras está activada. Si una foto o un vídeo no se había descargado antes del borrado, puede que no se abra.

### ¿Guarda las fotos y los vídeos de «una sola vez»?

No. Tampoco conserva los mensajes temporales cuando caducan.

### ¿Puedo usar varias cuentas?

Sí. Añádelas en **Ajustes → Cuentas**. Cada una tiene su propia sesión.

### ¿El bloqueo cifra mis datos?

No. Controla quién puede abrir las ventanas de WhaRust. Para cifrar el disco, usa BitLocker.

### ¿Se actualiza solo?

Sí, salvo que lo desactives. Consulta los Releases de este repositorio al iniciar y cada 6 horas, y solo instala archivos cuya suma SHA-256 coincida con la publicada.

## Privacidad

- WhaRust no tiene telemetría ni recopila datos.
- Tus chats van entre `web.whatsapp.com` y los servidores de WhatsApp. La única conexión adicional es la consulta de actualizaciones a GitHub.
- La antieliminación no copia mensajes: guarda en `%APPDATA%` solo los identificadores de los eliminados, sin textos, nombres ni números.
- El registro de diagnóstico no contiene mensajes, nombres ni archivos.

## Limitaciones

- Depende de la página de WhatsApp Web. Si WhatsApp cambia algo por dentro, la vista previa, la antieliminación o el botón de estados pueden dejar de funcionar hasta que se actualice WhaRust.
- Solo se publica para Windows. El repositorio conserva código para Linux y macOS, pero no se distribuye.

## Desarrollo

```powershell
cargo tauri dev      # abre la app en modo desarrollo
cargo tauri build    # genera el .exe y los instaladores
```

[CLAUDE.md](CLAUDE.md) explica la arquitectura y [CONTRIBUTING.md](CONTRIBUTING.md) las comprobaciones que debe pasar cada cambio.

## Contribuidores y tecnologías

**Autor:** [diegomatutetrochez1-eng](https://github.com/diegomatutetrochez1-eng)

| Con la ayuda de | Para qué |
|---|---|
| [Claude](https://claude.com/claude-code) | Programación asistida por IA, pruebas y documentación |
| [Rust](https://www.rust-lang.org/) | Núcleo de la aplicación |
| [Tauri v2](https://tauri.app/) | Ventanas, bandeja del sistema e instaladores |
| [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) | Motor que muestra WhatsApp Web en Windows |
| JavaScript, HTML y CSS | Ajustes, temas y funciones dentro de la página |
| [NSIS](https://nsis.sourceforge.io/) y [WiX](https://wixtoolset.org/) | Instaladores `.exe` y `.msi` |
| [GitHub Actions](https://github.com/features/actions) | Compilación y pruebas en Windows, Linux y macOS |

## Licencia

[MIT](LICENSE). El archivo incluye los avisos de copyright del código que contiene el proyecto.

«WhatsApp» es una marca de su propietario. Este proyecto no está afiliado a WhatsApp LLC ni a Meta Platforms, Inc.
