<div align="center">

<img src=".github/assets/icon.png" alt="yt2mp" width="112" height="112">

# yt2mp

**Pega un enlace, quédate con el archivo.**
Una aplicación de escritorio gratuita que descarga de YouTube, Spotify, Deezer, TikTok, Instagram, X y Twitch,
convierte a 34 formatos y trae un navegador integrado. Sin cuenta, sin servidor, sin anuncios.

[![versión](https://img.shields.io/github/v/release/yt2mp/yt2mp?style=flat-square&labelColor=15131a&color=2b2830)](https://github.com/yt2mp/yt2mp/releases/latest)
[![licencia](https://img.shields.io/badge/licencia-GPL--3.0-2b2830?style=flat-square&labelColor=15131a)](LICENSE)
[![CI](https://img.shields.io/github/actions/workflow/status/yt2mp/yt2mp/ci.yml?style=flat-square&labelColor=15131a&label=CI)](https://github.com/yt2mp/yt2mp/actions/workflows/ci.yml)

[English](README.md) | [Türkçe](README.tr.md) | **Español** | [Português](README.pt-BR.md) | [Русский](README.ru.md)

[Sitio web](https://yt2mp.albis.dev) | [Descargar](https://github.com/yt2mp/yt2mp/releases/latest) | [Informar de un error](https://github.com/yt2mp/yt2mp/issues)

<img src=".github/assets/app-video.webp" alt="yt2mp obteniendo un vídeo de YouTube, con las opciones de MP3 y calidad de vídeo" width="100%">

</div>

## Descarga

| Plataforma | Archivo |
|---|---|
| Windows | `yt2mp_x.y.z_x64-setup.exe` (por usuario, se actualiza solo) o `yt2mp_x.y.z_x64_en-US.msi` (para todo el equipo) |
| Linux | `yt2mp_x.y.z_amd64.deb` (Debian, Ubuntu, Mint), `yt2mp-x.y.z-1.x86_64.rpm` (Fedora) or `yt2mp_x.y.z_amd64.AppImage` |
| Android | [`yt2mp_0.8.3_android.apk`](https://github.com/yt2mp/yt2mp/releases/tag/v0.8.3) |

Todo está en la **[última versión](https://github.com/yt2mp/yt2mp/releases/latest)**.

## Qué hace

- **Descarga.** Un vídeo, una lista de reproducción, una canción, álbum o lista de Spotify o Deezer
  (se busca en YouTube Music), un TikTok, un reel, una publicación o una emisión grabada de
  Twitch. Elige MP3 (128, 192 o 320 kbps) o una calidad de vídeo y listo. Cada calidad muestra el tamaño real
  del archivo que vas a obtener.
- **H.264 o AV1.** H.264 se reproduce en todas partes. AV1 da la misma imagen con hasta la
  mitad de bytes, pero los PC antiguos se atascan. Un interruptor elige y los tamaños se
  actualizan.
- **Convierte.** Suelta cualquier vídeo, canción o imagen y conviértela a uno de 34
  formatos. Recorta, cambia el tamaño o el códec, silencia, normaliza el volumen. Todo en
  local, con el ffmpeg incluido.
- **Buscar en la página.** Dale un artículo o un listado que no sea un vídeo y extrae lo
  que se pueda descargar.
- **Búsqueda con IA.** Describe la canción o el vídeo que buscas y lo encuentra en YouTube.
- **Navegador integrado.** Pestañas dentro de la app, con un botón Descargar que pasa la
  página actual al descargador (Windows).
- **Historial.** Todo lo que descargaste, a un clic de volver a bajarlo.
- **Y además.** Subtítulos y portadas por separado, todas las imágenes de una página, un código QR de cualquier enlace.

<table>
  <tr>
    <td width="50%"><img src=".github/assets/app-list.webp" alt="Listas: elige las canciones y llévatelas todas"><br><sub>Listas: elige las canciones y llévatelas todas</sub></td>
    <td width="50%"><img src=".github/assets/app-post.webp" alt="Publicaciones: todas las fotos y vídeos de una vez"><br><sub>Publicaciones: todas las fotos y vídeos de una vez</sub></td>
  </tr>
  <tr>
    <td><img src=".github/assets/app-ai.webp" alt="IA: descríbelo y encuentra el vídeo"><br><sub>IA: descríbelo y encuentra el vídeo</sub></td>
    <td><img src=".github/assets/app-convert.webp" alt="Convertir: 34 formatos, en tu ordenador"><br><sub>Convertir: 34 formatos, en tu ordenador</sub></td>
  </tr>
</table>

<sub>Imágenes hechas con listas y publicaciones de ejemplo. Película: [Spring](https://studio.blender.org/films/spring/) © Blender Foundation, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).</sub>

## Otros repositorios

| Parte | Dónde |
|---|---|
| Página web (Next.js) | [yt2mp/yt2mp-web](https://github.com/yt2mp/yt2mp-web) |
| App Android (Kotlin, Compose) | [yt2mp/yt2mp-APK](https://github.com/yt2mp/yt2mp-APK) |

## Software incluido

El instalador trae tres herramientas junto a la app. Ninguna es propietaria.

| Herramienta | Licencia | Para qué |
|---|---|---|
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | Unlicense | extracción y descarga |
| [FFmpeg](https://ffmpeg.org/) | GPL | unir, codificar MP3, convertir |
| [QuickJS-ng](https://github.com/quickjs-ng/quickjs) | MIT | el entorno JavaScript que yt-dlp necesita para YouTube |
| [Deno](https://github.com/denoland/deno) | MIT | opcional: resuelve lo mismo más rápido (solo Windows) |

Fuentes y oferta de código fuente de FFmpeg: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Privacidad

No hay cuenta, ni analítica, ni seguimiento, y no se envía nada a los responsables. La app
solo habla con otros servicios cuando tú lo pides, y solo con lo que la petición necesita:

- El enlace que pegas va al sitio al que pertenece, para obtener el archivo.
- La **búsqueda con IA** envía las palabras que escribiste, y la comprobación de Spotify y Deezer el
  título, artista y duración de la canción, al servidor de este proyecto, que los pasa a
  [Groq](https://groq.com) y no guarda copia. Nada si no usas ninguna de las dos. Con tu
  propia clave de Groq (Ajustes, IA) la app habla con Groq directamente.
- La comprobación de actualizaciones pregunta a GitHub si hay una versión nueva.
- Si dejas que use la sesión de un navegador (Instagram y TikTok la piden para casi todo),
  las cookies se quedan en tu equipo y solo van al sitio al que pertenecen.

Las descargas, el historial y los ajustes se guardan solo en tu equipo. Las funciones de IA
tienen un pequeño cupo diario con las claves compartidas (5 búsquedas y 5 comprobaciones
de canciones cada 24 horas); tu propia clave gratuita de Groq quita el límite.

## Política de firma de código

El instalador de Windows **todavía no está firmado**. Solicitamos la firma gratuita para
proyectos de código abierto de [SignPath Foundation](https://signpath.org/), que pidió más
adopción pública antes, así que volveremos a solicitarla cuando el proyecto crezca. Cuando
haya un certificado, esta sección lo dirá y cada versión se firmará tras una aprobación manual.

- **Roles:** [Albis0](https://github.com/Albis0) es el autor, committer, revisor y
  aprobador de cada versión.
- **Compilación:** las versiones se compilan con GitHub Actions a partir del código
  público de este repositorio, y solo de él
  ([`release.yml`](.github/workflows/release.yml)).
- **Las actualizaciones dentro de la app** ya van firmadas criptográficamente, y la app
  rechaza cualquier cosa que no lo esté.
- **Privacidad:** este programa no transferirá información a otros sistemas en red salvo
  que lo solicite específicamente el usuario o la persona que lo instala o maneja.
  Ver [Privacidad](#privacidad).

Mientras tanto, Windows SmartScreen avisa la primera vez. Es un certificado que falta, no
una amenaza detectada.

## Avisos del antivirus

El instalador incluye yt-dlp y ffmpeg, y como es un `.exe` sin firmar que ejecuta esos
programas, algunos antivirus lo marcan por heurística. Es habitual en los envoltorios de
yt-dlp y es un falso positivo. Compara el SHA-256 de la página de la versión con el archivo
que descargaste, y si quieres informa de la detección al fabricante como falso positivo.

## Aviso legal

Es software libre ofrecido **"tal cual", sin garantía alguna** (ver la
[licencia](#licencia)). Eres el único responsable de cómo lo usas y de lo que descargas.
Descargar de YouTube puede infringir [sus condiciones de servicio](https://www.youtube.com/t/terms);
descarga solo lo que tengas derecho a conservar (tus propias subidas, dominio público,
Creative Commons o contenido permitido) y respeta la ley de derechos de autor de tu país.
Los autores no responden por mal uso, pérdida de datos, acciones sobre cuentas ni otros
daños. Es para uso personal, no para infringir derechos de autor.

## Licencia

[GNU General Public License v3.0 o posterior](LICENSE). Úsalo, estúdialo, modifícalo y
redistribúyelo; todo derivado distribuido debe seguir abierto bajo la GPL.

## Desarrollar, contribuir, informar

Los pasos de compilación están en [app/README.md](app/README.md#develop). Los pull requests
son bienvenidos; lee antes [CONTRIBUTING](.github/CONTRIBUTING.md). La participación sigue
el [Código de Conducta](.github/CODE_OF_CONDUCT.md). ¿Encontraste un problema de seguridad?
No abras un issue público; mira [SECURITY](.github/SECURITY.md).
