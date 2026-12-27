'use strict';
/* Au chaud (maintien et cuisson) et registre de nettoyage. Utilise les outils de app.js et resto.js. */

/* ================= Au chaud ================= */
const MIN_MAINTIEN = 60;   // maintien au chaud : 60 °C ou plus
// Températures internes de cuisson sécuritaires (Santé Canada)
const CUISSONS = [
  ['volaille', 'Volaille en morceaux ou hachée', 74],
  ['volaille-entiere', 'Volaille entière', 82],
  ['hache', 'Viande hachée, porc', 71],
  ['piece', 'Pièce de bœuf, veau ou agneau', 63],
  ['poisson', 'Poisson', 70],
  ['oeufs', 'Plat aux œufs', 74],
  ['restes', 'Restes et plats réchauffés', 74],
];
const SORTE = { maintien: 'Maintien au chaud', cuisson: 'Cuisson' };
let chauds = [];
const appareilsChauds = () => lire('appareilsChauds', (CHAUDS_TYPE[typeEtab()] || []).map((nom, i) => ({ id: `chaud-${typeEtab()}${i}`, nom })));
const tropFroid = (x) => x.valeur !== '' && x.valeur !== null && Number(x.valeur) < x.min;

function noterMesure(x, question) {
  x.mesure = prompt(question) || '';
}

async function rafraichirChaud() {
  chauds = (await tousDe('chaud')).sort((a, b) => (b.date + b.heure).localeCompare(a.date + a.heure) || b.cree - a.cree);
  const auj = aujourdhui();
  const zone = $('#chauds');
  zone.innerHTML = '';
  for (const ap of appareilsChauds()) {
    const duJour = chauds.filter((c) => c.sorte === 'maintien' && c.appareilId === ap.id && c.date === auj).reverse();
    const carte = element('div', 'carte');
    const tete = element('div', 'carte-tete');
    tete.append(element('b', '', ap.nom), element('span', 'sous', `min ${MIN_MAINTIEN} °C`));
    const statut = element('p', 'statut');
    if (!duJour.length) {
      statut.classList.add('attente');
      statut.textContent = "Pas encore noté aujourd'hui";
    } else {
      statut.textContent = "Aujourd'hui : " + duJour.slice(-4).map((c) => `${nombre(c.valeur)} °C (${heureLisible(c.heure)})`).join(', ');
      if (duJour.some(tropFroid)) statut.classList.add('rouge');
    }
    const form = element('form', 'saisie');
    const champ = element('input');
    champ.type = 'number'; champ.step = '0.1'; champ.required = true; champ.placeholder = '°C'; champ.inputMode = 'decimal';
    champ.setAttribute('aria-label', `Température ${ap.nom}`);
    form.append(champ, element('button', 'primaire', 'Noter'));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const valeur = Number(champ.value);
      if (!Number.isFinite(valeur)) return;
      const c = { id: nouvelId(), sorte: 'maintien', appareilId: ap.id, nom: ap.nom, categorie: '', min: MIN_MAINTIEN, valeur, date: auj, heure: heureMaintenant(), mesure: '', cree: Date.now() };
      if (tropFroid(c)) noterMesure(c, `${nombre(valeur)} °C : c'est trop froid (minimum ${MIN_MAINTIEN} °C).\nQu'avez-vous fait ? (ex. réchauffé à 74 °C, jeté, appareil réglé plus fort)`);
      await sauver('chaud', c);
      toast(tropFroid(c) ? 'Noté : trop froid' : 'Température notée');
      rafraichirChaud();
    });
    carte.append(tete, statut, form);
    zone.appendChild(carte);
  }
  $('#chauds-vide').hidden = appareilsChauds().length > 0;

  const ul = $('#liste-chaud');
  ul.innerHTML = '';
  for (const c of chauds.slice(0, 40)) {
    const li = element('li', 'ligne');
    const infos = element('div', 'infos');
    infos.append(element('div', 'titre', `${c.nom} : ${nombre(c.valeur)} °C`),
      element('div', 'meta', `${SORTE[c.sorte]}${c.categorie ? ', ' + c.categorie : ''}, min ${c.min} °C, ${dateLisible(c.date)}, ${heureLisible(c.heure)}`));
    if (tropFroid(c)) {
      infos.appendChild(element('span', 'tag rouge', 'Pas assez chaud'));
      if (c.mesure) infos.appendChild(element('div', 'meta', 'Mesure prise : ' + c.mesure));
      else {
        const b = element('button', 'lien', 'Ajouter la mesure prise');
        b.onclick = async () => {
          const m = prompt("Qu'avez-vous fait ? (ex. cuisson prolongée, réchauffé, jeté)");
          if (m) { c.mesure = m; await sauver('chaud', c); rafraichirChaud(); }
        };
        infos.appendChild(b);
      }
    }
    const sup = element('button', 'ghost suppr', '✕');
    sup.setAttribute('aria-label', 'Supprimer ce relevé');
    sup.onclick = async () => {
      if (!confirm(`Supprimer le relevé ${c.nom} ${nombre(c.valeur)} °C du ${dateLisible(c.date)} ?`)) return;
      await effacer('chaud', c.id); rafraichirChaud();
    };
    li.append(infos, sup);
    ul.appendChild(li);
  }
  if (!chauds.length) ul.appendChild(element('li', 'vide', 'Rien de noté pour le moment. Notez la température au cœur des viandes à la fin de la cuisson.'));
  compte('chaud', chaudsManquants());
  majAujourdhui();
}
function chaudsManquants() {
  const auj = aujourdhui();
  return appareilsChauds().filter((ap) => !chauds.some((c) => c.sorte === 'maintien' && c.appareilId === ap.id && c.date === auj)).length;
}

// Cuisson : un aliment, sa catégorie, sa température au cœur
const selCuisson = $('#cu-type');
for (const [cle, nom, min] of CUISSONS) {
  const o = document.createElement('option');
  o.value = cle; o.textContent = `${nom} (${min} °C)`;
  selCuisson.appendChild(o);
}
$('#form-cuisson').addEventListener('submit', async (e) => {
  e.preventDefault();
  const valeur = Number($('#cu-temp').value);
  if (!Number.isFinite(valeur)) return;
  const [, categorie, min] = CUISSONS.find(([cle]) => cle === selCuisson.value);
  const nom = $('#cu-aliment').value.trim() || categorie;
  const c = { id: nouvelId(), sorte: 'cuisson', appareilId: '', nom, categorie, min, valeur, date: aujourdhui(), heure: heureMaintenant(), mesure: '', cree: Date.now() };
  if (tropFroid(c)) noterMesure(c, `${nombre(valeur)} °C : pas assez cuit (minimum ${min} °C au cœur).\nQu'avez-vous fait ? (ex. cuisson prolongée puis vérifiée)`);
  await sauver('chaud', c);
  toast(tropFroid(c) ? 'Noté : pas assez cuit' : 'Cuisson notée');
  $('#cu-aliment').value = ''; $('#cu-temp').value = '';
  rafraichirChaud();
});

function afficherAppareilsChauds() {
  const ul = $('#liste-chauds');
  ul.innerHTML = '';
  for (const ap of appareilsChauds()) {
    const li = element('li', 'ligne');
    const infos = element('div', 'infos');
    infos.append(element('div', 'titre', ap.nom), element('div', 'meta', `Maintien au chaud, min ${MIN_MAINTIEN} °C`));
    const sup = element('button', 'ghost suppr', '✕');
    sup.setAttribute('aria-label', 'Retirer ' + ap.nom);
    sup.onclick = () => {
      if (!confirm(`Retirer « ${ap.nom} » ? Ses relevés déjà notés sont gardés.`)) return;
      ecrire('appareilsChauds', appareilsChauds().filter((x) => x.id !== ap.id));
      afficherAppareilsChauds(); rafraichirChaud();
    };
    li.append(infos, sup);
    ul.appendChild(li);
  }
  if (!appareilsChauds().length) ul.appendChild(element('li', 'vide', 'Aucun appareil pour le moment.'));
}
$('#gerer-chauds').addEventListener('click', () => { afficherAppareilsChauds(); $('#dlg-chauds').showModal(); });
$('#form-chaud-ap').addEventListener('submit', (e) => {
  e.preventDefault();
  const nom = $('#ch-nom').value.trim();
  if (!nom) return;
  ecrire('appareilsChauds', [...appareilsChauds(), { id: nouvelId(), nom }]);
  $('#ch-nom').value = '';
  afficherAppareilsChauds(); rafraichirChaud();
});

EXPORTS.chaud = () => ({
  titre: 'Températures au chaud (maintien et cuisson)', fichier: 'temperatures-chaud',
  note: `Maintien au chaud : ${MIN_MAINTIEN} °C ou plus. Cuisson : température au cœur selon Santé Canada.`,
  lignes: dansPeriode(chauds, 'date').map((c) => ({ ...c, horsNorme: tropFroid(c) })),
  colonnes: [
    ['Date', (c) => c.date, true],
    ['Heure', (c) => heureLisible(c.heure)],
    ['Sorte', (c) => SORTE[c.sorte]],
    ['Appareil ou aliment', (c) => c.nom],
    ['Catégorie', (c) => c.categorie],
    ['Température (°C)', (c) => nombre(c.valeur)],
    ['Minimum (°C)', (c) => c.min],
    ['Conforme', (c) => (c.horsNorme ? 'Non' : 'Oui')],
    ['Mesure prise', (c) => c.mesure],
  ],
});

/* ================= Nettoyage ================= */
const FREQ = { jour: 'Chaque jour', semaine: 'Chaque semaine', mois: 'Chaque mois' };
const NETTOYAGES_DEPART = [
  ['jour', 'Plans de travail et planches lavés et désinfectés'],
  ['jour', 'Trancheuse, robots et ustensiles nettoyés'],
  ['jour', 'Plancher de la cuisine lavé'],
  ['jour', 'Poubelles vidées'],
  ['jour', 'Lavabos à mains : savon et papier remplis'],
  ['semaine', 'Intérieur des réfrigérateurs lavé'],
  ['semaine', 'Filtres de la hotte dégraissés'],
  ['semaine', 'Four, plaques et friteuse nettoyés'],
  ['mois', 'Machine à glace lavée et désinfectée'],
  ['mois', 'Chambre froide et congélateur lavés à fond'],
  ['mois', 'Murs, étagères et dessus des appareils lavés'],
].map(([freq, nom], i) => ({ id: 'n' + i, freq, nom }));
// Ce qui s'ajoute selon le type d'établissement (ids fixes pour que l'historique suive).
const NETTOYAGES_TYPE = {
  pharmacie: [
    ['jour', 'Thermomètre remis à zéro après le relevé'],
    ['semaine', 'Frigo à vaccins : rangement vérifié, rien contre les parois'],
    ['mois', 'Frigo à vaccins nettoyé'],
    ['mois', 'Blocs réfrigérants et glacières de transport vérifiés'],
  ],
  clinique: [
    ['jour', 'Salles de soins : surfaces et tables désinfectées'],
    ['jour', 'Lavabos à mains : savon et papier remplis'],
    ['jour', 'Zone de retraitement des instruments nettoyée'],
    ['mois', 'Frigo à vaccins nettoyé'],
  ],
  rpa: [
    ['jour', 'Chariots et plateaux de service lavés et désinfectés'],
    ['jour', 'Tables de la salle à manger désinfectées après chaque repas'],
    ['semaine', "Cuisinettes d'étage : frigo vérifié et lavé"],
    ['semaine', 'Lave-vaisselle : filtres et bras de lavage nettoyés'],
  ],
  cpe: [
    ['jour', 'Tables et chaises hautes des enfants désinfectées après chaque repas'],
    ['jour', 'Biberons, tétines et vaisselle des poupons lavés et désinfectés'],
    ['jour', 'Lavabos des enfants : savon et papier remplis'],
    ['semaine', 'Frigo des biberons et des lunchs lavé'],
  ],
  traiteur: [
    ['jour', 'Glacières et contenants de livraison lavés et désinfectés'],
    ['semaine', 'Véhicule de livraison : espace de chargement nettoyé'],
  ],
};
const CHAUDS_TYPE = {
  pharmacie: [],
  clinique: [],
  rpa: ['Table chaude', 'Chariot de service chaud'],
  cpe: ['Plats chauds au service'],
  traiteur: ['Réchauds (chafing dish)', 'Boîtes isothermes de livraison'],
};
// Le type d'etablissement peut etre fige par la porte d'entree (/vaccins/, /resto/).
// Verrouille, il gagne sur le reglage et sur ce que le serveur renvoie : la pharmacie
// qui ouvre son adresse ne doit jamais retomber dans le registre de cuisine.
const TYPES_ETAB = ['resto', 'rpa', 'cpe', 'traiteur', 'pharmacie', 'clinique'];
const etabVerrouille = () => {
  // Dans un établissement, c'est son type qui compte, pas la page visitée un jour sur ce téléphone.
  if (typeof equipe === 'function' && equipe()) return '';
  const v = localStorage.getItem('etabVerrouille') || '';
  return TYPES_ETAB.includes(v) ? v : '';
};
function verrouillerEtab(t) {
  if (!TYPES_ETAB.includes(t)) return;
  localStorage.setItem('etabVerrouille', t);
  localStorage.setItem('typeEtab', t);
}
function deverrouillerEtab() { localStorage.removeItem('etabVerrouille'); }
// L'adresse peut aussi le dire directement : /?etab=pharmacie (start_url du raccourci).
(() => {
  const q = new URLSearchParams(location.search).get('etab');
  if (q && !localStorage.getItem('equipe')) verrouillerEtab(q);
})();
const typeEtab = () => etabVerrouille() || localStorage.getItem('typeEtab') || 'resto';
const estSante = () => ['pharmacie', 'clinique'].includes(typeEtab());
const SANS_LISTE_CUISINE = ['pharmacie', 'clinique'];   // ces établissements n'ont pas de tâches de cuisine
const nettoyagesDepart = () => [
  ...(SANS_LISTE_CUISINE.includes(typeEtab()) ? [] : NETTOYAGES_DEPART),
  ...(NETTOYAGES_TYPE[typeEtab()] || []).map(([freq, nom], i) => ({ id: `${typeEtab()}${i}`, freq, nom }))];
let nettoyagesFaits = [];
const nettoyages = () => lire('nettoyages', nettoyagesDepart());
function debutPeriode(freq) {
  if (freq === 'semaine') return debutSemaine();
  if (freq === 'mois') return aujourdhui().slice(0, 8) + '01';
  return aujourdhui();
}
const faitPour = (t) => nettoyagesFaits.filter((f) => f.tacheId === t.id && f.date >= debutPeriode(t.freq));

async function rafraichirNettoyage() {
  nettoyagesFaits = (await tousDe('nettoyage')).sort((a, b) => b.cree - a.cree);
  const zone = $('#groupes-nettoyage');
  zone.innerHTML = '';
  let reste = 0;
  for (const freq of Object.keys(FREQ)) {
    const liste = nettoyages().filter((t) => t.freq === freq);
    if (!liste.length) continue;
    zone.appendChild(element('h2', 'titre-groupe', FREQ[freq]));
    const ul = element('ul', 'taches');
    for (const t of [...liste].sort((a, b) => !!faitPour(a).length - !!faitPour(b).length)) {
      const fait = faitPour(t)[0];
      if (!fait) reste++;
      const li = element('li', 'tache' + (fait ? ' faite' : ''));
      const label = element('label');
      const cb = element('input');
      cb.type = 'checkbox'; cb.checked = !!fait;
      const txt = element('span', 'txt-nettoyage');
      txt.append(element('span', '', t.nom));
      const quand = fait
        ? (fait.date === aujourdhui() ? `Fait aujourd'hui à ${heureLisible(fait.heure)}` : `Fait le ${dateCourte(fait.date)}`)
        : (freq === 'jour' ? '' : freq === 'semaine' ? 'Pas encore fait cette semaine' : 'Pas encore fait ce mois-ci');
      if (quand) txt.append(element('small', 'quand', quand));
      label.append(cb, txt);
      cb.addEventListener('change', async () => {
        if (cb.checked) {
          await sauver('nettoyage', { id: nouvelId(), tacheId: t.id, nom: t.nom, freq: t.freq, date: aujourdhui(), heure: heureMaintenant(), cree: Date.now() });
          toast('Nettoyage noté');
        } else {
          for (const f of faitPour(t)) await effacer('nettoyage', f.id);
        }
        rafraichirNettoyage();
      });
      li.append(label);
      ul.appendChild(li);
    }
    zone.appendChild(ul);
  }
  $('#nettoyage-vide').hidden = nettoyages().length > 0;

  const hist = $('#historique-nettoyage');
  hist.innerHTML = '';
  for (const f of nettoyagesFaits.slice(0, 30)) {
    const li = element('li', 'ligne');
    const infos = element('div', 'infos');
    infos.append(element('div', 'titre', f.nom), element('div', 'meta', `${dateCourte(f.date)}, ${heureLisible(f.heure)}, ${FREQ[f.freq].toLowerCase()}`));
    li.append(infos);
    hist.appendChild(li);
  }
  if (!nettoyagesFaits.length) hist.appendChild(element('li', 'vide', 'Rien de coché pour le moment.'));
  compte('nettoyage', reste);
  majAujourdhui();
}

function afficherNettoyages() {
  const ul = $('#liste-nettoyages');
  ul.innerHTML = '';
  for (const t of nettoyages()) {
    const li = element('li', 'ligne');
    const infos = element('div', 'infos');
    infos.append(element('div', 'titre', t.nom), element('div', 'meta', FREQ[t.freq]));
    const sup = element('button', 'ghost suppr', '✕');
    sup.setAttribute('aria-label', 'Retirer ' + t.nom);
    sup.onclick = () => {
      if (!confirm(`Retirer « ${t.nom} » de la liste ? Ce qui a déjà été coché est gardé.`)) return;
      ecrire('nettoyages', nettoyages().filter((x) => x.id !== t.id));
      afficherNettoyages(); rafraichirNettoyage();
    };
    li.append(infos, sup);
    ul.appendChild(li);
  }
}
$('#gerer-nettoyage').addEventListener('click', () => { afficherNettoyages(); $('#dlg-nettoyages').showModal(); });
$('#form-nettoyage').addEventListener('submit', (e) => {
  e.preventDefault();
  const nom = $('#ne-nom').value.trim();
  if (!nom) return;
  ecrire('nettoyages', [...nettoyages(), { id: nouvelId(), nom, freq: $('#ne-freq').value }]);
  $('#ne-nom').value = '';
  afficherNettoyages(); rafraichirNettoyage();
});

EXPORTS.nettoyage = () => ({
  titre: 'Registre de nettoyage', fichier: 'nettoyage',
  note: 'Chaque ligne est un nettoyage coché dans l\'app, avec la date et l\'heure.',
  lignes: dansPeriode(nettoyagesFaits, 'date'),
  colonnes: [
    ['Date', (f) => f.date, true],
    ['Heure', (f) => heureLisible(f.heure)],
    ['Nettoyage', (f) => f.nom],
    ['Fréquence', (f) => FREQ[f.freq]],
  ],
});

/* ================= Thermomètres ================= */
// Test de la glace : 0 °C, on accepte de -1 à 1 °C.
let thermos = [];
const thermoJuste = (t) => Math.abs(Number(t.valeur)) <= 1;
const thermoCeMois = () => thermos.filter((t) => t.date >= aujourdhui().slice(0, 8) + '01');

async function rafraichirThermos() {
  thermos = (await tousDe('thermos')).sort((a, b) => b.cree - a.cree);
  const ceMois = thermoCeMois();
  const statut = $('#thermo-statut');
  statut.className = 'statut';
  if (!ceMois.length) {
    statut.classList.add('rouge');
    statut.textContent = 'Pas encore vérifié ce mois-ci';
  } else {
    const dernier = ceMois[0];
    statut.textContent = `Vérifié le ${dateLisible(dernier.date)} : ${nombre(dernier.valeur)} °C`;
    if (!thermoJuste(dernier)) { statut.classList.add('rouge'); statut.textContent += ' (pas juste)'; }
  }
  const nom = lire('dernierThermo', '');
  if (nom && !$('#th-nom').value) $('#th-nom').value = nom;

  const ul = $('#liste-thermos');
  ul.innerHTML = '';
  for (const t of thermos.slice(0, 12)) {
    const li = element('li', 'ligne');
    const infos = element('div', 'infos');
    infos.append(element('div', 'titre', `${t.nom} : ${nombre(t.valeur)} °C`), element('div', 'meta', `${dateCourte(t.date)}, ${heureLisible(t.heure)}`));
    if (!thermoJuste(t)) {
      infos.appendChild(element('span', 'tag rouge', 'Pas juste'));
      if (t.mesure) infos.appendChild(element('div', 'meta', 'Mesure prise : ' + t.mesure));
    }
    const sup = element('button', 'ghost suppr', '✕');
    sup.setAttribute('aria-label', 'Supprimer cette vérification');
    sup.onclick = async () => {
      if (!confirm(`Supprimer la vérification du ${dateLisible(t.date)} ?`)) return;
      await effacer('thermos', t.id); rafraichirThermos();
    };
    li.append(infos, sup);
    ul.appendChild(li);
  }
  majAujourdhui();
}
$('#form-thermo').addEventListener('submit', async (e) => {
  e.preventDefault();
  const valeur = Number($('#th-temp').value);
  if (!Number.isFinite(valeur)) return;
  const nom = $('#th-nom').value.trim() || 'Thermomètre';
  ecrire('dernierThermo', nom);
  const t = { id: nouvelId(), nom, valeur, date: aujourdhui(), heure: heureMaintenant(), mesure: '', cree: Date.now() };
  if (!thermoJuste(t)) t.mesure = prompt(`${nombre(valeur)} °C : le thermomètre n'est pas juste (il devrait indiquer 0 °C).\nQu'avez-vous fait ? (ex. réglé à 0, remplacé)`) || '';
  await sauver('thermos', t);
  toast(thermoJuste(t) ? 'Thermomètre juste' : 'Noté : thermomètre pas juste');
  $('#th-temp').value = '';
  rafraichirThermos();
});

EXPORTS.thermos = () => ({
  titre: 'Vérification des thermomètres', fichier: 'thermometres',
  note: 'Test dans l\'eau glacée, une fois par mois : le thermomètre doit indiquer 0 °C (de -1 à 1 °C).',
  lignes: dansPeriode(thermos, 'date').map((t) => ({ ...t, horsNorme: !thermoJuste(t) })),
  colonnes: [
    ['Date', (t) => t.date, true],
    ['Heure', (t) => heureLisible(t.heure)],
    ['Thermomètre', (t) => t.nom],
    ['Température dans la glace (°C)', (t) => nombre(t.valeur)],
    ['Juste', (t) => (t.horsNorme ? 'Non' : 'Oui')],
    ['Mesure prise', (t) => t.mesure],
  ],
});

/* ================= Pour l'écran Aujourd'hui ================= */
// Cartes à ajouter et contrôles du jour pour l'anneau
function jourCuisine() {
  const items = [];
  const auj = aujourdhui();
  const horsDuJour = chauds.filter((c) => c.date === auj && tropFroid(c) && !c.mesure).length;
  if (horsDuJour) items.push(['rouge', 'Au chaud', `${plur(horsDuJour, 'température trop basse', 'températures trop basses')} sans mesure notée`, 'chaud']);
  const manquants = chaudsManquants();
  if (manquants) items.push(['orange', 'Au chaud', `${plur(manquants, 'appareil')} à noter aujourd'hui`, 'chaud']);
  const aFaire = nettoyages().filter((t) => !faitPour(t).length);
  if (aFaire.length) {
    const duJour = aFaire.filter((t) => t.freq === 'jour').length;
    const autres = aFaire.length - duJour;
    const morceaux = [];
    if (duJour) morceaux.push(`${duJour} d'aujourd'hui`);
    if (autres) morceaux.push(`${autres} de la semaine ou du mois`);
    items.push(['', 'Nettoyage', `À faire : ${morceaux.join(', ')}`, 'nettoyage']);
  }
  if (!thermoCeMois().length) items.push(['', 'Thermomètre', 'Vérification du mois à faire (eau glacée)', 'temps']);
  if (typeof jourOptions === 'function') items.push(...jourOptions(), ...(typeof jourVaccins === 'function' ? jourVaccins() : []), ...(typeof jourSante === 'function' ? jourSante() : []));   // options.js
  const quotidiens = nettoyages().filter((t) => t.freq === 'jour');
  return { items, total: quotidiens.length + appareilsChauds().length, faits: quotidiens.filter((t) => faitPour(t).length).length + appareilsChauds().length - manquants };
}

async function rafraichirCuisine() { await Promise.all([rafraichirChaud(), rafraichirNettoyage(), rafraichirThermos()]); }

/* ---------- Type d'établissement ---------- */
// RPA et CPE : pas d'huîtres, la page disparaît (elle revient si on change de type).
// Cartes d'Aujourd'hui à ne pas montrer selon le type d'établissement.
const PAGES_SANS_SANTE = ['chaud', 'refroid', 'prepas', 'plats', 'huitres', 'commandes', 'rappels', 'inspection'];
const pageCachee = (page) => {
  if (page === 'huitres' && ['rpa', 'cpe'].includes(typeEtab())) return true;
  if (['peremptions', 'entretien', 'bris'].includes(page)) return !estSante();
  if (page === 'sterilisation') return typeEtab() !== 'clinique';
  return estSante() && PAGES_SANS_SANTE.includes(page);
};

// Onglets du bas cachés selon le type d'établissement.
const ONGLETS_SANTE = ['peremptions', 'sterilisation'];
const ONGLETS_CACHES = {
  pharmacie: ['prepas', 'sterilisation'],
  clinique: ['prepas', 'peremptions'],   // les péremptions sont dans « Plus »
};
// Ce que devient l'app selon la porte : son nom, son titre, son raccourci.
const MARQUE_TYPE = {
  pharmacie: { titre: 'Cuisto Vaccins', manifeste: 'manifest-vaccins.webmanifest' },
};
function appliquerType() {
  const t = typeEtab();
  document.body.dataset.etab = t;
  if ($('#type-etab')) $('#type-etab').value = t;
  // Verrouille : on cache le menu, il n'y a plus de choix a faire.
  const champType = $('#type-etab')?.closest('label');
  if (champType) champType.hidden = !!etabVerrouille();
  const m = MARQUE_TYPE[t];
  document.title = m ? m.titre : 'Cuisto';
  const titreIos = document.querySelector('meta[name="apple-mobile-web-app-title"]');
  if (titreIos) titreIos.content = m ? m.titre : 'Cuisto';
  const lienManifeste = document.querySelector('link[rel="manifest"]');
  if (lienManifeste) lienManifeste.setAttribute('href', m ? m.manifeste : 'manifest.webmanifest');
  SECTIONS.peremptions.onglet = t === 'clinique' ? 'plus' : 'peremptions';
  document.querySelectorAll('#vue-plus [data-aller]').forEach((b) => { b.hidden = pageCachee(b.dataset.aller); });
  const caches = ONGLETS_CACHES[t] || ONGLETS_SANTE;
  const onglets = [...document.querySelectorAll('.sections [data-onglet]')];
  for (const b of onglets) b.hidden = caches.includes(b.dataset.onglet);
  $('.sections').style.setProperty('--n', onglets.length - caches.length + 1);   // + 1 : le bouton « + »
  if (caches.includes(SECTIONS[sectionActive]?.onglet) || pageCachee(sectionActive)) changerSection('aujourdhui');
  else changerSection(sectionActive);
}
$('#type-etab').addEventListener('change', async (e) => {
  localStorage.setItem('typeEtab', e.target.value);
  appliquerType();
  await rafraichirTout();
});
$('#btn-menu').addEventListener('click', () => { $('#type-etab').value = typeEtab(); });
