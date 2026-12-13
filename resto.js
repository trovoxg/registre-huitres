'use strict';
/* Températures, réceptions, pertes et commandes. Utilise les outils de app.js ($, tx, dates, toast…). */

const SEUILS = { frigo: 4, congel: -18 };              // MAPAQ : max 4 °C au frigo, -18 °C au congélateur
const NOM_TYPE = { frigo: 'Réfrigérateur', congel: 'Congélateur', sec: 'Sec' };
const NOM_PRODUIT = { frigo: 'Réfrigéré', congel: 'Congelé', sec: 'Sec' };
const argent = new Intl.NumberFormat('fr-CA', { style: 'currency', currency: 'CAD' });
const tousDe = (nom) => tx('readonly', (s) => s.getAll(), nom);
const sauver = (nom, x) => tx('readwrite', (s) => s.put(x), nom);
const effacer = (nom, id) => tx('readwrite', (s) => s.delete(id), nom);
const tropChaud = (type, val) => type in SEUILS && val !== null && val !== '' && Number(val) > SEUILS[type];
const nombre = (v) => String(v ?? '').replace('.', ',');
function heureMaintenant() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
const heureLisible = (h) => (h ? h.replace(':', ' h ') : '');
const lire = (cle, defaut) => { try { return JSON.parse(localStorage.getItem(cle)) ?? defaut; } catch { return defaut; } };
const ecrire = (cle, val) => localStorage.setItem(cle, JSON.stringify(val));

function element(tag, classe, texte) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texte !== undefined) e.textContent = texte;
  return e;
}

async function rafraichirResto() {
  await Promise.all([rafraichirTemps(), rafraichirReceptions(), rafraichirPertes(), rafraichirCommandes()]);
  remplirFournisseurs();
}

/* ================= Températures ================= */
let releves = [];
const appareils = () => lire('appareils', [
  { id: 'frigo-1', nom: 'Réfrigérateur', type: 'frigo' },
  { id: 'congel-1', nom: 'Congélateur', type: 'congel' },
]);

async function rafraichirTemps() {
  releves = (await tousDe('temps')).sort((a, b) => (b.date + b.heure).localeCompare(a.date + a.heure));
  const auj = aujourdhui();
  const zone = $('#appareils');
  zone.innerHTML = '';
  let manquants = 0;
  for (const ap of appareils()) {
    const duJour = releves.filter((r) => r.appareilId === ap.id && r.date === auj).reverse();
    if (duJour.length < 2) manquants++;
    const carte = element('div', 'carte');
    const tete = element('div', 'carte-tete');
    tete.append(element('b', '', ap.nom), element('span', 'sous', `${ap.nom === NOM_TYPE[ap.type] ? '' : NOM_TYPE[ap.type] + ' · '}max ${SEUILS[ap.type]} °C`));
    const statut = element('p', 'statut');
    if (!duJour.length) {
      statut.classList.add('rouge');
      statut.textContent = "Pas encore noté aujourd'hui";
    } else {
      statut.textContent = "Aujourd'hui : " + duJour.map((r) => `${nombre(r.valeur)} °C (${heureLisible(r.heure)})`).join(' · ');
      if (duJour.some((r) => tropChaud(r.type, r.valeur))) statut.classList.add('rouge');
      if (duJour.length < 2) statut.textContent += ' · 1 relevé sur 2';
    }
    const form = element('form', 'saisie');
    const champ = element('input');
    champ.type = 'number'; champ.step = '0.1'; champ.required = true; champ.placeholder = '°C';
    champ.setAttribute('aria-label', `Température ${ap.nom}`);
    const bouton = element('button', 'primaire', 'Noter');
    form.append(champ, bouton);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const valeur = Number(champ.value);
      if (!Number.isFinite(valeur)) return;
      const r = { id: nouvelId(), appareilId: ap.id, appareilNom: ap.nom, type: ap.type, valeur, date: auj, heure: heureMaintenant(), mesure: '', cree: Date.now() };
      if (tropChaud(ap.type, valeur)) {
        r.mesure = prompt(`${nombre(valeur)} °C : c'est trop chaud (maximum ${SEUILS[ap.type]} °C).\nQu'as-tu fait ? (ex. porte refermée, produits déplacés, réparateur appelé)`) || '';
      }
      await sauver('temps', r);
      toast(tropChaud(ap.type, valeur) ? 'Noté : trop chaud' : 'Température notée');
      rafraichirTemps();
    });
    carte.append(tete, statut, form);
    zone.appendChild(carte);
  }
  $('#n-temps').textContent = manquants || '';

  const ul = $('#releves');
  ul.innerHTML = '';
  for (const r of releves.slice(0, 40)) {
    const li = element('li', 'ligne');
    const infos = element('div', 'infos');
    infos.append(element('div', 'titre', `${r.appareilNom} : ${nombre(r.valeur)} °C`),
      element('div', 'meta', `${dateLisible(r.date)} · ${heureLisible(r.heure)}`));
    if (tropChaud(r.type, r.valeur)) {
      infos.appendChild(element('span', 'tag rouge', 'Trop chaud'));
      if (r.mesure) infos.appendChild(element('div', 'meta', 'Mesure prise : ' + r.mesure));
      else {
        const b = element('button', 'lien', 'Ajouter la mesure prise');
        b.onclick = async () => {
          const m = prompt("Qu'as-tu fait ? (ex. porte refermée, produits déplacés, réparateur appelé)");
          if (m) { r.mesure = m; await sauver('temps', r); rafraichirTemps(); }
        };
        infos.appendChild(b);
      }
    }
    const sup = element('button', 'ghost suppr', '✕');
    sup.setAttribute('aria-label', 'Supprimer ce relevé');
    sup.onclick = async () => {
      if (!confirm(`Supprimer le relevé ${r.appareilNom} ${nombre(r.valeur)} °C du ${dateLisible(r.date)} ?`)) return;
      await effacer('temps', r.id); rafraichirTemps();
    };
    li.append(infos, sup);
    ul.appendChild(li);
  }
  if (!releves.length) ul.appendChild(element('li', 'vide', 'Aucun relevé pour le moment.'));
}

function afficherAppareils() {
  const ul = $('#liste-appareils');
  ul.innerHTML = '';
  for (const ap of appareils()) {
    const li = element('li', 'ligne');
    const infos = element('div', 'infos');
    infos.append(element('div', 'titre', ap.nom), element('div', 'meta', `${NOM_TYPE[ap.type]} · max ${SEUILS[ap.type]} °C`));
    const sup = element('button', 'ghost suppr', '✕');
    sup.setAttribute('aria-label', 'Retirer ' + ap.nom);
    sup.onclick = () => {
      if (!confirm(`Retirer « ${ap.nom} » ? Ses relevés déjà notés sont gardés.`)) return;
      ecrire('appareils', appareils().filter((x) => x.id !== ap.id));
      afficherAppareils(); rafraichirTemps();
    };
    li.append(infos, sup);
    ul.appendChild(li);
  }
}
$('#gerer-appareils').addEventListener('click', () => { afficherAppareils(); $('#dlg-appareils').showModal(); });
$('#form-appareil').addEventListener('submit', (e) => {
  e.preventDefault();
  const nom = $('#ap-nom').value.trim();
  if (!nom) return;
  ecrire('appareils', [...appareils(), { id: nouvelId(), nom, type: $('#ap-type').value }]);
  $('#ap-nom').value = '';
  afficherAppareils(); rafraichirTemps();
});

EXPORTS.temps = () => ({
  titre: 'Températures des appareils de froid', fichier: 'temperatures',
  note: 'Maximum : 4 °C au réfrigérateur, -18 °C au congélateur (MAPAQ).',
  lignes: dansPeriode(releves, 'date').map((r) => ({ ...r, horsNorme: tropChaud(r.type, r.valeur) })),
  colonnes: [
    ['Date', (r) => r.date, true],
    ['Heure', (r) => heureLisible(r.heure)],
    ['Appareil', (r) => r.appareilNom],
    ['Type', (r) => NOM_TYPE[r.type]],
    ['Température (°C)', (r) => nombre(r.valeur)],
    ['Maximum (°C)', (r) => SEUILS[r.type]],
    ['Conforme', (r) => (r.horsNorme ? 'Non' : 'Oui')],
    ['Mesure prise', (r) => r.mesure],
  ],
});

/* ================= Réceptions ================= */
let receptions = [];
let receptionEnEdition = null;

async function rafraichirReceptions() {
  receptions = (await tousDe('receptions')).sort((a, b) => b.date.localeCompare(a.date) || b.cree - a.cree);
  const ul = $('#liste-receptions');
  ul.innerHTML = '';
  for (const r of receptions.slice(0, 100)) {
    const li = element('li', 'ligne cliquable');
    const infos = element('div', 'infos');
    const temp = r.type !== 'sec' && r.temp !== '' && r.temp !== null ? ` · ${nombre(r.temp)} °C` : '';
    infos.append(element('div', 'titre', r.fournisseur), element('div', 'meta', `${dateLisible(r.date)} · ${NOM_PRODUIT[r.type]}${temp}${r.facture ? ' · facture ' + r.facture : ''}`));
    if (r.produits) infos.appendChild(element('div', 'meta', r.produits));
    if (r.etat === 'probleme') infos.appendChild(element('span', 'tag rouge', 'Problème' + (r.note ? ' : ' + r.note : '')));
    else if (tropChaud(r.type, r.temp)) infos.appendChild(element('span', 'tag rouge', 'Trop chaud à l\'arrivée'));
    else infos.appendChild(element('span', 'tag vert', 'Conforme'));
    li.appendChild(infos);
    li.onclick = () => ouvrirReception(r);
    ul.appendChild(li);
  }
  $('#receptions-vide').hidden = receptions.length > 0;
}

function majTempReception() { $('#rec-temp-zone').hidden = $('#rec-type').value === 'sec'; }
function ouvrirReception(r) {
  receptionEnEdition = r || null;
  $('#form-reception').reset();
  $('#rec-titre').textContent = r ? 'Modifier la livraison' : 'Nouvelle livraison';
  $('#rec-date').value = r?.date || aujourdhui();
  $('#rec-fournisseur').value = r?.fournisseur || '';
  $('#rec-produits').value = r?.produits || '';
  $('#rec-type').value = r?.type || 'frigo';
  $('#rec-temp').value = r?.temp ?? '';
  $('#rec-facture').value = r?.facture || '';
  document.querySelector(`[name="rec-etat"][value="${r?.etat || 'ok'}"]`).checked = true;
  $('#rec-note').value = r?.note || '';
  $('#rec-supprimer').hidden = !r;
  majTempReception();
  $('#dlg-reception').showModal();
}
$('#rec-type').addEventListener('change', majTempReception);
$('#btn-reception').addEventListener('click', () => ouvrirReception());
$('#form-reception').addEventListener('submit', async (e) => {
  e.preventDefault();
  const type = $('#rec-type').value;
  const temp = type === 'sec' || $('#rec-temp').value === '' ? '' : Number($('#rec-temp').value);
  const r = {
    ...(receptionEnEdition || { id: nouvelId(), cree: Date.now() }),
    date: $('#rec-date').value,
    fournisseur: $('#rec-fournisseur').value.trim(),
    produits: $('#rec-produits').value.trim(),
    type, temp,
    facture: $('#rec-facture').value.trim(),
    etat: document.querySelector('[name="rec-etat"]:checked').value,
    note: $('#rec-note').value.trim(),
  };
  await sauver('receptions', r);
  $('#dlg-reception').close();
  toast(tropChaud(type, temp) ? `Noté : trop chaud (max ${SEUILS[type]} °C)` : 'Livraison notée');
  await rafraichirReceptions();
  remplirFournisseurs();
});
$('#rec-supprimer').addEventListener('click', async () => {
  if (!receptionEnEdition || !confirm('Supprimer cette livraison ?')) return;
  await effacer('receptions', receptionEnEdition.id);
  $('#dlg-reception').close();
  rafraichirReceptions();
});

EXPORTS.receptions = () => ({
  titre: 'Réception de marchandise (livraisons)', fichier: 'livraisons',
  note: 'Produit réfrigéré : max 4 °C · congelé : max -18 °C.',
  lignes: dansPeriode(receptions, 'date').map((r) => ({ ...r, horsNorme: r.etat === 'probleme' || tropChaud(r.type, r.temp) })),
  colonnes: [
    ['Date', (r) => r.date, true],
    ['Fournisseur', (r) => r.fournisseur],
    ['Produits', (r) => r.produits],
    ['Type', (r) => NOM_PRODUIT[r.type]],
    ['Température (°C)', (r) => (r.temp === '' ? '' : nombre(r.temp))],
    ['Facture', (r) => r.facture],
    ['État', (r) => (r.etat === 'probleme' ? 'Problème' : tropChaud(r.type, r.temp) ? 'Trop chaud' : 'Conforme')],
    ['Note', (r) => r.note],
  ],
});

/* ================= Pertes ================= */
let pertes = [];
let perteEnEdition = null;

function debutSemaine() {
  const jour = (new Date().getDay() + 6) % 7;   // lundi = 0
  return ajouterJours(aujourdhui(), -jour);
}

async function rafraichirPertes() {
  pertes = (await tousDe('pertes')).sort((a, b) => b.date.localeCompare(a.date) || b.cree - a.cree);
  const semaine = pertes.filter((p) => p.date >= debutSemaine());
  const mois = pertes.filter((p) => p.date >= aujourdhui().slice(0, 8) + '01');
  const total = (l) => l.reduce((n, p) => n + (Number(p.valeur) || 0), 0);
  const parRaison = {};
  for (const p of mois) parRaison[p.raison] = (parRaison[p.raison] || 0) + (Number(p.valeur) || 0);
  const principale = Object.entries(parRaison).sort((a, b) => b[1] - a[1])[0];

  const stats = $('#stats-pertes');
  stats.innerHTML = '';
  const carte = (titre, valeur, sous) => {
    const c = element('div', 'stat');
    c.append(element('div', 'sous', titre), element('div', 'valeur', valeur), element('div', 'sous', sous));
    stats.appendChild(c);
  };
  carte('Cette semaine', argent.format(total(semaine)), `${semaine.length} perte(s)`);
  carte('Ce mois-ci', argent.format(total(mois)), `${mois.length} perte(s)`);
  if (principale && principale[1] > 0) carte('Raison principale ce mois', principale[0], argent.format(principale[1]));
  stats.hidden = !pertes.length;

  const ul = $('#liste-pertes');
  ul.innerHTML = '';
  for (const p of pertes.slice(0, 100)) {
    const li = element('li', 'ligne cliquable');
    const infos = element('div', 'infos');
    infos.append(element('div', 'titre', p.produit), element('div', 'meta', [dateLisible(p.date), p.quantite, p.raison].filter(Boolean).join(' · ')));
    if (p.note) infos.appendChild(element('div', 'meta', p.note));
    li.append(infos, element('div', 'montant', p.valeur ? argent.format(p.valeur) : ''));
    li.onclick = () => ouvrirPerte(p);
    ul.appendChild(li);
  }
  $('#pertes-vide').hidden = pertes.length > 0;

  const dl = $('#liste-produits-pertes');
  dl.innerHTML = '';
  [...new Set(pertes.map((p) => p.produit))].sort().forEach((v) => { const o = element('option'); o.value = v; dl.appendChild(o); });
}

function ouvrirPerte(p) {
  perteEnEdition = p || null;
  $('#form-perte').reset();
  $('#perte-titre').textContent = p ? 'Modifier la perte' : 'Noter une perte';
  $('#pe-date').value = p?.date || aujourdhui();
  $('#pe-produit').value = p?.produit || '';
  $('#pe-quantite').value = p?.quantite || '';
  $('#pe-raison').value = p?.raison || 'Périmé';
  $('#pe-valeur').value = p?.valeur ?? '';
  $('#pe-note').value = p?.note || '';
  $('#pe-supprimer').hidden = !p;
  $('#dlg-perte').showModal();
}
$('#btn-perte').addEventListener('click', () => ouvrirPerte());
$('#form-perte').addEventListener('submit', async (e) => {
  e.preventDefault();
  const p = {
    ...(perteEnEdition || { id: nouvelId(), cree: Date.now() }),
    date: $('#pe-date').value,
    produit: $('#pe-produit').value.trim(),
    quantite: $('#pe-quantite').value.trim(),
    raison: $('#pe-raison').value,
    valeur: $('#pe-valeur').value === '' ? '' : Number($('#pe-valeur').value),
    note: $('#pe-note').value.trim(),
  };
  await sauver('pertes', p);
  $('#dlg-perte').close();
  toast('Perte notée');
  rafraichirPertes();
});
$('#pe-supprimer').addEventListener('click', async () => {
  if (!perteEnEdition || !confirm('Supprimer cette perte ?')) return;
  await effacer('pertes', perteEnEdition.id);
  $('#dlg-perte').close();
  rafraichirPertes();
});

EXPORTS.pertes = () => {
  const lignes = dansPeriode(pertes, 'date');
  const somme = lignes.reduce((n, p) => n + (Number(p.valeur) || 0), 0);
  return {
    titre: 'Pertes', fichier: 'pertes', lignes, note: `Total : ${argent.format(somme)}`,
    colonnes: [
      ['Date', (p) => p.date, true],
      ['Produit', (p) => p.produit],
      ['Quantité', (p) => p.quantite],
      ['Raison', (p) => p.raison],
      ['Valeur ($)', (p) => (p.valeur === '' ? '' : nombre(Number(p.valeur).toFixed(2)))],
      ['Note', (p) => p.note],
    ],
  };
};

/* ================= Commandes ================= */
let articles = [];
let envoiFournisseur = null;
const contacts = () => lire('contacts', {});

async function rafraichirCommandes() {
  articles = await tousDe('articles');
  const groupes = {};
  for (const a of articles) (groupes[a.fournisseur] ||= []).push(a);
  const zone = $('#groupes-commandes');
  zone.innerHTML = '';
  for (const fournisseur of Object.keys(groupes).sort((a, b) => a.localeCompare(b, 'fr'))) {
    const liste = groupes[fournisseur].sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    const section = element('section', 'groupe');
    const tete = element('div', 'groupe-tete');
    const coord = contacts()[fournisseur];
    const titre = element('div', '');
    titre.append(element('h3', '', fournisseur), element('div', 'sous', coord?.tel || coord?.courriel ? [coord.tel, coord.courriel].filter(Boolean).join(' · ') : 'Pas de coordonnées'));
    const bCoord = element('button', 'ghost', 'Coordonnées');
    bCoord.onclick = () => ouvrirContact(fournisseur);
    tete.append(titre, bCoord);
    const ul = element('ul', 'taches');
    for (const a of liste) {
      const li = element('li', 'tache article' + (a.manque ? ' coche' : ''));
      const label = element('label');
      const cb = element('input'); cb.type = 'checkbox'; cb.checked = !!a.manque;
      label.append(cb, element('span', '', a.nom));
      const qte = element('input', 'qte'); qte.placeholder = 'Qté'; qte.value = a.qte || '';
      qte.setAttribute('aria-label', 'Quantité de ' + a.nom);
      const sup = element('button', 'ghost suppr', '✕');
      sup.setAttribute('aria-label', 'Retirer ' + a.nom);
      cb.addEventListener('change', async () => { a.manque = cb.checked; if (!cb.checked) a.qte = ''; await sauver('articles', a); rafraichirCommandes(); });
      qte.addEventListener('change', async () => { a.qte = qte.value.trim(); if (a.qte) a.manque = true; await sauver('articles', a); rafraichirCommandes(); });
      sup.onclick = async () => { if (!confirm(`Retirer « ${a.nom} » de la liste ?`)) return; await effacer('articles', a.id); rafraichirCommandes(); };
      li.append(label, qte, sup);
      ul.appendChild(li);
    }
    section.append(tete, ul);
    const manquants = liste.filter((a) => a.manque);
    if (manquants.length) {
      const b = element('button', 'primaire large', `Envoyer la commande (${manquants.length})`);
      b.onclick = () => ouvrirEnvoi(fournisseur);
      section.appendChild(b);
    }
    zone.appendChild(section);
  }
  $('#commandes-vide').hidden = articles.length > 0;
  $('#n-commandes').textContent = articles.filter((a) => a.manque).length || '';
}

$('#btn-article').addEventListener('click', () => { $('#form-article').reset(); $('#dlg-article').showModal(); });
$('#form-article').addEventListener('submit', async (e) => {
  e.preventDefault();
  const nom = $('#a-nom').value.trim();
  const fournisseur = $('#a-fournisseur').value.trim();
  if (!nom || !fournisseur) return;
  await sauver('articles', { id: nouvelId(), nom, fournisseur, manque: false, qte: '', cree: Date.now() });
  $('#a-nom').value = '';
  $('#a-nom').focus();
  toast(`${nom} ajouté`);
  await rafraichirCommandes();
  remplirFournisseurs();
});

let contactEnEdition = null;
function ouvrirContact(fournisseur) {
  contactEnEdition = fournisseur;
  const c = contacts()[fournisseur] || {};
  $('#contact-titre').textContent = fournisseur;
  $('#ct-tel').value = c.tel || '';
  $('#ct-courriel').value = c.courriel || '';
  $('#dlg-contact').showModal();
}
$('#form-contact').addEventListener('submit', (e) => {
  e.preventDefault();
  const tous = contacts();
  tous[contactEnEdition] = { tel: $('#ct-tel').value.trim(), courriel: $('#ct-courriel').value.trim() };
  ecrire('contacts', tous);
  $('#dlg-contact').close();
  rafraichirCommandes();
});

function ouvrirEnvoi(fournisseur) {
  envoiFournisseur = fournisseur;
  const lignes = articles.filter((a) => a.fournisseur === fournisseur && a.manque)
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'))
    .map((a) => `- ${a.qte ? a.qte + ' ' : ''}${a.nom}`);
  $('#envoi-titre').textContent = 'Commande : ' + fournisseur;
  $('#envoi-message').value = `Bonjour,\nVoici notre commande :\n${lignes.join('\n')}\nMerci !`;
  const c = contacts()[fournisseur] || {};
  $('#envoi-texto').textContent = c.tel ? `Envoyer par texto (${c.tel})` : 'Envoyer par texto';
  $('#envoi-courriel').textContent = c.courriel ? `Envoyer par courriel (${c.courriel})` : 'Envoyer par courriel';
  $('#dlg-envoi').showModal();
}
$('#envoi-texto').addEventListener('click', () => {
  const tel = (contacts()[envoiFournisseur]?.tel || '').replace(/[^\d+]/g, '');
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  location.href = `sms:${tel}${ios ? '&' : '?'}body=${encodeURIComponent($('#envoi-message').value)}`;
});
$('#envoi-courriel').addEventListener('click', () => {
  const courriel = contacts()[envoiFournisseur]?.courriel || '';
  location.href = `mailto:${courriel}?subject=${encodeURIComponent('Commande')}&body=${encodeURIComponent($('#envoi-message').value)}`;
});
$('#envoi-copier').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('#envoi-message').value); toast('Message copié'); }
  catch { $('#envoi-message').select(); toast('Sélectionne et copie le message'); }
});
$('#envoi-fait').addEventListener('click', async () => {
  for (const a of articles.filter((x) => x.fournisseur === envoiFournisseur && x.manque)) {
    a.manque = false; a.qte = '';
    await sauver('articles', a);
  }
  $('#dlg-envoi').close();
  toast('Commande envoyée');
  rafraichirCommandes();
});

/* ================= Fournisseurs (suggestions partout) ================= */
function remplirFournisseurs() {
  const noms = new Set([...lots, ...receptions, ...articles].map((x) => x.fournisseur).filter(Boolean));
  Object.keys(contacts()).forEach((n) => noms.add(n));
  const dl = $('#liste-tous-fournisseurs');
  dl.innerHTML = '';
  [...noms].sort((a, b) => a.localeCompare(b, 'fr')).forEach((v) => { const o = element('option'); o.value = v; dl.appendChild(o); });
}

