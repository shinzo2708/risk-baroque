// Guía del reino: una pequeña wiki barroca dentro de la página, y botones «?»
// que llevan a la entrada de cada pantalla.

export type GuideTopic =
  | 'inicio' | 'accion' | 'sucesos' | 'mapa' | 'ejercitos' | 'diplomacia' | 'coaliciones'
  | 'iglesia' | 'amenaza' | 'salon' | 'consejo' | 'motivos' | 'dinastia' | 'gaceta' | 'discord' | 'mesa';

interface Entry {
  id: GuideTopic;
  icon: string;
  title: string;
  html: string;
}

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
    <p>Lo que hagas también se ve en el <b>mapa</b> (banquetes, obras, migraciones…) y lo nota la <b>Iglesia</b>: templos y procesiones suben su favor; saquear conventos lo hunde.</p>
    <p>Puedes cambiarla hasta que acabe el año. También desde Discord con <code>/accion</code>.</p>` },
  { id: 'sucesos', icon: '⚖', title: 'Los sucesos', html: `
    <p>Cada año a cada rey le salen <b>un gran asunto</b> (pesa un 50 % más) y <b>uno o dos menores</b>: cosechas, pestes, nobles que conspiran, catedrales…</p>
    <p>Eliges una opción en ⚖ Sucesos o con los botones del bot. Si no eliges, <b>la corte aplica la primera</b>.</p>
    <p>Algunas decisiones gustan o disgustan a Roma, y casi todas dejan una escena en el mapa.</p>
    <p>Cuando muere un rey sin heredero claro, el gran asunto es la <b>crisis de sucesión</b>: eliges a quién coronar.</p>` },
  { id: 'mapa', icon: '🗺', title: 'El mapa', html: `
    <p>Arrastra para moverte y usa la rueda para acercarte. Las capas de abajo cambian lo que se ve: política, terreno, población, contento, cultura, religión, bienes, caminos.</p>
    <p>De lejos, los <b>iconos</b> marcan lo que hacen los reinos (pasa el ratón para leerlos). De cerca, se ven las <b>escenas</b> en pixel art y la gente con bocadillos que comenta lo que pasa… y repite rumores, que no siempre son verdad.</p>
    <p>Lo secreto (espías, conspiraciones) solo lo ven su rey y el Máster.</p>` },
  { id: 'ejercitos', icon: '⚔', title: 'Ejércitos y guerra', html: `
    <p>En ⚔ Ejércitos reclutas, licencias y marcas rutas arrastrando. Por camino se va el doble de rápido. Las marchas ocultas cuestan oro.</p>
    <p>Las batallas se resuelven al pasar el año según hombres, tipo de tropa, general, moral, terreno, ríos y murallas. Quien ocupa una provincia sin oposición, la conquista.</p>
    <p>Si atacas a alguien con aliados, sus aliados serán <b>llamados a las armas</b>.</p>` },
  { id: 'diplomacia', icon: '✉', title: 'Diplomacia y pactos', html: `
    <p>En ✉ Diplomacia escribes cartas privadas y propones pactos:</p>
    <ul><li><b>Alianza militar</b>: os defendéis y no podéis atacaros.</li><li><b>Pacto defensivo</b>: solo defensa.</li><li><b>No agresión</b>, <b>paz</b> (5 años), <b>tributo</b>, <b>ruta comercial</b> (oro para los dos) y <b>boda real</b> (la Iglesia la bendice si nadie está excomulgado).</li></ul>
    <p>Romper un pacto baja tu <b>reputación</b> y enfada al pueblo. Y la reputación se ve en la ficha de todos.</p>` },
  { id: 'coaliciones', icon: '🤝', title: 'Coaliciones y llamadas a las armas', html: `
    <p>Una <b>coalición</b> une a varios reyes contra otro rey o contra la amenaza exterior. Se crea en el Salón del trono (🤝 Alianzas) y se invita a los demás.</p>
    <p>Si atacan a un aliado o a un miembro de tu coalición, recibirás una <b>llamada a las armas</b>. Tienes el año para responder:</p>
    <ul><li><b>Acudir</b>: entras en guerra contra el agresor. Ganas reputación y el aprecio de tu aliado.</li><li><b>Negarte</b> (o no contestar): es <b>traición</b>. Pierdes reputación y favor de la Iglesia, el pacto se rompe y la Gaceta lo cuenta.</li></ul>` },
  { id: 'iglesia', icon: '⛪', title: 'La Iglesia', html: `
    <p><b>La Santa Sede</b> no es de ningún jugador. Tiene un <b>favor</b> con cada reino, de −100 a 100, que sube con la piedad (templos, procesiones, diezmos, cruzadas) y baja con las afrentas (saqueos, desaires, traiciones). Los reinos de otra fe ganan favor a la mitad.</p>
    <ul><li>Con mucho favor, el Papa te <b>bendice</b>: contento y prestigio.</li><li>Con muy poco, te <b>excomulga</b>: el pueblo sufre, los reyes fieles se apartan y tus bodas no se reconocen.</li><li>A veces pide un <b>diezmo</b> o dinero para una <b>cruzada</b>. Pagar sube el favor y negarse lo baja.</li><li>Puedes <b>denunciar</b> a otro rey ante Roma, o pedir la <b>mediación</b> del Papa para firmar la paz. Quien la rechaza pierde favor.</li></ul>` },
  { id: 'amenaza', icon: '🔥', title: 'La amenaza exterior', html: `
    <p>Algún día llegará por un borde del mapa una potencia que no es de nadie: una horda, un imperio, una plaga de guerreros… Primero hay <b>presagios</b> en la Gaceta y después llega.</p>
    <p>Crece cada año y ataca las provincias de frontera. Sus ejércitos se ven en el mapa como los demás. Solo, ningún reino aguanta mucho: hay que <b>cooperar</b>.</p>
    <p>Vencerla da prestigio y el favor de la Iglesia, y la coalición que la combata comparte la gloria. El bot avisa por Discord cuando marcha hacia tus tierras.</p>` },
  { id: 'salon', icon: '🏰', title: 'El Salón del trono', html: `
    <p>Es tu corte en pixel art: tu retrato en el trono, tus banderas, tus consejeros y cortesanos. Cambia con el reino: hay fiesta si el pueblo está contento, luto si ha muerto el rey, soldados si hay guerra, mendigos si no hay oro y cofres si sobra.</p>
    <p>Desde aquí escuchas al <b>consejo</b>, lees tus <b>motivos</b>, tratas con la <b>Iglesia</b>, llevas tus <b>alianzas</b> y ves tus <b>logros</b>.</p>` },
  { id: 'consejo', icon: '🗣', title: 'El consejo', html: `
    <p>El canciller, el mariscal, el tesorero y el obispo te aconsejan cada año, cada uno según su cargo y su carácter. A veces no están de acuerdo.</p>
    <p>Con la IA del Máster encendida hablan con sus propias palabras: conocen la historia del reino, sus personajes, los sucesos, los vecinos y tus motivos. El canciller te da pistas para cumplirlos.</p>` },
  { id: 'motivos', icon: '🎯', title: 'Los motivos secretos', html: `
    <p>Cada reino tiene dos o tres <b>motivos</b> que solo conocen su rey y el Máster: una reclamación dinástica sobre una provincia vecina, un agravio que vengar, una deuda que cobrar, un encargo de Roma, una ruta que hace falta, un pacto antiguo o una boda prometida.</p>
    <p>Todos obligan a tratar con <b>otros reyes concretos</b>, y algunos chocan entre sí a propósito. No hay puntos ni ranking:</p>
    <ul><li>Cumplirlo da recompensas de verdad: pueblo contento, favor de Roma, oro, legitimidad o un título.</li><li>No cumplirlo a tiempo trae disgustos: descontento, nobles inquietos o un pretendiente.</li></ul>
    <p>Cuando cierras uno, llega otro. Los <b>espías</b> pueden descubrir los motivos de otros reinos.</p>` },
  { id: 'dinastia', icon: '🌳', title: 'Dinastía, apodos y logros', html: `
    <p>Los reyes envejecen y mueren. Los herederos nacen con un rasgo que heredan al subir al trono. Si al morir el rey no hay heredero claro, hay <b>crisis de sucesión</b>: un regente gobierna hasta que el reino elige.</p>
    <p>Tus hechos te dan un <b>apodo</b> («el Piadoso», «el Conquistador», «el Constructor», «el Pérfido»…), y hay <b>logros</b> visibles en la ficha de cada reino. El árbol familiar está en la ficha (🌳).</p>` },
  { id: 'gaceta', icon: '📰', title: 'La Gaceta', html: `
    <p>El periódico de todos los reinos sale cada año: batallas, conquistas, crónicas del Máster, noticias de Roma, la amenaza, pactos, traiciones, economía y rumores (verdaderos o no).</p>
    <p>Puedes pagar por publicar un comunicado o por difundir un rumor en la próxima Gaceta.</p>` },
  { id: 'discord', icon: '🤖', title: 'El bot de Discord', html: `
    <p>El bot te escribe por privado:</p>
    <ul><li>el despacho de año nuevo;</li><li>recordatorios del plazo;</li><li>alarmas (ejércitos enemigos o la amenaza en tu frontera);</li><li>cartas, pactos y motivos cumplidos o fallidos.</li></ul>
    <p>Decides sucesos con botones y escribes tu acción con <code>/accion</code>. Hay también <code>/reino</code>, <code>/gaceta</code> y <code>/avisos</code> para apagar o encender cada tipo de aviso.</p>` },
  { id: 'mesa', icon: '⚖', title: 'La Mesa del Máster (admin)', html: `
    <p>Resuelve las acciones (sola o retocada), edita escenas del mapa, ve el registro de sucesos y, en ⛪ Poderes:</p>
    <ul><li>maneja la Iglesia (favor, excomuniones, Papa);</li><li>despierta o duerme la amenaza exterior (nombre, lado del mapa y año de llegada);</li><li>disuelve coaliciones;</li><li>ve y edita los motivos de todos los reinos.</li></ul>` },
];

let installed = false;

/** Botón «?» que abre la guía en una entrada. */
export function helpButton(topic: GuideTopic, label = '?'): string {
  return `<button class="help-q" data-guide="${topic}" title="Guía: ${ENTRIES.find((e) => e.id === topic)?.title ?? ''}" aria-label="Guía">${label}</button>`;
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

export function openGuide(topic: GuideTopic = 'inicio') {
  document.querySelector('.guide-overlay')?.remove();
  const overlay = document.createElement('div');
  overlay.className = 'modal guide-overlay';
  overlay.innerHTML = `<div class="modal-box guide" role="dialog" aria-label="Guía del reino">
    <div class="re-head"><div class="hud-title">📖 GUÍA DEL REINO</div><button class="close" aria-label="Cerrar">✕</button></div>
    <div class="guide-wrap">
      <nav class="guide-nav">${ENTRIES.map((e) => `<button data-t="${e.id}">${e.icon} ${e.title}</button>`).join('')}</nav>
      <article class="guide-body"></article>
    </div></div>`;
  document.body.append(overlay);
  const close = () => overlay.remove();
  overlay.addEventListener('click', (e) => e.target === overlay && close());
  overlay.querySelector('.close')!.addEventListener('click', close);
  const body = overlay.querySelector<HTMLElement>('.guide-body')!;
  const show = (t: GuideTopic) => {
    const e = ENTRIES.find((x) => x.id === t) ?? ENTRIES[0];
    body.innerHTML = `<h2>${e.icon} ${e.title}</h2>${e.html}`;
    body.scrollTop = 0;
    overlay.querySelectorAll<HTMLButtonElement>('[data-t]').forEach((b) => b.classList.toggle('on', b.dataset.t === e.id));
  };
  overlay.querySelectorAll<HTMLButtonElement>('[data-t]').forEach((b) => b.addEventListener('click', () => show(b.dataset.t as GuideTopic)));
  show(topic);
}
