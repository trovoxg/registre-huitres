'use strict';
/* Lecture automatique de l'étiquette d'huîtres et rapport complet pour l'inspecteur.
   Utilise les outils de app.js et resto.js. */

/* ================= Lecture de l'étiquette (dans le téléphone, rien n'est envoyé) =================
   Tesseract.js lit le texte de la photo directement dans le navigateur. La première fois,
   il télécharge le programme de lecture (quelques Mo), ensuite il reste en mémoire. */
const TESSERACT = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
let promesseTesseract = null;
function chargerTesseract() {
  if (window.Tesseract) return Promise.resolve();
  promesseTesseract ||= new Promise((ok, ko) => {
    const sc = document.createElement('script');
    sc.src = TESSERACT; sc.onload = ok; sc.onerror = () => { promesseTesseract = null; ko(new Error('chargement')); };
    document.head.appendChild(sc);
  });
  return promesseTesseract;
}

// Noir et blanc contrasté : aide beaucoup la lecture des étiquettes froissées ou mouillées
async function preparerPourLecture(blob) {
  try {
    const img = await createImageBitmap(blob);
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d');
    g.filter = 'grayscale(1) contrast(1.6)';
    g.drawImage(img, 0, 0);
    return await new Promise((ok) => c.toBlob((b) => ok(b || blob), 'image/jpeg', 0.92));
  } catch { return blob; }
}

const MOIS_TEXTE = {
  jan: 1, janv: 1, fev: 2, fevr: 2, feb: 2, mar: 3, mars: 3, avr: 4, apr: 4, mai: 5, may: 5, jun: 6, juin: 6,
  jul: 7, juil: 7, aou: 8, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};
const sansAccents = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '');
function isoSiPlausible(a, m, j) {
  if (a < 100) a += 2000;
  if (m < 1 || m > 12 || j < 1 || j > 31) return null;
  const iso = `${a}-${String(m).padStart(2, '0')}-${String(j).padStart(2, '0')}`;
  const ecart = joursEntre(iso, aujourdhui());
  return ecart >= 0 && ecart <= 120 ? iso : null;   // une récolte est récente, jamais dans le futur
}
function trouverDate(texte) {
  const t = sansAccents(texte.toLowerCase());
  let m = t.match(/(20\d\d)[-/. ](\d{1,2})[-/. ](\d{1,2})/);
  if (m) { const d = isoSiPlausible(+m[1], +m[2], +m[3]); if (d) return d; }
  m = t.match(/(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2,4})/);
  if (m) {
    const a = +m[1], b = +m[2], an = +m[3];
    // au Québec on écrit jour/mois ; certaines étiquettes américaines écrivent mois/jour
    const d = isoSiPlausible(an, b, a) || isoSiPlausible(an, a, b);
    if (d) return d;
  }
  m = t.match(/(\d{1,2})[\s-]*([a-z]{3,5})\.?[\s-]*(\d{2,4})/);
  if (m && MOIS_TEXTE[m[2]]) { const d = isoSiPlausible(+m[3], MOIS_TEXTE[m[2]], +m[1]); if (d) return d; }
  m = t.match(/([a-z]{3,5})\.?\s*(\d{1,2}),?\s*(\d{2,4})/);
  if (m && MOIS_TEXTE[m[1]]) { const d = isoSiPlausible(+m[3], MOIS_TEXTE[m[1]], +m[2]); if (d) return d; }
  return null;
}
function apresEtiquette(ligne, motif) {
  let reste = ligne.replace(motif, '');
  // étiquettes bilingues : « Lieu de récolte / Harvest area: NB-04 » → garder ce qui suit le dernier « : » proche du début
  const deuxPoints = reste.lastIndexOf(':', 40);
  if (deuxPoints >= 0 && reste.slice(deuxPoints + 1).trim()) reste = reste.slice(deuxPoints + 1);
  return reste.replace(/^[\s:#.\-/]*(no|n[o°º]|num[eé]ro|number|#)?[\s:#.\-]*/i, '').trim();
}

// Cherche les infos habituelles d'une étiquette de mollusques (bilingue)
function analyserEtiquette(texte) {
  const lignes = texte.split('\n').map((l) => l.trim()).filter(Boolean);
  const res = {};
  lignes.forEach((ligne, i) => {
    const suivante = lignes[i + 1] || '';
    const sa = sansAccents(ligne.toLowerCase());
    if (!res.lot && /\blot\b/.test(sa)) {
      const reste = apresEtiquette(ligne, /.*?\blot\b\s*(no|n[o°º]|#|number|num[eé]ro)?/i) || suivante;
      const m = reste.match(/[A-Z0-9][A-Z0-9\-/.]{2,24}/i);
      if (m) res.lot = m[0].replace(/[.\-/]+$/, '').toUpperCase();
    }
    if (!res.recolte && /(recolt|harvest)\w*\s*(date|le|on)?|date\s*(de\s*)?(recolte|harvest)/.test(sa) && !/(area|zone|secteur|site|lieu)/.test(sa)) {
      res.recolte = trouverDate(ligne) || trouverDate(suivante);
    }
    if (!res.provenance && /(harvest\s*area|zone|secteur|area|lieu de recolte|harvest\s*location|site)/.test(sa)) {
      const reste = apresEtiquette(ligne, /.*?(harvest\s*area|lieu de r[eé]colte|harvest\s*location|zone|secteur|area|site)\s*(de\s*r[eé]colte)?/i) || suivante;
      const propre = reste.replace(/[|_]/g, ' ').replace(/\s{2,}/g, ' ').trim();
      if (propre.length >= 2) res.provenance = propre.slice(0, 60);
    }
    if (!res.fournisseur && /(expediteur|shipper|dealer|emballeur|packer|distributeur)/.test(sa)) {
      const reste = apresEtiquette(ligne, /.*?(exp[eé]diteur|shipper|dealer|emballeur|packer|distributeur)\w*/i) || suivante;
      if (reste.length >= 3) res.fournisseur = reste.slice(0, 50);
    }
  });
  if (!res.recolte) res.recolte = undefined;
  return res;
}

async function lireEtiquette(photo) {
  if (!photo) return;
  const jeton = window.jetonLecture;
  const statut = $('#f-lecture');
  const encore = () => jeton === window.jetonLecture && $('#dlg-form').open;
  statut.hidden = false;
  statut.className = 'lecture en-cours';
  statut.textContent = "Lecture de l'étiquette…";
  try {
    await chargerTesseract();
    if (!encore()) return;
    const travailleur = await Tesseract.createWorker(['fra', 'eng'], 1, {
      logger: (m) => { if (m.status === 'recognizing text' && encore()) statut.textContent = `Lecture de l'étiquette… ${Math.round(m.progress * 100)} %`; },
    });
    const { data } = await travailleur.recognize(await preparerPourLecture(photo));
    await travailleur.terminate();
    if (!encore()) return;
    const trouve = analyserEtiquette(data.text || '');
    const champs = { lot: 'Numéro de lot', recolte: 'Date de récolte', provenance: 'Provenance', fournisseur: 'Fournisseur' };
    const remplis = [];
    for (const [cle, nom] of Object.entries(champs)) {
      const champ = $('#f-' + cle);
      if (!trouve[cle] || champ.value.trim()) continue;   // on ne remplace jamais ce qui est déjà écrit
      champ.value = trouve[cle];
      champ.classList.remove('rempli-auto'); void champ.offsetWidth; champ.classList.add('rempli-auto');
      remplis.push(nom.toLowerCase());
    }
    if (remplis.length) {
      statut.className = 'lecture ok';
      statut.textContent = `Lu sur l'étiquette : ${remplis.join(', ')}. Vérifie avant d'enregistrer.`;
    } else {
      statut.className = 'lecture';
      statut.textContent = "L'étiquette n'a pas pu être lue. Entre les infos à la main, la photo est gardée.";
    }
  } catch {
    if (!encore()) return;
    statut.className = 'lecture';
    statut.textContent = navigator.onLine === false
      ? "Lecture impossible sans Internet. Entre les infos à la main, la photo est gardée."
      : "L'étiquette n'a pas pu être lue. Entre les infos à la main, la photo est gardée.";
  }
}

/* ================= Rapport complet pour l'inspecteur ================= */
$('#nom-resto').addEventListener('input', () => {
  localStorage.setItem('nomResto', $('#nom-resto').value.trim());
  majMarque();
});
function majMarque() { $('.marque').textContent = localStorage.getItem('nomResto') || 'Cuisto'; }
majMarque();

async function tableauHTML(ex) {
  let html = `<table><thead><tr>${ex.photo ? '<th>Étiquette</th>' : ''}${ex.colonnes.map(([t]) => `<th>${echap(t)}</th>`).join('')}</tr></thead><tbody>`;
  for (const l of ex.lignes) {
    const img = ex.photo ? `<td>${l.photo ? `<img src="${await enTexte(l.photo)}" alt="">` : ''}</td>` : '';
    html += `<tr${l.horsNorme ? ' class="hors"' : ''}>${img}${ex.colonnes.map(([, f, estDate]) => `<td>${echap(estDate ? (f(l) ? dateLisible(f(l)) : '') : f(l))}</td>`).join('')}</tr>`;
  }
  if (!ex.lignes.length) html += `<tr><td colspan="${ex.colonnes.length + (ex.photo ? 1 : 0)}">Rien de noté pour cette période.</td></tr>`;
  return html + '</tbody></table>';
}

$('#exp-rapport').addEventListener('click', async () => {
  const bouton = $('#exp-rapport');
  bouton.disabled = true; bouton.textContent = 'Préparation du rapport…';
  try {
    const nom = localStorage.getItem('nomResto') || '';
    const p = $('#periode').value;
    const periode = p === 'tout' ? 'Tout le registre' : `Du ${dateLisible(ajouterJours(aujourdhui(), -Number(p)))} au ${dateLisible(aujourdhui())}`;
    const parties = ['huitres', 'temps', 'chaud', 'refroid', 'nettoyage', 'thermos', 'receptions'].map((k) => [k, EXPORTS[k]()]);
    const compte = (ex) => ex.lignes.length;
    const hors = (ex) => ex.lignes.filter((l) => l.horsNorme).length;
    const [hu, te, ch, re, ne, th, li] = parties.map(([, ex]) => ex);
    const enConservation = hu.lignes.filter((l) => etat(l) === 'garder' || etat(l) === 'cours').length;
    const resume = [
      ['Huîtres et mollusques', `${compte(hu)} lot(s) reçu(s)`, `${enConservation} étiquette(s) en cours ou conservée(s)`],
      ['Températures des appareils de froid', `${compte(te)} relevé(s)`, hors(te) ? `${hors(te)} au-dessus du maximum, mesure prise notée` : 'Tous conformes'],
      ['Températures au chaud (maintien et cuisson)', `${compte(ch)} relevé(s)`, hors(ch) ? `${hors(ch)} trop basse(s), mesure prise notée` : 'Toutes conformes'],
      ['Refroidissement des aliments cuits', `${compte(re)} refroidissement(s)`, hors(re) ? `${hors(re)} hors délai` : 'Tous dans les délais'],
      ['Nettoyage', `${compte(ne)} nettoyage(s) coché(s)`, ''],
      ['Vérification des thermomètres', `${compte(th)} vérification(s)`, hors(th) ? `${hors(th)} pas juste(s), mesure prise notée` : 'Tous justes'],
      ['Réception de marchandise', `${compte(li)} livraison(s)`, hors(li) ? `${hors(li)} avec problème ou trop chaude(s)` : 'Toutes conformes'],
    ];
    let html = `<section class="couverture">
      <p class="rapport-marque">Cuisto · Registre de salubrité</p>
      <h1>${echap(nom || 'Rapport de salubrité')}</h1>
      <p class="rapport-periode">${echap(periode)}</p>
      <p>Imprimé le ${dateLisible(aujourdhui())}</p>
      <table class="resume"><tbody>${resume.map(([t, n, e]) => `<tr><th>${t}</th><td>${n}</td><td>${e}</td></tr>`).join('')}</tbody></table>
      <p class="rapport-regles">Règles suivies : réfrigération à 4 °C ou moins, congélation à -18 °C ou moins ; maintien au chaud à 60 °C ou plus ; cuisson à la température interne recommandée par Santé Canada ; refroidissement de 60 °C à 21 °C en moins de 2 h, puis à 4 °C en moins de 4 h de plus (MAPAQ) ;
      étiquettes de mollusques gardées 90 jours après que le dernier contenant est vidé. Les lignes surlignées sont hors norme.</p>
    </section>`;
    for (const [, ex] of parties) {
      html += `<section class="saut"><h1>${echap(ex.titre)}</h1><p>${echap(periode)} · ${ex.lignes.length} ligne(s) · ${echap(ex.note || '')}</p>${await tableauHTML(ex)}</section>`;
    }
    const zone = $('#impression');
    zone.innerHTML = html;
    $('#dlg-menu').close();
    await Promise.all([...zone.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
    window.print();
  } finally {
    bouton.disabled = false; bouton.textContent = "Rapport complet pour l'inspecteur (PDF)";
  }
});

/* ================= Finition : mouvements ================= */
const calme = matchMedia('(prefers-reduced-motion: reduce)');

// Barre compacte : le titre de la page se range en haut quand on fait défiler
const barre = $('#barre-compacte');
let barreVisible = false;
function majBarre() {
  const v = window.scrollY > 90;
  if (v !== barreVisible) { barreVisible = v; barre.classList.toggle('visible', v); }
}
window.addEventListener('scroll', majBarre, { passive: true });

// Passage d'une page à l'autre : transition douce quand le navigateur la permet
const changerSansEffet = changerSection;
let pret = false;
changerSection = function (nom) {
  const faire = () => {
    changerSansEffet(nom);
    const t = $('#titre-section');
    t.classList.toggle('long', t.textContent.length > 13);   // « Refroidissement » doit tenir sur la largeur du téléphone
    barre.textContent = t.textContent; majBarre();
  };
  if (!pret || calme.matches || !document.startViewTransition) return faire();
  const t = document.startViewTransition(faire);
  t.ready.catch(() => {}); t.finished.catch(() => {});
};
barre.textContent = $('#titre-section').textContent;
setTimeout(() => { pret = true; }, 600);

// Les pastilles rebondissent quand leur nombre change
document.querySelectorAll('.badge').forEach((b) => {
  let avant = b.textContent;
  new MutationObserver(() => {
    if (b.textContent === avant) return;
    avant = b.textContent;
    b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump');
  }).observe(b, { childList: true, characterData: true, subtree: true });
});

// Anneau : petite fête quand le dernier contrôle du jour est fait
const anneau = $('#anneau');
let etaitComplet = anneau.classList.contains('complet');
let anneauPret = false;
setTimeout(() => { anneauPret = true; etaitComplet = anneau.classList.contains('complet'); }, 1500);
new MutationObserver(() => {
  const c = anneau.classList.contains('complet');
  if (anneauPret && c && !etaitComplet) {
    anneau.classList.remove('fete'); void anneau.offsetWidth; anneau.classList.add('fete');
    if (navigator.vibrate) navigator.vibrate([12, 60, 18]);
    setTimeout(() => toast('Tous les contrôles du jour sont faits.'), 400);
  }
  etaitComplet = c;
}).observe(anneau, { attributes: true, attributeFilter: ['class'] });

/* ================= Heure à côté de la date (Aujourd'hui) ================= */
function majHeure() {
  const n = new Date();
  $('#heure-du-jour').textContent = `${n.getHours()}\u00a0h\u00a0${String(n.getMinutes()).padStart(2, '0')}`;
}
majHeure();
setInterval(majHeure, 10000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) majHeure(); });

/* ---------- Pastille du jour : couleurs des étiquettes de rotation en cuisine ---------- */
(function pastilleDuJour() {
  const JOURS = [
    ['DIM', '#161918'], ['LUN', '#1f5fbf'], ['MAR', '#f2c200', 'clair'], ['MER', '#c8102e'],
    ['JEU', '#7a4a24'], ['VEN', '#2e8b3a'], ['SAM', '#e8710a'],
  ];
  const p = $('#pastille-jour');
  if (!p) return;
  function maj() {
    const [nom, couleur, clair] = JOURS[new Date().getDay()];
    p.textContent = nom;
    p.style.setProperty('--pastille', couleur);
    p.classList.toggle('clair', !!clair);
  }
  maj();
  setInterval(maj, 60000);
})();
