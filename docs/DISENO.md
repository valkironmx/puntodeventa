# Diseño del sistema (v3)

Referencias: barra amarilla y panel de cuenta a la derecha (escritorio) y tienda móvil a pantalla completa con tarjetas grandes y botón redondo "+" (teléfono). Los estilos viven al final de `src/app/globals.css`, en el bloque **DISEÑO DEL SISTEMA (v3)**.

## Principios
1. **Una acción principal por pantalla**, en amarillo (Cobrar, Nueva venta, Registrar).
2. **Pocas palabras y letras grandes.** Texto normal de 15 px, nombres de 16 px y precios de 17 a 18 px en negrita. Nada menor de 12 px.
3. **Etiquetas solo si algo requiere atención** (Debe, Devolución, Cancelada, Por subir). Lo normal (Liquidada) no lleva etiqueta.
4. **Nada se desliza de lado.** Los filtros bajan de renglón.
5. **El panel usa los colores del sistema.** El color de cada negocio se usa solo en su página pública.

## Colores
| Uso | Variable | Valor |
|---|---|---|
| Acción principal, barra lateral, total del día | `--y` | `#FFC83D` amarillo |
| Fondo de lo seleccionado | `--y2` | `#FFF5D9` |
| Texto, selección (fichas, "+", interruptores) | `--ink` / `--g` | `#1C1F26` tinta |
| Texto secundario | `--mut` | `#6B7280` |
| Fondo de pantalla | `--bg` | `#F3F4F6` |
| Líneas | `--line` | `#E5E7EB` |
| Dinero que sale (devoluciones, retiros) | `--red` | `#DC2626` |
| Dinero que entra | `--ok` | `#15803D` |

Texto sobre amarillo: siempre tinta, nunca blanco.

## Tipografía
**Inter** (licencia libre OFL), incluida en `src/app/fonts/inter-*.ttf`. Usa números de ancho fijo para que los importes queden alineados.
- Títulos de pantalla: 22 px en el teléfono y 34 px en la computadora. Una palabra fuerte y otra ligera ("Punto de **venta**", "Ven**tas**").
- Secciones: 17 px en negrita.
- Nombres: 16 px seminegrita. Datos secundarios: 13.5 px gris.

## Formas
- Esquinas: 10 px en campos chicos, 16 px en tarjetas y botones, 22 px en paneles.
- Fichas y buscador: píldora (totalmente redondos).
- Sombras apenas visibles, sin bordes marcados.

## Distribución por pantalla
| Ancho | Menú | Arriba |
|---|---|---|
| Teléfono (< 768 px) | ☰ abre el menú completo | Solo ☰, buscador y, en Vender, el selector "Venta ▾". A pantalla completa. |
| Tableta (768–1279 px) | Barra amarilla fija de 100 px: Inicio, Vender, Pedidos, Ventas, Cotizar, Caja y **Más** | Buscador y "Venta ▾" |
| Computadora (≥ 1280 px) | Igual que tableta | Título grande + buscador; pestañas Venta / Pedido / Cotización |

"Más" abre encima el menú completo (catálogo, mi negocio, configuración, avisos y salir).

## Componentes clave
- **Producto (Vender):** foto cuadrada grande, nombre, precio grande y botón redondo "+" en tinta. Con cantidad agregada: borde amarillo y número en amarillo.
- **Venta (lista):** una línea por venta con ícono, cliente y "folio · hora" a la izquierda, y total (más etiqueta si aplica) a la derecha. Arriba va el total del filtro.
- **Botón de cobrar (teléfono):** barra amarilla abajo con el número de productos y el total.
- **Panel de la venta (computadora):** blanco a la derecha, con esquinas redondeadas del lado izquierdo.
- **Hojas (devolución, opciones):** desde abajo en el teléfono y centradas en tableta y computadora. Los pasos van numerados (1. Lo que regresa · 2. Motivo · 3. Se lleva o Dinero).
