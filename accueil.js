'use strict';
/* L'accueil et la navigation familière : le bonjour, la semaine en cours, le gros « + »,
   la page « Plus » et la flèche de retour. Chargé en dernier. */

/* ---------- La semaine : un rond par jour ----------
   Un jour est plein quand tous les relevés de température ont été faits.
   Un jour manqué reste simplement vide : aucun reproche, car un registre se remplit
   avec de vraies mesures, jamais pour garder une série. */
const LETTRES_JOURS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const NOMS_JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
function joursDeLaSemaine() {
  const auj = aujourdhui();
  const d = new Date(auj + 'T12:00:00');
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return LETTRES_JOURS.map((lettre, i) => {
    const j = new Date(d);
    j.setDate(d.getDate() + i);
    const date = `${j.getFullYear()}-${String(j.getMonth() + 1).padStart(2, '0')}-${String(j.getDate()).padStart(2, '0')}`;
    const attendus = appareils().length * 2;
    const faits = appareils().reduce((n, ap) => n + Math.min(2, relevesFaits(ap, date)), 0);
    return { lettre, nom: NOMS_JOURS[i], auj: date === auj, etat: !faits ? '' : faits >= attendus ? 'fait' : 'partiel' };
  });
}

// Appelé par majAujourdhui (resto.js) chaque fois que quelque chose change
function majAccueil(part) {
  $('#anneau-pourcent').textContent = `${Math.floor(part * 100)} %`;
  const zone = $('#semaine');
  zone.innerHTML = '';
  const jours = appareils().length ? joursDeLaSemaine() : [];
  for (const j of jours) {
    const e = element('span', `jour ${j.etat}${j.auj ? ' auj' : ''}`);
    e.append(element('i'), element('span', '', j.lettre));
    zone.appendChild(e);
  }
  const pleins = jours.filter((j) => j.etat === 'fait');
  zone.setAttribute('aria-label', pleins.length
    ? `Températures complètes cette semaine : ${pleins.map((j) => j.nom).join(', ')}`
    : 'Températures : aucun jour complet encore cette semaine');
  majTitre();
}

// « Bonjour Julie » sur l'écran du jour, si on connaît le prénom
function majTitre() {
  if (sectionActive !== 'aujourdhui') return;
  const prenom = (localStorage.getItem('prenom') || '').trim();
  $('#titre-section').textContent = prenom ? `Bonjour ${prenom}` : "Aujourd'hui";
}

// La journée vient d'être terminée : le cercle bondit une fois (le message et la vibration sont dans extras.js)
let journeeComplete = null;
new MutationObserver(() => {
  const c = $('#anneau').classList.contains('complet');
  if (journeeComplete === false && c) {
    $('#anneau').classList.add('fete');
    setTimeout(() => $('#anneau').classList.remove('fete'), 700);
  }
  journeeComplete = c;
}).observe($('#anneau'), { attributes: true, attributeFilter: ['class'] });

/* ---------- Le gros « + » ---------- */
const feuilleNoter = $('#dlg-noter');
$('#btn-noter').addEventListener('click', () => {
  const t = typeEtab();
  const pour = { tous: true, cuisine: !estSante(), sante: estSante(), clinique: t === 'clinique', huitres: !pageCachee('huitres') };
  feuilleNoter.querySelectorAll('[data-noter]').forEach((b) => { b.hidden = !pour[b.dataset.pour]; });
  feuilleNoter.showModal();
});
feuilleNoter.addEventListener('click', (e) => {
  if (e.target === feuilleNoter || e.target.closest('[data-fermer-noter]')) return feuilleNoter.close();
  const choix = e.target.closest('[data-noter]');
  if (!choix) return;
  feuilleNoter.close();
  const [page, cible] = choix.dataset.noter.split(':');
  changerSection(page);
  if (!cible) return;
  if (cible === 't-texte') $('#t-texte').focus();
  else $('#' + cible).click();
});

/* ---------- Page « Plus » et retour ---------- */
document.querySelectorAll('[data-menu]').forEach((b) => b.addEventListener('click', () => $('#btn-menu').click()));
$('#btn-retour').addEventListener('click', () => changerSection('plus'));

// La flèche du téléphone (ou le glissement sur iPhone) ramène à la page d'avant au lieu de fermer l'app
let parHistorique = false;
const changerAvantAccueil = changerSection;
changerSection = function (nom) {
  changerAvantAccueil(nom);
  majTitre();
  $('#barre-compacte').textContent = $('#titre-section').textContent;
  $('#btn-retour').hidden = sectionActive === 'plus' || SECTIONS[sectionActive].onglet !== 'plus';
  if (parHistorique || history.state?.page === sectionActive) return;
  if (history.state?.page) history.pushState({ page: sectionActive }, '');
  else history.replaceState({ page: sectionActive }, '');
};
window.addEventListener('popstate', (e) => {
  const ouverte = [...document.querySelectorAll('dialog[open]')].pop();
  if (ouverte) {   // une fenêtre est ouverte : on la ferme et on reste sur la page
    if (ouverte.dispatchEvent(new Event('cancel', { cancelable: true }))) ouverte.close();
    history.pushState({ page: sectionActive }, '');
    return;
  }
  if (!e.state?.page) return;
  parHistorique = true;
  try { changerSection(pageCachee(e.state.page) ? 'aujourdhui' : e.state.page); } finally { parHistorique = false; }
});
