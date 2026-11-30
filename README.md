# Risk Baroque

Juego web multijugador de estrategia estilo Risk, en pixel art, que se aloja en tu propio PC (Windows) y se publica en Internet con **Cloudflare Tunnel**.

- **Servidor:** Node.js + TypeScript, Express, Socket.IO, SQLite (better-sqlite3)
- **Cliente:** Vite + TypeScript + Phaser 3
- **Login:** Discord OAuth2 (scope `identify`), sesión en cookie firmada (HMAC‑SHA256, 30 días)
- **Roles:** `admin` (tu cuenta, por su Discord ID en `.env`) y `líder` (el resto)

```
/shared   Tipos comunes (usuarios, eventos de Socket.IO…)
/server   Express + Socket.IO + SQLite + login de Discord
/client   Vite + Phaser 3
```

## Estado por fases

| Fase | Contenido | Estado |
|---|---|---|
| 1 | Monorepo, servidor, login con Discord, roles, sala con jugadores conectados, acceso desde fuera con cloudflared | ✅ |
| 2 | Editor de mundo del admin (mapa de casillas, provincias, países, asignar país a jugador) | ✅ |
| 2.5 | Mapa 300×180 estilo atlas, ríos y caminos, estadísticas de provincia, reyes con bandera y capital, modos de mapa, importar de Azgaar | ✅ |
| 3 | Preparación de la partida: países ya hechos y equilibrados, sorteo de reinos, retrato del rey 64×64 por capas con animación, rasgos y familia, cambios del rey con coste | ✅ |
| 4 | Turnos de un año: órdenes secretas, ejércitos, combate, conquista, Gaceta, eventos, decisiones, leyes, votaciones, diplomacia, rey viajero y sucesión | ✅ esta |
| 5 | Lo que venga: personajes, árboles genealógicos, viajes con sucesos, música de ambiente (ideas de rolegenerator.com) | pendiente |

**Qué puedes hacer en la fase 1:** entrar con Discord, ver tu nombre con la etiqueta ADMIN o REY y ver en tiempo real quién más está conectado (con ping al servidor). Cualquiera con el enlace público puede entrar como rey (sin país hasta que el admin le asigne uno).

### Fases 2 y 2.5: el mundo

Hay **un solo mundo** de **300×180 casillas** (16 px), dibujado como un atlas en pixel art: pergamino, costas entintadas, montañas, colinas y bosques en relieve, bordes de país continuos y de provincia discontinuos, ríos, caminos, asentamientos según la población, nombres en letra de grabado, rosa de los vientos y marco. La primera vez que arranca se genera uno al azar con unas 240 provincias. Se guarda en la tabla `world` de SQLite medio segundo después de cada cambio, y también al cerrar el servidor con Ctrl+C.

> Al pasar del mapa de 150×90 al de 300×180 se genera un mundo nuevo. Los países y sus reyes se conservan, pero hay que volver a asignarles provincias.

**La edición es en vivo:** lo que cambia el admin aparece al momento en la pantalla de todos. Los reyes ven el mismo mapa en solo lectura.

- **Admin → "Editor de mundo"** (en la sala):
  - **Capas:** *Terreno*, *Ríos*, *Caminos*, *Provincias* y *Países*.
  - **Herramientas:** pincel (tamaños 1, 3, 5 y 9), cubo de relleno, cuentagotas, seleccionar y mover. Deshacer y rehacer con los botones, Ctrl+Z y Ctrl+Y.
  - **Terrenos:** mar, costa, llanura, bosque, colina, colinas boscosas, montaña, desierto, río, pantano y nieve. Cada uno tiene coste de movimiento, defensa, población máxima y oro (en `shared/src/world.ts`).
  - **Ríos y caminos:** se pintan sobre los bordes de las casillas arrastrando el pincel ("Poner" o "Quitar").
  - **Generar mundo:** *Mundo nuevo* (terreno + provincias a partir de una semilla) o *Solo provincias nuevas*. No se puede deshacer; los países se conservan sin provincias.
  - **Provincias:** con *Seleccionar* + clic ves su ficha y editas nombre, población, contento, desarrollo (1–10), edificios (mercado, cuartel, iglesia, fortaleza y puerto, de un solo nivel), cultura, religión y país. También puedes dividirla, fusionarla o borrarla.
  - **Países:** nombre, color, rey (cualquiera que haya entrado alguna vez; un rey por país), tesoro, cultura, religión y capital. La bandera la diseña el rey, pero el admin puede corregirla.
  - **Partida empezada:** casilla que separa la preparación del juego (ver capital, abajo).
- **Rey → "Ver mapa":** su reino resaltado con borde dorado y el resto oscurecido. Desde su panel:
  - cambia el nombre del reino;
  - **elige la capital** entre sus provincias. Es gratis antes de empezar la partida. Después, trasladarla cuesta `200 + 50 × desarrollo` de oro y baja el contento de todo el reino 15 puntos durante 5 turnos;
  - elige **cultura y religión** del reino (las provincias que no coinciden están menos contentas);
  - **diseña la bandera** de 24×16: plantilla (franjas, cuartelado, cruz, aspa, bordura…), tres colores y emblema (león, águila, torre, corona…), y después retoque píxel a píxel.
  - Clic en cualquier provincia (suya o ajena) abre su ficha en solo lectura.
- **Modos de mapa** (abajo a la derecha): político, terreno, población, contento, cultura y religión.
- **Mover el mapa:** la rueda hace zoom. Para arrastrar, botón derecho o espacio + arrastrar; en la vista de rey basta con arrastrar.

#### Estadísticas de provincia y reglas

Las fórmulas están en `shared/src/rules.ts` como funciones puras, listas para el motor de turnos de la fase 4. De momento se muestran en la ficha de cada provincia:

- **Oro por turno** = población/1000 × 0,5 × (0,4 + 0,6 × contento) × desarrollo × mercado × terreno (+25 % en la capital).
- **Contento**: tiende a 60, con −15 por cultura distinta a la del rey, −20 por religión distinta, +10 en la capital, +2 con mercado, +2 con fortaleza, +10 con iglesia, y −15 mientras dura un traslado de capital. Cada turno se acerca un 20 % a ese valor.
- **Revueltas**: por debajo del 20 % de contento hay riesgo de revuelta; por debajo del 5 %, de independencia.
- **Reclutas** = 3 % de la población × contento × cuartel.
- **Población**: crece hasta la capacidad del terreno (con desarrollo). Crece más rápido con contento alto y baja por guerra y reclutamiento.

#### Importar un mapa de Azgaar's Fantasy Map Generator

1. Abre <https://azgaar.github.io/Fantasy-Map-Generator/> y genera o edita el mapa a tu gusto.
2. Menú **Export** → **Export to JSON** → **Full JSON**. Se descarga un `.json`.
3. En el juego: **Editor de mundo → Importar mapa de Azgaar**, elige el archivo y pulsa *Importar* dos veces para confirmar.

Qué se trae:
- la altura y los biomas, que se convierten en nuestros terrenos;
- las provincias, con sus nombres;
- la población, que sale de las celdas y los burgos;
- la cultura y la religión, repartidas entre las nuestras;
- los ríos y las rutas, como ríos y caminos;
- los estados, si marcas "Crear un país por cada estado". Se convierten en países sin rey, con su color y con capital en la provincia del burgo capital.

Como el mapa de Azgaar se encaja en 300×180 casillas, los detalles pequeños se simplifican. Si un mapa no tiene provincias, se crea una por estado. El importador tolera campos que falten, porque el formato de Azgaar cambia entre versiones. Si algo sale raro, avisa.

### Fase 3: preparación de la partida

1. **El admin genera el mundo** (Editor de mundo → Generar mundo) e indica el número de provincias y el **número de países**. El generador crea esos países ya hechos y **equilibrados en población** (se reparten diferencias de un 1–3 %). Cada uno trae nombre, color, capital (su provincia más poblada), bandera, cultura y religión mayoritarias. Si un país se queda sin vecinos libres (en una isla, por ejemplo), sigue creciendo por la provincia libre más cercana, aunque sea al otro lado del mar. Al importar de Azgaar, sus estados son los países.
2. **Sorteo de reinos.** En la sala, cada jugador pulsa *Apuntarme al sorteo*. Cuando el admin pulsa *Sortear países*, el servidor reparte al azar los países sin rey entre los apuntados, y el resultado aparece en la sala de todos. El admin puede reasignar a mano en el editor (Países → Rey).
3. **El rey se personaliza** con *Editar mi rey* (en la sala o en "Ver mapa"):
   - **Retrato 64×64 en pixel art por capas**: fondo, capa, complexión, ropa, joyas, cara, barba, pelo, corona o tocado y objeto en la mano. Cada capa tiene varias variantes y su color de una paleta de 32, más el tono de piel y el color de pelo. Hay un botón *Al azar*.
   - **Retoque píxel a píxel** encima, que se mantiene aunque cambies las piezas.
   - **Animaciones**: respira en reposo y saluda de vez en cuando. Se ve en la sala, en su panel y, en pequeño, sobre su capital en el mapa.
   - **Datos**: nombre, título (Rey, Reina, Emperador, Sultán, Zar…), edad, **hasta 3 rasgos** (guerrero, mercader, piadoso, diplomático, constructor, erudito, carismático, cruel) y **familia** (consorte y hasta 6 herederos con nombre y edad), guardada para la sucesión y los árboles genealógicos.
4. **Qué puede cambiar el rey**: nombre del reino, capital, bandera, color en el mapa (sin repetir el de otro reino), cultura, religión, y el nombre de sus provincias y ciudades (en la ficha de la provincia).
5. **Empezar la partida** (casilla *Partida empezada* en el editor): los países que nadie ha elegido desaparecen y sus provincias quedan **libres**, listas para ocuparlas más adelante. A partir de ahí cada cambio del rey cuesta oro y a veces contento. La tabla está en `CHANGE_COSTS` (`shared/src/ruler.ts`): nombre del reino 100 oro y −5 de contento, bandera 50, color 50, cultura 300 y −10, religión 400 y −15, renombrar provincia o ciudad 20. La capital cuesta `200 + 50 × desarrollo` y trae 5 turnos de descontento. El admin no paga nada.

Los efectos de los rasgos están en `rulerModifiers()` (`shared/src/ruler.ts`). El mercader ya suma un 10 % de oro y el carismático y el cruel ya cambian el contento en las fichas. El resto se aplicará con los turnos (fase 4).

### Fase 4: turnos (1 turno = 1 año)

La partida empieza en el año **1600** cuando el admin marca *Partida empezada*. Arriba aparece la barra del año: cuántos reyes están listos, el plazo que queda y los botones *Órdenes*, *Decisiones*, *Diplomacia*, *Pasar el año* y *Gaceta*.

- **Cuándo pasa el año:** cuando todos los reyes pulsan *Pasar el año*, cuando se acaba el plazo (el admin lo fija en minutos en el editor; 0 = sin plazo) o cuando el admin pulsa *Pasar el año ya*.
- **Órdenes secretas, todas a la vez:** cada rey recluta, mueve sus ejércitos a una provincia vecina (clic en el ejército o en *Marchar* y luego en el mapa; sale una flecha) o los licencia. Nadie ve las órdenes de los demás. Al acabar el año se resuelve todo junto, en este orden: decisiones, reclutas, marchas, batallas, conquistas, economía, diplomacia, población y Gaceta.
- **Ejércitos** (`shared/src/turns.ts`): levas, infantería, caballería y artillería, con distinto ataque, defensa, precio y mantenimiento por cada 100 hombres. Cada ejército tiene un general con un rasgo (agresivo, prudente, carismático, intendente, jinete, artillero o novato) y moral. Los reclutas salen de la población de la provincia, con un límite que depende de su contento, del cuartel y de la ley de reclutamiento.
- **Combate:** influyen el terreno (la caballería rinde poco en bosque, montaña o pantano), cruzar un río, la fortaleza (la artillería le quita parte de su fuerza), el general, la moral y algo de azar. Si no hay ejército defensor, lucha la guarnición de la provincia. El vencido se retira a donde vino o a una provincia propia; si está rodeado, se rinde. La provincia ocupada cambia de dueño. Si cae la capital, la corte se traslada.
- **Al acabar el año, en el mapa:** las provincias conquistadas se iluminan una tras otra y aparecen espadas cruzadas en cada batalla.
- **La Gaceta Barroca:** periódico anual con las batallas narradas por fases (despliegue, choque, desenlace, bajas), conquistas, revueltas, la economía, las decisiones de los reyes, la diplomacia y rumores, ciertos o falsos. Los reyes pueden pagar por un comunicado (100 oro) o un rumor anónimo (150 oro). Se pueden leer los números de todos los años.
- **Eventos y decisiones** (`shared/src/events.ts`): cada año, cada reino recibe un suceso (peste, sequía, motín, catedral, mercaderes…) con 2 o 3 opciones. Si el rey no elige, la corte elige la primera. A veces hay un suceso global (el Gran Invierno, un cometa, la plata de ultramar…) o una **votación de todos los reyes** (concilio, moneda común, cruzada), en la que gana la mayoría y se aplica a todos.
- **Leyes:** impuestos (bajos, normales o altos), reclutamiento (voluntarios o leva forzosa) y religión (ortodoxia estricta o tolerancia). Cambian el oro, el contento y los reclutas. El rey ya no las cambia con botones: las pide en su *Acción del turno* y el Máster las aplica desde la Mesa. Las leyes que ya estaban en vigor se conservan.
- **Diplomacia** (`shared/src/diplomacy.ts`):
  - pactos de alianza, no agresión, paz (5 años) y tributo anual; con pacto, no podéis entrar en las tierras del otro;
  - boda real entre herederos;
  - romper un pacto baja la relación y el contento;
  - relaciones de −100 a 100;
  - **cartas privadas** entre reyes;
  - **festival** en la capital (200 oro: contento y mejor relación con los invitados).
- **El rey en el mapa:** su retrato va donde está. Desde la ficha de cualquier provincia puede *viajar* allí y llega al acabar el año. Visitar la capital de otro reino mejora la relación. Si acaba en una provincia con tropas enemigas y ninguna suya, **cae preso**; quien lo tiene puede liberarlo desde *Diplomacia*.
- **Vejez y sucesión:** los reyes y su familia cumplen años; con consorte pueden nacer herederos. A partir de los 45 años crece el riesgo de morir. Le sucede el heredero mayor (con regencia si es menor de edad) y el jugador sigue con él. Sin herederos gobierna un regente y el reino se inquieta.
- Cada año se guarda una copia del mundo (tabla `world_history`) y la Gaceta (tabla `gazettes`). Al empezar una partida nueva se borran las de la anterior.

### Corte, plaza y cinemáticas

- **Arriba a la izquierda** está siempre el año ("Año de Gracia 1603"), con cuántos reyes están listos y el plazo que queda.
- **Barra de arriba (una sola fila; en el móvil va abajo y se desliza de lado):** ✍ Acción del turno, ⚔ Ejércitos, ✉ Diplomacia, 🗣 Plaza, 📰 Gaceta, ⚖ Sucesos y *Pasar el año*. Los *Ajustes del reino* (nombre, capital, cultura, religión, color y bandera) van plegados en el panel del rey.
- **Consejo real:** cada rey tiene canciller, mariscal, tesorero, obispo y maestro espía. Cada uno tiene retrato, rasgos, edad, habilidad, lealtad y una ambición. Haciendo clic en uno, el rey le concede audiencia y el consejero le aconseja según cómo va el reino: el oro, los ejércitos propios y ajenos, las relaciones, la fe y el contento, y lo que se rumorea de otras cortes. El rey puede destituirlo y entra otro. Ya funciona:
  - el tesorero leal suma oro;
  - el mariscal leal da moral;
  - un consejero con la lealtad por debajo de 20 puede huir con parte del tesoro, y sale en la Gaceta.
- **Plaza Mayor:** chat público en el que los reyes hablan firmando con su título y su bandera, con discursos, proclamas o retos. Lo leen todos los reinos.
- **Al pasar el año**, a cada jugador conectado le sale una cinemática: un telón granate que se abre, campanas y un pergamino con "Año de Gracia N". Se salta con un clic. Después se abre sola la Gaceta y, al cerrarla, los sucesos del año aparecen uno a uno en el centro: un pergamino con su ilustración en pixel art y botones grandes. "Decidir más tarde" los deja en ⚖ Sucesos. Al entrar en la web, si hay una Gaceta sin leer, se abre sola.
- **Sorteo sin que estén conectados:** en la sala, el admin ve a todos los jugadores registrados con su avatar, su nombre de Discord y su @usuario. Puede apuntarlos o quitarlos del sorteo, sortear y asignar o quitar reinos aunque nadie esté en la web. Cada jugador ve su reino al entrar.

### Rol de foro: historia, acción del turno, Mesa del Máster e informes

Todo vive en `server/src/lore.ts` (tipos en `shared/src/lore.ts`).

- **Historia de cada reino:** se escribe sola desde plantillas la primera vez que se pide. Incluye:
  - fundación, con su fundador y el año;
  - la dinastía y cómo llegó al trono;
  - una guerra con nombre contra el reino vecino más cercano (el rival) y cómo acabó;
  - un tratado con nombre con otro vecino;
  - cultura, fe y enfoque;
  - regimientos con nombre y general;
  - una compañía de mercenarios con capitán y apodo ("Haldor el Tuerto y sus Perros de Guerra");
  - tres personajes notables.

  El admin la corrige o la reescribe entera desde la ficha (✎ *Editar historia*): texto libre, y regimientos, mercenarios y personajes en líneas `a | b | c`. Con 🎲 se escribe otra al azar. Si un rey cambia el nombre de su reino o el suyo, la historia se corrige sola. **Al empezar la partida**, los regimientos y los mercenarios de la historia aparecen como ejércitos en la capital.
- **✍ Acción del turno:** cada rey cuenta en texto libre (título + texto) qué hace su reino ese año. Puede cambiarla hasta que pase el año. Debajo ve sus acciones pasadas con su resultado.
- **Mesa del Máster automática** (`server/src/autoMaster.ts`): en cuanto un rey envía su acción, el servidor la lee sin IA externa, con reglas de palabras y frases en español que tienen en cuenta sinónimos, negaciones ("no vamos a subir impuestos") y la intensidad del texto ("todo el ejército", "algunas tropas"). Detecta una o varias intenciones:
  - guerra o movilización;
  - reclutar o contratar mercenarios;
  - obras;
  - comercio;
  - subir o bajar impuestos;
  - fiestas, fe o espionaje;
  - diplomacia, paz o reformas;
  - exploración, economía de guerra o desmovilización;
  - mano dura o ayuda al pueblo.

  Propone efectos con ventajas y desventajas según el estado del reino (ingresos, población, contento, guerras) y con algo de azar: oro, tropas por tipo, mercenarios, estabilidad, infraestructura, prestigio, relaciones, leyes, guerra o paz y economía de guerra. Los reinos que se nombran en el texto se detectan solos. También escribe el borrador narrado. En la Mesa se ve qué intenciones detectó y por qué palabras. Si el Máster no toca nada, se aplica así al pasar el año. *Guardar mis retoques* la marca como retocada (ya no se recalcula). Hay botones *Recalcular*, *Anular* y *Recalcular todas las automáticas*. Si no entiende la acción, aplica un efecto neutro pequeño y la marca "revisar".
- **Contexto del reino** (`server/src/realmContext.ts`): para resolver cada acción la Mesa reúne:
  - la historia del reino, sus guerras con nombre, rivales y viejos amigos;
  - el rey (rasgos, edad, prestigio), los cinco consejeros (habilidad, lealtad, rasgos, ambición) y los personajes notables;
  - las unidades con nombre y los mercenarios;
  - el oro, los ingresos, la población, la estabilidad, las leyes, las guerras, los pactos y las relaciones;
  - los sucesos del año (peste, sequía…) y las acciones de años anteriores.

  Con las reglas, eso cambia el resultado:
  - un mariscal torpe o cobarde recluta menos y uno hábil, más;
  - un tesorero desleal se queda parte de lo recaudado;
  - el maestro espía decide si pillan a los agentes;
  - un rival histórico perdona la mitad;
  - repetir lo del año anterior rinde menos;
  - cobrar impuestos en plena peste enfada más.

  La crónica cita por su nombre a los consejeros, los personajes, las unidades y las guerras del reino.
- **IA local (Ollama)** (`server/src/ollamaProvider.ts`, opcional): con `RB_AI_PROVIDER=ollama` en el `.env`, cada acción se resuelve primero con las reglas, al instante, y después la IA local la piensa en segundo plano con todo el contexto y la sustituye. Es gratis y no sale del PC. Cómo funciona:
  - va de una en una; con `qwen3:14b` en una RTX 4060 Ti tarda entre 30 y 55 s por acción;
  - devuelve un JSON con intenciones (con cita del texto), efectos, razonamiento, lugar, crónica, comunicado y nota para el espía;
  - el servidor lo valida y recorta según el tamaño del reino;
  - no acepta leyes, guerras, paces, mercenarios ni unidades que el rey no haya pedido;
  - si Ollama no responde o el JSON no vale, se queda lo de las reglas.

  En la Mesa cada propuesta lleva "🧠 IA" o "⚙ Reglas", y arriba se ve si la IA está activa, cuántas consultas lleva y su tiempo medio. El script de arranque enciende Ollama si hace falta. Configuración: `RB_AI_PROVIDER`, `RB_OLLAMA_MODEL` (por defecto `qwen3:14b`), `RB_OLLAMA_URL` y `RB_OLLAMA_THINK=1` para que piense más antes de responder (más lento).
- **⚖ Mesa del Máster (admin):** lista de reinos con su acción (por resolver / resuelta / sin acción). Para cada uno hay efectos rápidos:
  - oro ±;
  - tropas ± por tipo;
  - estabilidad ±;
  - infraestructura ±;
  - economía de guerra o de paz;
  - declarar guerra o firmar paz con otro reino;
  - contratar o licenciar una compañía de mercenarios (con capitán);
  - crear o disolver una unidad con nombre.

  *Redactar borrador* escribe desde plantillas la **Localización**, la narración y los **Efectos inmediatos**, más un **COMUNICADO GLOBAL** si toca (guerra, paz, grandes levas o mercenarios). El admin lo reescribe a su gusto y lo guarda. También puede resolver de oficio un reino que no mandó acción. **Al pasar el año** se aplican los efectos. Los comunicados y las crónicas van en portada de la Gaceta (la crónica se puede dejar privada). Al rey le llega su despacho.
- **Economía de guerra:** el ejército cuesta un 20 % menos, la ficha cuenta la producción como militar y cada provincia pierde 2 de contento al año.
- **📜 Ficha de nación:** muestra:
  - gobernante, dinastía, capital y cultura/religión con su enfoque;
  - población exacta;
  - tesoro con el desglose previsto del año: impuestos, tributos, paga del ejército, mercenarios, flota y balance;
  - fuerzas totales con cada unidad por su nombre, general, lugar y moral, y los mercenarios con su capitán;
  - flota;
  - infraestructura x/10 con una nota;
  - producción mensual en toneladas y a qué se dedica;
  - estabilidad social en % con su explicación;
  - pactos y guerras, personajes notables, y la historia en otra pestaña.

  De los reinos ajenos (botón *Historia de…* en la ficha de cualquier provincia) solo se ve lo público: la historia, el gobernante, la capital, la cultura y los pactos.
- **🕵 Informes:** cada año, cada rey recibe una carta de su maestro espía con *Para / De / Asunto*, saludo, **Hechos constatados** y **Estado de la situación**. Los hechos salen de lo que pasó:
  - batallas propias y cercanas;
  - provincias ganadas o perdidas;
  - tropas extranjeras junto a la frontera, con su general;
  - velas extranjeras;
  - revueltas;
  - ingresos y gastos;
  - un rumor sobre el rival, que unas veces es cierto y otras no.

  El admin puede reescribir cualquier informe (el rey ve la versión retocada).
- **Al pasar el año**, después de la Gaceta, a cada rey le sale su **despacho**: el resultado narrado de su acción y la carta del espía. Si entra más tarde, se le abre al entrar.

### Más simple: el rol antes que la administración

- **Edificios:** hay cinco, de un solo nivel. El rey los construye con un clic desde la ficha de una provincia suya (🔨 *Construir*) y cuestan oro. Cada uno tiene su efecto explicado en una línea:
  - ⚖ Mercado (300): +50 % de oro;
  - ⚔ Cuartel (250): el doble de reclutas;
  - ⛪ Iglesia (200): +10 de contento;
  - 🏰 Fortaleza (400): defensa mucho más dura y guarnición mayor;
  - ⚓ Puerto (300, solo en la costa): 6 barcos al año.

  En los mundos que ya existían, las granjas se convierten en +1 de desarrollo y los niveles 2 y 3 se quedan en uno.
- **Ficha de provincia:** unas líneas narradas ("Villa de Burgo Brava, con unas 45.000 almas… Su gente está tranquila y el lugar crece") y solo tres cifras: oro, reclutas y contento. Los demás números van en *Ver detalles*.
- **Panel del reino:** bandera, nombre, rey y consejo, con solo el tesoro, los soldados y la estabilidad. *📜 Mi reino* abre la ficha de nación, la historia y los informes del espía. En el móvil se pliega en un botón.
- **Tu año:** debajo del año hay una lista con lo que le falta al rey (acción del turno, sucesos por decidir y pasar el año). Se puede pulsar cada línea.
- **Guía del canciller:** la primera vez que entra un rey, su canciller le recibe en audiencia y le explica el juego en cuatro pasos: escribir la acción del turno, hablar con el consejo, leer la Gaceta y pasar el año. Se salta con un clic y se repite con *❓ Guía*.
- **Leyes e imprenta:** el rey las pide en la *Acción del turno*. En la Mesa del Máster hay efectos rápidos para impuestos, reclutamiento y fe.

### Bot de Discord

`server/src/discord.ts`. Necesita `DISCORD_BOT_TOKEN` en el `.env`.

- **Año nuevo, por mensaje privado:** firma el canciller del reino, con la bandera como miniatura (`/api/flag/<id>.png`). En un solo mensaje van:
  - la carta del canciller, con batallas, conquistas y lo que falta este año;
  - el despacho del Máster (lo que pasó con tu acción);
  - la carta del espía;
  - el titular de la Gaceta;
  - los sucesos por decidir, con **botones** para decidirlos desde Discord.
- **Alarma:** un mensaje aparte cuando hay tropas enemigas (en guerra o con mala relación) en tus tierras o junto a tu frontera.
- **Plazo:** recordatorios 24 h antes (solo si el año dura más de 24 h), 2 h y 10 min antes. Solo a quien le falta la acción del turno, decidir sucesos o pulsar listo, y le dice qué le falta. Con el de 2 h, el admin recibe quién falta. Si no hay plazo puesto, cada año dura **24 h** (se cambia en el editor).
- **Canal público:** la Gaceta de cada año, los comunicados globales y las guerras y paces. El admin elige el canal en la Mesa del Máster (🤖 Bot de Discord), o con `RB_DISCORD_CHANNEL` en el `.env`. Ahí mismo hay un botón para mandarse un mensaje de prueba.
- **Comandos de barra:** se registran solos al conectar el bot.
  - `/reino`: estado y lo que te falta;
  - `/gaceta`;
  - `/accion`: un formulario para escribir o cambiar la acción del turno;
  - `/avisos tipo: activar:`.

  Por mensaje privado siguen valiendo estado, turno, gaceta, listo, avisos on/off y ayuda.
- **Avisos por tipo:** año nuevo, plazo, alarmas, cartas y pactos. Cada rey los apaga o enciende en la web (Ajustes del reino → 🔔 Avisos por Discord) o con `/avisos`.
- **Usar los comandos en un servidor:** el bot tiene que estar invitado con permiso de comandos. Enlace: `https://discord.com/oauth2/authorize?client_id=<DISCORD_CLIENT_ID>&scope=bot%20applications.commands&permissions=19456` (ver canal, enviar mensajes e insertar enlaces). En los mensajes privados con el bot funcionan sin más.

### Las decisiones se ven en el mapa

- **Escenas** (`shared/src/marks.ts`, `server/src/marks.ts`, `client/src/scenes/mapMarks.ts`). Cada acción resuelta y cada suceso decidido deja escenas en el mapa. Hay 20 tipos:
  - fiestas: banquete, fiesta, torneo, feria, procesión;
  - poder: propaganda, desfile, leva, saqueo;
  - obras: obras, monumento;
  - gente: inmigración, emigración, refugiados;
  - desgracias: peste, hambruna;
  - otras: mercado, expedición, espionaje, conspiración.
- **Cómo se ven:** de lejos, un icono animado con un bocadillo al pasar el ratón. Con zoom, una escena en pixel art, por ejemplo casitas nuevas en la frontera cuando llega gente.
- **Cuánto duran:** los sucesos 1 año, los cambios 3 años y los monumentos siempre.
- **Quién las ve:** espionaje y conspiración son secretas. Solo las ven su rey y el admin, y aparecen en la capital del reino espiado.
- **Quién las elige:** las reglas o la IA eligen la escena y el sitio. En la Mesa del Máster se cambian, añaden o quitan (*En el mapa*).
- **Migraciones:** abrir puertas o expulsar gente mueve población de verdad entre provincias de frontera, como mucho un 5 % de cada una.
- **La gente habla:** con mucho zoom salen personas con bocadillos. Comentan las escenas, el contento y las leyes, y repiten los rumores de la última Gaceta, sean verdad o no. Los secretos no se cuentan.
- **Paso de año:** al pasar el año, las escenas nuevas aparecen con un estallido.

### Sucesos del año y registro

- **Cuántos hay:** cada rey recibe un **gran asunto** y uno o dos menores al año. El gran asunto pesa un 50 % más, y la cinemática lo enseña primero.
- **Si no elige:** al acabar el año, la corte aplica la primera opción.
- **📜 Registro de sucesos:** está en la Mesa del Máster y solo lo ve el admin. Recoge, por año y reino:
  - cada suceso y sus opciones;
  - la opción aplicada;
  - quién la eligió, cuándo y desde dónde (web o Discord), o si la puso la corte;
  - los efectos de verdad.

  Se filtra por año y por reino. Se guarda en la tabla `event_log`. Los años anteriores al registro se rehacen desde su Gaceta (sin hora ni quién).

### Poderes, corte y motivos

- **Las fes** (`server/src/powers.ts`): el mundo es inventado, así que no hay Roma ni Papa. **Cada religión del mundo** tiene su autoridad, que se genera sola:
  - una institución («el Círculo de los Robles», «la Cátedra de la Luz Perpetua»…);
  - un líder con título según la fe (Gran Patriarca, Archidruida, Gran Muftí, Primer Predicador…);
  - una **sede sagrada** en la provincia más poblada de esa fe.

  El admin lo edita todo en la Mesa (⛪ Poderes y motivos → 🕯 Fes), incluidas las **tolerancias** entre fes (de hermanas a enemigas a muerte). El consejero religioso cambia de nombre según la fe: obispo, metropolita, pastor mayor, cadí o druida.
  - Cada reino tiene **favor** solo con la autoridad de **su religión oficial**, de −100 a 100. Si cambia de religión, cambia de autoridad y el favor empieza de cero.
  - **Sube** con la fe en la acción del año (reglas o IA; el campo «Favor de su fe» de la Mesa), las procesiones y monumentos del mapa, sucesos piadosos y pagar diezmos.
  - **Baja** con saqueos, desaires, traiciones y romper pactos.
  - Al pasar el año, con 50 o más **bendice** (contento y prestigio, como mucho cada 3 años). Con −50 o menos declara **anatema** (contento −4 al año en las provincias de esa fe y relación −10 con los reyes de la misma fe). Perdona al superar −20.
  - A veces pide un **diezmo** o oro para una **guerra santa** contra una fe enemiga (tolerancia −50 o menos) o contra la amenaza; el bot lo avisa. Sin respuesta, −15 de favor.
  - **Denunciar** (150 de oro) y pedir **mediación** de paz (100 de oro) solo valen entre reyes de la misma fe. Quien rechaza la paz mediada pierde favor.
  - **Bodas:** cada fe bendice a los suyos (+5 de prestigio). Entre fes enfrentadas (−30 o menos) nadie la bendice, y con un contrayente en anatema tampoco.
  - Las fes enfrentadas dan **motivos** («Guerra santa» contra un rey de fe hostil) y hay un suceso nuevo, «Misioneros de otra fe».
  - El anatema es público en la ficha; el favor exacto solo lo ven su rey y el admin.
  - La amenaza exterior trae **su propia fe** (por ejemplo, «el Cielo Azul Eterno»).
- **La amenaza exterior** es un país NPC (`npc: 'threat'`) que se despierta desde la Mesa (⛪ Poderes y motivos → 🔥 Amenaza), con nombre, caudillo, lado y año.
  - El año antes hay presagios. Luego entra por la provincia más extrema de su lado y recibe oleadas cada dos años, un 25 % mayores (como mucho 4 ejércitos).
  - Marcha hacia la tierra de reyes más cercana y no paga mantenimiento.
  - Avisa por la Gaceta y por Discord (alarma) a los reinos amenazados.
  - Quien la vence gana prestigio, favor y el logro «Azote de la amenaza». Se da por vencida tras 2 años sin ejércitos ni tierras.
- **Coaliciones y llamadas a las armas.**
  - Hay un pacto nuevo, el **pacto defensivo**, y la alianza pasa a llamarse «Alianza militar».
  - Las coaliciones (contra un rey o contra la amenaza) se crean en el Salón del trono e invitan a otros.
  - Si atacan a un aliado o a un socio de coalición, el aliado recibe una **llamada a las armas** y tiene el año para acudir (entra en guerra, +reputación) o negarse.
  - No contestar es traición: −20 de reputación, −10 de favor, el pacto roto, el logro «Traidor» y la noticia en la Gaceta.
  - La **reputación** (0-100) es pública.
- **Dinastías, apodos y logros.**
  - Los herederos nacen con un rasgo que heredan al reinar.
  - Si el rey muere sin heredero claro (sin hijos, el mayor menor de edad con otro adulto, o a veces con varios hijos) hay **crisis de sucesión**: gobierna un consejo de regencia y el gran asunto del año siguiente es elegir aspirante. El perdedor adulto puede marcharse con sus partidarios.
  - Los hechos del rey (batallas, conquistas, fiestas, piedad, obras, intrigas, lealtad, traiciones) le dan un **apodo**.
  - Hay 14 **logros** visibles en la ficha.
- **Motivos secretos** (`server/src/objectives.ts`). No hay marcador ni ganador.
  - Cada rey tiene 2-3 motivos dentro del mundo: reclamación dinástica sobre una provincia vecina, agravio histórico, deuda, encargo de tu fe, guerra santa, ruta necesaria, pacto antiguo, matrimonio prometido, deuda de honor o una profecía contra la amenaza.
  - Todos apuntan a reyes concretos, y a veces el otro reino recibe un motivo que choca con el primero.
  - Cumplirlo da **recompensas de verdad**: contento, favor, oro, reputación, prestigio o un título como «el Restaurador», «el Defensor de la Fe» o «el Escudo de los Reinos».
  - Si se pasa el plazo, hay castigo: descontento, nobleza inquieta o un pretendiente. Al cerrarse uno, llega otro.
  - Con la IA encendida, el canciller reescribe la historia del motivo.
  - Los espías (carta de espía y espionaje en la acción del año) pueden descubrir motivos ajenos.
  - El admin los ve y edita en la Mesa.
- **El Salón del trono** (`client/src/throne.ts`, botón 🏰 Salón) es la corte en pixel art animado: el rey en el trono, banderas, consejeros (se pinchan para la audiencia), cortesanos y peticionarios.
  - Cambia con el reino: fiesta, luto, guerra, pobreza, riqueza, excomunión o amenaza.
  - Tiene pestañas de Consejo, Motivos, Fe, Alianzas y Logros, y botones a la acción del año, sucesos, ficha y diplomacia.
- **Consejeros con voz** (`server/src/counsel.ts`): el canciller, el mariscal, el tesorero y el obispo dan un consejo breve en primera persona.
  - Con la IA encendida lo escriben ellos, con la historia, personajes, sucesos, vecinos y motivos (en segundo plano y guardado por año en `counsel_cache`). Si no, son plantillas según el estado del reino.
  - El canciller da pistas para los motivos.
- **📖 Guía del reino** (`client/src/wiki.ts`): una wiki barroca con 16 entradas. Hay botones «?» en el Salón, la acción del año, los sucesos, la diplomacia, la ficha y la Mesa, y el tutorial «Funda tu reino» enlaza a ella.
- **Datos:** todo va en `world.data.powers` (se crea solo; no hace falta migración). Hay tabla nueva `counsel_cache`.

### Lo naval

- **Zonas marítimas:** el agua se divide sola en zonas con nombre (Golfo de…, Mar de las Sirenas, Océano Tenebroso…), con bordes discontinuos en el mapa. Las flotas saltan de una zona a otra vecina cada año. Las zonas sin costa son alta mar: allí hay más tormentas y las galeras rinden menos.
- **Puertos:** edificio de las provincias de costa. Cada año un puerto bota hasta 6 barcos. Al empezar la partida se pone un puerto en las provincias de costa más pobladas (un 35 %). El admin puede poner o quitar puertos en la ficha de cada provincia.
- **Barcos** (`shared/src/naval.ts`):
  - galeón: fuerte en alta mar;
  - galera: rápida y fuerte cerca de la costa, floja en alta mar;
  - transporte: lleva 1000 soldados.

  Cada flota tiene un almirante con un rasgo (corsario, cauteloso, navegante, mercante o novato), moral y mantenimiento.
- **Órdenes (panel *Órdenes*):** encargar barcos en un puerto; *Navegar* (clic en una zona de mar vecina, flecha azul); *Embarcar* un ejército que esté en la costa de la zona de una flota propia; *Desembarcar* en una provincia de costa (clic en ella, flecha roja). Desembarcar en tierra ajena tiene la misma penalización que cruzar un río.
- **Batallas navales:** flotas de reinos sin pacto en la misma zona combaten. El perdedor huye a la zona de donde venía. Si se hunden transportes, se ahogan los soldados que llevaban. Al acabar el año hay cañonazos en el mapa y la Gaceta trae el parte con un botón **Ver la batalla**: una escena en pixel art con los barcos disparando.
- **Bloqueo:** una flota de guerra enemiga junto a un puerto le quita la mitad de su oro del año, y en un asedio su fortaleza pierde parte de su fuerza.
- **Rutas comerciales:** pacto nuevo en *Diplomacia*. Da a cada reino `40 + 10 × (puertos de los dos reinos)` de oro al año, salvo que una flota enemiga o los piratas asalten la ruta. Un almirante mercante la protege.
- **Peligros:**
  - tormentas: 12 % al año en alta mar, 3 % en la costa;
  - piratas: atacan a las flotas sin barcos de guerra y a las rutas comerciales.
- **Niebla y exploración:** cada rey solo ve las zonas de mar que tocan sus tierras o que han explorado sus flotas; el resto aparece cubierto de niebla. Al explorar puede aparecer una isla sin señor, un galeón hundido con tesoro o una serpiente marina.
- **Música:** con flota en el mar suena el ambiente *Mar*. Las batallas navales cuentan como guerra.

### Música de ambiente

No hay archivos de audio: la música se compone en el navegador (`client/src/music.ts`, Web Audio) al estilo barroco, con clave, bajo continuo, cuerdas y tambores. Cada ambiente tiene su escala, tempo, progresión de acordes e instrumentos. La melodía se genera al vuelo en frases que se repiten (forma A A B A), así que nunca suena igual.

| Ambiente | Cuándo suena |
|---|---|
| Corte | En la sala y antes de empezar la partida |
| Paz | En el mapa, en tiempos tranquilos |
| Guerra | El año siguiente a una batalla de tu reino |
| Asedio | Si tu reino no tiene capital o su contento medio baja del 30 % |
| Invierno | Con el Gran Invierno, la peste o la sequía |
| Fiesta | Durante un minuto y medio al celebrar un festival |
| Luto | Durante un minuto y medio cuando muere tu rey |
| Gaceta | Mientras lees la Gaceta |

El botón ♪ de abajo a la izquierda enciende y apaga la música y lleva el control de volumen. El navegador se acuerda de lo que elijas. Por las normas de los navegadores, la música empieza con el primer clic en la página.

Para empezar un mundo desde cero borra la fila de la tabla `world` (o el archivo `data/risk-baroque.db` entero, que también borra los usuarios) con el servidor parado.

---

## 1. Requisitos en Windows

1. **Node.js 22 LTS** (o 20+): descárgalo de <https://nodejs.org> e instálalo con las opciones por defecto.
   Comprueba en PowerShell:
   ```powershell
   node -v
   npm -v
   ```
2. **Git**: <https://git-scm.com/download/win>
3. **cloudflared** (para publicarlo):
   ```powershell
   winget install --id Cloudflare.cloudflared
   ```
   Cierra y vuelve a abrir PowerShell y comprueba con `cloudflared --version`.

> `better-sqlite3` trae binarios precompilados para Windows. Si `npm install` intentara compilar y fallara, instala las "Build Tools for Visual Studio" (carga de trabajo *Desarrollo para el escritorio con C++*) y repite.

## 2. Descargar e instalar

```powershell
git clone https://github.com/shinzo2708/risk-baroque.git
cd risk-baroque
npm install
copy .env.example .env
```

## 3. Crear la aplicación de Discord

1. Entra en <https://discord.com/developers/applications> y pulsa **New Application**. Ponle de nombre *Risk Baroque*.
2. Menú **OAuth2**:
   - Copia el **Client ID** → `DISCORD_CLIENT_ID` en `.env`.
   - Pulsa **Reset Secret**, copia el valor → `DISCORD_CLIENT_SECRET` en `.env`. No lo compartas nunca.
   - En **Redirects** pulsa **Add Redirect** y añade (puedes tener varios a la vez):
     - `http://localhost:3000/auth/discord/callback` (para probar en local)
     - `https://TU-URL-PUBLICA/auth/discord/callback` (cuando tengas el túnel, ver paso 6)
   - Pulsa **Save Changes**.
3. **Tu Discord ID** (para ser admin): en Discord ve a *Ajustes de usuario → Avanzado* y activa **Modo desarrollador**. Luego clic derecho sobre tu nombre → **Copiar ID de usuario** → `ADMIN_DISCORD_ID` en `.env`.

## 4. Rellenar `.env`

Abre `.env` con el Bloc de notas (`notepad .env`):

```ini
PORT=3000
PUBLIC_URL=http://localhost:3000
DISCORD_CLIENT_ID=1234567890
DISCORD_CLIENT_SECRET=xxxxxxxx
ADMIN_DISCORD_ID=1111111111
SESSION_SECRET=<pega aquí un secreto largo>
DATABASE_PATH=data/risk-baroque.db
```

Genera `SESSION_SECRET` con:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

`PUBLIC_URL` debe ser **exactamente** la dirección con la que entran los jugadores (sin barra final). El servidor construye con ella la URL de redirect de Discord y la muestra al arrancar; esa URL tiene que estar en la lista de Redirects de Discord.

## 5. Arrancar

### Modo juego (lo normal)

```powershell
npm run build
npm start
```

Abre <http://localhost:3000>. Todo (web, API y Socket.IO) va por el puerto 3000, que es el que publica cloudflared.
Repite `npm run build` cada vez que actualices el código del cliente.

### Modo desarrollo (si vas a tocar código)

```powershell
npm run dev
```

Abre <http://localhost:5173> (Vite con recarga en caliente; reenvía `/api`, `/auth` y `/socket.io` al servidor del puerto 3000). Para que el login funcione en este modo pon `PUBLIC_URL=http://localhost:5173` y añade `http://localhost:5173/auth/discord/callback` a los Redirects de Discord.

La base de datos se crea sola en `data/risk-baroque.db`.

## 6. Publicarlo en Internet con Cloudflare Tunnel

Deja `npm start` corriendo en una ventana y abre **otra** ventana de PowerShell.

### Opción A: túnel rápido (sin cuenta, para probar)

```powershell
cloudflared tunnel --url http://localhost:3000
```

Te dará una URL tipo `https://palabras-al-azar.trycloudflare.com`. Entonces:

1. Pon esa URL en `PUBLIC_URL` del `.env`.
2. Añade `https://palabras-al-azar.trycloudflare.com/auth/discord/callback` a los Redirects de Discord y guarda.
3. Reinicia el servidor (Ctrl+C y `npm start`).
4. Pasa la URL a tus jugadores.

⚠️ La URL **cambia cada vez** que arrancas el túnel rápido, así que hay que repetir estos pasos.

### Opción B: túnel con nombre y dominio fijo (recomendado)

Necesitas una cuenta gratuita de Cloudflare y un dominio gestionado en ella.

```powershell
cloudflared tunnel login
cloudflared tunnel create risk-baroque
cloudflared tunnel route dns risk-baroque risk.tudominio.com
cloudflared tunnel run --url http://localhost:3000 risk-baroque
```

- `PUBLIC_URL=https://risk.tudominio.com`
- Redirect en Discord: `https://risk.tudominio.com/auth/discord/callback`

La URL ya no cambia. Para que el túnel arranque solo con Windows, crea `%USERPROFILE%\.cloudflared\config.yml`:

```yaml
tunnel: risk-baroque
credentials-file: C:\Users\TU_USUARIO\.cloudflared\<ID-DEL-TUNEL>.json
ingress:
  - hostname: risk.tudominio.com
    service: http://localhost:3000
  - service: http_status:404
```

y como administrador: `cloudflared service install`.

Socket.IO funciona por el túnel sin configuración extra (Cloudflare admite WebSockets). Con `PUBLIC_URL` en `https://` las cookies se marcan como `Secure` automáticamente.

## 7. Comprobar que todo va

- <http://localhost:3000/api/health> → `{"ok":true,...}`
- Entra con tu cuenta: debe salir la etiqueta **ADMIN**.
- Entra desde otro dispositivo o navegador por la URL pública con otra cuenta: debe salir como **LÍDER** y ambos os veis en la lista de conectados.

### Problemas típicos

| Síntoma | Solución |
|---|---|
| Discord dice `Invalid OAuth2 redirect_uri` | La URL que muestra el servidor al arrancar ("Redirect de Discord") no está, exactamente igual, en los Redirects de la app de Discord. |
| `Falta la variable … en el archivo .env` | Rellena esa línea en `.env` (en la raíz del proyecto, no en `/server`). |
| "Login de Discord no válido o caducado" | Has tardado más de 10 minutos o has empezado el login en otra URL distinta de `PUBLIC_URL`. Entra siempre por `PUBLIC_URL`. |
| Sale el mensaje "El cliente no está compilado" | Ejecuta `npm run build`. |
| No soy admin | Revisa `ADMIN_DISCORD_ID` (es tu ID numérico, no tu nombre de usuario) y reinicia. |

## Scripts

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor (con recarga) + Vite en paralelo |
| `npm run build` | Compila el cliente a `client/dist` |
| `npm start` | Arranca el servidor en `PORT`, sirviendo el cliente compilado |
| `npm run typecheck` | Comprueba tipos de los tres paquetes |

## Seguridad

- La cookie `rb_session` es `HttpOnly`, `SameSite=Lax` y va firmada con `SESSION_SECRET`; si cambias el secreto, todas las sesiones se cierran.
- El login usa el parámetro `state` de OAuth contra CSRF.
- Socket.IO rechaza conexiones sin sesión válida.
- No subas nunca `.env` ni la carpeta `data/` (ya están en `.gitignore`).

## Notas para el combate (fases siguientes)

Referencias aportadas: dos YouTube Shorts. Del primero solo se pudo leer el título ("Battle of the Bulge (WW2) *Every Day*", canal de animaciones de mapas): un mapa animado día a día donde los frentes avanzan y retroceden. Del segundo no se pudo obtener información automáticamente.

Lo que sugiere para el diseño (pendiente de confirmar):
- Combate resuelto **en el mapa, a nivel de provincia**, no en una pantalla táctica aparte.
- Resolución por turno con animación del avance: la provincia cambia de color cuando cae, y los ejércitos se ven moverse de casilla en casilla.
- Resultado determinista con algo de azar (fuerza de tropas × modificadores de terreno/defensa), en vez de las tiradas de dados clásicas de Risk.
