'use strict';
/* Pharmacies et cliniques : péremptions, stérilisation, entretien et pertes de vaccins.
   Utilise les outils de app.js, resto.js, cuisine.js et vaccins.js.
   Aucun renseignement sur les patients ici, seulement les produits et les appareils. */

const JOURS_AVIS = 30;   // on avertit un mois avant la péremption

function remplirListe(id, valeurs) {
  const dl = $(id);
  dl.innerHTML = '';
  for (const v of [...new Set(valeurs.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'))) {
    const o = element('option'); o.value = v; dl.appendChild(o);
  }
}
function boutonSupprimer(nom, question, faire) {
  const b = element('button', 'ghost suppr', '✕');
  b.setAttribute('aria-label', nom);
  b.onclick = async () => { if (confirm(question)) await faire(); };
  return b;
}
// Le texte d'une ligne ouvre sa fiche, au doigt comme au clavier.
function infosCliquables(faire) {
  const infos = element('div', 'infos');
  infos.style.cursor = 'pointer';
  infos.tabIndex = 0;
  infos.setAttribute('role', 'button');
  infos.onclick = faire;
  infos.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); faire(); } };
  return infos;
}

/* ================= Péremptions ================= */
const GENRES = {
  vaccin: 'Vaccin', trousse: "Trousse d'urgence", dea: 'Défibrillateur',
  medicament: 'Médicament', materiel: 'Matériel', autre: 'Autre',
};
const PRODUITS_COURANTS = ['Épinéphrine', 'Diphenhydramine', 'Électrodes du défibrillateur', 'Pile du défibrillateur', "Bouteille d'oxygène"];
let peremptions = [];
let produitEdite = null, produitRemplace = null, produitARetirer = null;
const enStock = () => peremptions.filter((p) => !p.retireLe);
const perimes = () => enStock().filter((p) => p.peremption < aujourdhui());
const bientotPerimes = () => enStock().filter((p) => p.peremption >= aujourdhui() && p.peremption <= ajouterJours(aujourdhui(), JOURS_AVIS));

function delaiPeremption(iso) {
  const j = joursEntre(aujourdhui(), iso);
  if (j < 0) return `Périmé depuis le ${dateCourte(iso)}`;
  if (j === 0) return "Dernier jour aujourd'hui";
  return `Périme le ${dateCourte(iso)}${j <= JOURS_AVIS ? ` (dans ${plur(j, 'jour')})` : ''}`;
}
const detailProduit = (p) => [GENRES[p.genre] || GENRES.autre, p.lot && `lot ${p.lot}`, p.quantite].filter(Boolean).join(', ');

async function rafraichirPeremptions() {
  peremptions = (await tousDe('peremptions')).sort((a, b) => a.peremption.localeCompare(b.peremption) || a.cree - b.cree);
  const zone = $('#peremptions-groupes');
  zone.innerHTML = '';
  const urgents = new Set([...perimes(), ...bientotPerimes()]);
  for (const [titre, niveau, liste] of [
    ['Périmé : à retirer', 'rouge', perimes()],
    [`Dans les ${JOURS_AVIS} prochains jours`, 'orange', bientotPerimes()],
    ['Plus tard', '', enStock().filter((p) => !urgents.has(p))],
  ]) {
    if (!liste.length) continue;
    zone.appendChild(element('h2', 'titre-groupe ' + niveau, `${titre} (${liste.length})`));
    const ul = element('ul', 'liste-simple');
    for (const p of liste) {
      const li = element('li', 'ligne');
      const infos = infosCliquables(() => ouvrirProduit(p));
      infos.append(element('div', 'titre', p.nom), element('div', 'meta', detailProduit(p)),
        element('span', 'tag ' + niveau, delaiPeremption(p.peremption)));
      const b = element('button', 'vider', 'Retirer');
      b.setAttribute('aria-label', `Retirer ${p.nom}`);
      b.onclick = () => ouvrirRetrait(p);
      li.append(infos, b);
      ul.appendChild(li);
    }
    zone.appendChild(ul);
  }
  $('#peremptions-vide').hidden = enStock().length > 0;
  const sortis = peremptions.filter((p) => p.retireLe).sort((a, b) => b.retireLe.localeCompare(a.retireLe));
  $('#titre-retires').hidden = !sortis.length;
  const ul = $('#liste-retires');
  ul.innerHTML = '';
  for (const p of sortis.slice(0, 20)) {
    const li = element('li', 'ligne');
    const infos = element('div', 'infos');
    infos.append(element('div', 'titre', p.nom), element('div', 'meta', `Retiré le ${dateCourte(p.retireLe)}${p.retirePar ? ` par ${p.retirePar}` : ''}, ${p.remplace ? 'remplacé' : 'pas remplacé'}`));
    li.appendChild(infos);
    ul.appendChild(li);
  }
  $('#n-peremptions').textContent = perimes().length + bientotPerimes().length || '';
  compte('peremptions', perimes().length + bientotPerimes().length);   // la grille « Plus »
  remplirListe('#liste-produits-sante', [...PRODUITS_COURANTS, ...peremptions.map((p) => p.nom)]);
  majAujourdhui();
}

function ouvrirProduit(p, remplace) {
  produitEdite = remplace ? null : p || null;
  produitRemplace = remplace || null;
  const base = p || remplace || {};
  $('#form-produit').reset();
  $('#produit-titre').textContent = remplace ? 'Nouveau produit' : p ? 'Modifier' : 'Ajouter un produit';
  $('#pd-nom').value = base.nom || '';
  $('#pd-genre').value = base.genre || 'vaccin';
  $('#pd-quantite').value = base.quantite || '';
  $('#pd-lot').value = p ? p.lot : '';
  $('#pd-date').value = p ? p.peremption : '';
  $('#pd-supprimer').hidden = !p;
  $('#dlg-produit').showModal();
}
$('#btn-produit').addEventListener('click', () => ouvrirProduit());
$('#form-produit').addEventListener('submit', async (e) => {
  e.preventDefault();
  const nom = $('#pd-nom').value.trim();
  if (!nom) return;
  await sauver('peremptions', {
    ...(produitEdite || { id: nouvelId(), cree: Date.now(), ajoute: aujourdhui() }),
    nom, genre: $('#pd-genre').value, quantite: $('#pd-quantite').value.trim(), lot: $('#pd-lot').value.trim(), peremption: $('#pd-date').value,
  });
  // L'ancien n'est retiré qu'une fois le nouveau enregistré.
  if (produitRemplace) await retirerProduit(produitRemplace, true);
  $('#dlg-produit').close();
  toast(produitRemplace ? 'Produit remplacé' : 'Produit enregistré');
  produitRemplace = null;
  rafraichirPeremptions();
});
$('#pd-supprimer').addEventListener('click', async () => {
  if (!produitEdite || !confirm(`Supprimer « ${produitEdite.nom} » ? Pour un produit périmé, utilisez plutôt « Retirer » : il reste dans le registre.`)) return;
  await effacer('peremptions', produitEdite.id);
  $('#dlg-produit').close();
  rafraichirPeremptions();
});
const retirerProduit = (p, remplace) => sauver('peremptions', { ...p, retireLe: aujourdhui(), retirePar: localStorage.getItem('prenom') || '', remplace });
function ouvrirRetrait(p) {
  produitARetirer = p;
  $('#retrait-quoi').textContent = `${p.nom}. ${delaiPeremption(p.peremption)}.`;
  $('#retrait-perte').hidden = p.genre !== 'vaccin';
  $('#dlg-retrait').showModal();
}
$('#retrait-remplacer').addEventListener('click', () => { $('#dlg-retrait').close(); ouvrirProduit(null, produitARetirer); });
$('#retrait-seul').addEventListener('click', async () => {
  await retirerProduit(produitARetirer, false);
  $('#dlg-retrait').close();
  toast('Produit retiré');
  rafraichirPeremptions();
});
$('#retrait-perte').addEventListener('click', () => { $('#dlg-retrait').close(); ouvrirPerteVaccin(null, produitARetirer); });

EXPORTS.peremptions = () => ({
  titre: 'Dates de péremption', fichier: 'peremptions',
  note: 'Produits en place, et produits retirés pendant la période.',
  lignes: [...enStock(), ...dansPeriode(peremptions.filter((p) => p.retireLe), 'retireLe')].map((p) => ({ ...p, horsNorme: !p.retireLe && p.peremption < aujourdhui() })),
  colonnes: [
    ['Produit', (p) => p.nom], ['Sorte', (p) => GENRES[p.genre] || ''], ['Lot', (p) => p.lot], ['Quantité', (p) => p.quantite],
    ['Péremption', (p) => p.peremption, true], ['Retiré le', (p) => p.retireLe || '', true],
    ['Retiré par', (p) => p.retirePar || ''], ['Remplacé', (p) => (p.retireLe ? (p.remplace ? 'Oui' : 'Non') : '')],
  ],
});

/* ================= Stérilisation ================= */
// Champs du registre de traçabilité du guide de l'INSPQ pour les cliniques (2024, sections 12.3.2 et 14.3).
let charges = [];
let chargeEditee = null;
const BIO = { aucun: 'Pas dans cette charge', attente: 'En attente', negatif: 'Conforme (aucune croissance)', positif: 'Échec (croissance)' };
const BOWIE = { sans: 'Sans objet', ok: 'Réussi', echec: 'Échec' };
function etatCharge(c) {
  if (c.physique === 'non' || c.chimique === 'non' || c.emballage === 'non' || c.bio === 'positif' || c.bowie === 'echec') return 'echec';
  return c.bio === 'attente' ? 'attente' : 'conforme';
}
const ETAT_CHARGE = { echec: ['rouge', 'Échec : charge à retenir'], attente: ['orange', 'Test biologique en attente'], conforme: ['vert', 'Conforme'] };
const nomCharge = (c) => `${c.appareil}, charge ${c.numero}`;
// Un test biologique par stérilisateur, chaque jour où il sert.
function testsBioManquants(date = aujourdhui()) {
  const duJour = charges.filter((c) => c.date === date);
  return [...new Set(duJour.map((c) => c.appareil))].filter((a) => !duJour.some((c) => c.appareil === a && c.bio !== 'aucun'));
}
const echecsOuverts = () => charges.filter((c) => etatCharge(c) === 'echec' && !c.mesure);
const enAttenteBio = () => charges.filter((c) => etatCharge(c) === 'attente');

async function rafraichirSterilisation() {
  charges = (await tousDe('sterilisation')).sort((a, b) => (b.date + (b.debut || '')).localeCompare(a.date + (a.debut || '')) || b.cree - a.cree);
  const duJour = charges.filter((c) => c.date === aujourdhui());
  const manquants = testsBioManquants();
  const statut = $('#steri-statut');
  statut.className = 'statut' + (manquants.length ? ' attente' : '');
  statut.textContent = !duJour.length ? "Aucune charge notée aujourd'hui."
    : `${plur(duJour.length, 'charge')} aujourd'hui. ${manquants.length ? `Test biologique à faire : ${manquants.join(', ')}.` : 'Test biologique noté.'}`;
  const ul = $('#liste-charges');
  ul.innerHTML = '';
  for (const c of charges.slice(0, 100)) {
    const [niveau, texte] = ETAT_CHARGE[etatCharge(c)];
    const li = element('li', 'ligne');
    const infos = infosCliquables(() => ouvrirCharge(c));
    infos.append(element('div', 'titre', nomCharge(c)),
      element('div', 'meta', [dateCourte(c.date), c.debut && `${heureLisible(c.debut)}${c.fin ? ` à ${heureLisible(c.fin)}` : ''}`, c.cycle].filter(Boolean).join(', ')),
      element('div', 'meta', c.contenu), element('span', 'tag ' + niveau, texte));
    if (c.mesure) infos.appendChild(element('div', 'meta', 'Mesure prise : ' + c.mesure));
    if (c.verifiePar) infos.appendChild(element('div', 'meta', 'Vérifié par ' + c.verifiePar));
    li.appendChild(infos);
    if (etatCharge(c) === 'attente') {
      const b = element('button', 'vider', 'Résultat');
      b.setAttribute('aria-label', `Noter le résultat du test, ${nomCharge(c)}`);
      b.onclick = () => ouvrirCharge(c, true);
      li.appendChild(b);
    }
    ul.appendChild(li);
  }
  $('#charges-vide').hidden = charges.length > 0;
  $('#n-sterilisation').textContent = echecsOuverts().length + enAttenteBio().length + manquants.length || '';
  remplirListe('#liste-sterilisateurs', charges.map((c) => c.appareil));
  remplirListe('#liste-cycles', charges.map((c) => c.cycle));
  majAujourdhui();
}

function numeroSuivant() {
  if (chargeEditee) return;
  const memes = charges.filter((c) => c.date === $('#sc-date').value && c.appareil === $('#sc-appareil').value.trim());
  $('#sc-numero').value = Math.max(0, ...memes.map((c) => Number(c.numero) || 0)) + 1;
}
function chargeDuFormulaire() {
  const v = (id) => $('#sc-' + id).value.trim();
  const radio = (nom) => $(`input[name="sc-${nom}"]:checked`)?.value || '';
  return {
    date: v('date'), appareil: v('appareil'), numero: v('numero'), debut: v('debut'), fin: v('fin'), cycle: v('cycle'), contenu: v('contenu'),
    temperature: v('temperature'), pression: v('pression'), duree: v('duree'), peremption: v('peremption'),
    physique: radio('physique'), chimique: radio('chimique'), emballage: radio('emballage'),
    bio: v('bio'), bowie: v('bowie'), erreur: v('erreur'), verifiePar: v('verifie'), mesure: v('mesure'),
  };
}
function majAvisCharge() {
  const echec = etatCharge(chargeDuFormulaire()) === 'echec';
  $('#sc-echec').hidden = !echec;
  $('#sc-mesure').required = echec;
}
function ouvrirCharge(c, resultat) {
  chargeEditee = c || null;
  $('#form-charge').reset();
  $('#charge-titre').textContent = c ? `Charge ${c.numero}` : 'Nouvelle charge';
  const derniere = charges[0] || {};
  const x = c || {
    date: aujourdhui(), appareil: derniere.appareil || '', cycle: derniere.cycle || '', bowie: derniere.bowie === 'sans' ? 'sans' : '',
    bio: 'aucun', debut: '', verifiePar: localStorage.getItem('prenom') || '',
  };
  for (const [id, cle] of [['date', 'date'], ['appareil', 'appareil'], ['numero', 'numero'], ['debut', 'debut'], ['fin', 'fin'], ['cycle', 'cycle'], ['contenu', 'contenu'],
    ['temperature', 'temperature'], ['pression', 'pression'], ['duree', 'duree'], ['peremption', 'peremption'], ['bio', 'bio'], ['bowie', 'bowie'],
    ['erreur', 'erreur'], ['verifie', 'verifiePar'], ['mesure', 'mesure']]) $('#sc-' + id).value = x[cle] ?? '';
  for (const nom of ['physique', 'chimique', 'emballage']) {
    const r = x[nom] && $(`input[name="sc-${nom}"][value="${x[nom]}"]`);
    if (r) r.checked = true;
  }
  $('#sc-date').max = aujourdhui();
  numeroSuivant();
  // Première charge du jour sur ce stérilisateur : c'est elle qui porte le test biologique.
  if (!c && x.appareil && !charges.some((k) => k.date === x.date && k.appareil === x.appareil && k.bio !== 'aucun')) $('#sc-bio').value = 'attente';
  $('#sc-supprimer').hidden = !c;
  majAvisCharge();
  $('#dlg-charge').showModal();
  $('#dlg-charge .dlg-corps').scrollTop = 0;
  if (resultat) { $('#sc-bio').scrollIntoView({ block: 'center' }); $('#sc-bio').focus(); }
}
$('#btn-charge').addEventListener('click', () => ouvrirCharge());
for (const id of ['#sc-date', '#sc-appareil']) $(id).addEventListener('change', numeroSuivant);
$('#form-charge').addEventListener('change', majAvisCharge);
$('#form-charge').addEventListener('submit', async (e) => {
  e.preventDefault();
  const c = { ...(chargeEditee || { id: nouvelId(), cree: Date.now() }), ...chargeDuFormulaire() };
  const etat = etatCharge(c);
  if (etat !== 'echec') c.mesure = '';
  await sauver('sterilisation', c);
  $('#dlg-charge').close();
  toast(etat === 'echec' ? 'Noté : charge à retenir' : 'Charge enregistrée');
  rafraichirSterilisation();
});
$('#sc-supprimer').addEventListener('click', async () => {
  if (!chargeEditee || !confirm(`Supprimer la ${nomCharge(chargeEditee)} ? Ces données doivent normalement être gardées 10 ans.`)) return;
  await effacer('sterilisation', chargeEditee.id);
  $('#dlg-charge').close();
  rafraichirSterilisation();
});

const OUI_NON = { oui: 'Conforme', non: 'Non conforme' };
EXPORTS.sterilisation = () => ({
  titre: 'Registre de stérilisation', fichier: 'sterilisation',
  note: 'Une ligne par charge. À conserver 10 ans.',
  lignes: dansPeriode(charges, 'date').map((c) => ({ ...c, horsNorme: etatCharge(c) === 'echec' })),
  colonnes: [
    ['Date', (c) => c.date, true], ['Stérilisateur', (c) => c.appareil], ['Charge', (c) => c.numero],
    ['Début et fin', (c) => [heureLisible(c.debut), heureLisible(c.fin)].filter(Boolean).join(' à ')], ['Cycle', (c) => c.cycle], ['Contenu', (c) => c.contenu],
    ['Température, pression, durée', (c) => [c.temperature && `${nombre(c.temperature)} °C`, c.pression, c.duree && `${nombre(c.duree)} min`].filter(Boolean).join(', ')],
    ['Paramètres physiques', (c) => OUI_NON[c.physique] || ''], ['Indicateurs chimiques', (c) => OUI_NON[c.chimique] || ''], ['Emballages', (c) => OUI_NON[c.emballage] || ''],
    ['Test biologique', (c) => BIO[c.bio] || ''], ['Bowie-Dick', (c) => BOWIE[c.bowie] || ''], ["Code d'erreur", (c) => c.erreur],
    ['Péremption des emballages', (c) => c.peremption, true], ['Résultat', (c) => ETAT_CHARGE[etatCharge(c)][1]], ['Mesure prise', (c) => c.mesure], ['Vérifié par', (c) => c.verifiePar],
  ],
});

/* ================= Entretien et vérifications ================= */
const FREQ_ENTRETIEN = { jour: 'Chaque jour', semaine: 'Chaque semaine', mois: 'Chaque mois', trimestre: 'Tous les trois mois', an: 'Chaque année' };
const ENTRETIENS_DEPART = {
  pharmacie: [['mois', "Trousse d'urgence : contenu et dates vérifiés"]],
  clinique: [
    ['mois', "Trousse d'urgence : contenu et dates vérifiés"],
    ['mois', 'Défibrillateur : voyant, pile et électrodes vérifiés'],
    ['semaine', 'Stérilisateur : nettoyage selon le fabricant'],
    ['an', 'Stérilisateur : entretien préventif par une personne qualifiée'],
    ['an', 'Personnel : formation sur le retraitement des instruments'],
  ],
};
// Éléments du canevas de plan de maintien de l'Ordre des pharmaciens (préparations non stériles).
// Le canevas ne fixe pas les fréquences : celles-ci sont un point de départ.
const ENTRETIENS_LABO = [
  ['jour', 'Labo : température et humidité'],
  ['mois', 'Labo : tournée des locaux (bris, taches, usure, scellant)'],
  ['mois', 'Labo : balance, étalonnage vérifié'],
  ['mois', 'Labo : hotte, ventilation et douche oculaire vérifiées'],
  ['mois', "Labo : registres vérifiés (entretien, températures, préparations)"],
  ['mois', "Labo : respect de la procédure d'entretien ménager"],
  ['an', 'Labo : certification de la hotte et de la ventilation'],
  ['an', 'Labo : formation et évaluation du personnel'],
  ['an', 'Labo : politiques, procédures et protocoles révisés'],
].map(([freq, nom], i) => ({ id: 'labo' + i, freq, nom, responsable: '' }));
let entretiensFaits = [];
let entretienChoisi = null;
const entretiens = () => lire('entretiens', (ENTRETIENS_DEPART[typeEtab()] || []).map(([freq, nom], i) => ({ id: `${typeEtab()}-e${i}`, freq, nom, responsable: '' })));
function debutEntretien(freq) {
  const auj = aujourdhui();
  if (freq === 'an') return auj.slice(0, 4) + '-01-01';
  if (freq === 'trimestre') return `${auj.slice(0, 5)}${String(Math.floor((Number(auj.slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, '0')}-01`;
  return debutPeriode(freq);
}
const entretienFait = (t) => entretiensFaits.find((f) => f.tacheId === t.id && f.date >= debutEntretien(t.freq));
const entretiensAFaire = () => entretiens().filter((t) => !entretienFait(t));
const aCorriger = () => entretiensFaits.filter((f) => f.resultat === 'non' && !f.corrige);

async function rafraichirEntretien() {
  entretiensFaits = (await tousDe('entretien')).sort((a, b) => b.cree - a.cree);
  const zone = $('#groupes-entretien');
  zone.innerHTML = '';
  for (const [freq, titre] of Object.entries(FREQ_ENTRETIEN)) {
    const liste = entretiens().filter((t) => t.freq === freq);
    if (!liste.length) continue;
    zone.appendChild(element('h2', 'titre-groupe', titre));
    const ul = element('ul', 'liste-simple');
    for (const t of liste) {
      const fait = entretienFait(t);
      const li = element('li', 'ligne');
      const infos = element('div', 'infos');
      infos.appendChild(element('div', 'titre', t.nom));
      if (t.responsable) infos.appendChild(element('div', 'meta', 'Responsable : ' + t.responsable));
      infos.appendChild(element('span', 'tag ' + (fait ? (fait.resultat === 'non' && !fait.corrige ? 'rouge' : 'vert') : 'orange'),
        fait ? `Vérifié le ${dateCourte(fait.date)}${fait.resultat === 'non' ? (fait.corrige ? ', corrigé' : ', à corriger') : ''}` : 'À faire'));
      li.appendChild(infos);
      if (!fait) {
        const b = element('button', 'vider', 'Noter');
        b.setAttribute('aria-label', 'Noter : ' + t.nom);
        b.onclick = () => ouvrirEntretien(t);
        li.appendChild(b);
      }
      ul.appendChild(li);
    }
    zone.appendChild(ul);
  }
  $('#entretien-vide').hidden = entretiens().length > 0;
  $('#ajouter-labo').hidden = typeEtab() !== 'pharmacie' || entretiens().some((t) => String(t.id).startsWith('labo'));
  const ul = $('#historique-entretien');
  ul.innerHTML = '';
  for (const f of entretiensFaits.slice(0, 40)) {
    const li = element('li', 'ligne');
    const infos = element('div', 'infos');
    infos.append(element('div', 'titre', f.nom), element('div', 'meta', `${dateCourte(f.date)}, ${heureLisible(f.heure)}${f.par ? `, par ${f.par}` : ''}`));
    if (f.note) infos.appendChild(element('div', 'meta', f.note));
    if (f.resultat === 'non') infos.appendChild(element('span', 'tag ' + (f.corrige ? 'vert' : 'rouge'), f.corrige ? `Corrigé le ${dateCourte(f.corrige)}` : 'À corriger'));
    li.appendChild(infos);
    if (f.resultat === 'non' && !f.corrige) {
      const b = element('button', 'vider', 'Corrigé');
      b.onclick = async () => { await sauver('entretien', { ...f, corrige: aujourdhui() }); toast('Correction notée'); rafraichirEntretien(); };
      li.appendChild(b);
    }
    li.appendChild(boutonSupprimer('Supprimer cette vérification', `Supprimer la vérification du ${dateLisible(f.date)} ?`, async () => { await effacer('entretien', f.id); rafraichirEntretien(); }));
    ul.appendChild(li);
  }
  if (!entretiensFaits.length) ul.appendChild(element('li', 'vide', 'Aucune vérification notée pour le moment.'));
  compte('entretien', entretiensAFaire().length + aCorriger().length);
  majAujourdhui();
}
function ouvrirEntretien(t) {
  entretienChoisi = t;
  $('#form-entretien').reset();
  $('#ef-quoi').textContent = t.nom;
  $('#ef-note').required = false;
  $('#dlg-entretien').showModal();
}
$('#form-entretien').addEventListener('change', () => { $('#ef-note').required = $('input[name="ef-resultat"]:checked').value === 'non'; });
$('#form-entretien').addEventListener('submit', async (e) => {
  e.preventDefault();
  const t = entretienChoisi;
  await sauver('entretien', {
    id: nouvelId(), tacheId: t.id, nom: t.nom, freq: t.freq, responsable: t.responsable || '', date: aujourdhui(), heure: heureMaintenant(),
    resultat: $('input[name="ef-resultat"]:checked').value, note: $('#ef-note').value.trim(), cree: Date.now(),
  });
  $('#dlg-entretien').close();
  toast('Vérification notée');
  rafraichirEntretien();
});

function changerEntretiens(liste) { ecrire('entretiens', liste); afficherEntretiens(); rafraichirEntretien(); }
function afficherEntretiens() {
  const ul = $('#liste-entretiens');
  ul.innerHTML = '';
  for (const t of entretiens()) {
    const li = element('li', 'ligne');
    const infos = element('div', 'infos');
    const choix = element('select');
    choix.setAttribute('aria-label', 'Fréquence : ' + t.nom);
    for (const [v, nom] of Object.entries(FREQ_ENTRETIEN)) { const o = element('option', '', nom); o.value = v; choix.appendChild(o); }
    choix.value = t.freq;
    choix.onchange = () => changerEntretiens(entretiens().map((x) => (x.id === t.id ? { ...x, freq: choix.value } : x)));
    const qui = element('input');
    qui.placeholder = 'Responsable'; qui.maxLength = 40; qui.value = t.responsable || '';
    qui.setAttribute('aria-label', 'Responsable : ' + t.nom);
    qui.onchange = () => { ecrire('entretiens', entretiens().map((x) => (x.id === t.id ? { ...x, responsable: qui.value.trim() } : x))); rafraichirEntretien(); };
    const rangee = element('div', 'rangee reglage-entretien');
    rangee.append(choix, qui);
    infos.append(element('div', 'titre', t.nom), rangee);
    li.append(infos, boutonSupprimer('Retirer ' + t.nom, `Retirer « ${t.nom} » de la liste ? Ce qui a déjà été noté est gardé.`, () => changerEntretiens(entretiens().filter((x) => x.id !== t.id))));
    ul.appendChild(li);
  }
}
$('#gerer-entretien').addEventListener('click', () => { afficherEntretiens(); $('#dlg-entretiens').showModal(); });
$('#form-entretiens').addEventListener('submit', (e) => {
  e.preventDefault();
  const nom = $('#en-nom').value.trim();
  if (!nom) return;
  changerEntretiens([...entretiens(), { id: nouvelId(), nom, freq: $('#en-freq').value, responsable: '' }]);
  $('#en-nom').value = '';
});
$('#ajouter-labo').addEventListener('click', () => { changerEntretiens([...entretiens(), ...ENTRETIENS_LABO]); toast('Liste du labo ajoutée'); });

EXPORTS.entretien = () => ({
  titre: 'Entretien et vérifications', fichier: 'entretien', note: '',
  lignes: dansPeriode(entretiensFaits, 'date').map((f) => ({ ...f, horsNorme: f.resultat === 'non' && !f.corrige })),
  colonnes: [
    ['Date', (f) => f.date, true], ['Heure', (f) => heureLisible(f.heure)], ['Vérification', (f) => f.nom], ['Fréquence', (f) => FREQ_ENTRETIEN[f.freq] || ''],
    ['Résultat', (f) => (f.resultat === 'non' ? 'À corriger' : 'Conforme')], ['Relevé ou note', (f) => f.note], ['Corrigé le', (f) => f.corrige || '', true],
    ['Responsable', (f) => f.responsable], ['Fait par', (f) => f.par || ''],
  ],
});

/* ================= Pertes de vaccins ================= */
// Gardées avec les autres pertes (store « pertes »), marquées vaccin: true.
let perteVaccinEditee = null, produitPerdu = null;
const pertesVaccins = () => pertes.filter((p) => p.vaccin);
const aDeclarer = () => pertesVaccins().filter((p) => !p.declaree);
const RAISON_FROID = 'Bris de la chaîne de froid';

function afficherPertesVaccins() {
  const liste = pertes;
  const ul = $('#liste-pertes');
  ul.innerHTML = '';
  for (const p of liste.slice(0, 100)) {
    const li = element('li', 'ligne');
    const infos = infosCliquables(() => (p.vaccin ? ouvrirPerteVaccin(p) : ouvrirPerte(p)));
    infos.append(element('div', 'titre', p.produit),
      element('div', 'meta', [dateCourte(p.date), p.quantite, p.lot && `lot ${p.lot}`, p.raison].filter(Boolean).join(', ')));
    if (p.vaccin) infos.appendChild(element('span', 'tag ' + (p.declaree ? 'vert' : 'orange'), p.declaree ? `Déclarée le ${dateCourte(p.declaree)}` : 'À déclarer'));
    li.appendChild(infos);
    ul.appendChild(li);
  }
  $('#stats-pertes').hidden = true;
  $('#pertes-vide').hidden = liste.length > 0;
  $('#pertes-vide').textContent = 'Aucune perte de vaccin notée.';
  $('#zone-bilan').hidden = !aDeclarer().length;
  remplirListe('#liste-vaccins', [...peremptions.filter((p) => p.genre === 'vaccin').map((p) => p.nom), ...liste.map((p) => p.produit)]);
}
function ouvrirPerteVaccin(p, produit) {
  perteVaccinEditee = p || null;
  produitPerdu = produit || null;
  const x = p || (produit ? { produit: produit.nom, lot: produit.lot, peremption: produit.peremption, raison: produit.peremption < aujourdhui() ? 'Périmé' : 'Autre', doses: parseInt(produit.quantite, 10) || '' } : {});
  $('#form-perte-vaccin').reset();
  $('#pv-date').value = x.date || aujourdhui();
  $('#pv-date').max = aujourdhui();
  $('#pv-produit').value = x.produit || '';
  $('#pv-format').value = x.format || 'Seringue';
  $('#pv-lot').value = x.lot || '';
  $('#pv-peremption').value = x.peremption || '';
  $('#pv-doses').value = x.doses || '';
  $('#pv-raison').value = x.raison || 'Périmé';
  $('#pv-note').value = x.note || '';
  $('#pv-supprimer').hidden = !p;
  majAvisPerte();
  $('#dlg-perte-vaccin').showModal();
}
function majAvisPerte() { $('#pv-avis').hidden = $('#pv-raison').value !== RAISON_FROID; }
$('#pv-raison').addEventListener('change', majAvisPerte);
$('#form-perte-vaccin').addEventListener('submit', async (e) => {
  e.preventDefault();
  const doses = Number($('#pv-doses').value);
  await sauver('pertes', {
    ...(perteVaccinEditee || { id: nouvelId(), cree: Date.now(), vaccin: true, declaree: '' }),
    date: $('#pv-date').value, produit: $('#pv-produit').value.trim(), format: $('#pv-format').value, lot: $('#pv-lot').value.trim(),
    peremption: $('#pv-peremption').value, doses, quantite: plur(doses, 'dose'), raison: $('#pv-raison').value, note: $('#pv-note').value.trim(),
  });
  if (produitPerdu) { await retirerProduit(produitPerdu, false); await rafraichirPeremptions(); }
  produitPerdu = null;
  $('#dlg-perte-vaccin').close();
  toast('Perte notée');
  rafraichirPertes();
});
$('#pv-supprimer').addEventListener('click', async () => {
  if (!perteVaccinEditee || !confirm('Supprimer cette perte ?')) return;
  await effacer('pertes', perteVaccinEditee.id);
  $('#dlg-perte-vaccin').close();
  rafraichirPertes();
});
$('#btn-bilan').addEventListener('click', () => {
  const nom = localStorage.getItem('nomResto') || '';
  const lignes = [...aDeclarer()].sort((a, b) => a.produit.localeCompare(b.produit, 'fr'));
  $('#impression').innerHTML = `<h1>Bilan des pertes de vaccins</h1>
    <p>Établissement : ${echap(nom) || '______________________________'}</p>
    <p>Nom : ______________________________ &nbsp; Téléphone : ____________________ &nbsp; Courriel : ______________________________</p>
    <p>Date : ${dateLisible(aujourdhui())}</p>
    <table><thead><tr><th>Produit</th><th>Format</th><th>Numéro de lot</th><th>Péremption</th><th>Doses périmées</th><th>Doses perdues, autre cause</th><th>Cause et note</th></tr></thead><tbody>
    ${lignes.map((p) => `<tr><td>${echap(p.produit)}</td><td>${echap(p.format)}</td><td>${echap(p.lot)}</td><td>${p.peremption ? dateLisible(p.peremption) : ''}</td><td>${p.raison === 'Périmé' ? p.doses : ''}</td><td>${p.raison === 'Périmé' ? '' : p.doses}</td><td>${echap([p.raison === 'Périmé' ? '' : p.raison, p.note].filter(Boolean).join('. '))}</td></tr>`).join('')}
    </tbody></table>
    <p>Feuille préparée avec Cuisto. Elle ne remplace pas le formulaire de votre région : suivez les consignes de votre dépôt régional pour les retours et la destruction.</p>`;
  window.print();
});
$('#btn-declarees').addEventListener('click', async () => {
  const liste = aDeclarer();
  if (!confirm(`Marquer ${plur(liste.length, 'perte')} comme ${liste.length > 1 ? 'déclarées' : 'déclarée'} à votre région ?`)) return;
  for (const p of liste) await sauver('pertes', { ...p, declaree: aujourdhui() });
  toast('Pertes déclarées');
  rafraichirPertes();
});
const exportPertesVaccins = () => ({
  titre: 'Pertes de vaccins', fichier: 'pertes-vaccins', lignes: dansPeriode(pertes, 'date'), note: '',
  colonnes: [
    ['Date', (p) => p.date, true], ['Produit', (p) => p.produit], ['Format', (p) => p.format], ['Lot', (p) => p.lot], ['Péremption', (p) => p.peremption, true],
    ['Quantité', (p) => p.quantite], ['Cause', (p) => p.raison], ['Déclarée le', (p) => p.declaree || '', true], ['Note', (p) => p.note], ['Par', (p) => p.par || ''],
  ],
});

/* ================= Liens avec le reste de l'app ================= */
function jourSante() {
  if (!estSante()) return [];
  const items = [];
  if (perimes().length) items.push(['rouge', 'Péremptions', `${plur(perimes().length, 'produit périmé', 'produits périmés')} à retirer`, 'peremptions']);
  if (bientotPerimes().length) items.push(['orange', 'Péremptions', `${plur(bientotPerimes().length, 'produit périme', 'produits périment')} dans les ${JOURS_AVIS} prochains jours`, 'peremptions']);
  if (typeEtab() === 'clinique') {
    if (echecsOuverts().length) items.push(['rouge', 'Stérilisation', `${plur(echecsOuverts().length, 'charge')} en échec, sans mesure notée`, 'sterilisation']);
    if (testsBioManquants().length) items.push(['orange', 'Stérilisation', `Test biologique du jour à faire : ${testsBioManquants().join(', ')}`, 'sterilisation']);
    if (enAttenteBio().length) items.push(['orange', 'Stérilisation', `${plur(enAttenteBio().length, 'test biologique', 'tests biologiques')} en attente de résultat`, 'sterilisation']);
  }
  if (aCorriger().length) items.push(['rouge', 'Entretien', plur(aCorriger().length, 'point à corriger', 'points à corriger'), 'entretien']);
  if (entretiensAFaire().length) items.push(['', 'Entretien', `${plur(entretiensAFaire().length, 'vérification')} à faire`, 'entretien']);
  if (aDeclarer().length) items.push(['', 'Pertes de vaccins', `${plur(aDeclarer().length, 'perte')} à déclarer`, 'pertes']);
  return items;
}
async function rafraichirSante() {
  await Promise.all([rafraichirPeremptions(), rafraichirSterilisation(), rafraichirEntretien()]);
  await rafraichirPertes();
}

// Le rapport PDF des pharmacies et des cliniques.
function partiesSante() {
  const cles = ['temps', 'bris', 'peremptions', ...(typeEtab() === 'clinique' || charges.length ? ['sterilisation'] : []), 'entretien', 'nettoyage', 'thermos', 'receptions', 'pertes'];
  const mots = {
    temps: ['relevé', (n) => `${n} hors de la plage`], bris: ['fiche', (n) => `${n} en attente`], peremptions: ['produit', (n) => plur(n, 'périmé')], sterilisation: ['charge', (n) => `${n} en échec`],
    entretien: ['vérification', (n) => `${n} à corriger`], nettoyage: ['nettoyage', () => ''], thermos: ['vérification', (n) => plur(n, 'pas juste', 'pas justes')],
    receptions: ['livraison', (n) => `${n} avec problème`], pertes: ['perte', () => ''],
  };
  const parties = cles.map((k) => [k, EXPORTS[k]()]);
  const resume = parties.map(([k, ex]) => {
    const n = ex.lignes.length, hors = ex.lignes.filter((l) => l.horsNorme).length;
    return [ex.titre, plur(n, mots[k][0]), hors ? mots[k][1](hors) : ''];
  });
  return { parties, resume, regles: 'Vaccins réfrigérés conservés entre 2 et 8 °C (Protocole d\'immunisation du Québec). Les lignes surlignées sont à surveiller. Ce registre ne contient aucun renseignement sur les patients.' };
}
