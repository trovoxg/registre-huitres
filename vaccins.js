'use strict';
/* Chaîne de froid des vaccins : relevés min/max, bris et quarantaine.
   Règles du Protocole d'immunisation du Québec (PIQ). Chargé après resto.js. */

/* Un relevé est hors plage si l'une de ses trois valeurs l'est. */
function releveHorsPlage(r) {
  if (!r) return null;
  for (const v of [r.valeur, r.mini, r.maxi]) {
    const souci = horsPlage(r.type, v, r.plage);
    if (souci) return souci;
  }
  return null;
}

/* ================= Bris de la chaîne de froid ================= */
let brisListe = [];
let brisEnCours = null;        // le bris affiché dans la fiche

const STATUTS_BRIS = {
  attente: 'En attente de la santé publique',
  conserves: 'Produits conservés',
  detruits: 'Produits détruits',
};

async function rafraichirBris() {
  brisListe = (await tousDe('bris')).sort((a, b) => (b.date + b.heure).localeCompare(a.date + a.heure));
  const ouverts = brisListe.filter((b) => b.statut === 'attente');
  compte('bris', ouverts.length);

  const ul = $('#liste-bris');
  ul.innerHTML = '';
  for (const b of brisListe) {
    const li = element('li', 'ligne');
    const infos = element('div', 'infos');
    infos.appendChild(element('div', 'titre', `${b.appareilNom} : ${nombre(b.courante)} °C`));
    const bouts = [`${dateLisible(b.date)}, ${heureLisible(b.heure)}`];
    if (b.mini !== undefined && b.mini !== null && b.mini !== '') bouts.push(`mini ${nombre(b.mini)} °C`);
    if (b.maxi !== undefined && b.maxi !== null && b.maxi !== '') bouts.push(`maxi ${nombre(b.maxi)} °C`);
    if (b.duree) bouts.push(b.duree);
    infos.appendChild(element('div', 'meta', bouts.join(', ')));
    infos.appendChild(element('span', 'tag ' + (b.statut === 'attente' ? 'rouge' : b.statut === 'detruits' ? 'orange' : 'vert'), STATUTS_BRIS[b.statut] || b.statut));
    if (b.dsp) infos.appendChild(element('div', 'meta', `Santé publique avisée${b.dspQuand ? ' le ' + dateLisible(b.dspQuand) : ''}`));
    if (b.mesure) infos.appendChild(element('div', 'meta', 'Mesure prise : ' + b.mesure));
    if (b.par) infos.appendChild(element('div', 'meta', 'Noté par ' + b.par));
    const modifier = element('button', 'lien', 'Ouvrir la fiche');
    modifier.onclick = () => ouvrirBris(null, b);
    infos.appendChild(modifier);
    const sup = element('button', 'ghost suppr', '✕');
    sup.setAttribute('aria-label', 'Supprimer ce bris');
    sup.onclick = async () => {
      if (!confirm(`Supprimer la fiche de bris du ${dateLisible(b.date)} ? Les relevés de température ne sont pas touchés.`)) return;
      await effacer('bris', b.id); rafraichirBris(); majAujourdhui();
    };
    li.append(infos, sup);
    ul.appendChild(li);
  }
  $('#bris-vide').hidden = brisListe.length > 0;
}

/* Ouvre la fiche : soit pour un nouveau bris à partir d'un relevé, soit pour en modifier un. */
function ouvrirBris(releve, existant) {
  brisEnCours = existant || {
    id: nouvelId(),
    appareilId: releve?.appareilId || '',
    appareilNom: releve?.appareilNom || '',
    type: releve?.type || 'vaccin',
    date: releve?.date || aujourdhui(),
    heure: releve?.heure || heureMaintenant(),
    courante: releve?.valeur ?? '',
    mini: releve?.mini ?? '',
    maxi: releve?.maxi ?? '',
    duree: '', mesure: '', note: '', dsp: false, dspQuand: '',
    statut: 'attente', cree: Date.now(),
  };
  const b = brisEnCours;
  $('#bris-titre').textContent = existant ? 'Fiche de bris' : 'Bris de la chaîne de froid';
  $('#bris-appareil').textContent = b.appareilNom || 'Appareil';
  $('#bris-courante').value = b.courante;
  $('#bris-mini').value = b.mini;
  $('#bris-maxi').value = b.maxi;
  $('#bris-duree').value = b.duree;
  $('#bris-mesure').value = b.mesure;
  $('#bris-note').value = b.note;
  $('#bris-dsp').checked = !!b.dsp;
  $('#bris-statut').value = b.statut;
  $('#dlg-bris').showModal();
}

$('#form-bris').addEventListener('submit', async (e) => {
  e.preventDefault();
  const b = brisEnCours;
  if (!b) return;
  const nombreOuVide = (v) => (v === '' ? '' : Number(v));
  Object.assign(b, {
    courante: nombreOuVide($('#bris-courante').value),
    mini: nombreOuVide($('#bris-mini').value),
    maxi: nombreOuVide($('#bris-maxi').value),
    duree: $('#bris-duree').value.trim(),
    mesure: $('#bris-mesure').value.trim(),
    note: $('#bris-note').value.trim(),
    dsp: $('#bris-dsp').checked,
    statut: $('#bris-statut').value,
  });
  if (b.dsp && !b.dspQuand) b.dspQuand = aujourdhui();
  if (!b.dsp) b.dspQuand = '';
  await sauver('bris', b);
  $('#dlg-bris').close();
  brisEnCours = null;
  toast('Fiche de bris enregistrée');
  await rafraichirBris();
  rafraichirTemps();
});
$('#bris-annuler').addEventListener('click', () => { $('#dlg-bris').close(); brisEnCours = null; });
$('#btn-bris').addEventListener('click', () => ouvrirBris(null, null));

/* Le texte d'aide des températures change selon le type d'établissement. */
function majAideTemps() {
  const p = document.querySelector('[data-aide="temps"]');
  if (!p) return;
  p.textContent = estSante()
    ? "Deux relevés par jour, à l'ouverture et à la fermeture. Notez la température actuelle, la minimale et la maximale, puis remettez le thermomètre à zéro. Les vaccins se conservent entre 2 et 8 °C (PIQ). Gardez les relevés 4 ans."
    : "Deux relevés par jour, à l'ouverture et à la fermeture. Maximum 4 °C au frigo, -18 °C au congélateur.";
}

/* ================= Liens avec le reste de l'app ================= */
EXPORTS.bris = () => ({
  titre: 'Bris de la chaîne de froid', fichier: 'bris-chaine-froid',
  note: '',
  lignes: dansPeriode(brisListe, 'date').map((b) => ({ ...b, horsNorme: b.statut === 'attente' })),
  colonnes: [
    ['Date', (b) => b.date, true], ['Heure', (b) => b.heure], ['Appareil', (b) => b.appareilNom],
    ['Courante (°C)', (b) => b.courante], ['Mini (°C)', (b) => b.mini], ['Maxi (°C)', (b) => b.maxi], ['Durée', (b) => b.duree],
    ['Santé publique avisée', (b) => (b.dsp ? 'Oui' + (b.dspQuand ? ' (' + b.dspQuand + ')' : '') : 'Non')],
    ['Décision', (b) => STATUTS_BRIS[b.statut] || b.statut], ['Mesure prise', (b) => b.mesure], ['Note', (b) => b.note], ['Par', (b) => b.par || ''],
  ],
});

function jourVaccins() {
  majAideTemps();
  const lignes = [];
  // Un bris trouvé par un capteur (la nuit, par exemple) n'a pas encore de fiche : on le rappelle ici pendant 7 jours.
  const d = new Date(); d.setDate(d.getDate() - 7);
  const depuis = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const sansFiche = new Set(releves.filter((r) => r.auto && estVaccin(r.type) && r.date >= depuis && releveHorsPlage(r)
    && !brisListe.some((b) => b.appareilId === r.appareilId && (b.statut === 'attente' || b.date >= r.date))).map((r) => r.appareilNom));
  if (sansFiche.size) lignes.push(['rouge', 'Bris trouvé par un capteur', `${[...sansFiche].join(', ')} : fiche de bris à ouvrir`, 'temps']);
  const ouverts = brisListe.filter((b) => b.statut === 'attente');
  if (ouverts.length) lignes.push(['rouge', 'Bris de la chaîne de froid',
    `${plur(ouverts.length, 'fiche')} en attente : produits en quarantaine, santé publique à aviser`, 'bris']);
  return lignes;
}
