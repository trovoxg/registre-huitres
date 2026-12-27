'use strict';
/* Températures, réceptions, pertes et commandes. Utilise les outils de app.js ($, tx, dates, toast…). */

// Plages à respecter. MAPAQ : max 4 °C au frigo, -18 °C au congélateur.
// PIQ (Québec) : vaccins réfrigérés entre 2 et 8 °C. Hors de là, c'est un bris de la chaîne de froid.
const PLAGES = {
  frigo: { max: 4 },
  congel: { max: -18 },
  vaccin: { min: 2, max: 8 },
  congelvaccin: { min: -50, max: -15 },
};
const SEUILS = { frigo: 4, congel: -18, vaccin: 8, congelvaccin: -15 };
const estVaccin = (type) => type === 'vaccin' || type === 'congelvaccin';
// Pour les vaccins, la plage du fabricant remplace celle de base : { min, max } gardée sur l'appareil et sur ses relevés.
const plageValide = (p) => !!p && Number.isFinite(p.min) && Number.isFinite(p.max) && p.min < p.max;
const plageDe = (type, plage) => (estVaccin(type) && plageValide(plage) ? plage : PLAGES[type]);
const texteePlage = (type, plage) => {
  const p = plageDe(type, plage) || {};
  return p.min === undefined ? `max ${nombre(p.max)} °C` : `entre ${nombre(p.min)} et ${nombre(p.max)} °C`;
};
// Renvoie 'chaud', 'froid' ou null.
function horsPlage(type, val, plage) {
  const p = plageDe(type, plage);
  if (!p || val === null || val === '' || val === undefined || !Number.isFinite(Number(val))) return null;
  const v = Number(val);
  if (v > p.max) return 'chaud';
  if (p.min !== undefined && v < p.min) return 'froid';
  return null;
}
const NOM_TYPE = { frigo: 'Réfrigérateur', congel: 'Congélateur', sec: 'Sec', vaccin: 'Frigo à vaccins', congelvaccin: 'Congélateur à vaccins' };
const NOM_PRODUIT = { frigo: 'Réfrigéré', congel: 'Congelé', sec: 'Sec' };
const argent = new Intl.NumberFormat('fr-CA', { style: 'currency', currency: 'CAD' });
const tousDe = (nom) => tx('readonly', (s) => s.getAll(), nom);
const sauver = (nom, x) => tx('readwrite', (s) => s.put(x), nom);
const effacer = (nom, id) => tx('readwrite', (s) => s.delete(id), nom);
const tropChaud = (type, val) => horsPlage(type, val) === 'chaud';
const nombre = (v) => String(v ?? '').replace('.', ',');
function heureMaintenant() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
const heureLisible = (h) => (h ? h.replace(':', '\u00a0h\u00a0') : '');
const lire = (cle, defaut) => { try { return JSON.parse(localStorage.getItem(cle)) ?? defaut; } catch { return defaut; } };
const ecrire = (cle, val) => localStorage.setItem(cle, JSON.stringify(val));

function element(tag, classe, texte) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texte !== undefined) e.textContent = texte;
  return e;
}

async function rafraichirResto() {
  await Promise.all([rafraichirTemps(), rafraichirReceptions(), rafraichirPertes(), rafraichirCommandes(), rafraichirRefroid(), rafraichirPrepas()]);
  remplirFournisseurs();
}

/* ================= Températures ================= */
let releves = [];
const APPAREILS_TYPE = {
  pharmacie: [{ id: 'vaccin-1', nom: 'Frigo à vaccins', type: 'vaccin' }],
  clinique: [{ id: 'vaccin-1', nom: 'Frigo à vaccins', type: 'vaccin' }],
};
const appareils = () => lire('appareils', APPAREILS_TYPE[typeof typeEtab === 'function' ? typeEtab() : 'resto'] || [
  { id: 'frigo-1', nom: 'Réfrigérateur', type: 'frigo' },
  { id: 'congel-1', nom: 'Congélateur', type: 'congel' },
]);

// Les relevés du jour qui comptent. Pour les vaccins, le capteur ne remplace pas les deux relevés à la main.
const compteDuJour = (ap, r) => !(r.auto && estVaccin(ap.type));
const relevesFaits = (ap, jour) => releves.filter((r) => r.appareilId === ap.id && r.date === jour && compteDuJour(ap, r)).length;

async function rafraichirTemps() {
  releves = (await tousDe('temps')).sort((a, b) => (b.date + b.heure).localeCompare(a.date + a.heure));
  const fichesBris = await tousDe('bris');
  const auj = aujourdhui();
  const zone = $('#appareils');
  zone.innerHTML = '';
  let manquants = 0;
  for (const ap of appareils()) {
    const duJour = releves.filter((r) => r.appareilId === ap.id && r.date === auj).reverse();
    const faits = relevesFaits(ap, auj);
    if (faits < 2) manquants++;
    const carte = element('div', 'carte');
    const tete = element('div', 'carte-tete');
    tete.append(element('b', '', ap.nom), element('span', 'sous', `${ap.nom === NOM_TYPE[ap.type] ? '' : NOM_TYPE[ap.type] + ', '}${texteePlage(ap.type, ap.plage)}`));
    const statut = element('p', 'statut');
    if (!duJour.length) {
      statut.classList.add('attente');
      statut.textContent = "Pas encore noté aujourd'hui";
    } else {
      statut.textContent = "Aujourd'hui : " + duJour.map((r) => `${nombre(r.valeur)} °C (${heureLisible(r.heure)}${r.auto ? ', capteur' : ''})`).join(', ');
      if (duJour.some((r) => releveHorsPlage(r))) statut.classList.add('rouge');
      if (faits < 2) statut.textContent += faits ? ', encore un relevé à faire' : ', deux relevés à faire à la main';
    }
    const cap = typeof capteurs === 'object' && capteurs[ap.id];   // sync.js
    let ligneCapteur = '';
    if (cap) {
      const vieux = !cap.t || Date.now() - cap.t > 2 * 3600_000;
      const p = element('p', 'statut' + (vieux || horsPlage(ap.type, cap.derniere, ap.plage) ? ' rouge' : ''),
        cap.t ? `Capteur : ${nombre(cap.derniere)} °C (${vieux ? 'pas de nouvelles depuis ' : ''}${heureSync(cap.t)})` : 'Capteur branché : en attente de la première mesure');
      ligneCapteur = p;
    }
    const form = element('form', 'saisie' + (estVaccin(ap.type) ? ' saisie-trois' : ''));
    const champs = {};
    const ajouterChamp = (cle, etiquette) => {
      const enveloppe = element('label', 'champ-temp');
      const c = element('input');
      c.type = 'number'; c.step = '0.1'; c.required = true; c.placeholder = '°C';
      c.setAttribute('aria-label', `${etiquette} ${ap.nom}`);
      if (estVaccin(ap.type)) enveloppe.append(element('span', '', etiquette), c);
      else enveloppe.append(c);
      champs[cle] = c;
      form.appendChild(enveloppe);
    };
    ajouterChamp('valeur', 'Actuelle');
    if (estVaccin(ap.type)) { ajouterChamp('mini', 'Minimale'); ajouterChamp('maxi', 'Maximale'); }
    form.appendChild(element('button', 'primaire', 'Noter'));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const valeur = Number(champs.valeur.value);
      if (!Number.isFinite(valeur)) return;
      const r = { id: nouvelId(), appareilId: ap.id, appareilNom: ap.nom, type: ap.type, valeur, date: auj, heure: heureMaintenant(), mesure: '', cree: Date.now() };
      if (estVaccin(ap.type)) {
        if (plageValide(ap.plage)) r.plage = ap.plage;   // le relevé garde la plage du moment, même si on la change plus tard
        r.mini = Number(champs.mini.value);
        r.maxi = Number(champs.maxi.value);
        if (!Number.isFinite(r.mini) || !Number.isFinite(r.maxi)) return;
      }
      const souci = releveHorsPlage(r);
      if (souci && !estVaccin(ap.type)) {
        r.mesure = prompt(`${nombre(valeur)} °C : c'est trop chaud (maximum ${nombre(SEUILS[ap.type])} °C).\nQu'avez-vous fait ? (ex. porte refermée, produits déplacés, réparateur appelé)`) || '';
      }
      await sauver('temps', r);
      for (const c of Object.values(champs)) c.value = '';
      if (souci && estVaccin(ap.type)) { await rafraichirTemps(); ouvrirBris(r); return; }
      toast(souci ? 'Noté : hors de la plage' : 'Température notée');
      rafraichirTemps();
    });
    const historique = releves.filter((r) => r.appareilId === ap.id);   // du plus récent au plus ancien
    carte.append(tete, statut, ligneCapteur, etincelle(ap.type, historique.slice(0, 14).reverse(), ap.plage), form);
    zone.appendChild(carte);
  }
  compte('temps', manquants);
  majAujourdhui();

  const ul = $('#releves');
  ul.innerHTML = '';
  for (const r of releves.slice(0, 40)) {
    const li = element('li', 'ligne');
    const infos = element('div', 'infos');
    infos.append(element('div', 'titre', `${r.appareilNom} : ${nombre(r.valeur)} °C`
      + (r.mini !== undefined ? ` (mini ${nombre(r.mini)}, maxi ${nombre(r.maxi)})` : '')),
      element('div', 'meta', `${dateCourte(r.date)}, ${heureLisible(r.heure)}`));
    const souciLigne = releveHorsPlage(r);
    if (souciLigne) {
      infos.appendChild(element('span', 'tag rouge', estVaccin(r.type) ? 'Bris de la chaîne de froid' : (souciLigne === 'froid' ? 'Trop froid' : 'Trop chaud')));
      if (r.mesure) infos.appendChild(element('div', 'meta', 'Mesure prise : ' + r.mesure));
      else if (estVaccin(r.type)) {
        // Un relevé de capteur n'ouvre pas la fiche tout seul : on l'ouvre d'ici
        const fiche = fichesBris.find((b) => b.appareilId === r.appareilId && b.date === r.date && b.heure === r.heure);
        const b = element('button', 'lien', fiche ? 'Voir la fiche de bris' : 'Ouvrir la fiche de bris');
        b.onclick = () => ouvrirBris(r, fiche);
        infos.appendChild(b);
      }
      else {
        const b = element('button', 'lien', 'Ajouter la mesure prise');
        b.onclick = async () => {
          const m = prompt("Qu'avez-vous fait ? (ex. porte refermée, produits déplacés, réparateur appelé)");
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
  if (!releves.length) ul.appendChild(element('li', 'vide', 'Aucun relevé pour le moment. Notez la température de chaque appareil à l\'ouverture.'));
}

function afficherAppareils() {
  const ul = $('#liste-appareils');
  ul.innerHTML = '';
  for (const ap of appareils()) {
    const li = element('li', 'ligne');
    const infos = element('div', 'infos');
    infos.append(element('div', 'titre', ap.nom), element('div', 'meta', `${NOM_TYPE[ap.type]}, ${texteePlage(ap.type, ap.plage)}`));
    if (estVaccin(ap.type)) {
      const b = element('button', 'lien', 'Changer la plage');
      b.onclick = () => ouvrirPlage(ap);
      infos.appendChild(b);
    }
    if (typeof ouvrirCapteur === 'function') {   // sync.js
      const b = element('button', 'lien', capteurs[ap.id] ? 'Capteur branché' : 'Brancher un capteur');
      b.onclick = () => ouvrirCapteur(ap);
      infos.appendChild(b);
    }
    const sup = element('button', 'ghost suppr', '✕');
    sup.setAttribute('aria-label', 'Retirer ' + ap.nom);
    sup.onclick = () => {
      if (!confirm(`Retirer « ${ap.nom} » ? Ses relevés déjà notés sont gardés.`)) return;
      ecrire('appareils', appareils().filter((x) => x.id !== ap.id));
      afficherAppareils(); rafraichirTemps();
    };
    li.append(infos, sup);
    ul.appendChild(li);
  }
}
$('#gerer-appareils').addEventListener('click', () => { afficherAppareils(); majPlageAjout(); $('#dlg-appareils').showModal(); });
$('#form-appareil').addEventListener('submit', (e) => {
  e.preventDefault();
  const nom = $('#ap-nom').value.trim();
  if (!nom) return;
  const ap = { id: nouvelId(), nom, type: $('#ap-type').value };
  if (estVaccin(ap.type)) {
    const plage = lirePlage(ap.type, '#ap-min', '#ap-max');
    if (!plage) return;
    if (!plageDeBase(ap.type, plage)) ap.plage = plage;
  }
  ecrire('appareils', [...appareils(), ap]);
  $('#ap-nom').value = '';
  majPlageAjout();
  afficherAppareils(); rafraichirTemps();
});

/* Plage du fabricant, pour les appareils à vaccins seulement */
const plageDeBase = (type, p) => p.min === PLAGES[type].min && p.max === PLAGES[type].max;
function lirePlage(type, idMin, idMax) {
  const min = $(idMin), max = $(idMax);
  const p = { min: min.value === '' ? NaN : Number(min.value), max: max.value === '' ? NaN : Number(max.value) };
  max.setCustomValidity(plageValide(p) ? '' : 'Le maximum doit être plus haut que le minimum.');
  return max.reportValidity() && plageValide(p) ? p : null;
}
function majPlageAjout() {
  const type = $('#ap-type').value, vaccin = estVaccin(type);
  $('#ap-plage').hidden = !vaccin;
  for (const [id, cle] of [['#ap-min', 'min'], ['#ap-max', 'max']]) {
    $(id).required = vaccin; $(id).setCustomValidity('');
    $(id).value = vaccin ? PLAGES[type][cle] : '';
  }
}
$('#ap-type').addEventListener('change', majPlageAjout);

let appareilPlage = null;
function ouvrirPlage(ap) {
  appareilPlage = ap;
  const p = plageDe(ap.type, ap.plage), base = PLAGES[ap.type];
  $('#plage-titre').textContent = `Plage : ${ap.nom}`;
  $('#plage-min').value = p.min;
  $('#plage-max').value = p.max;
  $('#plage-base').textContent = `Remettre ${nombre(base.min)} à ${nombre(base.max)} °C`;
  $('#plage-max').setCustomValidity('');
  $('#dlg-plage').showModal();
}
$('#plage-base').addEventListener('click', () => {
  $('#plage-min').value = PLAGES[appareilPlage.type].min;
  $('#plage-max').value = PLAGES[appareilPlage.type].max;
  $('#plage-max').setCustomValidity('');
});
$('#form-plage').addEventListener('submit', (e) => {
  e.preventDefault();
  const plage = lirePlage(appareilPlage.type, '#plage-min', '#plage-max');
  if (!plage) return;
  ecrire('appareils', appareils().map((x) => {
    if (x.id !== appareilPlage.id) return x;
    const { plage: _, ...reste } = x;
    return plageDeBase(x.type, plage) ? reste : { ...reste, plage };
  }));
  $('#dlg-plage').close();
  toast('Plage enregistrée');
  afficherAppareils(); rafraichirTemps();
});
// Le message « maximum plus haut que le minimum » s'efface dès qu'on corrige
for (const [a, b] of [['#ap-min', '#ap-max'], ['#plage-min', '#plage-max']]) {
  for (const id of [a, b]) $(id).addEventListener('input', () => $(b).setCustomValidity(''));
}

EXPORTS.temps = () => {
  const lignes = dansPeriode(releves, 'date').map((r) => ({ ...r, horsNorme: !!releveHorsPlage(r) }));
  const vaccins = estSante() || lignes.some((r) => estVaccin(r.type));
  return {
  titre: 'Températures des appareils de froid', fichier: 'temperatures',
  note: estSante() ? 'Vaccins réfrigérés : entre 2 et 8 °C, sauf autre plage indiquée par le fabricant. La plage suivie est inscrite à chaque ligne.' : 'Maximum : 4 °C au réfrigérateur, -18 °C au congélateur (MAPAQ).',
  lignes,
  colonnes: [
    ['Date', (r) => r.date, true],
    ['Heure', (r) => heureLisible(r.heure)],
    ['Appareil', (r) => r.appareilNom],
    ['Type', (r) => NOM_TYPE[r.type]],
    ['Température (°C)', (r) => nombre(r.valeur)],
    ...(vaccins
      ? [['Mini (°C)', (r) => nombre(r.mini)], ['Maxi (°C)', (r) => nombre(r.maxi)], ['Plage', (r) => texteePlage(r.type, r.plage)]]
      : [['Maximum (°C)', (r) => SEUILS[r.type]]]),
    ['Conforme', (r) => (r.horsNorme ? 'Non' : 'Oui')],
    ['Mesure prise', (r) => r.mesure],
  ],
  };
};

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
    const temp = r.type !== 'sec' && r.temp !== '' && r.temp !== null ? `, ${nombre(r.temp)} °C` : '';
    infos.append(element('div', 'titre', r.fournisseur), element('div', 'meta', `${dateCourte(r.date)}, ${NOM_PRODUIT[r.type].toLowerCase()}${temp}${r.facture ? ', facture ' + r.facture : ''}`));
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
  note: 'Produit réfrigéré : max 4 °C, congelé : max -18 °C.',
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
  if (estSante()) { afficherPertesVaccins(); return; }   // sante.js
  $('#zone-bilan').hidden = true;
  $('#pertes-vide').textContent = 'Aucune perte notée. Notez ici chaque produit jeté pour voir ce que ça coûte.';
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
  carte('Cette semaine', argent.format(total(semaine)), plur(semaine.length, 'perte'));
  carte('Ce mois-ci', argent.format(total(mois)), plur(mois.length, 'perte'));
  if (principale && principale[1] > 0) carte('Raison principale ce mois', principale[0], argent.format(principale[1]));
  stats.hidden = !pertes.length;

  const ul = $('#liste-pertes');
  ul.innerHTML = '';
  for (const p of pertes.slice(0, 100)) {
    const li = element('li', 'ligne cliquable');
    const infos = element('div', 'infos');
    infos.append(element('div', 'titre', p.produit), element('div', 'meta', [dateCourte(p.date), p.quantite, p.raison?.toLowerCase()].filter(Boolean).join(', ')));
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
$('#btn-perte').addEventListener('click', () => (estSante() ? ouvrirPerteVaccin() : ouvrirPerte()));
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
  if (estSante()) return exportPertesVaccins();
  const lignes = dansPeriode(pertes, 'date');
  const somme = lignes.reduce((n, p) => n + (Number(p.valeur) || 0), 0);
  return {
    titre: 'Pertes', fichier: 'pertes', lignes, note: `Total : ${argent.format(somme)}`,
    colonnes: [
      ['Date', (p) => p.date, true],
      ['Produit', (p) => p.produit],
      ['Quantité', (p) => p.quantite],
      ['Raison', (p) => p.raison],
      ['Valeur ($)', (p) => (p.valeur == null || p.valeur === '' ? '' : nombre(Number(p.valeur).toFixed(2)))],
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
    titre.append(element('h3', '', fournisseur), element('div', 'sous', coord?.tel || coord?.courriel ? [coord.tel, coord.courriel].filter(Boolean).join(', ') : 'Pas de coordonnées'));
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
      sup.onclick = async () => { if (!confirm(`Retirer « ${a.nom} » de la liste ?`)) return; await effacer('articles', a.id); rafraichirCommandes(); };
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
  majAujourdhui();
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
  catch { $('#envoi-message').select(); toast('Sélectionnez et copiez le message'); }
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


/* ================= Refroidissement des aliments cuits =================
   MAPAQ : de 60 °C à 21 °C en moins de 2 h, puis de 21 °C à 4 °C en moins de 4 h de plus. */
const HEURE = 3600000;
let refroids = [];
const pad2 = (n) => String(n).padStart(2, '0');
const heureDe = (t) => { const d = new Date(t); return `${d.getHours()}\u00a0h\u00a0${pad2(d.getMinutes())}`; };
const dateDe = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
function duree(ms) {
  const min = Math.max(0, Math.round(ms / 60000));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${pad2(min % 60)}`;
}

function evalRefroid(r) {
  const m = [...r.mesures].sort((a, b) => a.t - b.t);
  const debut = m[0].t;
  const dl21 = debut + 2 * HEURE;
  const t21 = m.find((x) => x.temp <= 21)?.t;
  const dl4 = t21 !== undefined && t21 <= dl21 ? t21 + 4 * HEURE : debut + 6 * HEURE;
  const t4 = m.find((x) => x.temp <= 4)?.t;
  const maintenant = Date.now();
  const rate21 = t21 === undefined ? maintenant > dl21 : t21 > dl21;
  const rate4 = t4 === undefined ? maintenant > dl4 : t4 > dl4;
  const fini = t4 !== undefined || !!r.jete;
  const conforme = !r.jete && t4 !== undefined && !rate21 && !rate4;
  return { m, debut, dl21, dl4, t21, t4, rate: rate21 || rate4, fini, conforme, derniere: m[m.length - 1] };
}
function objectif(e) {
  return e.t21 === undefined ? `21 °C avant ${heureDe(e.dl21)}` : `4 °C avant ${heureDe(e.dl4)}`;
}

async function rafraichirRefroid() {
  refroids = (await tousDe('refroid')).sort((a, b) => b.mesures[0].t - a.mesures[0].t);
  const enCours = refroids.filter((r) => !evalRefroid(r).fini);
  const finis = refroids.filter((r) => evalRefroid(r).fini);
  compte('refroid', enCours.length);

  const zone = $('#refroid-encours');
  zone.innerHTML = '';
  for (const r of enCours) {
    const e = evalRefroid(r);
    const carte = element('div', 'carte' + (e.rate ? ' alerte' : ''));
    const tete = element('div', 'carte-tete');
    tete.append(element('b', '', r.aliment), element('span', 'sous', `Commencé à ${heureDe(e.debut)}, il y a ${duree(Date.now() - e.debut)}`));
    const statut = element('p', 'statut' + (e.rate ? ' rouge' : ''));
    statut.textContent = e.rate ? `Délai dépassé (objectif : ${objectif(e)})` : `Objectif : ${objectif(e)}`;
    const derniere = element('p', 'sous', `Dernière mesure : ${nombre(e.derniere.temp)} °C à ${heureDe(e.derniere.t)}`);
    carte.append(tete, statut, courbeRefroid(e), derniere);
    if (e.rate) {
      if (r.mesure) carte.appendChild(element('p', 'sous', 'Mesure prise : ' + r.mesure));
      else {
        const b = element('button', 'lien', 'Noter ce qui a été fait');
        b.onclick = async () => { const m = prompt("Délai dépassé. Qu'avez-vous fait ? (ex. jeté, réchauffé)"); if (m) { r.mesure = m; await sauver('refroid', r); rafraichirRefroid(); } };
        carte.appendChild(b);
      }
    }
    const form = element('form', 'saisie');
    const champ = element('input');
    champ.type = 'number'; champ.step = '0.1'; champ.required = true; champ.placeholder = '°C';
    champ.setAttribute('aria-label', `Température de ${r.aliment}`);
    form.append(champ, element('button', 'primaire', 'Noter'));
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const temp = Number(champ.value);
      if (!Number.isFinite(temp)) return;
      r.mesures.push({ t: Date.now(), temp });
      const apres = evalRefroid(r);
      if (apres.rate && !r.mesure) r.mesure = prompt(`Le délai est dépassé pour ${r.aliment}.\nQu'avez-vous fait ? (ex. jeté, réchauffé)`) || '';
      await sauver('refroid', r);
      if (apres.t4 !== undefined) toast(apres.conforme ? 'Refroidissement terminé : conforme' : 'Refroidissement terminé : hors délai');
      else toast('Température notée');
      rafraichirRefroid();
    });
    const jeter = element('button', 'ghost petit-lien', 'Jeté');
    jeter.onclick = async () => {
      if (!confirm(`${r.aliment} a été jeté ? Le refroidissement sera arrêté.`)) return;
      r.jete = true; await sauver('refroid', r); rafraichirRefroid();
    };
    carte.append(form, jeter);
    zone.appendChild(carte);
  }
  if (!enCours.length) zone.appendChild(element('p', 'vide', 'Aucun refroidissement en cours. Commencez-en un dès qu\'un aliment cuit sort du feu.'));

  const ul = $('#refroid-finis');
  ul.innerHTML = '';
  $('#titre-refroid-finis').hidden = !finis.length;
  for (const r of finis.slice(0, 30)) {
    const e = evalRefroid(r);
    const li = element('li', 'ligne');
    const infos = element('div', 'infos');
    const fin = r.jete ? 'jeté' : `4 °C à ${heureDe(e.t4)}`;
    infos.append(element('div', 'titre', r.aliment), element('div', 'meta', `${dateCourte(dateDe(e.debut))}, ${nombre(e.m[0].temp)} °C à ${heureDe(e.debut)} → ${fin}`));
    infos.appendChild(element('span', 'tag ' + (e.conforme ? 'vert' : 'rouge'), r.jete ? 'Jeté' : e.conforme ? 'Conforme' : 'Hors délai'));
    if (r.mesure) infos.appendChild(element('div', 'meta', 'Mesure prise : ' + r.mesure));
    const sup = element('button', 'ghost suppr', '✕');
    sup.setAttribute('aria-label', 'Supprimer');
    sup.onclick = async () => { if (!confirm(`Supprimer le refroidissement de ${r.aliment} ?`)) return; await effacer('refroid', r.id); rafraichirRefroid(); };
    li.append(infos, sup);
    ul.appendChild(li);
  }
  const dl = $('#liste-aliments-refroid');
  dl.innerHTML = '';
  [...new Set(refroids.map((r) => r.aliment))].sort().forEach((v) => { const o = element('option'); o.value = v; dl.appendChild(o); });
  majAujourdhui();
}

$('#btn-refroid').addEventListener('click', () => {
  $('#form-refroid').reset();
  $('#rf-heure').value = heureMaintenant();
  $('#dlg-refroid').showModal();
});
$('#form-refroid').addEventListener('submit', async (e) => {
  e.preventDefault();
  const [h, m] = $('#rf-heure').value.split(':').map(Number);
  const d = new Date(); d.setHours(h, m, 0, 0);
  if (d.getTime() > Date.now() + 10 * 60000) d.setDate(d.getDate() - 1);   // une heure « dans le futur » = hier soir
  await sauver('refroid', { id: nouvelId(), aliment: $('#rf-aliment').value.trim(), mesures: [{ t: d.getTime(), temp: Number($('#rf-temp').value) }], jete: false, mesure: '', cree: Date.now() });
  $('#dlg-refroid').close();
  toast('Refroidissement commencé');
  rafraichirRefroid();
});
// Les délais avancent avec l'heure : on remet l'affichage à jour chaque minute.
setInterval(() => { if (db && !document.hidden) { rafraichirRefroid(); } }, 60000);

EXPORTS.refroid = () => ({
  titre: 'Refroidissement des aliments cuits', fichier: 'refroidissement',
  note: 'De 60 °C à 21 °C en moins de 2 h, puis à 4 °C en moins de 4 h de plus (MAPAQ).',
  lignes: dansPeriode(refroids.map((r) => { const e = evalRefroid(r); return { ...r, e, date: dateDe(e.debut), horsNorme: (e.fini && !e.conforme) || e.rate }; }), 'date'),
  colonnes: [
    ['Date', (r) => r.date, true],
    ['Aliment', (r) => r.aliment],
    ['Début', (r) => heureDe(r.e.debut)],
    ['Température de départ (°C)', (r) => nombre(r.e.m[0].temp)],
    ['21 °C atteint à', (r) => (r.e.t21 !== undefined ? heureDe(r.e.t21) : '')],
    ['4 °C atteint à', (r) => (r.e.t4 !== undefined ? heureDe(r.e.t4) : '')],
    ['Résultat', (r) => (r.jete ? 'Jeté' : !r.e.fini ? (r.e.rate ? 'En cours, délai dépassé' : 'En cours') : r.e.conforme ? 'Conforme' : 'Hors délai')],
    ['Mesures', (r) => r.e.m.map((x) => `${heureDe(x.t)} : ${nombre(x.temp)} °C`).join(' ; ')],
    ['Mesure prise', (r) => r.mesure],
  ],
});

/* ================= Préparations (date limite) ================= */
let prepas = [];
const durees = () => lire('dureesPrepas', {});

async function rafraichirPrepas() {
  prepas = (await tousDe('prepas')).sort((a, b) => a.limite.localeCompare(b.limite) || a.cree - b.cree);
  const auj = aujourdhui();
  const demain = ajouterJours(auj, 1);
  const groupes = [
    ['Date dépassée : à jeter', 'rouge', prepas.filter((p) => p.limite < auj)],
    ["Dernier jour aujourd'hui", 'orange', prepas.filter((p) => p.limite === auj)],
    ['Dernier jour demain', '', prepas.filter((p) => p.limite === demain)],
    ['Plus tard', '', prepas.filter((p) => p.limite > demain)],
  ];
  const zone = $('#prepas-groupes');
  zone.innerHTML = '';
  for (const [titre, niveau, liste] of groupes) {
    if (!liste.length) continue;
    zone.appendChild(element('h2', 'titre-groupe ' + niveau, `${titre} (${liste.length})`));
    const ul = element('ul', 'liste-simple');
    for (const p of liste) {
      const li = element('li', 'ligne' + (niveau ? ' ' + niveau : ''));
      const infos = element('div', 'infos');
      infos.append(element('div', 'titre', p.produit), element('div', 'meta', `Fait le ${dateCourte(p.fait)}, bon jusqu'au ${dateCourte(p.limite)}`));
      const b = element('button', 'vider', 'Fini');
      b.setAttribute('aria-label', `${p.produit} utilisé ou jeté`);
      b.onclick = async () => { await effacer('prepas', p.id); toast(`${p.produit} retiré`); rafraichirPrepas(); };
      li.append(infos, b);
      ul.appendChild(li);
    }
    zone.appendChild(ul);
  }
  $('#prepas-vide').hidden = prepas.length > 0;
  $('#n-prepas').textContent = groupes[0][2].length + groupes[1][2].length || '';
  const dl = $('#liste-produits-prepas');
  dl.innerHTML = '';
  [...new Set([...Object.keys(durees()), ...prepas.map((p) => p.produit)])].sort().forEach((v) => { const o = element('option'); o.value = v; dl.appendChild(o); });
  majAujourdhui();
}

function majLimitePrepa() {
  const j = $('#pr-jours').value, f = $('#pr-date').value;
  $('#pr-limite').textContent = j !== '' && f ? `À utiliser jusqu'au ${dateLisible(ajouterJours(f, Number(j)))} inclus.` : '';
  document.querySelectorAll('#pr-puces button').forEach((b) => b.classList.toggle('actif', b.dataset.jours === j));
}
$('#btn-prepa').addEventListener('click', () => {
  $('#form-prepa').reset();
  $('#pr-date').value = aujourdhui();
  $('#pr-jours').value = 3;
  majLimitePrepa();
  $('#dlg-prepa').showModal();
});
$('#pr-produit').addEventListener('input', () => {
  const j = durees()[$('#pr-produit').value.trim()];
  if (j !== undefined) { $('#pr-jours').value = j; majLimitePrepa(); }
});
$('#pr-jours').addEventListener('input', majLimitePrepa);
$('#pr-date').addEventListener('input', majLimitePrepa);
document.querySelectorAll('#pr-puces button').forEach((b) => b.addEventListener('click', () => { $('#pr-jours').value = b.dataset.jours; majLimitePrepa(); }));
$('#form-prepa').addEventListener('submit', async (e) => {
  e.preventDefault();
  const produit = $('#pr-produit').value.trim();
  const jours = Number($('#pr-jours').value);
  const fait = $('#pr-date').value;
  await sauver('prepas', { id: nouvelId(), produit, fait, jours, limite: ajouterJours(fait, jours), cree: Date.now() });
  ecrire('dureesPrepas', { ...durees(), [produit]: jours });   // on se souvient de la durée pour la prochaine fois
  $('#dlg-prepa').close();
  toast(`${produit} : jusqu'au ${dateLisible(ajouterJours(fait, jours))}`);
  rafraichirPrepas();
});

/* ================= Graphiques (SVG dessinés à la main, aucune librairie) ================= */
const borne = (v, a, b) => Math.min(b, Math.max(a, v));

// Mini-courbe des derniers relevés, avec le maximum en pointillé
function etincelle(type, liste, plageAppareil) {
  const zone = element('div', 'etincelle');
  if (liste.length < 2) return zone;
  const vals = liste.map((r) => Number(r.valeur));
  const plage = plageDe(type, plageAppareil) || { max: SEUILS[type] };
  const reperes = [plage.max, ...(plage.min === undefined ? [] : [plage.min])];
  const lo = Math.min(...vals, ...reperes) - 1, hi = Math.max(...vals, ...reperes) + 1;
  const y = (v) => (30 - ((v - lo) / (hi - lo)) * 30).toFixed(1);
  const pts = vals.map((v, i) => `${((i / (vals.length - 1)) * 100).toFixed(1)},${y(v)}`).join(' ');
  zone.innerHTML = `<svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
    ${reperes.map((v) => `<line class="ligne-max" x1="0" x2="100" y1="${y(v)}" y2="${y(v)}"/>`).join('')}
    <polyline class="ligne-temp" points="${pts}"/></svg>`;
  zone.appendChild(element('span', 'sous', `${vals.length} derniers`));
  return zone;
}

// Courbe de refroidissement : mesures, limite du MAPAQ (60 → 21 °C en 2 h, puis 4 °C), heure actuelle
function courbeRefroid(e) {
  const W = 320, H = 140, G = 30, D = 10, T = 10, B = 22;
  const t0 = e.debut;
  const t1 = Math.max(t0 + 6 * HEURE, e.derniere.t, e.fini ? 0 : Date.now());
  const yMax = Math.max(70, ...e.m.map((x) => x.temp + 5));
  const x = (t) => (G + ((t - t0) / (t1 - t0)) * (W - G - D)).toFixed(1);
  const y = (v) => (T + (1 - borne(v, 0, yMax) / yMax) * (H - T - B)).toFixed(1);
  const lim = [[t0, 60], [e.dl21, 21], [e.dl4, 4], [t1, 4]];
  const limPts = lim.map(([t, v]) => `${x(t)},${y(v)}`).join(' ');
  const zone = `${x(t0)},${y(yMax)} ${limPts} ${x(t1)},${y(yMax)}`;
  const mes = e.m.map((p) => `${x(p.t)},${y(p.temp)}`).join(' ');
  const points = e.m.map((p) => {
    const hors = (p.t > e.dl21 && p.temp > 21) || (p.t > e.dl4 && p.temp > 4);
    return `<circle class="point${hors ? ' hors' : ''}" cx="${x(p.t)}" cy="${y(p.temp)}" r="3.6"/>`;
  }).join('');
  const lignes = [60, 21, 4].map((v) => `<line class="grille" x1="${G}" x2="${W - D}" y1="${y(v)}" y2="${y(v)}"/><text x="${G - 5}" y="${(Number(y(v)) + 3).toFixed(1)}" text-anchor="end">${v}°</text>`).join('');
  const heures = [[t0, heureDe(t0)], [t0 + 2 * HEURE, '+2 h'], [t0 + 6 * HEURE, '+6 h']]
    .map(([t, txt], i) => `<text x="${x(t)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === 2 ? 'end' : 'middle'}">${txt}</text>`).join('');
  const maintenant = e.fini ? '' : `<line class="maintenant" x1="${x(Date.now())}" x2="${x(Date.now())}" y1="${T}" y2="${H - B}"/>`;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'courbe');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Courbe de refroidissement comparée à la limite permise');
  svg.innerHTML = `${lignes}<polygon class="zone-chaude" points="${zone}"/><polyline class="limite" points="${limPts}"/>
    <text class="texte-limite" x="${(Number(x(e.dl21)) + 4).toFixed(1)}" y="${(Number(y(21)) - 5).toFixed(1)}">limite</text>
    ${maintenant}<polyline class="mesures" pathLength="1" points="${mes}"/>${points}${heures}`;
  return svg;
}

/* ================= Aujourd'hui : ce qui reste à faire ================= */
// Une couleur par sorte de contrôle, la même partout : ici, dans « Plus » et dans la feuille du « + »
const COULEUR_PAGE = {
  temps: 'bleu', refroid: 'bleu', huitres: 'bleu', chaud: 'tomate', rappels: 'tomate', bris: 'tomate',
  prepas: 'safran', commandes: 'safran', peremptions: 'safran', receptions: 'violet', plats: 'violet',
  nettoyage: 'basilic', inspection: 'basilic', entretien: 'basilic', sterilisation: 'basilic', thermo: 'bleu',
};
function majAujourdhui() {
  const zone = $('#a-faire');
  if (!zone || !db) return;
  const d = new Date().toLocaleDateString('fr-CA', { weekday: 'long', day: 'numeric', month: 'long' });
  $('#date-texte').textContent = d.charAt(0).toUpperCase() + d.slice(1);
  const auj = aujourdhui();
  const items = [];   // [niveau, titre, texte, page]

  let relevesManquants = 0;
  for (const ap of appareils()) relevesManquants += Math.max(0, 2 - relevesFaits(ap, auj));
  if (relevesManquants) items.push(['orange', 'Températures', `${plur(relevesManquants, 'relevé')} à faire aujourd'hui`, 'temps']);

  let refroidsEnRetard = 0;
  for (const r of refroids) {
    const e = evalRefroid(r);
    if (e.fini) continue;
    if (e.rate) refroidsEnRetard++;
    items.push([e.rate ? 'rouge' : 'orange', 'Refroidissement', `${r.aliment} : ${e.rate ? 'délai dépassé' : 'objectif ' + objectif(e)}`, 'refroid']);
  }

  const prepasPassees = prepas.filter((p) => p.limite < auj).length;
  const prepasAuj = prepas.filter((p) => p.limite === auj).length;
  if (prepasPassees) items.push(['rouge', 'Préparations', `${prepasPassees} à jeter (date dépassée)`, 'prepas']);
  if (prepasAuj) items.push(['orange', 'Préparations', `${prepasAuj} à utiliser aujourd'hui (dernier jour)`, 'prepas']);

  const etiquettes = lots.filter((l) => etat(l) === 'jeter').length;
  if (etiquettes) items.push(['orange', 'Huîtres', plur(etiquettes, 'étiquette peut être jetée', 'étiquettes peuvent être jetées'), 'huitres']);

  const aCommander = articles.filter((a) => a.manque).length;
  if (aCommander) items.push(['', 'Commandes', `${plur(aCommander, 'produit')} à commander`, 'commandes']);

  const cuisine = typeof jourCuisine === 'function' ? jourCuisine() : { items: [], total: 0, faits: 0 };
  items.push(...cuisine.items);

  const rappel = typeof rappelCopie === 'function' ? rappelCopie() : '';
  if (rappel) items.push(['orange', 'Sauvegarde', rappel, 'copie']);

  const aMontrer = items.filter(([, , , page]) => page === 'copie' || typeof pageCachee !== 'function' || !pageCachee(page));
  // Le plus pressé en premier : rouge, puis à faire, puis le reste
  const rang = { rouge: 0, orange: 1 };
  aMontrer.sort((a, b) => (rang[a[0]] ?? 2) - (rang[b[0]] ?? 2));
  zone.innerHTML = '';
  for (const [niveau, titre, texte, page] of aMontrer) {
    const b = element('button', 'carte-jour ' + niveau);
    const t = element('span', 'txt');
    t.append(element('b', '', titre), element('span', '', texte));
    const nom = titre === 'Thermomètre' ? 'thermo' : page;
    if (document.getElementById('i-' + nom)) b.innerHTML = `<span class="pastille ${COULEUR_PAGE[nom] || 'gris'}"><svg aria-hidden="true"><use href="#i-${nom}"/></svg></span>`;
    b.append(t);
    b.onclick = () => (page === 'copie' ? faireCopie() : changerSection(page));
    zone.appendChild(b);
  }
  if (!aMontrer.length) zone.appendChild(element('p', 'tout-bon', "Rien à signaler, tout est à jour."));

  // Avancement : relevés de température (2 par appareil) + tâches « chaque jour »
  const quotidiennes = taches.filter((t) => t.quotidienne);
  const total = appareils().length * 2 + quotidiennes.length + cuisine.total;
  const faits = appareils().reduce((n, ap) => n + Math.min(2, relevesFaits(ap, auj)), 0)
    + quotidiennes.filter(estFaite).length + cuisine.faits;
  const anneau = $('#anneau');
  anneau.hidden = sectionActive !== 'aujourdhui' || !total;
  $('#anneau-chiffre').textContent = faits === total ? `Les ${total} contrôles du jour sont faits` : `${plur(faits, 'contrôle fait', 'contrôles faits')} sur ${total}`;
  anneau.classList.toggle('complet', total > 0 && faits === total);
  anneau.style.setProperty('--fait', `${total ? (faits / total) * 100 : 0}%`);

  const urgents = items.filter((i) => i[0] === 'rouge' || i[0] === 'orange').length;
  $('#n-aujourdhui').textContent = urgents || '';
  $('#n-plus').textContent = aMontrer.filter((i) => i[0] && SECTIONS[i[3]]?.onglet === 'plus').length || '';
  if (typeof majAccueil === 'function') majAccueil(total ? faits / total : 0);   // accueil.js
  $('#n-froid').textContent = relevesManquants + refroidsEnRetard + (typeof chaudsManquants === 'function' ? chaudsManquants() : 0) || '';
}
