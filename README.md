# LaunchTrack — Steam, Epic Games y GOG dentro de Kino

Un plugin de Kino que trae **las tres tiendas de PC** al televisor: mira el **catálogo** de
Steam, Epic Games y GOG al estilo de la app de Steam de Android, y cuando conectas tu cuenta,
**tu biblioteca de juegos** aparece junto al catálogo.

## Qué hace

- **Tres tiendas, tres pestañas**: Tiendas, Biblioteca y Conectar, con raíles de portadas y
  insignias de precio y descuento en cada juego.
- **Catálogo siempre fresco**: ofertas de Steam, los gratis de la semana de Epic, lo popular y
  las ofertas de GOG; búsqueda en las tres tiendas a la vez con escape local sobre el caché.
- **Tu biblioteca**: conecta Steam (con un QR que escaneas con la app de Steam del celular),
  Epic Games (código de dispositivo) y GOG (enlace de canje); los juegos de tu cuenta aparecen
  en su propio raíl y en la pestaña Biblioteca.
- **Sesiones selladas**: las sesiones viven en ajustes de tipo password (Kino las guarda
  selladas); el código nunca viaja más allá del instante de sellarlas.
- **Sin APIs de pago**: usa los mismos endpoints públicos que las webs y apps oficiales, con
  correa de tiempo en cada petición, cascada de puertas y faros de diagnóstico en los ajustes.

## Verificación de Telegram

LaunchTrack usa la verificación oficial de Kino: para usarlo hay que estar verificado en el
[grupo de Telegram de Kino](https://t.me/Kinoapptv). Al instalar o actualizar, Kino te invita a
unirte y vincular tu cuenta de Telegram (una sola vez por aparato).

## Hoja de ruta

- `0.1.0` El trío: catálogos de las tres tiendas + bibliotecas conectadas.
- `0.2.0` La ficha gorda: capturas, requisitos y precios históricos en el detalle.
- `0.3.0` Los amigos: actividad y deseados de amigos de Steam.
- `0.4.0` El estante: colecciones y listas propias.

## Instalación

En Kino: Ajustes ▸ Plugins ▸ Añadir por dirección ▸ `Susejing/LaunchTrack`.

---

Plugin no oficial. Steam y sus marcas pertenecen a Valve; Epic Games Store a Epic Games; GOG a
CD PROJEKT. © 2026 Susejing · GPL-3.0
