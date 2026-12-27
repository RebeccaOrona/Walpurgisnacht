# Walpurgisnacht — Carta en la noche de Walpurgis

Carta escrollytelling de una sola página (HTML5 + CSS3 + JavaScript vanilla) inspirada en
*Puella Magi Madoka Magica* y el *Fausto* de Goethe. Tres capítulos: **El fuego**, **El descenso**
y **La gema del alma**.

## Cómo verla

Abre `index.html` en el navegador, o sirve la carpeta en local:

```bash
python -m http.server 4173
# http://127.0.0.1:4173/index.html
```

Solo necesita conexión para cargar Google Fonts (Cinzel, Cormorant Garamond, Pinyon Script) y
GSAP + ScrollTrigger desde CDN. Si el CDN falla hay respaldo con CSS/JS; sin JavaScript la carta
sigue siendo legible.

### Telón de apertura

En cada visita aparece un telón de terciopelo azul índigo con paños laterales, una banda
horizontal de puntilla pasacintas atravesada por una cinta blanca y un panel central de crochet
calado. Solo se abre al pulsar el botón **Abrir el telón** (también con `Enter` o `Espacio`
sobre él): primero las hojas se recogen un instante, después se descorren con peso, entra un
destello de luz y la portada inicia su entrada. Mientras el telón sigue cerrado suena en loop
`media/Amusement Park (NieRAutomata Original Soundtrack)【Audio】.mp3`; al abrirlo, la canción
se desvanece. Si el navegador bloquea el autoplay, la música arranca con el primer gesto del
usuario sobre la página.

La portada (la pantalla entre el telón y el capítulo I) tiene su propia canción en loop:
`media/黑点 藤澤慶昌.mp3`, que empieza al abrirse el telón y se funde con la del capítulo I
al hacer scroll. Cada capítulo tiene su canción en loop (configurada en `MUSIC.chapters` dentro
de `app.js`): el capítulo I («El fuego») usa
`media/Madoka Magica Walpurgis Kaiten Wasu theme.mp3`, que empieza al entrar en la sección y
se desvanece al salir de ella. Los volúmenes se ajustan en `curtainVolume`, `heroVolume` y
`chapterVolume`.

No se guarda ningún estado entre visitas: al recargar o volver a abrir la página el telón vuelve
a mostrarse siempre. Las animaciones se fuerzan por defecto aunque el navegador pida movimiento
reducido (útil con Zen/Firefox o Windows sin efectos de animación). Para respetar
`prefers-reduced-motion`, añade `?animaciones=0` a la URL. Sin JavaScript el telón se oculta y la
carta queda disponible.

## Archivos

| Archivo | Qué contiene |
| --- | --- |
| `index.html` | Marcado, textos en español, telón de apertura con sus patrones SVG (crochet, puntilla y cinta), SVG de la silueta de la bruja y SVG de la gema del alma. |
| `style.css` | Telón de apertura, temas noche → crepúsculo → amanecer, layout móvil primero, finale, movimiento reducido opcional con `?animaciones=0`. |
| `app.js` | Apertura animada del telón en cada visita, partículas en `<canvas>` nativo y líneas de tiempo GSAP/ScrollTrigger, HUD y respaldos. |

## Personalizar la carta

Busca en `index.html` los comentarios:

- `ZONA EDITABLE 1`: párrafos del capítulo del fuego.
- `ZONA EDITABLE 2`: párrafos del capítulo del descenso.
- `ZONA EDITABLE 3`: párrafos del capítulo de la gema y cierre.
- Firma: reemplaza `Tu nombre` dentro de `<span class="signature__name">`.

Los textos de apoyo (portada, aperturas de capítulo, encabezado) están en el mismo archivo y
pueden sustituirse libremente.

## Notas técnicas

- **Telón de apertura**: dos hojas simétricas al 50 % construidas con CSS y SVG en línea. Los
  paños laterales son terciopelo índigo (pliegues con gradientes, pelo fino de ruido y un brillo
  que recorre la tela); el centro es un panel de crochet de algodón crudo con flores caladas y
  bordes en pico; la banda superior es puntilla floral con ojales y una cinta blanca satinada.
  Al abrirse, las hojas se recogen un instante y se descorren con una animación de casi dos
  segundos, entra un destello de luz y la portada inicia su entrada cuando el telón ya está
  abierto. Se muestra en todas las visitas (no se guarda estado en `localStorage`). El scroll
  queda bloqueado y el resto de la página inerte mientras tanto; al terminar se libera el foco y
  se refresca ScrollTrigger.
- **GSAP + ScrollTrigger** (CDN) con `scrub` para transiciones de color, fuego, reveals y gema.
- **Escenario**: la silueta de la bruja es un SVG aparte que gira sobre su propio eje en sentido
  negativo acompañando el scroll (más de una vuelta a lo largo de la carta, GSAP + ScrollTrigger);
  un núcleo de brasa la sostiene cuando queda de perfil. El primer capítulo usa una noche de
  ceniza más oscura con humo gris y una lluvia de ceniza y plumas ardiendo de arriba abajo.
  Los bloques `.beat` llevan detrás un velo ancho y difuminado para que el texto no se pierda
  sobre el fondo cambiante.
- **Purificación de la bruja (final del capítulo I)**: cuando `#descenso` asoma entre el 96 % y el
  26 % de la pantalla, un círculo de luz crece desde el corazón de la silueta y la recubre con una
  versión limpia en rosa, blanco y violeta; a la vez nacen dos ondas expansivas, un resplandor y
  un estallido de motas y plumitas claras, y la figura se disuelve antes del crepúsculo. Todo está
  atado al scroll, por lo que se revierte al subir.
- **Partículas propias en `<canvas>`** en lugar de tsParticles: sprites pre-renderizados, DPR
  limitado y densidad según el viewport. La narrativa de partículas (brasas, ceniza fina y escamas
  de ceniza, plumas ardiendo con chispas y pavesas → motas de purificación → plumas claras →
  destellos) se calcula con la posición del scroll y cae de arriba abajo durante el capítulo del
  fuego.
- **Respaldos**: las animaciones se fuerzan por defecto mediante `html.force-motion`; con
  `?animaciones=0`, `prefers-reduced-motion` desactiva el scrub narrativo general, el telón se abre
  al instante y se apagan las animaciones ambientales. El giro de la bruja y su purificación se
  mantienen ligados al scroll porque solo avanzan cuando la persona se desplaza. Si GSAP no carga
  se aplica `body.is-fallback`; sin JS, `<noscript>` aporta fondos estáticos por capítulo.
- **Móvil y horizontal**: finale compacto en pantallas bajas y disposición en dos columnas en
  teléfonos en horizontal.
