import { playScene } from './pixelScene';
// Guía del reino: una pequeña wiki barroca dentro de la página, y botones «?»
// que llevan a la entrada de cada pantalla.

export type GuideTopic =
  | 'inicio' | 'accion' | 'sucesos' | 'mapa' | 'ejercitos' | 'diplomacia' | 'coaliciones'
  | 'iglesia' | 'amenaza' | 'salon' | 'consejo' | 'motivos' | 'dinastia' | 'gaceta' | 'discord' | 'mesa'
  | 'primeros' | 'paneles' | 'economia' | 'leyes' | 'vidacorte' | 'dioses';

interface Entry {
  id: GuideTopic;
  icon: string;
  title: string;
  html: string;
  /** Escena animada en pixel art que ilustra el capítulo. */
  scene?: string;
}

/** Capítulos del manual, en orden y por secciones. */
const SECTIONS: { name: string; ids: GuideTopic[] }[] = [
  { name: 'Empezar', ids: ['inicio', 'primeros', 'paneles'] },
  { name: 'Tu reino', ids: ['accion', 'sucesos', 'economia', 'leyes', 'dinastia'] },
  { name: 'La corte', ids: ['salon', 'vidacorte', 'consejo', 'motivos'] },
  { name: 'Guerra y diplomacia', ids: ['mapa', 'ejercitos', 'diplomacia', 'coaliciones', 'amenaza'] },
  { name: 'La fe', ids: ['iglesia', 'dioses'] },
  { name: 'Noticias', ids: ['gaceta', 'discord'] },
  { name: 'El Máster', ids: ['mesa'] },
];
const SCENE_OF: Partial<Record<GuideTopic, string>> = {
  inicio: 'court', primeros: 'village', paneles: 'study', accion: 'study', sucesos: 'omen', economia: 'merchant', leyes: 'court', dinastia: 'wedding',
  salon: 'court', vidacorte: 'festin', consejo: 'court', motivos: 'crypt', mapa: 'river', ejercitos: 'knight', diplomacia: 'inn', coaliciones: 'tournament',
  amenaza: 'storm', iglesia: 'temple', dioses: 'miracle', gaceta: 'tavern', discord: 'hermit', mesa: 'sign',
};

const chips = `<p class="g-tip">Antes de pulsar algo importante verás unas etiquetas: <b>💰</b> lo que cuesta o se gana, <b>▶</b> lo que pasará, <b>😊</b> quién se alegra, <b>😠</b> quién se enfada y <b>⚖</b> si antes lo tiene que aprobar el Máster.</p>`;

const NEW_ENTRIES: Entry[] = [
  { id: 'primeros', icon: '🧭', title: 'Primeros pasos', html: `
    <p>La barra de arriba tiene todo lo que puedes hacer, agrupado para que no se pierda nada:</p>
    <div class="g-cols">
      <div class="g-card"><b>🏰 Mi reino ▾</b>El Salón del trono, <b>La corte</b> (hablar, planes, herederos), Corte y dioses, y el Inventario.</div>
      <div class="g-card"><b>✍ Acción del año</b>Lo que hace tu reino, contado con tus palabras. Lo resuelve el Máster.</div>
      <div class="g-card"><b>⚖ Sucesos</b>Las decisiones del año y tus leyes, cada opción con su coste y a quién gusta.</div>
      <div class="g-card"><b>⚔ Ejércitos</b>Reclutar, marchar, navegar y desembarcar.</div>
      <div class="g-card"><b>🌍 El mundo ▾</b>Diplomacia, la Gaceta, la plaza pública y la historia del mapa.</div>
      <div class="g-card"><b>Pasar el año ⏳</b>Cuando todos están listos, el año se resuelve.</div>
    </div>
    <p>El botón que <b>brilla</b> es lo siguiente que te toca hacer. Los números rojos son cosas que esperan tu atención.</p>
    <p><b>Pasa el ratón</b> por encima de cualquier botón, número o icono y te dirá qué es (en el móvil, mantenlo pulsado).</p>
    ${chips}` },
  { id: 'paneles', icon: '🪟', title: 'Ventanas a tu medida', html: `
    <p>Todas las ventanas y paneles (ejércitos, flotas, la ficha de la provincia, el reino, la corte…) se pueden poner como te guste:</p>
    <div class="g-cols">
      <div class="g-card"><b>Mover</b>Arrastra la ventana por su título.</div>
      <div class="g-card"><b>Cambiar el tamaño</b>Arrastra la esquina de abajo a la derecha (las rayitas doradas).</div>
      <div class="g-card"><b>Letra más grande o pequeña</b>Pasa el ratón por la ventana y usa <b>A−</b> y <b>A+</b> arriba a la derecha.</div>
      <div class="g-card"><b>Volver a como estaba</b>El botón <b>⟲</b> deja la ventana con su tamaño y sitio de siempre.</div>
    </div>
    <p>El juego lo recuerda en este navegador: la próxima vez la ventana saldrá igual.</p>` },
  { id: 'economia', icon: '💰', title: 'Economía y edificios', html: `
    <p>El oro sale de tus provincias cada año. Cada una da más cuanto más:</p>
    <div class="g-cols">
      <div class="g-card"><b>👥 Gente</b>Medio oro por cada 1000 habitantes, antes de lo demás.</div>
      <div class="g-card"><b>😊 Contenta</b>Con contento 100 rinde el 100 %; con 0, solo el 40 %.</div>
      <div class="g-card"><b>🏗 Desarrollada</b>Cada nivel de desarrollo suma un 10 %.</div>
      <div class="g-card"><b>👑 Capital</b>La capital da un 25 % más.</div>
    </div>
    <p>Los impuestos (ver <i>Leyes</i>) multiplican todo. Los ejércitos y flotas cuestan mantenimiento cada año: si el tesoro no llega, mal asunto.</p>
    <p><b>Edificios</b> (uno de cada tipo por provincia):</p>
    <div class="g-cols">
      <div class="g-card"><b>⚖ Mercado · 300 oro</b>+50 % de oro en la provincia.</div>
      <div class="g-card"><b>⚔ Cuartel · 250 oro</b>El doble de reclutas cada año.</div>
      <div class="g-card"><b>⛪ Templo · 200 oro</b>+10 de contento: la provincia es más estable.</div>
      <div class="g-card"><b>🏰 Fortaleza · 400 oro</b>Defensa mucho más dura y guarnición mayor.</div>
      <div class="g-card"><b>⚓ Puerto · 300 oro</b>Bota barcos y abre la provincia al mar.</div>
    </div>
    <p>Para construir: pídeselo a un consejero en <b>🗣 La corte</b> (el plan se aplica al aceptarlo) o escríbelo en tu <b>✍ Acción del año</b>.</p>
    <p class="g-tip">Una provincia con contento por debajo de 20 puede rebelarse, y por debajo de 5, independizarse.</p>` },
  { id: 'leyes', icon: '📜', title: 'Las leyes', html: `
    <p>Cada reino tiene tres leyes. Las ves en <b>⚖ Sucesos</b>, con lo que hace cada opción:</p>
    <div class="g-cols">
      <div class="g-card"><b>Impuestos</b>Bajos: −25 % de oro, +6 de contento y gustan a los mercaderes. Altos: +30 % de oro, −8 de contento y los mercaderes se quejan.</div>
      <div class="g-card"><b>Reclutamiento</b>Leva forzosa: +60 % de reclutas y −6 de contento. Los capitanes (partido de la espada) la aplauden.</div>
      <div class="g-card"><b>Religión</b>Ortodoxia estricta: el clero contento y los de otra fe castigados. Tolerancia: el castigo por otra fe o cultura se reduce a la mitad.</div>
    </div>
    <p>Para cambiar una ley, díselo a tu tesorero, canciller u obispo en <b>🗣 La corte</b>: te propondrán el plan y se aplica al aceptarlo. También puedes pedirlo en tu acción del año.</p>` },
  { id: 'vidacorte', icon: '🏛', title: 'La vida de la corte', html: `
    <p>En <b>🏰 Mi reino ▾ → 🗣 La corte</b> hablas con tus consejeros, herederos, bufón y cargos. Lo que les dices <b>tiene consecuencias</b>: recuerdan cómo les tratas (respeto, afecto y miedo) y te proponen cosas.</p>
    <div class="g-cols">
      <div class="g-card"><b>📋 Despacho</b>Los planes de tus consejeros, con un botón para aceptar. Leyes, impuestos, obras, reclutar o mover tropas, pactos, intrigas, fiestas y regalos <b>se aplican al momento</b>.</div>
      <div class="g-card"><b>⚖ Lo que mira el Máster</b>Conspiraciones, oro de más de 200, tierras, títulos y cargos, bodas, guerras, destituir o ejecutar a alguien y audiencias. Te llega carta con lo que decida.</div>
      <div class="g-card"><b>🎭 Dilemas</b>Duelos, amores, enfermedades, sobornos, herederos que se pelean, nobles y clérigos que protestan. Si no eliges, al pasar el año se resuelven solos.</div>
      <div class="g-card"><b>👶 Herederos</b>Puedes intentar tener un hijo con tu consorte o con otra persona. Puede salir bien, venir gemelos o con algún mal, o no haber suerte. Un bastardo trae escándalo… y la opción de legitimarlo.</div>
      <div class="g-card"><b>⚕ Cargos</b>Médico (cura, ayuda en los partos), astrólogo (presagios) y capitán de la guardia (descubre tramas y sobornos). Cobran sueldo cada año.</div>
      <div class="g-card"><b>🔗 Lazos</b>Cómo te ven el pueblo, la nobleza y el clero; las facciones de la corte y por qué están contentas o no; amistades, enemistades, amores, sobornos extranjeros y chismes.</div>
    </div>
    <p>Las cuatro facciones quieren cosas distintas: <b>⚔ la espada</b> guerra y ejército grande, <b>🪶 la pluma</b> paz, comercio y arcas llenas, <b>✝ el partido devoto</b> fe estricta y templos, y <b>🕯 la camarilla</b> intrigas y oro para los suyos.</p>
    ${chips}` },
  { id: 'dioses', icon: '✨', title: 'Los dioses', html: `
    <p>Cada religión tiene su propio panteón: dioses con nombre, dominio y carácter. Los ves en <b>🏰 Mi reino ▾ → 👑 Corte y dioses</b>.</p>
    <div class="g-cols">
      <div class="g-card"><b>🙏 Favor</b>Cada dios te mira mejor o peor según lo que haces: ofrendas, templos, procesiones… o saqueos y herejías.</div>
      <div class="g-card"><b>⭐ Patrón</b>Puedes elegir un dios patrón para tu reino.</div>
      <div class="g-card"><b>⚡ Actos divinos</b>Cada año los dioses pueden obrar milagros, castigar con plagas o tormentas, mandar sueños y señales o elegir un campeón. El Máster los aprueba.</div>
      <div class="g-card"><b>🌙 Sueños</b>A veces un dios pide algo en sueños (una ofrenda, una peregrinación, un templo). Cumplirlo trae su favor.</div>
      <div class="g-card"><b>🔥 Herejías y guerras santas</b>Las herejías se extienden; puedes perseguirlas. Los lugares santos se pueden conquistar en guerra santa (+10 % de ataque).</div>
      <div class="g-card"><b>🐎 Viajes del rey</b>Festines, duelos, educar al heredero, buscar consorte o peregrinar: viajes por etapas con finales que no se saben de antemano.</div>
    </div>` },
];

const ENTRIES: Entry[] = [
  { id: 'inicio', icon: '👑', title: 'Cómo se juega', html: `
    <p><b>Risk Baroque</b> es un rol por turnos: <b>cada turno es un año</b>. Durante el año, cada rey decide en calma y, cuando se acaba el plazo (o todos pulsan <i>Pasar el año</i>), todo se resuelve a la vez.</p>
    <p>Cada año, un rey hace <b>tres cosas</b>:</p>
    <ol><li><b>Escribe su acción del año</b> (✍), en texto libre: qué hace su reino.</li><li><b>Decide sus sucesos</b> (⚖): un gran asunto y uno o dos menores.</li><li><b>Mueve sus ejércitos</b> (⚔) si quiere, y trata con los demás reyes (✉).</li></ol>
    <p>Al pasar el año llega la <b>Gaceta</b> con todo lo que ha ocurrido, el <b>despacho</b> de tu canciller y el informe de tu espía.</p>
    <p>No hay marcador ni ganador: hay <b>motivos</b> (🎯) que empujan a tu reino a pactar, casarse, pelear o traicionar. Lo demás es la historia que escribáis entre todos.</p>` },
  { id: 'accion', icon: '✍', title: 'La acción del año', html: `
    <p>Es lo más importante: cuentas, como en un foro de rol, qué hace tu reino este año. Leyes, impuestos, obras, fiestas, intrigas, embajadas, reclutas…</p>
    <p>La <b>Mesa del Máster</b> la lee (con reglas o con la IA), decide las consecuencias con sus <b>ventajas y desventajas</b> y escribe la crónica. Cuanto más concreta y coherente con tu reino, mejor sale.</p>
    <p>Lo que hagas también se ve en el <b>mapa</b> (banquetes, obras, migraciones…) y lo nota <b>la fe de tu reino</b>: templos y procesiones suben su favor; saquear santuarios lo hunde.</p>
    <p>Puedes cambiarla hasta que acabe el año. También desde Discord con <code>/accion</code>.</p>` },
  { id: 'sucesos', icon: '⚖', title: 'Los sucesos', html: `
    <p>Cada año a cada rey le salen <b>un gran asunto</b> (pesa un 50 % más) y <b>uno o dos menores</b>: cosechas, pestes, nobles que conspiran, catedrales…</p>
    <p>Eliges una opción en ⚖ Sucesos o con los botones del bot. Si no eliges, <b>la corte aplica la primera</b>.</p>
    <p>Algunas decisiones gustan o disgustan a la fe de tu reino, y casi todas dejan una escena en el mapa.</p>
    <p>Cuando muere un rey sin heredero claro, el gran asunto es la <b>crisis de sucesión</b>: eliges a quién coronar.</p>` },
  { id: 'mapa', icon: '🗺', title: 'El mapa', html: `
    <p>Arrastra para moverte y usa la rueda para acercarte. Las capas de abajo cambian lo que se ve: política, terreno, población, contento, cultura, religión, bienes, caminos.</p>
    <p>De lejos, los <b>iconos</b> marcan lo que hacen los reinos (pasa el ratón para leerlos). De cerca, se ven las <b>escenas</b> en pixel art y la gente con bocadillos que comenta lo que pasa… y repite rumores, que no siempre son verdad.</p>
    <p>Lo secreto (espías, conspiraciones) solo lo ven su rey y el Máster.</p>` },
  { id: 'ejercitos', icon: '⚔', title: 'Ejércitos y guerra', html: `
    <p>En ⚔ Ejércitos reclutas, licencias y marcas rutas arrastrando. Por camino se va el doble de rápido. Las marchas ocultas cuestan oro.</p>
    <p>Las batallas se resuelven al pasar el año según hombres, tipo de tropa, general, moral, terreno, ríos y murallas. Quien ocupa una provincia sin oposición, la conquista.</p>
    <p>Si atacas a alguien con aliados, sus aliados serán <b>llamados a las armas</b>.</p>
    <div class="g-cols">
      <div class="g-card"><b>Marchar</b>Pulsa «Marchar» y haz clic en el destino, o arrastra el estandarte del ejército. Mayús + clic añade paradas.</div>
      <div class="g-card"><b>Reclutar</b>Al elegir provincia, tropa y hombres ves al momento lo que cuesta, el mantenimiento y la gente que sale de la provincia.</div>
      <div class="g-card"><b>Flotas</b>Navegar a una zona de mar vecina, embarcar ejércitos que estén en la costa y desembarcar.</div>
    </div>
    <p class="g-tip">El panel de ejércitos se puede agrandar, mover y poner con letra más grande: mira «Ventanas a tu medida».</p>` },
  { id: 'diplomacia', icon: '✉', title: 'Diplomacia y pactos', html: `
    <p>En ✉ Diplomacia escribes cartas privadas y propones pactos:</p>
    <ul><li><b>Alianza militar</b>: os defendéis y no podéis atacaros.</li><li><b>Pacto defensivo</b>: solo defensa.</li><li><b>No agresión</b>, <b>paz</b> (5 años), <b>tributo</b>, <b>ruta comercial</b> (oro para los dos) y <b>boda real</b> (cada fe bendice a los suyos si nadie está en anatema; entre fes enfrentadas, nadie la bendice).</li></ul>
    <p>Cada botón de pacto dice lo que hace y a quién gusta (por ejemplo, la paz y el comercio alegran a los mercaderes de tu corte; la paz aburre a los capitanes).</p>
    <p>Romper un pacto baja tu <b>reputación</b> y enfada al pueblo. Y la reputación se ve en la ficha de todos.</p>` },
  { id: 'coaliciones', icon: '🤝', title: 'Coaliciones y llamadas a las armas', html: `
    <p>Una <b>coalición</b> une a varios reyes contra otro rey o contra la amenaza exterior. Se crea en el Salón del trono (🤝 Alianzas) y se invita a los demás.</p>
    <p>Si atacan a un aliado o a un miembro de tu coalición, recibirás una <b>llamada a las armas</b>. Tienes el año para responder:</p>
    <ul><li><b>Acudir</b>: entras en guerra contra el agresor. Ganas reputación y el aprecio de tu aliado.</li><li><b>Negarte</b> (o no contestar): es <b>traición</b>. Pierdes reputación y favor de tu fe, el pacto se rompe y la Gaceta lo cuenta.</li></ul>` },
  { id: 'iglesia', icon: '🕯', title: 'Las fes', html: `
    <p>Cada religión del mundo tiene su propia <b>autoridad</b>, que no es de ningún jugador: una institución con nombre, un líder con su título (Gran Patriarca, Archidruida, Gran Muftí, Sumo Sacerdote…) y una <b>sede sagrada</b> en una ciudad del mapa. Lo ves en el Salón del trono (🕯 Fe) y en la ficha de cada reino.</p>
    <p>Cada reino trata solo con la autoridad de <b>su religión oficial</b>. Su <b>favor</b>, de −100 a 100, sube con la piedad (templos, procesiones, diezmos, guerras santas) y baja con las afrentas (saqueos, desaires, traiciones).</p>
    <ul><li>Con mucho favor, tu fe te <b>bendice</b>: contento y prestigio.</li><li>Con muy poco, te declara <b>anatema</b>: sufren tus provincias de esa fe, los reyes de tu misma fe se apartan y ninguna fe bendice tus bodas.</li><li>A veces pide un <b>diezmo</b> o oro para una <b>guerra santa</b> contra otra fe enemiga o contra la amenaza. Pagar sube el favor y negarse lo baja.</li><li>Puedes <b>denunciar</b> a otro rey de tu misma fe, o pedir que tu fe <b>medie la paz</b> con un rey de tu misma fe. Quien la rechaza pierde favor.</li></ul>
    <p>Entre fes hay <b>tolerancia u hostilidad</b>. Las fes enfrentadas no bendicen bodas mixtas, piden guerras santas y dan motivos de guerra. Si un rey cambia de religión, cambia su autoridad y su favor empieza de cero.</p>` },
  { id: 'amenaza', icon: '🔥', title: 'La amenaza exterior', html: `
    <p>Algún día llegará por un borde del mapa una potencia que no es de nadie: una horda, un imperio, una plaga de guerreros… Primero hay <b>presagios</b> en la Gaceta y después llega.</p>
    <p>Crece cada año y ataca las provincias de frontera. Sus ejércitos se ven en el mapa como los demás. Solo, ningún reino aguanta mucho: hay que <b>cooperar</b>.</p>
    <p>Vencerla da prestigio y el favor de tu fe (la amenaza trae su propia fe), y la coalición que la combata comparte la gloria. El bot avisa por Discord cuando marcha hacia tus tierras.</p>` },
  { id: 'salon', icon: '🏰', title: 'El Salón del trono', html: `
    <p>Es tu corte en pixel art: tu retrato en el trono, tus banderas, tus consejeros y cortesanos. Cambia con el reino: hay fiesta si el pueblo está contento, luto si ha muerto el rey, soldados si hay guerra, mendigos si no hay oro y cofres si sobra.</p>
    <p>Desde aquí escuchas al <b>consejo</b>, lees tus <b>motivos</b>, tratas con <b>tu fe</b>, llevas tus <b>alianzas</b> y ves tus <b>logros</b>.</p>` },
  { id: 'consejo', icon: '🗣', title: 'El consejo', html: `
    <p>El canciller, el mariscal, el tesorero y el obispo te aconsejan cada año, cada uno según su cargo y su carácter. A veces no están de acuerdo.</p>
    <p>Con la IA del Máster encendida hablan con sus propias palabras: conocen la historia del reino, sus personajes, los sucesos, los vecinos y tus motivos. El canciller te da pistas para cumplirlos.</p>` },
  { id: 'motivos', icon: '🎯', title: 'Los motivos secretos', html: `
    <p>Cada reino tiene dos o tres <b>motivos</b> que solo conocen su rey y el Máster: una reclamación dinástica sobre una provincia vecina, un agravio que vengar, una deuda que cobrar, un encargo de tu fe, una guerra santa, una ruta que hace falta, un pacto antiguo o una boda prometida.</p>
    <p>Todos obligan a tratar con <b>otros reyes concretos</b>, y algunos chocan entre sí a propósito. No hay puntos ni ranking:</p>
    <ul><li>Cumplirlo da recompensas de verdad: pueblo contento, favor de tu fe, oro, legitimidad o un título.</li><li>No cumplirlo a tiempo trae disgustos: descontento, nobles inquietos o un pretendiente.</li></ul>
    <p>Cuando cierras uno, llega otro. Los <b>espías</b> pueden descubrir los motivos de otros reinos.</p>` },
  { id: 'dinastia', icon: '🌳', title: 'Dinastía, apodos y logros', html: `
    <p>Los reyes envejecen y mueren. Los herederos nacen con un rasgo que heredan al subir al trono. Si al morir el rey no hay heredero claro, hay <b>crisis de sucesión</b>: un regente gobierna hasta que el reino elige.</p>
    <p>Tus hechos te dan un <b>apodo</b> («el Piadoso», «el Conquistador», «el Constructor», «el Pérfido»…), y hay <b>logros</b> visibles en la ficha de cada reino. El árbol familiar está en la ficha (🌳).</p>` },
  { id: 'gaceta', icon: '📰', title: 'La Gaceta', html: `
    <p>El periódico de todos los reinos sale cada año: batallas, conquistas, crónicas del Máster, noticias de los templos, la amenaza, pactos, traiciones, economía y rumores (verdaderos o no).</p>
    <p>Puedes pagar por publicar un comunicado o por difundir un rumor en la próxima Gaceta.</p>` },
  { id: 'discord', icon: '🤖', title: 'El bot de Discord', html: `
    <p>El bot te escribe por privado:</p>
    <ul><li>el despacho de año nuevo;</li><li>recordatorios del plazo;</li><li>alarmas (ejércitos enemigos o la amenaza en tu frontera);</li><li>cartas, pactos y motivos cumplidos o fallidos.</li></ul>
    <p>Decides sucesos con botones y escribes tu acción con <code>/accion</code>. Hay también <code>/reino</code>, <code>/gaceta</code> y <code>/avisos</code> para apagar o encender cada tipo de aviso.</p>` },
  { id: 'mesa', icon: '⚖', title: 'La Mesa del Máster (admin)', html: `
    <p><b>🔥 Lo urgente</b>, arriba del todo, junta lo que espera tu decisión (peticiones y planes de las cortes, actos de los dioses y acciones que la Mesa no entendió), de lo más urgente a lo que puede esperar. Cada cosa trae una recomendación: de la IA si está encendida, si no de las reglas. Puedes aprobar o rechazar ahí mismo, o seguir todas las recomendaciones de aprobar de golpe.</p>
    <p>Resuelve las acciones (sola o retocada), edita escenas del mapa, ve el registro de sucesos y, en ⛪ Poderes:</p>
    <ul><li>maneja las fes: el nombre, el líder, el título y la sede de cada una, las tolerancias entre ellas, y el favor y el anatema de cada reino;</li><li>despierta o duerme la amenaza exterior (nombre, lado del mapa y año de llegada);</li><li>disuelve coaliciones;</li><li>ve y edita los motivos de todos los reinos.</li></ul>` },
];

let installed = false;

/** Botón «?» que abre la guía en una entrada. */
export function helpButton(topic: GuideTopic, label = '?'): string {
  return `<button class="help-q" data-guide="${topic}" title="Manual: ${ALL().find((e) => e.id === topic)?.title ?? ''}" aria-label="Manual">${label}</button>`;
}

/** Un solo escuchador para todos los botones «?» de la página. */
export function installGuideButtons() {
  if (installed) return;
  installed = true;
  document.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-guide]');
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    openGuide(b.dataset.guide as GuideTopic);
  }, true);
}

const ALL = (): Entry[] => [...ENTRIES, ...NEW_ENTRIES];

export function openGuide(topic: GuideTopic = 'inicio') {
  document.querySelector('.guide-overlay')?.remove();
  const overlay = document.createElement('div');
  overlay.className = 'modal guide-overlay';
  overlay.innerHTML = `<div class="modal-box guide" role="dialog" aria-label="Guía del reino">
    <div class="re-head"><div class="hud-title">📖 MANUAL DEL REINO</div><button class="close" aria-label="Cerrar">✕</button></div>
    <div class="guide-wrap">
      <nav class="guide-nav">${SECTIONS.map((sec) => `<div class="g-sec">${sec.name}</div>${sec.ids.map((id) => ALL().find((e) => e.id === id)).filter((e): e is Entry => !!e).map((e) => `<button data-t="${e.id}">${e.icon} ${e.title}</button>`).join('')}`).join('')}</nav>
      <article class="guide-body"></article>
    </div></div>`;
  document.body.append(overlay);
  let stopArt = () => {};
  const close = () => {
    stopArt();
    overlay.remove();
  };
  overlay.addEventListener('click', (e) => e.target === overlay && close());
  overlay.querySelector('.close')!.addEventListener('click', close);
  const body = overlay.querySelector<HTMLElement>('.guide-body')!;
  const show = (t: GuideTopic) => {
    const e = ALL().find((x) => x.id === t) ?? ENTRIES[0];
    stopArt();
    const scene = e.scene ?? SCENE_OF[e.id];
    body.innerHTML = `<h2>${e.icon} ${e.title}</h2>${scene ? '<canvas class="guide-art"></canvas>' : ''}${e.html}`;
    const cv = body.querySelector<HTMLCanvasElement>('.guide-art');
    if (cv && scene) stopArt = playScene(cv, scene, { colorA: '#7a1f2b', colorB: '#2a4d7a' });
    body.scrollTop = 0;
    overlay.querySelectorAll<HTMLButtonElement>('[data-t]').forEach((b) => b.classList.toggle('on', b.dataset.t === e.id));
  };
  overlay.querySelectorAll<HTMLButtonElement>('[data-t]').forEach((b) => b.addEventListener('click', () => show(b.dataset.t as GuideTopic)));
  show(topic);
}
