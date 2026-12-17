# Prompt para Claude Code — Rediseño de interfaz del punto de venta

Copia todo lo que está debajo de la línea y pégalo en Claude Code, dentro de la carpeta del proyecto. Antes, copia la carpeta `capturas/` y la carpeta `referencia/` de este zip a la raíz del proyecto, en una carpeta llamada `rediseno/`.

---

Vas a rediseñar **solo la interfaz** de esta aplicación (punto de venta, panel, catálogo público y agenda) para que se vea como las capturas de `rediseno/capturas/`.

## Reglas que no se negocian

1. **No cambies funciones ni lógica.** No toques rutas, llamadas a la API o a Supabase, el modo sin conexión, la sincronización, los cálculos de totales, el IVA o las promociones, los permisos ni la base de datos. Si para lograr un diseño necesitas cambiar lógica, detente y pregúntame primero.
2. **Respeta los colores que ya existen.**
   - En las capturas el color de marca es morado (#5546FF), pero eso es solo un ejemplo.
   - En todo lugar donde veas ese morado, usa el color de marca que ya tiene la app: la variable o el ajuste que cada negocio configura (por ejemplo, el amarillo de Café La Luna o el azul de la barbería).
   - No metas colores nuevos de marca ni pongas el morado fijo en el código.
3. **No borres pantallas ni campos.** Si una pantalla tiene un dato o botón que no sale en la captura, consérvalo, acomodado con el nuevo estilo.
4. **Mismos textos y mismo idioma** (español de México). Solo cambian el acomodo y el estilo.
5. Trabaja **por partes** y haz un commit al terminar cada una (ver "Orden de trabajo"). Al final de cada parte corre las pruebas, o al menos el build, y revisa que no haya errores en consola.

## Sistema visual

### Color

| Uso | Valor |
|---|---|
| Color de marca (botones principales, activo, selección) | El color actual del negocio. En este documento se le llama `--a` |
| Marca suave (fondos de seleccionado, íconos de accesos rápidos) | `--a` al 10 % sobre blanco: `color-mix(in srgb, var(--a) 10%, #fff)` |
| Texto | #101018 |
| Texto secundario | #6B6B7B |
| Texto tenue | #A3A3B2 |
| Campos y controles (inputs, selectores segmentados, botón de filtro) | #F4F4F8 / #F1F1F5 |
| Líneas divisorias | #EFEFF4, 1 px |
| Liquidado / en línea | #16A34A |
| Debe / en espera | #E07B00 |
| Atrasado / devolución / eliminar | #E5484D |

- **Sin degradados.** Botones, tarjetas de totales y productos sin foto van en color sólido.
- **Un solo color de marca.** Todo lo demás es neutro.
- **Pocas tarjetas.** Las listas son filas limpias separadas por una línea delgada, sin bloques grises de fondo.
  - Las únicas tarjetas que quedan son la tarjeta de total de cada pantalla (sólida, del color de marca), la de pedidos en línea por confirmar y las tarjetas de producto con foto.

### Tipografía

- **Fuente:** la que ya usa la app. Si no tiene una definida, usa Onest.
- **Tamaños:**
  - Títulos de pantalla: 22 px, peso 650.
  - Texto normal: 14–15 px.
  - Texto secundario: 12.5 px.
  - Encabezados de grupo: 12.5 px en mayúsculas, gris.

### Medidas

- Margen lateral de pantalla: 18 px.
- Radios: botones grandes 18 px · campos 16 px · tarjetas de producto 22 px · ventanas emergentes 30 px.
- Botón principal: 56 px de alto.
- Campos: 52 px de alto.
- Interruptores: 46 × 28 px, del color de marca cuando están encendidos.

### Componentes

1. **Encabezado:** botón redondo de menú o de regresar (42 px), título y, si hace falta, un solo botón a la derecha. Quita las campanas repetidas: la de avisos solo va en Inicio.
2. **Menú lateral:** plano, sin esquinas redondeadas, de arriba a abajo. La opción activa lleva fondo de marca suave. Abajo va el estado de conexión y Salir.
3. **Barra inferior fija:** un solo botón principal de ancho completo, más uno secundario como máximo.
   - Fondo blanco translúcido con una línea arriba.
   - Respeta el área segura: la rayita de inicio del iPhone y los botones ◁ ○ □ de Android, con `env(safe-area-inset-bottom)`.
4. **Filtros:** nunca chips horizontales.
   - Usa un botón gris "Filtro ▾" que abre una lista desplegable, a la izquierda del buscador.
   - Cuando hay un filtro activo, el botón toma el color de marca.
   - Para cambiar de estado (Todas / Por cobrar / Devoluciones) usa un selector segmentado gris con conteo.
5. **Filas de Ventas, Pedidos y Cotizaciones (capturas 06, 08 y 11):**
   - **Línea 1:** el folio en negritas (17.5 px), luego el precio un poco más chico (15.5 px) y, alineado a la derecha, el estado en texto de color, sin fondo y sin punto. El estado dice "Debe $161.24", "Devolvió $29", "En espera", "Convertida" o "Vencida". Si está pagado dice solo "Liquidada", sin número.
   - **Línea 2:** el cliente, la hora o fecha y el método de pago. En pedidos, la palabra "Atrasado" va aquí en rojo. A la derecha, el botón pequeño "Cobrar" o "Entregar" si aplica.
   - **Agrupación:** por fecha, con un encabezado ("HOY · 16 DIC", "DICIEMBRE") y el total del grupo a la derecha.
6. **Tarjeta de producto en cuadrícula** (Vender, Productos y catálogo público):
   - **Tamaño:** 2 columnas en el celular (4 en tablet), 180 px de alto y separación de 10 px. Deben verse al menos 2×3.
   - **Foto:** cubre toda la tarjeta, con un velo oscuro parejo para que el texto se lea en fotos claras.
   - **Zonas fijas:** arriba, la zona de etiquetas (24 px de alto, centradas: "Combo", "2x1", "Agotado", "Oculto"). Todo lo demás va centrado al medio de la imagen.
   - **Contenido:** el nombre en máximo 2 líneas con "…" (13.5 px si pasa de 22 caracteres), el precio grande y los tamaños con su precio en cuadritos (máximo 3; si hay más, "+N"). El dato extra ("Quedan 12", "Ahorra $25", "30 min") va en una etiqueta chica.
   - **Seleccionado:** anillo del color de marca, la cantidad en un círculo arriba a la derecha y el velo con un tono del color de marca.
   - **Sin foto:** fondo sólido de marca con un ícono grande y tenue en la esquina inferior derecha.
   - **Agotado u oculto:** se ve apagado.
7. **Ventanas emergentes de producto** (opciones y venta por peso):
   - Centradas, no pegadas abajo, con 14 px de margen lateral y 24 px de relleno interior.
   - La foto va arriba con el nombre encima y una X para cerrar.
   - Venta por peso: sin teclado numérico. Lleva presentaciones (250 g, 500 g, 1 kg…) y una fila de − cantidad + con cambio kg/$.
8. **Accesos rápidos en Inicio:** 4 botones con ícono sobre fondo de marca suave (Nueva venta, Nuevo pedido, Nueva cotización, Agregar producto; en servicios: Nueva cita y Abrir caja). Los contadores van como números sueltos separados por líneas verticales.
9. **Sin avatares de iniciales.** Usa ícono o foto.

## Pantallas (ver `rediseno/capturas/`)

Los nombres siguen la numeración de las capturas originales. Las que tienen letra (01b, 03c…) son estados extra de la misma pantalla.

- **Punto de venta:**
  - **01–01d:** Vender. El encabezado lleva el selector Venta · Pedido · Cotización en lugar de "En línea", y el estado de conexión es un punto en el botón de menú (verde con conexión, naranja sin ella). Debajo va el botón Categorías ▾ con el buscador, la cuadrícula, el buscador desplegable con resultados y la lista de categorías.
  - **02:** menú lateral.
  - **03–03g:** venta con productos.
    - La barra de abajo es un solo botón "3 artículos ˄ | Cobrar $307".
    - Según el modo, el texto cambia a "Guardar pedido" o "Crear cotización".
    - También están la versión Android, las ventanas de opciones y peso, y la venta actual.
  - **04–04f:** cobrar (efectivo, tarjeta, mixto), venta lista con el botón "Nueva venta" justo debajo de Imprimir / WhatsApp / Correo, sin conexión y tablet.
- **05:** Inicio.
- **06–07:** Pedidos.
- **08–09:** Ventas y detalle.
- **10:** Detalle de pedido.
- **11–13:** Cotizaciones.
- **14:** Corte de caja.
- **15–17:** Productos.
  - La lista es una cuadrícula. Al tocar un producto (15b) se abre una ventana con "Visible en la página", "Disponible para vender", Duplicar y Editar.
  - El formulario de editar queda sin bloques de fondo.
- **18–31:** Categorías, Promociones, Personalizar, QR, Ticket, Impresora, Empleados, Mi negocio, Ajustes, Impuestos, Campos, Notificaciones, Mi cuenta y Respaldo.
- **32–37:** Servicios: inicio, punto de venta, citas, nueva cita, detalle y configurar agenda.
- **38–40:** Inicio de sesión de la app y de la web, y página de inicio web.
- **41–44:** Catálogos públicos (comida, productos, servicios) y agendar cita.

`rediseno/referencia/estilos-maqueta.css` tiene el CSS con el que se dibujaron las capturas. Úsalo para sacar medidas exactas, pero adáptalo a la forma en que el proyecto ya maneja estilos (Tailwind, módulos, etc.). No lo pegues tal cual.

## Orden de trabajo

1. **Revisa el proyecto.** Lee el proyecto y dime cómo están definidos hoy el color de marca y los estilos globales. Propón dónde poner las variables nuevas. No cambies nada todavía.
2. **Tokens y componentes base:** colores neutros, botones, campos, interruptores, selector segmentado, botón de filtro, barra inferior con área segura, encabezado y menú lateral.
3. **Punto de venta:** Vender, tarjeta de producto, ventanas emergentes y cobro.
4. Pedidos, Ventas, Cotizaciones y Corte.
5. Productos, Categorías y Promociones.
6. Mi negocio, Ajustes y el resto de configuración.
7. Servicios y citas.
8. Inicio de sesión y páginas públicas.
9. **Revisión final.**
   - Compara cada pantalla con su captura en tamaño de celular (390 × 844), en Android y en tablet.
   - Confirma que funciona sin conexión igual que antes.
   - Confirma que no cambió ninguna función.
   - Dame una lista de lo que no pudiste igualar y por qué.
