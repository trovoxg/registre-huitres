'use strict';
/* Options de la formule complète : allergènes des plats et inspection maison.
   Utilise les outils de app.js, resto.js et cuisine.js. */

/* ================= Allergènes ================= */
// Les allergènes prioritaires de Santé Canada, plus le gluten et les sulfites.
const ALLERGENES = [
  ['arachides', 'Arachides'], ['noix', 'Noix'], ['sesame', 'Sésame'], ['lait', 'Lait'], ['oeufs', 'Œufs'],
  ['poisson', 'Poisson'], ['crustaces', 'Crustacés et mollusques'], ['soja', 'Soja'], ['ble', 'Blé et triticale'],
  ['gluten', 'Gluten (orge, avoine, seigle)'], ['moutarde', 'Moutarde'], ['sulfites', 'Sulfites'],
];
const NOM_ALLERGENE = Object.fromEntries(ALLERGENES);
let plats = [];
let platEdite = null;

async function rafraichirPlats() {
  plats = (await tousDe('plats')).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  const ul = $('#liste-plats');
  ul.innerHTML = '';
  for (const p of plats) {
    const li = element('li', 'ligne');
    const infos = element('div', 'infos');
    infos.appendChild(element('div', 'titre', p.nom));
    const ligne = element('div', 'allergenes-ligne');
    if (p.allergenes.length) for (const a of p.allergenes) ligne.appendChild(element('span', 'tag', NOM_ALLERGENE[a] || a));
    else ligne.appendChild(element('span', 'meta', 'Aucun allergène indiqué'));
    infos.appendChild(ligne);
    if (p.note) infos.appendChild(element('div', 'meta', p.note));
    infos.style.cursor = 'pointer';
    infos.onclick = () => ouvrirPlat(p);
    const sup = element('button', 'ghost suppr', '✕');
    sup.setAttribute('aria-label', 'Supprimer ' + p.nom);
    sup.onclick = async () => {
      if (!confirm(`Supprimer « ${p.nom} » ?`)) return;
      await effacer('plats', p.id); rafraichirPlats();
    };
    li.append(infos, sup);
    ul.appendChild(li);
  }
  $('#plats-vide').hidden = plats.length > 0;
  majQr();
}

function ouvrirPlat(p) {
  platEdite = p || null;
  $('#plat-titre').textContent = p ? 'Modifier le plat' : 'Nouveau plat';
  $('#pl-nom').value = p ? p.nom : '';
  $('#pl-note').value = p ? p.note || '' : '';
  const zone = $('#pl-allergenes');
  zone.innerHTML = '';
  for (const [code, nom] of ALLERGENES) {
    const b = element('button', p && p.allergenes.includes(code) ? 'actif' : '', nom);
    b.type = 'button';
    b.dataset.code = code;
    b.setAttribute('aria-pressed', b.classList.contains('actif'));
    b.onclick = () => { b.classList.toggle('actif'); b.setAttribute('aria-pressed', b.classList.contains('actif')); };
    zone.appendChild(b);
  }
  $('#dlg-plat').showModal();
}
$('#btn-plat').addEventListener('click', () => ouvrirPlat(null));
$('#form-plat').addEventListener('submit', async (e) => {
  e.preventDefault();
  const nom = $('#pl-nom').value.trim();
  if (!nom) return;
  const allergenes = [...$('#pl-allergenes').querySelectorAll('button.actif')].map((b) => b.dataset.code);
  if (!allergenes.length && !confirm(`Aucun allergène coché pour « ${nom} ». Avez-vous vérifié tous les ingrédients ?`)) return;
  const p = { ...(platEdite || { id: nouvelId(), cree: Date.now() }), nom, allergenes, note: $('#pl-note').value.trim(), modifie: Date.now() };
  await sauver('plats', p);
  $('#dlg-plat').close();
  toast('Plat enregistré');
  rafraichirPlats();
});

// Code QR : la page publique des allergènes, servie par le serveur de Cuisto.
function adresseMenu() {
  const info = typeof equipe === 'function' && equipe();
  return info ? `${API}/menu/${info.cuisine}` : '';
}
function majQr() {
  const adresse = adresseMenu();
  $('#qr-plats').hidden = !adresse || !plats.length;
  $('#qr-sans-equipe').hidden = !!adresse || !plats.length;
  if (adresse) {
    if ($('#qr-img').dataset.src !== adresse) { $('#qr-img').src = `${adresse}/qr.svg`; $('#qr-img').dataset.src = adresse; }
    $('#qr-lien').href = adresse;
  }
}
$('#qr-imprimer').addEventListener('click', async () => {
  const nom = localStorage.getItem('nomResto') || '';
  const zone = $('#impression');
  zone.innerHTML = `<div class="affiche">
    ${nom ? `<p class="affiche-nom">${echap(nom)}</p>` : ''}
    <h1>Allergies ?</h1>
    <p>Scannez ce code pour voir les allergènes de chacun de nos plats.</p>
    <img src="${adresseMenu()}/qr.svg" alt="" width="320" height="320">
    <p class="affiche-petit">Informez votre serveur de toute allergie avant de commander.</p>
  </div>`;
  await Promise.all([...zone.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
  window.print();
});

EXPORTS.plats = () => ({
  titre: 'Allergènes des plats', fichier: 'allergenes',
  note: 'Allergènes prioritaires de Santé Canada, plus le gluten et les sulfites.',
  lignes: plats,
  colonnes: [['Plat', (p) => p.nom], ...ALLERGENES.map(([code, nom]) => [nom, (p) => (p.allergenes.includes(code) ? 'Oui' : '')]), ['Note', (p) => p.note]],
});

/* ================= Inspection maison ================= */
const POINTS_INSPECTION = [
  ['Aliments et températures', [
    ['froid', 'Frigos à 4\u00a0°C ou moins, congélateurs à -18\u00a0°C ou moins'],
    ['couverts', 'Aliments couverts, étiquetés et datés'],
    ['crus', 'Aliments crus rangés sous les aliments cuits ou prêts à manger'],
    ['perimes', 'Aucun aliment périmé ou douteux'],
    ['plancher', 'Rien de rangé directement sur le plancher'],
  ]],
  ['Personnel', [
    ['mains', 'Mains lavées souvent, au lavabo réservé aux mains'],
    ['lavabo', 'Lavabo à mains : eau chaude, savon et papier'],
    ['tenue', 'Cheveux attachés et couverts, vêtements propres'],
    ['malade', "Personne de malade ne touche aux aliments"],
    ['formation', 'Une personne formée en hygiène et salubrité est présente'],
  ]],
  ['Locaux et équipement', [
    ['surfaces', 'Surfaces, planches et ustensiles propres et en bon état'],
    ['murs', 'Plancher, murs et plafond propres, sans moisissure'],
    ['thermometre', 'Thermomètre disponible et juste'],
    ['produits', "Produits d'entretien rangés loin des aliments"],
  ]],
  ['Nuisibles et déchets', [
    ['nuisibles', "Aucune trace de rongeurs ou d'insectes"],
    ['poubelles', 'Poubelles couvertes et vidées assez souvent'],
  ]],
  ['Registres', [
    ['registres', 'Registres de températures à jour'],
    ['nettoyage', 'Liste de nettoyage cochée'],
    ['etiquettes', 'Étiquettes des huîtres et mollusques gardées 90 jours'],
  ]],
];
const TOUS_POINTS = POINTS_INSPECTION.flatMap(([, p]) => p);
const TEXTE_POINT = Object.fromEntries(TOUS_POINTS);
let inspections = [];
let enCours = null;   // l'inspection qu'on remplit

const moisDe = (iso) => iso.slice(0, 7);
const NOMS_MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const finies = () => inspections.filter((i) => i.terminee);
const inspectionDuMois = () => finies().find((i) => moisDe(i.date) === moisDe(aujourdhui()));
function score(i) {
  const r = Object.values(i.reponses);
  const ok = r.filter((x) => x.r === 'ok').length, non = r.filter((x) => x.r === 'non').length;
  return ok + non ? Math.round((ok / (ok + non)) * 100) : 100;
}

async function rafraichirInspections() {
  inspections = (await tousDe('inspections')).sort((a, b) => b.date.localeCompare(a.date) || b.cree - a.cree);
  enCours = inspections.find((i) => !i.terminee) || null;
  const duMois = inspectionDuMois();
  const mois = NOMS_MOIS[Number(aujourdhui().slice(5, 7)) - 1];
  const statut = $('#insp-statut');
  statut.className = 'statut' + (duMois ? '' : ' rouge');
  statut.textContent = duMois
    ? `Inspection de ${mois} faite le ${dateLisible(duMois.date)} : ${score(duMois)} % conforme.`
    : enCours ? `Inspection de ${mois} commencée, pas encore terminée.` : `Inspection de ${mois} : pas encore faite.`;
  $('#insp-commencer').textContent = enCours ? "Continuer l'inspection" : duMois ? 'Refaire une inspection' : "Commencer l'inspection du mois";
  $('#insp-commencer').hidden = !$('#insp-form').hidden;
  compte('inspection', duMois ? 0 : 1);

  const ul = $('#insp-historique');
  ul.innerHTML = '';
  for (const i of finies()) {
    const non = Object.entries(i.reponses).filter(([, x]) => x.r === 'non');
    const li = element('li', 'ligne');
    const infos = element('div', 'infos');
    infos.append(element('div', 'titre', `${dateLisible(i.date)} : ${score(i)} % conforme`),
      element('div', 'meta', `${non.length ? `${plur(non.length, 'point')} à corriger` : 'Tout est conforme'}${i.par ? `, par ${i.par}` : ''}`));
    for (const [code, x] of non) infos.appendChild(element('div', 'meta', `${TEXTE_POINT[code] || code} : ${x.note || 'correction pas notée'}`));
    li.appendChild(infos);
    ul.appendChild(li);
  }
  if (!finies().length) ul.appendChild(element('li', 'vide', 'Aucune inspection terminée pour le moment.'));
}

async function reduirePetit(fichier) {
  const img = await createImageBitmap(fichier, { imageOrientation: 'from-image' });
  const k = Math.min(1, 900 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.7);
}

function afficherFormulaire() {
  const zone = $('#insp-form');
  zone.innerHTML = '';
  for (const [groupe, points] of POINTS_INSPECTION) {
    zone.appendChild(element('h3', 'insp-groupe', groupe));
    for (const [code, texte] of points) {
      const rep = enCours.reponses[code] || {};
      const carte = element('div', 'carte insp-point' + (rep.r === 'non' ? ' non' : ''));
      carte.appendChild(element('p', '', texte));
      const choix = element('div', 'puces');
      for (const [val, nom] of [['ok', 'Oui'], ['non', 'Non'], ['na', 'Sans objet']]) {
        const b = element('button', rep.r === val ? 'actif' : '', nom);
        b.type = 'button';
        b.setAttribute('aria-pressed', rep.r === val);
        b.onclick = async () => { enCours.reponses[code] = { ...rep, r: val }; await sauver('inspections', enCours); afficherFormulaire(); };
        choix.appendChild(b);
      }
      carte.appendChild(choix);
      if (rep.r === 'non') {
        const note = element('textarea');
        note.placeholder = 'Correction à faire (ex. jeter la sauce, appeler le réparateur)';
        note.value = rep.note || '';
        note.setAttribute('aria-label', `Correction : ${texte}`);
        note.onchange = async () => { enCours.reponses[code] = { ...enCours.reponses[code], note: note.value.trim() }; await sauver('inspections', enCours); };
        const photo = element('label', 'bouton petit', rep.photo ? 'Changer la photo' : 'Ajouter une photo');
        const entree = element('input');
        entree.type = 'file'; entree.accept = 'image/*'; entree.hidden = true;
        entree.onchange = async () => {
          if (!entree.files[0]) return;
          try { enCours.reponses[code] = { ...enCours.reponses[code], photo: await reduirePetit(entree.files[0]) }; }
          catch { alert("Cette photo n'a pas pu être lue."); return; }
          await sauver('inspections', enCours); afficherFormulaire();
        };
        photo.appendChild(entree);
        carte.append(note, photo);
        if (rep.photo) { const img = element('img'); img.src = rep.photo; img.alt = 'Photo du point non conforme'; carte.appendChild(img); }
      }
      zone.appendChild(carte);
    }
  }
  const reste = TOUS_POINTS.filter(([code]) => !enCours.reponses[code]?.r).length;
  $('#insp-terminer').textContent = reste ? `Terminer l'inspection (${plur(reste, 'point')} sans réponse)` : "Terminer l'inspection";
}

$('#insp-commencer').addEventListener('click', async () => {
  if (!enCours) {
    enCours = { id: nouvelId(), date: aujourdhui(), cree: Date.now(), reponses: {}, terminee: false };
    await sauver('inspections', enCours);
  }
  $('#insp-form').hidden = false;
  $('#insp-fin').hidden = false;
  $('#insp-commencer').hidden = true;
  afficherFormulaire();
});
$('#insp-terminer').addEventListener('click', async () => {
  const reste = TOUS_POINTS.filter(([code]) => !enCours.reponses[code]?.r).length;
  if (reste) { alert(`Il reste ${plur(reste, 'point')} sans réponse. Répondez Oui, Non ou Sans objet à chacun.`); return; }
  const sansNote = Object.values(enCours.reponses).filter((x) => x.r === 'non' && !x.note).length;
  if (sansNote && !confirm(`${plur(sansNote, 'point non conforme', 'points non conformes')} sans correction notée. Terminer quand même ?`)) return;
  enCours.terminee = true;
  enCours.date = aujourdhui();
  enCours.score = score(enCours);
  await sauver('inspections', enCours);
  $('#insp-form').hidden = true; $('#insp-fin').hidden = true;
  toast(`Inspection terminée : ${enCours.score} % conforme`);
  enCours = null;
  await rafraichirInspections();
  majAujourdhui();
});
$('#insp-annuler').addEventListener('click', async () => {
  if (!confirm('Abandonner cette inspection ? Les réponses seront effacées.')) return;
  await effacer('inspections', enCours.id);
  $('#insp-form').hidden = true; $('#insp-fin').hidden = true;
  enCours = null;
  rafraichirInspections();
});

EXPORTS.inspection = () => ({
  titre: 'Inspections maison', fichier: 'inspections',
  note: 'Tour de la cuisine fait chaque mois par l\'équipe.',
  lignes: dansPeriode(finies(), 'date').map((i) => ({ ...i, horsNorme: Object.values(i.reponses).some((x) => x.r === 'non') })),
  colonnes: [
    ['Date', (i) => i.date, true],
    ['Par', (i) => i.par || ''],
    ['Conforme (%)', (i) => score(i)],
    ['Points non conformes et corrections', (i) => Object.entries(i.reponses).filter(([, x]) => x.r === 'non').map(([c, x]) => `${TEXTE_POINT[c] || c} : ${x.note || '—'}`).join(' / ')],
  ],
});

/* ================= Rappels d'aliments (ACIA) ================= */
const normaliserRappel = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ');
const MOTS_VIDES = new Set(['marque', 'brand', 'rappel', 'recalled', 'recall', 'raison', 'presence', 'declaree', 'undeclared', 'pour', 'avec', 'sans', 'dans', 'des', 'les', 'aux', 'and', 'the', 'due', 'inc', 'ltee', 'ltd']);
const motsDe = (t) => normaliserRappel(t).split(' ').filter((m) => m.length >= 4 && !MOTS_VIDES.has(m));
let rappels = [];
let rappelsTouches = [];   // [{ rappel, noms }]

function lireRappelsCache() { try { return JSON.parse(localStorage.getItem('rappelsCache')) || { t: 0, liste: [] }; } catch { return { t: 0, liste: [] }; } }
async function chargerRappels(forcer = false) {
  const cache = lireRappelsCache();
  rappels = cache.liste;
  if (!forcer && Date.now() - cache.t < 3600_000) return;   // une fois par heure suffit
  try {
    const r = await fetch(`${API}/rappels`);
    if (!r.ok) return;
    rappels = (await r.json()).rappels;
    localStorage.setItem('rappelsCache', JSON.stringify({ t: Date.now(), liste: rappels }));
  } catch { /* sans réseau : on garde la dernière liste */ }
}
async function nomsSurveilles() {
  const noms = new Set();
  const ajouter = (n) => { if (n && String(n).trim()) noms.add(String(n).trim()); };
  for (const a of await tousDe('articles')) { ajouter(a.nom); ajouter(a.fournisseur); }
  for (const p of plats) ajouter(p.nom);
  for (const l of await tousLesLots()) { ajouter(l.fournisseur); }
  for (const r of await tousDe('receptions')) { ajouter(r.fournisseur); for (const p of String(r.produits || '').split(/[,;\n]/)) ajouter(p); }
  return [...noms];
}
const rappelsVus = () => lire('rappelsVus', []);
async function rafraichirRappels() {
  await chargerRappels();
  const noms = await nomsSurveilles();
  rappelsTouches = [];
  for (const r of rappels) {
    const texte = normaliserRappel(`${r.titre} ${r.titre_en}`);
    const touches = noms.filter((n) => { const m = motsDe(n); return m.length && m.every((x) => texte.includes(x)); });
    if (touches.length) rappelsTouches.push({ rappel: r, noms: touches });
  }
  const zone = $('#rappels-touches');
  zone.innerHTML = '';
  const nonVus = rappelsTouches.filter((x) => !rappelsVus().includes(x.rappel.guid));
  for (const { rappel, noms: n } of rappelsTouches) {
    const vu = rappelsVus().includes(rappel.guid);
    const carte = element('div', 'carte');
    const lien = element('a', '', rappel.titre);
    lien.href = rappel.lien; lien.target = '_blank'; lien.rel = 'noopener';
    const titre = element('b'); titre.appendChild(lien);
    carte.append(titre,
      element('p', 'statut' + (vu ? '' : ' rouge'), `Touche peut-être : ${n.join(', ')}`),
      element('p', 'meta', `Publié le ${dateLisible(rappel.date)}${vu ? ', vérifié' : ''}`));
    if (!vu) {
      const b = element('button', 'primaire petit', "C'est vérifié");
      b.onclick = () => { ecrire('rappelsVus', [...rappelsVus(), rappel.guid].slice(-300)); rafraichirRappels(); majAujourdhui(); };
      carte.appendChild(b);
    }
    zone.appendChild(carte);
  }
  compte('rappels', nonVus.length);
  const ul = $('#liste-rappels');
  ul.innerHTML = '';
  for (const r of rappels.slice(0, 60)) {
    const li = element('li', 'ligne');
    const infos = element('div', 'infos');
    const lien = element('a', 'titre', r.titre);
    lien.href = r.lien; lien.target = '_blank'; lien.rel = 'noopener';
    infos.append(lien, element('div', 'meta', dateLisible(r.date)));
    li.appendChild(infos);
    ul.appendChild(li);
  }
  const cache = lireRappelsCache();
  $('#rappels-etat').textContent = !rappels.length
    ? (cache.t ? 'Aucun rappel reçu pour le moment.' : "Les rappels s'affichent quand le téléphone a du réseau.")
    : `${plur(rappels.length, 'rappel')} d'aliments depuis 60 jours. Source : Agence canadienne d'inspection des aliments.`;
}

/* ================= Tableau multi-sites ================= */
// Les établissements que ce téléphone suit (en plus de son équipe) : [{ cuisine, cle, nom }]
const sitesSuivis = () => lire('sites', []);
function tousLesSites() {
  const info = typeof equipe === 'function' && equipe();
  const liste = sitesSuivis().filter((x) => !info || x.cuisine !== info.cuisine);
  return info ? [{ ...info, ici: true }, ...liste] : liste;
}
function depuisQuand(ms) {
  if (!ms) return 'jamais';
  const min = Math.round((Date.now() - ms) / 60000);
  if (min < 60) return `il y a ${Math.max(1, min)} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `il y a ${h} h`;
  return `il y a ${Math.round(h / 24)} jours`;
}
async function rafraichirSites() {
  const zone = $('#sites');
  const sites = tousLesSites();
  $('#sites-vide').hidden = sites.length > 0;
  zone.innerHTML = '';
  const resultats = await Promise.all(sites.map(async (s) => {
    try { return { s, r: await appel('/resume', undefined, s) }; }
    catch (e) { return { s, erreur: e.statut === 401 ? "L'accès à cet établissement a été coupé." : 'Pas de réseau : impossible de mettre à jour.' }; }
  }));
  resultats.sort((a, b) => (a.r ? a.r.score : -1) - (b.r ? b.r.score : -1));   // les plus faibles en premier
  for (const { s, r, erreur } of resultats) {
    const carte = element('div', 'carte');
    const tete = element('div', 'site-tete');
    tete.appendChild(element('b', '', (r && r.nom) || s.nom || 'Établissement'));
    const lignes = element('ul', 'site-lignes');
    const ligne = (texte, niveau = '') => lignes.appendChild(element('li', niveau, texte));
    if (r) {
      const sc = element('span', 'site-score ' + (r.score >= 85 ? 'bon' : r.score >= 60 ? 'moyen' : 'faible'), String(r.score));
      sc.appendChild(element('small', '', ' %'));
      tete.appendChild(sc);
      ligne(`Températures du froid : ${plur(r.froid.faits, 'relevé')} sur ${r.froid.attendus} prévus`, r.froid.faits < r.froid.attendus * 0.6 ? 'orange' : '');
      if (r.sansMesure) ligne(`${plur(r.sansMesure, 'problème')} de température sans mesure notée`, 'rouge');
      else if (r.froid.hors + r.chaud.hors) ligne(`${plur(r.froid.hors + r.chaud.hors, 'problème')} de température, mesure notée`);
      const v = r.vaccins || {};
      if (v.sansFiche) ligne(`${plur(v.sansFiche, 'bris', 'bris')} de la chaîne de froid sans fiche`, 'rouge');
      if (v.attente) ligne(`${plur(v.attente, 'fiche')} de bris en attente de la santé publique`, 'orange');
      else if (v.bris && !v.sansFiche) ligne(`${plur(v.bris, 'bris', 'bris')} de la chaîne de froid, fiche remplie`);
      ligne(`Nettoyages cochés : ${r.nettoyages}`, r.nettoyages ? '' : 'orange');
      ligne(r.inspection ? `Inspection maison : ${r.inspection.score} % le ${dateLisible(r.inspection.date)}` : 'Aucune inspection maison', r.inspection && r.inspection.date >= ajouterJours(aujourdhui(), -45) ? '' : 'orange');
      for (const n of r.capteurs.chauds) ligne(`Capteur, trop chaud : ${n}`, 'rouge');
      for (const n of r.capteurs.froids || []) ligne(`Capteur, trop froid : ${n}`, 'rouge');
      for (const n of r.capteurs.muets) ligne(`Capteur muet : ${n}`, 'rouge');
      ligne(`Dernière note : ${depuisQuand(r.activite)}`);
    } else ligne(erreur, 'rouge');
    carte.append(tete, lignes);
    if (!s.ici) {
      const b = element('button', 'ghost petit', 'Retirer du tableau');
      b.onclick = () => {
        if (!confirm(`Retirer « ${(r && r.nom) || s.nom || 'cet établissement'} » du tableau ? Rien n'est effacé dans l'établissement.`)) return;
        ecrire('sites', sitesSuivis().filter((x) => x.cuisine !== s.cuisine)); rafraichirSites();
      };
      carte.appendChild(b);
    } else carte.appendChild(element('p', 'meta', 'Votre établissement sur ce téléphone'));
    zone.appendChild(carte);
  }
}
$('#ouvrir-sites').addEventListener('click', () => { $('#dlg-menu').close(); changerSection('sites'); rafraichirSites(); });
$('#sites-maj').addEventListener('click', rafraichirSites);
$('#form-site').addEventListener('submit', async (e) => {
  e.preventDefault();
  const m = $('#site-lien').value.match(/rejoindre=([\w-]+)\.([\w-]+)/);
  if (!m) { alert("Ce n'est pas un lien d'invitation de Cuisto. Il ressemble à : app.cuistoapp.ca/#rejoindre=…"); return; }
  const [, cuisine, cle] = m;
  try {
    const r = await appel('/cuisine', undefined, { cuisine, cle });
    ecrire('sites', [...sitesSuivis().filter((x) => x.cuisine !== cuisine), { cuisine, cle, nom: r.nom }]);
    $('#site-lien').value = '';
    toast(`${r.nom || 'Établissement'} ajouté`);
    rafraichirSites();
  } catch (err) {
    alert(err.statut === 401 ? "Ce lien ne marche plus. Demandez un nouveau lien d'invitation." : 'Impossible de joindre le serveur de Cuisto. Vérifiez votre connexion Internet.');
  }
});

/* ================= Liens avec le reste de l'app ================= */
function jourOptions() {
  const items = [];
  const aVerifier = rappelsTouches.filter((x) => !rappelsVus().includes(x.rappel.guid)).length;
  if (aVerifier) items.push(['rouge', "Rappel d'aliment", `${plur(aVerifier, 'rappel touche', 'rappels touchent')} peut-être vos produits`, 'rappels']);
  if (!inspectionDuMois()) items.push(['', 'Inspection maison', enCours ? 'Commencée, à terminer' : 'Le tour de la cuisine du mois est à faire', 'inspection']);
  return items;
}
async function rafraichirOptions() {
  await Promise.all([rafraichirPlats(), rafraichirInspections()]);
  await rafraichirRappels();
}
