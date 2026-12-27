'use strict';
/* Cuisto (registre de salubrité) : tout est gardé dans le téléphone (IndexedDB). */

const GARDER_JOURS = 90;
const $ = (s) => document.querySelector(s);
// « 1 relevé », « 3 relevés »
const plur = (n, un, plusieurs = un + 's') => `${n} ${n > 1 ? plusieurs : un}`;

/* ---------- Dates (chaînes AAAA-MM-JJ, heure locale) ---------- */
function aujourdhui() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function ajouterJours(iso, n) {
  const [a, m, j] = iso.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1, j + n));
  return d.toISOString().slice(0, 10);
}
function joursEntre(isoA, isoB) {
  const t = (s) => { const [a, m, j] = s.split('-').map(Number); return Date.UTC(a, m - 1, j); };
  return Math.round((t(isoB) - t(isoA)) / 86400000);
}
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
// À l'écran, l'année est de trop quand c'est l'année en cours. Les rapports gardent la date complète.
const dateCourte = (iso) => (iso && iso.slice(0, 4) === aujourdhui().slice(0, 4) ? dateLisible(iso).replace(/\s\d{4}$/, '') : dateLisible(iso));
function dateLisible(iso) {
  if (!iso) return '—';
  const [a, m, j] = iso.split('-').map(Number);
  return `${j} ${MOIS[m - 1]} ${a}`;
}

/* ---------- Base locale ---------- */
let db;
const STORES = ['lots', 'taches', 'temps', 'receptions', 'pertes', 'articles', 'refroid', 'prepas', 'chaud', 'nettoyage', 'thermos', 'plats', 'inspections', 'bris', 'peremptions', 'sterilisation', 'entretien'];
function ouvrirBase() {
  return new Promise((ok, ko) => {
    const r = indexedDB.open('registre-huitres', 9);
    r.onupgradeneeded = () => {
      const base = r.result;
      for (const nom of STORES) if (!base.objectStoreNames.contains(nom)) base.createObjectStore(nom, { keyPath: 'id' });
    };
    r.onsuccess = () => { db = r.result; db.onversionchange = () => db.close(); ok(); };
    r.onerror = () => ko(r.error);
  });
}
function tx(mode, fn, nomStore = 'lots') {
  return new Promise((ok, ko) => {
    // Abonnement fermé : plus de nouvelles écritures. La lecture et le rapport PDF
    // restent ouverts — le registre est un document légal, il reste à eux.
    if (mode === 'readwrite' && typeof accesOuvert === 'function' && !accesOuvert()) {
      if (typeof ouvrirAbo === 'function') ouvrirAbo();
      ko(new Error('abonnement'));
      return;
    }
    const t = db.transaction(nomStore, mode);
    const store = t.objectStore(nomStore);
    // En écriture, on note ce qui change pour l'envoyer à l'équipe (sync.js).
    const changes = [];
    const s = mode !== 'readwrite' ? store : new Proxy(store, { get(o, p) {
      if (p === 'put') return (x) => { if (typeof marquerAuteur === 'function') marquerAuteur(x); changes.push(x.id); return o.put(x); };
      if (p === 'delete') return (id) => { changes.push(id); return o.delete(id); };
      const v = o[p];
      return typeof v === 'function' ? v.bind(o) : v;
    } });
    let res;
    const req = fn(s);
    if (req) req.onsuccess = () => { res = req.result; };
    t.oncomplete = () => { if (changes.length && typeof syncNoter === 'function') syncNoter(nomStore, changes); ok(res); };
    t.onerror = () => ko(t.error);
  });
}
const tousLesLots = () => tx('readonly', (s) => s.getAll());
const enregistrer = (lot) => tx('readwrite', (s) => s.put(lot));
const supprimer = (id) => tx('readwrite', (s) => s.delete(id));
const nouvelId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());

/* ---------- État d'un lot ---------- */
function garderJusquau(lot) { return lot.vide ? ajouterJours(lot.vide, GARDER_JOURS) : null; }
// cours : il reste des huîtres · garder : étiquette à garder · jeter : délai fini, on peut jeter l'étiquette · fini : étiquette jetée
function etat(lot) {
  if (!lot.vide) return 'cours';
  if (garderJusquau(lot) >= aujourdhui()) return 'garder';
  return lot.etiquetteJetee ? 'fini' : 'jeter';
}
function texteEtat(lot) {
  const e = etat(lot);
  if (e === 'cours') return 'En cours';
  const jusqua = garderJusquau(lot);
  if (e === 'garder') {
    const reste = joursEntre(aujourdhui(), jusqua);
    return `Garder l'étiquette jusqu'au ${dateLisible(jusqua)} (${reste} j)`;
  }
  if (e === 'jeter') return `Délai terminé le ${dateLisible(jusqua)} : l'étiquette peut être jetée`;
  return `Étiquette jetée (délai terminé le ${dateLisible(jusqua)})`;
}
async function marquerJetee(lot) {
  lot.etiquetteJetee = true;
  await enregistrer(lot);
  toast('Étiquette jetée');
  await rafraichir();
}

/* ---------- Liste ---------- */
let lots = [];
let filtre = 'cours';

async function rafraichir() {
  lots = await tousLesLots();
  lots.sort((a, b) => (b.recu || '').localeCompare(a.recu || '') || b.cree - a.cree);
  $('#n-cours').textContent = lots.filter((l) => etat(l) === 'cours').length || '';
  const aJeter = lots.filter((l) => etat(l) === 'jeter').length;
  $('#n-garder').textContent = lots.filter((l) => etat(l) === 'garder' || etat(l) === 'jeter').length || '';
  $('#n-huitres').textContent = aJeter || '';
  const bandeau = $('#bandeau-jeter');
  bandeau.hidden = !aJeter;
  bandeau.textContent = aJeter === 1 ? "1 étiquette a passé ses 90 jours et peut être jetée" : `${aJeter} étiquettes ont passé leurs 90 jours et peuvent être jetées`;
  remplirSuggestions();
  afficherListe();
  if (typeof majAujourdhui === 'function') majAujourdhui();
}

let urls = [];
function urlPhoto(blob) { const u = URL.createObjectURL(blob); urls.push(u); return u; }

function afficherListe() {
  urls.forEach(URL.revokeObjectURL); urls = [];
  const q = $('#q').value.trim().toLowerCase();
  let vus = lots;
  if (q) {
    vus = lots.filter((l) => [l.lot, l.fournisseur, l.provenance, l.nom].some((v) => (v || '').toLowerCase().includes(q)));
  } else if (filtre === 'garder') {
    vus = lots.filter((l) => etat(l) === 'garder' || etat(l) === 'jeter')
      .sort((a, b) => (etat(b) === 'jeter') - (etat(a) === 'jeter') || garderJusquau(a).localeCompare(garderJusquau(b)));
  } else if (filtre !== 'tout') {
    vus = lots.filter((l) => etat(l) === filtre);
  }

  const aides = {
    cours: 'Touchez « Vidé » quand le dernier contenant est fini.',
    garder: `Étiquettes à garder ${GARDER_JOURS} jours après le contenant vidé.`,
    tout: '',
  };
  $('#aide-filtre').textContent = q ? `${plur(vus.length, 'résultat')} dans tout le registre` : aides[filtre];
  $('#aide-filtre').hidden = !$('#aide-filtre').textContent;

  const ul = $('#liste');
  ul.innerHTML = '';
  for (const l of vus) {
    const li = document.createElement('li');
    li.className = 'lot';
    const e = etat(l);
    const vignette = l.photo ? `<img src="${urlPhoto(l.photo)}" alt="">` : '<div class="sans-photo">Pas de photo</div>';
    li.innerHTML = `${vignette}
      <div class="infos">
        <div class="num"></div>
        <div class="meta"></div>
        <span class="etat ${e}"></span>
      </div>`;
    li.querySelector('.num').textContent = l.lot;
    li.querySelector('.meta').textContent =
      `${l.fournisseur}, ${l.quantite} ${l.unite}, reçu le ${dateCourte(l.recu)}`;
    li.querySelector('.etat').textContent = texteEtat(l);
    if (e === 'cours') {
      const b = document.createElement('button');
      b.className = 'vider action';
      b.textContent = 'Vidé';
      b.addEventListener('click', (ev) => { ev.stopPropagation(); ouvrirVider(l); });
      li.appendChild(b);
    } else if (e === 'jeter') {
      const b = document.createElement('button');
      b.className = 'vider action';
      b.textContent = 'Jetée';
      b.addEventListener('click', (ev) => { ev.stopPropagation(); marquerJetee(l); });
      li.appendChild(b);
    }
    li.addEventListener('click', () => ouvrirDetail(l.id));
    ul.appendChild(li);
  }
  const vide = $('#vide');
  vide.hidden = vus.length > 0;
  if (!vus.length) {
    vide.textContent = q ? 'Aucun lot ne correspond.'
      : filtre === 'cours' ? (lots.length ? 'Aucun lot en cours. Touchez « Nouveau lot » à la prochaine livraison d\'huîtres.' : 'Aucun lot pour l\'instant. Touchez « Nouveau lot » à la réception des huîtres.')
      : filtre === 'garder' ? 'Aucune étiquette à garder en ce moment.' : 'Le registre est vide.';
  }
}

function remplirSuggestions() {
  const remplir = (sel, cle) => {
    const vals = [...new Set(lots.map((l) => l[cle]).filter(Boolean))].sort();
    $(sel).innerHTML = '';
    vals.forEach((v) => { const o = document.createElement('option'); o.value = v; $(sel).appendChild(o); });
  };
  remplir('#liste-fournisseurs', 'fournisseur');
  remplir('#liste-provenances', 'provenance');
  remplir('#liste-noms', 'nom');
}

document.querySelectorAll('.onglets [data-filtre]').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('.onglets [data-filtre]').forEach((x) => x.classList.toggle('actif', x === b));
  filtre = b.dataset.filtre;
  afficherListe();
}));
$('#q').addEventListener('input', afficherListe);

/* ---------- Photo (réduite pour prendre peu de place) ---------- */
async function reduirePhoto(fichier) {
  try {
    const img = await createImageBitmap(fichier, { imageOrientation: 'from-image' });
    const max = 1400;
    const k = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((ok) => c.toBlob((b) => ok(b || fichier), 'image/jpeg', 0.8));
  } catch {
    return fichier;
  }
}

/* ---------- Formulaire ---------- */
let enEdition = null;
let photoForm = null;

function majApercuPhoto() {
  const img = $('#f-photo-apercu');
  if (photoForm) {
    img.src = URL.createObjectURL(photoForm);
    img.hidden = false;
    $('#f-photo-texte').hidden = true;
    $('#f-photo-retirer').hidden = false;
  } else {
    img.hidden = true; img.removeAttribute('src');
    $('#f-photo-texte').hidden = false;
    $('#f-photo-retirer').hidden = true;
  }
}

function ouvrirFormulaire(lot) {
  enEdition = lot || null;
  const f = (id) => $('#f-' + id);
  $('#form').reset();
  $('#f-lecture').hidden = true;
  document.querySelectorAll('#form .rempli-auto').forEach((e) => e.classList.remove('rempli-auto'));
  window.jetonLecture = (window.jetonLecture || 0) + 1;   // annule une lecture d'étiquette encore en cours
  $('#form-titre').textContent = lot ? 'Modifier le lot' : 'Nouveau lot';
  f('lot').value = lot?.lot || '';
  f('recu').value = lot?.recu || aujourdhui();
  f('recu').max = aujourdhui();
  f('fournisseur').value = lot?.fournisseur || (lots[0]?.fournisseur ?? '');
  f('provenance').value = lot?.provenance || '';
  f('recolte').value = lot?.recolte || '';
  f('quantite').value = lot?.quantite ?? '';
  f('unite').value = lot?.unite || (lots[0]?.unite ?? 'douzaines');
  f('nom').value = lot?.nom || '';
  f('note').value = lot?.note || '';
  f('vide-zone').hidden = !lot?.vide;
  f('vide').value = lot?.vide || '';
  photoForm = lot?.photo || null;
  majApercuPhoto();
  $('#dlg-form').showModal();
  $('#dlg-form .dlg-corps').scrollTop = 0;
}

$('#f-photo').addEventListener('change', async (e) => {
  const fichier = e.target.files[0];
  if (!fichier) return;
  $('#f-photo-texte').textContent = 'Préparation de la photo…';
  photoForm = await reduirePhoto(fichier);
  $('#f-photo-texte').textContent = "Photo de l'étiquette";
  majApercuPhoto();
  e.target.value = '';
  if (typeof lireEtiquette === 'function') lireEtiquette(photoForm);   // extras.js : remplit les champs vides à partir de la photo
});
$('#f-photo-retirer').addEventListener('click', () => { photoForm = null; majApercuPhoto(); });

$('#form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const v = (id) => $('#f-' + id).value.trim();
  const numero = v('lot');
  const doublon = lots.find((l) => l.lot.toLowerCase() === numero.toLowerCase() && l.id !== enEdition?.id);
  if (doublon && !confirm(`Le numéro ${numero} existe déjà (reçu le ${dateLisible(doublon.recu)}). Enregistrer quand même ?`)) return;
  const lot = {
    ...(enEdition || { id: nouvelId(), cree: Date.now(), vide: null }),
    lot: numero,
    recu: v('recu'),
    fournisseur: v('fournisseur'),
    provenance: v('provenance'),
    recolte: v('recolte'),
    quantite: Number(v('quantite')),
    unite: v('unite'),
    nom: v('nom'),
    note: v('note'),
    photo: photoForm,
  };
  if (enEdition?.vide) lot.vide = v('vide') || null;
  await enregistrer(lot);
  $('#dlg-form').close();
  if ($('#dlg-detail').open) $('#dlg-detail').close();
  toast(enEdition ? 'Lot modifié' : 'Lot ajouté');
  await rafraichir();
});

/* ---------- Marquer vidé ---------- */
let aVider = null;
function ouvrirVider(lot) {
  aVider = lot;
  $('#vider-lot').textContent = `Lot ${lot.lot}, reçu le ${dateLisible(lot.recu)}`;
  $('#vider-date').value = aujourdhui();
  $('#vider-date').min = lot.recu;
  $('#vider-date').max = aujourdhui();
  majGarder();
  $('#dlg-vider').showModal();
}
function majGarder() {
  const d = $('#vider-date').value;
  $('#vider-garder').textContent = d ? `Gardez l'étiquette jusqu'au ${dateLisible(ajouterJours(d, GARDER_JOURS))}.` : '';
}
$('#vider-date').addEventListener('input', majGarder);
$('#form-vider').addEventListener('submit', async (e) => {
  e.preventDefault();
  const d = $('#vider-date').value;
  if (!d) return;
  aVider.vide = d;
  await enregistrer(aVider);
  $('#dlg-vider').close();
  if ($('#dlg-detail').open) $('#dlg-detail').close();
  toast(`Vidé. Étiquette à garder jusqu'au ${dateLisible(garderJusquau(aVider))}`);
  await rafraichir();
});

/* ---------- Détail ---------- */
function ouvrirDetail(id) {
  const l = lots.find((x) => x.id === id);
  if (!l) return;
  const corps = $('#d-corps');
  corps.innerHTML = '';
  const e = etat(l);
  const bandeau = document.createElement('div');
  bandeau.className = 'bandeau ' + e;
  bandeau.textContent = texteEtat(l);
  corps.appendChild(bandeau);
  if (l.photo) {
    const img = document.createElement('img');
    img.className = 'grande-photo';
    img.src = urlPhoto(l.photo);
    img.alt = "Photo de l'étiquette";
    corps.appendChild(img);
  }
  const champs = [
    ['Numéro de lot', l.lot],
    ['Reçu le', dateLisible(l.recu)],
    ['Fournisseur', l.fournisseur],
    ['Provenance', l.provenance || '—'],
    ['Date de récolte', dateLisible(l.recolte)],
    ['Quantité', `${l.quantite} ${l.unite}`],
    ['Espèce / nom', l.nom || '—'],
    ['Vidé le', dateLisible(l.vide)],
    ['Garder jusqu\'au', l.vide ? dateLisible(garderJusquau(l)) : '90 j après « vidé »'],
    ['Note', l.note || '—'],
  ];
  const dl = document.createElement('dl');
  dl.className = 'fiche';
  for (const [k, v] of champs) {
    const div = document.createElement('div');
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = v;
    div.append(dt, dd); dl.appendChild(div);
  }
  corps.appendChild(dl);
  const actions = document.createElement('div');
  actions.className = 'actions-detail';
  if (e === 'cours') {
    const b = document.createElement('button');
    b.className = 'vider'; b.textContent = 'Marquer comme vidé';
    b.onclick = () => ouvrirVider(l);
    actions.appendChild(b);
  } else {
    if (e === 'jeter') {
      const j = document.createElement('button');
      j.className = 'vider'; j.textContent = "J'ai jeté l'étiquette";
      j.onclick = async () => { $('#dlg-detail').close(); marquerJetee(l); };
      actions.appendChild(j);
    }
    const b = document.createElement('button');
    b.textContent = 'Remettre en cours (pas encore vidé)';
    b.onclick = async () => { l.vide = null; l.etiquetteJetee = false; await enregistrer(l); $('#dlg-detail').close(); toast('Remis en cours'); rafraichir(); };
    actions.appendChild(b);
  }
  const sup = document.createElement('button');
  sup.className = 'danger'; sup.textContent = 'Supprimer ce lot';
  sup.onclick = async () => {
    if (!confirm(`Supprimer le lot ${l.lot} ? On ne pourra pas le récupérer.`)) return;
    await supprimer(l.id); $('#dlg-detail').close(); toast('Lot supprimé'); rafraichir();
  };
  actions.appendChild(sup);
  corps.appendChild(actions);
  $('#d-modifier').onclick = () => ouvrirFormulaire(l);
  $('#dlg-detail').showModal();
  corps.scrollTop = 0;
}

/* ---------- Export ---------- */
function lotsPeriode() {
  const p = $('#periode').value;
  let choix = lots;
  if (p !== 'tout') {
    const depuis = ajouterJours(aujourdhui(), -Number(p));
    choix = lots.filter((l) => l.recu >= depuis || etat(l) !== 'fini');
  }
  return [...choix].sort((a, b) => a.recu.localeCompare(b.recu));
}

const COLONNES = [
  ['Numéro de lot', (l) => l.lot],
  ['Date de réception', (l) => l.recu, true],
  ['Fournisseur', (l) => l.fournisseur],
  ['Provenance', (l) => l.provenance],
  ['Date de récolte', (l) => l.recolte, true],
  ['Quantité', (l) => String(l.quantite).replace('.', ',')],
  ['Unité', (l) => l.unite],
  ['Espèce / nom', (l) => l.nom],
  ['Dernier contenant vidé le', (l) => l.vide || '', true],
  ['Garder l\'étiquette jusqu\'au', (l) => garderJusquau(l) || '', true],
  ['Note', (l) => l.note],
];

function telecharger(nom, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nom;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// Chaque section qu'on peut exporter : titre, colonnes [titre, valeur, estDate], lignes de la période choisie.
const EXPORTS = {
  huitres: () => ({
    titre: 'Registre des mollusques (huîtres)', fichier: 'registre-huitres', colonnes: COLONNES, lignes: lotsPeriode(), photo: true,
    note: `Étiquettes gardées ${GARDER_JOURS} jours après le dernier contenant vidé.`,
  }),
};
function dansPeriode(liste, cle) {
  const p = $('#periode').value;
  const depuis = p === 'tout' ? '' : ajouterJours(aujourdhui(), -Number(p));
  return liste.filter((x) => (x[cle] || '') >= depuis).sort((a, b) => (a[cle] || '').localeCompare(b[cle] || '') || (a.cree || 0) - (b.cree || 0));
}

$('#exp-csv').addEventListener('click', () => {
  const ex = EXPORTS[sectionActive]();
  const esc = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const lignes = [ex.colonnes.map(([t]) => esc(t)).join(';')]
    .concat(ex.lignes.map((l) => ex.colonnes.map(([, f]) => esc(f(l))).join(';')));
  telecharger(`${ex.fichier}-${aujourdhui()}.csv`, new Blob(['﻿' + lignes.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
});

$('#exp-pdf').addEventListener('click', async () => {
  const ex = EXPORTS[sectionActive]();
  const zone = $('#impression');
  let html = `<h1>${echap(ex.titre)}</h1>
    <p>Imprimé le ${dateLisible(aujourdhui())}. ${plur(ex.lignes.length, 'ligne')}. ${echap(ex.note || '')}</p>
    <table><thead><tr>${ex.photo ? '<th>Étiquette</th>' : ''}${ex.colonnes.map(([t]) => `<th>${echap(t)}</th>`).join('')}</tr></thead><tbody>`;
  for (const l of ex.lignes) {
    const img = ex.photo ? `<td>${l.photo ? `<img src="${await enTexte(l.photo)}" alt="">` : ''}</td>` : '';
    html += `<tr${l.horsNorme ? ' class="hors"' : ''}>${img}${ex.colonnes.map(([, f, estDate]) => `<td>${echap(estDate ? (f(l) ? dateLisible(f(l)) : '') : f(l))}</td>`).join('')}</tr>`;
  }
  html += '</tbody></table>';
  zone.innerHTML = html;
  $('#dlg-menu').close();
  await Promise.all([...zone.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
  window.print();
});

function echap(s) {
  return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

/* ---------- Sauvegarde / récupération ---------- */
const enTexte = (b) => new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(b); });
const REGLAGES = ['typeEtab', 'appareils', 'contacts', 'dureesPrepas', 'nomResto', 'appareilsChauds', 'nettoyages', 'dernierThermo', 'rappelsVus', 'entretiens'];

// Suivi des copies : date de la dernière copie et nombre d'éléments à ce moment-là
const etatCopie = { total: 0 };
async function compterTout() {
  let n = 0;
  for (const nom of STORES) n += await tx('readonly', (s) => s.count(), nom);
  etatCopie.total = n;
}
function rappelCopie() {
  // Renvoie un texte si une copie est conseillée, sinon ''
  if (!etatCopie.total) return '';
  const derniere = localStorage.getItem('derniereCopie');
  if (!derniere) return 'Aucune copie encore. Toucher pour en faire une.';
  const jours = Math.round((new Date(aujourdhui()) - new Date(derniere)) / 86400000);
  const nouveaux = etatCopie.total - Number(localStorage.getItem('totalCopie') || 0);
  if (nouveaux >= 10) return `${nouveaux} ajouts depuis la dernière copie. Toucher pour en faire une.`;
  if (jours >= 7) return `Dernière copie il y a ${jours} jours. Toucher pour en faire une.`;
  return '';
}
function copieFaite() {
  localStorage.setItem('derniereCopie', aujourdhui());
  localStorage.setItem('totalCopie', String(etatCopie.total));
  majEtatCopie();
  majAujourdhui();
}
function majEtatCopie() {
  const d = localStorage.getItem('derniereCopie');
  $('#etat-copie').textContent = d ? `Dernière copie : ${dateLisible(d)}` : 'Aucune copie faite pour le moment.';
}

async function faireCopie() {
  await compterTout();
  const contenu = { app: 'registre-huitres', version: 2, date: aujourdhui(), stores: {}, reglages: {} };
  for (const nom of STORES) {
    const tout = await tx('readonly', (s) => s.getAll(), nom);
    contenu.stores[nom] = [];
    for (const x of tout) contenu.stores[nom].push(x.photo ? { ...x, photo: await enTexte(x.photo) } : x);
  }
  for (const cle of REGLAGES) contenu.reglages[cle] = localStorage.getItem(cle);
  const fichier = new File([JSON.stringify(contenu)], `sauvegarde-cuisto-${aujourdhui()}.json`, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [fichier] })) {
    try { await navigator.share({ files: [fichier], title: 'Sauvegarde Cuisto' }); copieFaite(); toast('Copie faite'); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  telecharger(fichier.name, fichier);
  copieFaite();
  toast('Copie enregistrée');
}
$('#sauver').addEventListener('click', faireCopie);

$('#restaurer').addEventListener('change', async (e) => {
  const fichier = e.target.files[0];
  e.target.value = '';
  if (!fichier) return;
  try {
    const data = JSON.parse(await fichier.text());
    if (data.app !== 'registre-huitres') throw new Error();
    const stores = data.stores || { lots: data.lots };   // version 1 : seulement les lots
    if (!stores.lots) throw new Error();
    const total = Object.values(stores).reduce((n, l) => n + (l?.length || 0), 0);
    if (!confirm(`Récupérer ${plur(total, 'élément')} de la copie du ${dateLisible(data.date)} ? Ce qui a le même identifiant sera remplacé.`)) return;
    for (const [nom, liste] of Object.entries(stores)) {
      if (!STORES.includes(nom) || !Array.isArray(liste)) continue;
      for (const x of liste) {
        if (x.photo) x.photo = await (await fetch(x.photo)).blob();
        await tx('readwrite', (s) => s.put(x), nom);
      }
    }
    for (const cle of REGLAGES) if (data.reglages?.[cle]) localStorage.setItem(cle, data.reglages[cle]);
    $('#dlg-menu').close();
    toast('Copie récupérée');
    await rafraichirTout();
    copieFaite();   // ce qui vient d'être récupéré est déjà dans une copie
  } catch {
    alert("Ce fichier n'est pas une copie de Cuisto.");
  }
});

/* ---------- Divers ---------- */
let minuterie;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  if (navigator.vibrate) navigator.vibrate(12);
  clearTimeout(minuterie);
  minuterie = setTimeout(() => { t.hidden = true; }, 2600);
}

$('#btn-ajouter').addEventListener('click', () => ouvrirFormulaire());
$('#btn-menu').addEventListener('click', () => {
  const ex = EXPORTS[sectionActive];
  $('#export-section').hidden = !ex;
  $('#note-huitres').hidden = sectionActive !== 'huitres';
  if (ex) $('#export-titre').textContent = 'Seulement cette page : ' + SECTIONS[sectionActive].titre;
  $('#nom-resto').value = localStorage.getItem('nomResto') || '';
  majEtatCopie();
  $('#dlg-menu').showModal();
});
$('#bandeau-jeter').addEventListener('click', () => document.querySelector('.onglets [data-filtre="garder"]').click());
$('#lien-regles').addEventListener('click', (e) => { e.preventDefault(); $('#dlg-regles').showModal(); });
document.querySelectorAll('[data-fermer]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));
// Toucher en dehors d'une petite fenêtre la ferme
document.querySelectorAll('dialog.petit-dlg').forEach((d) => d.addEventListener('click', (e) => { if (e.target === d) d.close(); }));

async function rafraichirTout() {
  await rafraichir();
  await rafraichirTaches();
  await compterTout();
  await rafraichirResto();   // resto.js
  if (typeof rafraichirCuisine === 'function') await rafraichirCuisine();   // cuisine.js
  if (typeof rafraichirBris === 'function') await rafraichirBris();         // vaccins.js
  if (typeof rafraichirOptions === 'function') await rafraichirOptions();   // options.js
  if (typeof rafraichirSante === 'function') await rafraichirSante();       // sante.js
  majAujourdhui();           // resto.js
}

// resto.js est chargé après ce fichier : on démarre quand toute la page est prête.
window.addEventListener('DOMContentLoaded', async () => {
  await ouvrirBase();
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  await rafraichirTout();
  changerSection('aujourdhui');   // on ouvre toujours sur ce qui reste à faire aujourd'hui
  if (typeof appliquerType === 'function') appliquerType();   // cuisine.js
  // Nouvelles sortes de données dans cette version : on relit tout le registre de l'équipe une fois,
  // au cas où un collègue en aurait déjà noté pendant que ce téléphone ne les connaissait pas.
  if (localStorage.getItem('syncSortes') !== STORES.join()) { localStorage.removeItem('syncCurseur'); localStorage.setItem('syncSortes', STORES.join()); }
  if (typeof demarrerSync === 'function') demarrerSync();   // sync.js
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
});

/* ---------- Sections ----------
   La barre du bas a 4 onglets et un gros « + » au centre ; « Plus » ouvre une grille avec toutes les autres pages. */
const SECTIONS = {
  aujourdhui: { vue: '#vue-aujourdhui', onglet: 'aujourdhui', titre: "Aujourd'hui" },
  nettoyage: { vue: '#vue-nettoyage', onglet: 'aujourdhui', titre: 'Nettoyage' },
  huitres: { vue: '#vue-liste', onglet: 'plus', titre: 'Huîtres' },
  temps: { vue: '#vue-temps', onglet: 'froid', titre: 'Températures' },
  chaud: { vue: '#vue-chaud', onglet: 'froid', titre: 'Au chaud' },
  refroid: { vue: '#vue-refroid', onglet: 'froid', titre: 'Refroidissement' },
  prepas: { vue: '#vue-prepas', onglet: 'prepas', titre: 'Préparations' },
  plats: { vue: '#vue-plats', onglet: 'prepas', titre: 'Allergènes' },
  inspection: { vue: '#vue-inspection', onglet: 'aujourdhui', titre: 'Inspection maison' },
  rappels: { vue: '#vue-rappels', onglet: 'plus', titre: "Rappels d'aliments" },
  bris: { vue: '#vue-bris', onglet: 'froid', titre: 'Bris de la chaîne de froid' },
  peremptions: { vue: '#vue-peremptions', onglet: 'peremptions', titre: 'Péremptions' },
  sterilisation: { vue: '#vue-sterilisation', onglet: 'sterilisation', titre: 'Stérilisation' },
  entretien: { vue: '#vue-entretien', onglet: 'aujourdhui', titre: 'Entretien' },
  sites: { vue: '#vue-sites', onglet: 'plus', titre: 'Mes établissements' },
  commandes: { vue: '#vue-commandes', onglet: 'plus', titre: 'Commandes' },
  plus: { vue: '#vue-plus', onglet: 'plus', titre: 'Plus' },
  receptions: { vue: '#vue-receptions', onglet: 'plus', titre: 'Livraisons' },
  pertes: { vue: '#vue-pertes', onglet: 'plus', titre: 'Pertes' },
};
let sectionActive = 'aujourdhui';
function changerSection(nom) {
  if (!SECTIONS[nom]) nom = 'aujourdhui';
  sectionActive = nom;
  const { onglet, titre } = SECTIONS[nom];
  for (const [cle, sec] of Object.entries(SECTIONS)) $(sec.vue).hidden = cle !== nom;
  document.querySelectorAll('.sections button').forEach((b) => b.classList.toggle('actif', b.dataset.onglet === onglet));
  document.querySelectorAll('[data-aller]').forEach((b) => b.classList.toggle('actif', b.dataset.aller === nom));
  $('#titre-section').textContent = titre;
  $('#date-du-jour').hidden = nom !== 'aujourdhui';
  if (typeof majAujourdhui === 'function') majAujourdhui();   // l'anneau n'apparaît que sur Aujourd'hui
  window.scrollTo(0, 0);
}
document.querySelectorAll('.sections button').forEach((b) => b.addEventListener('click', () => {
  const o = b.dataset.onglet;
  if (!o) return;   // le « + » du centre : accueil.js
  if (o === 'plus') return changerSection('plus');
  changerSection(Object.keys(SECTIONS).find((k) => SECTIONS[k].onglet === o));   // un onglet ouvre toujours sa première page
}));
document.querySelectorAll('[data-aller]').forEach((b) => b.addEventListener('click', () => changerSection(b.dataset.aller)));
// Petit compteur affiché à plusieurs endroits (ex. Frigos dans les deux pages de « Froid »)
function compte(nom, n) { document.querySelectorAll(`[data-compte="${nom}"]`).forEach((e) => { e.textContent = n || ''; }); }

/* ---------- Tâches ----------
   « Chaque jour » : se décoche toute seule le lendemain (ouverture, fermeture…).
   Les autres restent cochées jusqu'à « Effacer les tâches faites ». */
let taches = [];
const tousLesTaches = () => tx('readonly', (s) => s.getAll(), 'taches');
const enregistrerTache = (t) => tx('readwrite', (s) => s.put(t), 'taches');
const supprimerTache = (id) => tx('readwrite', (s) => s.delete(id), 'taches');
const estFaite = (t) => (t.quotidienne ? t.faiteLe === aujourdhui() : !!t.faiteLe);

async function rafraichirTaches() {
  taches = await tousLesTaches();
  taches.sort((a, b) => a.cree - b.cree);
  const reste = taches.filter((t) => !estFaite(t)).length;
  $('#n-taches').textContent = reste || '';
  afficherGroupe('#taches-jour', taches.filter((t) => t.quotidienne));
  afficherGroupe('#taches-autres', taches.filter((t) => !t.quotidienne));
  $('#titre-jour').hidden = !taches.some((t) => t.quotidienne);
  $('#titre-autres').hidden = !taches.some((t) => !t.quotidienne);
  $('#taches-vide').hidden = taches.length > 0;
  $('#effacer-faites').hidden = !taches.some((t) => !t.quotidienne && estFaite(t));
  if (typeof majAujourdhui === 'function') majAujourdhui();
}

function afficherGroupe(sel, liste) {
  const ul = $(sel);
  ul.innerHTML = '';
  const tri = [...liste].sort((a, b) => estFaite(a) - estFaite(b));
  for (const t of tri) {
    const li = document.createElement('li');
    li.className = 'tache' + (estFaite(t) ? ' faite' : '');
    li.innerHTML = '<label><input type="checkbox"><span></span></label><button class="ghost suppr" aria-label="Supprimer">✕</button>';
    const cb = li.querySelector('input');
    cb.checked = estFaite(t);
    li.querySelector('span').textContent = t.texte;
    cb.addEventListener('change', async () => {
      t.faiteLe = cb.checked ? aujourdhui() : null;
      await enregistrerTache(t);
      rafraichirTaches();
    });
    li.querySelector('.suppr').addEventListener('click', async () => {
      if (!confirm(`Supprimer « ${t.texte} » ?`)) return;
      await supprimerTache(t.id);
      rafraichirTaches();
    });
    ul.appendChild(li);
  }
}

$('#form-tache').addEventListener('submit', async (e) => {
  e.preventDefault();
  const texte = $('#t-texte').value.trim();
  if (!texte) return;
  await enregistrerTache({ id: nouvelId(), texte, quotidienne: $('#t-jour').checked, faiteLe: null, cree: Date.now() });
  $('#t-texte').value = '';
  $('#t-texte').focus();
  rafraichirTaches();
});

$('#effacer-faites').addEventListener('click', async () => {
  const faites = taches.filter((t) => !t.quotidienne && estFaite(t));
  if (!confirm(`Effacer ${plur(faites.length, 'tâche faite', 'tâches faites')} ?`)) return;
  for (const t of faites) await supprimerTache(t.id);
  toast('Tâches effacées');
  rafraichirTaches();
});

// Les tâches « chaque jour » se décochent au changement de jour, même si l'app reste ouverte.
document.addEventListener('visibilitychange', () => { if (!document.hidden && db) rafraichirTout(); });
