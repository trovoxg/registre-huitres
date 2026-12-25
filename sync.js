'use strict';
/* Partage en équipe.
   Chaque téléphone garde tout son registre (ça marche sans réseau). Quand il y a du réseau,
   il envoie ce qui a changé au serveur de Cuisto et reçoit ce que les autres ont noté.
   Si deux personnes changent la même chose, la plus récente gagne. */

const API = 'https://cuisto-api.cuisto-api.workers.dev';

function equipe() { try { return JSON.parse(localStorage.getItem('equipe')); } catch { return null; } }
function garderEquipe(e) { if (e) localStorage.setItem('equipe', JSON.stringify(e)); else { localStorage.removeItem('equipe'); localStorage.removeItem('abo'); } }
function appareil() {
  let a = localStorage.getItem('appareil');
  if (!a) { a = nouvelId(); localStorage.setItem('appareil', a); }
  return a;
}

/* ---------- Ce qui attend d'être envoyé : { "store/id": moment du changement } ---------- */
function fileAttente() { try { return JSON.parse(localStorage.getItem('syncFile')) || {}; } catch { return {}; } }
function garderFile(f) { localStorage.setItem('syncFile', JSON.stringify(f)); }

function syncNoter(store, ids) {
  if (!equipe()) return;
  const f = fileAttente(), t = Date.now();
  for (const id of ids) f[`${store}/${id}`] = t;
  garderFile(f);
  planifierSync(1500);
}

// Qui a noté : ajouté une seule fois, à la création.
function marquerAuteur(x) {
  const p = localStorage.getItem('prenom');
  if (equipe() && p && x && typeof x === 'object' && !x.par) x.par = p;
}

// Les réglages (appareils, nom du resto, listes...) sont dans localStorage : on les suit aussi.
const _setItem = Storage.prototype.setItem, _removeItem = Storage.prototype.removeItem;
Storage.prototype.setItem = function (k, v) {
  _setItem.call(this, k, v);
  if (this === localStorage && REGLAGES.includes(k)) syncNoter('reglages', [k]);
};
Storage.prototype.removeItem = function (k) {
  _removeItem.call(this, k);
  if (this === localStorage && REGLAGES.includes(k)) syncNoter('reglages', [k]);
};

/* ---------- Lecture et écriture directes (sans repasser par la file) ---------- */
function lireBrut(store, id) {
  return new Promise((ok, ko) => {
    const r = db.transaction(store, 'readonly').objectStore(store).get(id);
    r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
  });
}
function ecrireBrut(store, x, id) {
  return new Promise((ok, ko) => {
    const t = db.transaction(store, 'readwrite');
    if (x) t.objectStore(store).put(x); else t.objectStore(store).delete(id);
    t.oncomplete = ok; t.onerror = () => ko(t.error);
  });
}

async function preparer(cle) {
  const i = cle.indexOf('/');
  const s = cle.slice(0, i), id = cle.slice(i + 1);
  if (s === 'reglages') {
    const v = localStorage.getItem(id);
    return { s, id, d: v == null ? null : { v } };
  }
  if (!STORES.includes(s)) return null;
  const x = await lireBrut(s, id);
  if (!x) return { s, id, d: null };
  return { s, id, d: x.photo instanceof Blob ? { ...x, photo: await enTexte(x.photo) } : x };
}

async function appliquer(changements, f) {
  let n = 0;
  for (const c of changements) {
    const cle = `${c.s}/${c.id}`;
    if (f[cle] && f[cle] > c.t) continue;   // on a plus récent ici, pas encore envoyé
    if (c.s === 'reglages') {
      if (!REGLAGES.includes(c.id)) continue;
      if (c.d) _setItem.call(localStorage, c.id, c.d.v); else _removeItem.call(localStorage, c.id);
    } else {
      if (!STORES.includes(c.s)) continue;
      const x = c.d;
      if (x && typeof x.photo === 'string' && x.photo.startsWith('data:')) x.photo = await (await fetch(x.photo)).blob();
      await ecrireBrut(c.s, x, c.id);
    }
    n++;
  }
  return n;
}

/* ---------- Échange avec le serveur ---------- */
let syncEnCours = false, syncEncore = false, minuterieSync, horsLigne = false;

function planifierSync(delai = 0) {
  clearTimeout(minuterieSync);
  minuterieSync = setTimeout(synchroniser, delai);
}

async function appel(chemin, corps, info = equipe()) {
  const r = await fetch(API + chemin, {
    method: corps === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(info ? { Authorization: `Bearer ${info.cuisine}.${info.cle}` } : {}) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(json.erreur || 'serveur'); e.statut = r.status; throw e; }
  return json;
}

async function synchroniser() {
  if (!equipe() || !db) return;
  if (syncEnCours) { syncEncore = true; return; }
  syncEnCours = true;
  let recus = 0;
  try {
    for (let tour = 0; tour < 200; tour++) {
      const info = equipe();
      if (!info) break;
      const f = fileAttente();
      // On envoie par paquets (les photos sont lourdes).
      const envoi = [], taille = { n: 0 };
      for (const cle of Object.keys(f)) {
        if (envoi.length >= 25 || taille.n > 3_000_000) break;
        const c = await preparer(cle);
        if (!c) { delete f[cle]; continue; }
        c.t = f[cle];
        taille.n += c.d ? JSON.stringify(c.d).length : 20;
        envoi.push(c);
      }
      const nom = localStorage.getItem('nomResto') || '';
      const rep = await appel('/sync', {
        appareil: appareil(),
        curseur: JSON.parse(localStorage.getItem('syncCurseur') || '{"rev":0,"k":""}'),
        changements: envoi,
        ...(nom && nom !== info.nom ? { nom } : {}),
      });
      // Retirer de la file ce qui est parti (sauf si ça a rechangé entre-temps).
      const apres = fileAttente();
      for (const c of envoi) if (apres[`${c.s}/${c.id}`] === c.t) delete apres[`${c.s}/${c.id}`];
      garderFile(apres);
      recus += await appliquer(rep.changements, apres);
      localStorage.setItem('syncCurseur', JSON.stringify(rep.curseur));
      if (rep.abonnement && typeof garderAbo === 'function') garderAbo(rep.abonnement);
      if (rep.nom !== info.nom) garderEquipe({ ...info, nom: rep.nom });
      horsLigne = false;
      localStorage.setItem('syncDerniere', String(Date.now()));
      // Abonnement fermé : le serveur n'a rien pris. On remet tout en file pour plus tard.
      if (rep.refuse) {
        for (const c of envoi) apres[`${c.s}/${c.id}`] = Math.max(apres[`${c.s}/${c.id}`] || 0, c.t);
        garderFile(apres);
        if (!rep.plus) break;
      }
      if (!rep.plus && !Object.keys(apres).length) break;
    }
  } catch (e) {
    if (e.statut === 401) {
      quitterEquipe();
      alert("Ce téléphone n'a plus accès au registre de l'équipe (l'accès a été coupé). Ce qui est déjà dedans reste. Demandez une nouvelle invitation.");
    } else horsLigne = true;
  } finally {
    syncEnCours = false;
    majEquipe();
    if (recus) { await rafraichirTout(); if (typeof majMarque === 'function') majMarque(); if (typeof appliquerType === 'function') appliquerType(); }
    if (syncEncore) { syncEncore = false; planifierSync(500); }
    else chargerCapteurs();
  }
}

// arrivee : on entre dans un établissement qui existe déjà. Ses réglages (frigos, nom, listes)
// gagnent sur ceux de ce téléphone.
function toutMettreEnFile(arrivee = false) {
  // Au départ, tout ce qui est déjà dans ce téléphone part dans le registre de l'équipe.
  return (async () => {
    const f = fileAttente(), t = Date.now();
    for (const s of STORES) for (const x of await tx('readonly', (st) => st.getAll(), s)) f[`${s}/${x.id}`] = f[`${s}/${x.id}`] || t;
    for (const k of REGLAGES) if (localStorage.getItem(k) != null) f[`reglages/${k}`] = f[`reglages/${k}`] || (arrivee ? 1 : t);
    garderFile(f);
  })();
}

function quitterEquipe() {
  const info = equipe();
  if (info?.jeton) appel('/compte/deconnexion', { jeton: info.jeton }, info).catch(() => {});
  if (localStorage.getItem('alertes') === '1' && typeof arreterAlertes === 'function') arreterAlertes(equipe());
  garderEquipe(null);
  for (const k of ['syncFile', 'syncCurseur', 'syncDerniere']) _removeItem.call(localStorage, k);
  majEquipe();
}

/* ---------- Écrans ---------- */
function heureSync(ms) {
  const d = new Date(ms);
  return `${d.getHours()} h ${String(d.getMinutes()).padStart(2, '0')}`;
}
function majEquipe() {
  const info = equipe();
  $('#equipe-off').hidden = !!info;
  $('#equipe-on').hidden = !info;
  $('#txt-sauvegarde').textContent = info
    ? "Le registre est gardé dans ce téléphone et sur le serveur de Cuisto, pour toute l'équipe. Vous pouvez quand même faire une copie (photos comprises)."
    : "Tout est gardé seulement dans ce téléphone. Faites une copie de temps en temps, photos comprises. Sur iPhone, choisissez « Enregistrer dans Fichiers ». L'écran Aujourd'hui vous le rappelle.";
  $('#cpt-gerer').hidden = !info?.jeton;
  $('#eq-couper').hidden = !info?.jeton;
  $('#eq-quitter').hidden = !info;
  if (!info) { $('#cpt-qui').textContent = ''; return; }
  $('#cpt-qui').textContent = info.jeton ? `Connecté avec ${info.courriel}.` : '';
  $('#eq-quitter').textContent = info.jeton ? 'Me déconnecter de ce téléphone' : "Quitter l'équipe sur ce téléphone";
  const prenom = localStorage.getItem('prenom');
  const derniere = Number(localStorage.getItem('syncDerniere'));
  const attente = Object.keys(fileAttente()).length;
  let etat = `Registre partagé : ${info.nom || 'votre équipe'}.`;
  if (prenom) etat += ` Vous êtes ${prenom}.`;
  if (horsLigne) etat += ` Pas de réseau pour l'instant : ${attente ? plur(attente, 'changement partira', 'changements partiront') : 'la mise à jour se fera'} dès que ça revient.`;
  else if (attente) etat += ' Envoi en cours…';
  else if (derniere) etat += ` À jour à ${heureSync(derniere)}.`;
  $('#eq-etat').textContent = etat;
}

async function inviter() {
  const info = equipe();
  if (!info) return;
  const lien = `${location.origin}${location.pathname}#rejoindre=${info.cuisine}.${info.cle}`;
  const texte = `Rejoignez le registre de ${info.nom || 'la cuisine'} sur Cuisto. Ouvrez ce lien sur votre téléphone :`;
  if (navigator.share) {
    try { await navigator.share({ title: 'Cuisto', text: texte, url: lien }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(`${texte} ${lien}`); toast("Lien d'invitation copié"); }
  catch { $('#eq-lien').value = lien; $('#eq-lien').hidden = false; $('#eq-lien').select(); }
}

let actionEquipe = null;   // { cuisine, cle, nom }
function ouvrirEquipe(action) {
  actionEquipe = action;
  $('#eq-titre').textContent = `Rejoindre ${action.nom || "l'équipe"}`;
  $('#eq-texte').textContent = "Vous allez voir et remplir le même registre que le reste de l'équipe. Ce qui est déjà dans ce téléphone sera ajouté au registre de l'équipe.";
  $('#eq-ok').textContent = 'Rejoindre';
  $('#eq-prenom').value = localStorage.getItem('prenom') || '';
  $('#dlg-equipe').showModal();
}

$('#form-equipe').addEventListener('submit', async (e) => {
  e.preventDefault();
  const prenom = $('#eq-prenom').value.trim();
  if (!prenom || !actionEquipe) return;
  const bouton = $('#eq-ok');
  bouton.disabled = true;
  try {
    const info = { cuisine: actionEquipe.cuisine, cle: actionEquipe.cle, nom: actionEquipe.nom };
    _setItem.call(localStorage, 'prenom', prenom);
    for (const k of ['syncFile', 'syncCurseur', 'syncDerniere']) _removeItem.call(localStorage, k);
    deverrouillerEtab();
    if (info.nom) _setItem.call(localStorage, 'nomResto', info.nom);   // le nom de l'établissement gagne
    garderEquipe(info);
    await toutMettreEnFile(true);
    $('#dlg-equipe').close();
    majEquipe();
    toast(`Bienvenue dans l'équipe, ${prenom}`);
    actionEquipe = null;
    await synchroniser();
  } catch {
    alert("Impossible de joindre le serveur de Cuisto. Vérifiez votre connexion Internet et réessayez.");
  } finally {
    bouton.disabled = false;
  }
});

$('#eq-creer').addEventListener('click', () => ouvrirCompte('creer', inviter));
$('#eq-inviter').addEventListener('click', inviter);
$('#eq-couper').addEventListener('click', async () => {
  if (!confirm("Les autres téléphones n'auront plus accès au registre de l'équipe. Il faudra les inviter de nouveau. Continuer ?")) return;
  try {
    let endpoint = '';
    try { if (localStorage.getItem('alertes') === '1') endpoint = (await abonnementActuel())?.endpoint || ''; } catch { /* pas d'alertes ici */ }
    const r = await appel('/cuisine/cle', { endpoint, jeton: equipe().jeton });
    garderEquipe({ ...equipe(), cle: r.cle });
    toast('Accès coupé pour les autres téléphones');
  } catch (e) { alert(e.statut === 403 ? 'Votre connexion a expiré. Déconnectez-vous, puis reconnectez-vous avec votre compte.' : "Impossible de joindre le serveur de Cuisto. Vérifiez votre connexion Internet et réessayez."); }
});
$('#eq-quitter').addEventListener('click', () => {
  if (!confirm(estResponsable() ? 'Ce téléphone ne recevra plus le registre. Pour revenir, connectez-vous avec votre courriel et votre mot de passe. Continuer ?' : "Ce téléphone ne recevra plus ce que l'équipe note. Ce qui est déjà dedans reste. Continuer ?")) return;
  quitterEquipe();
  toast("Ce téléphone ne fait plus partie de l'équipe");
});
$('#btn-menu').addEventListener('click', majEquipe);

// Arrivée par un lien d'invitation : .../#rejoindre=CUISINE.CLE
async function verifierInvitation() {
  const m = location.hash.match(/^#rejoindre=([\w-]+)\.([\w-]+)$/);
  if (!m) return;
  history.replaceState(null, '', location.pathname + location.search);
  const [, cuisine, cle] = m;
  const actuelle = equipe();
  if (actuelle && actuelle.cuisine === cuisine) { garderEquipe({ ...actuelle, cle }); planifierSync(); toast('Déjà dans cette équipe'); return; }
  try {
    const r = await appel('/cuisine', undefined, { cuisine, cle });
    if (actuelle && !confirm(`Ce téléphone fait déjà partie de l'équipe ${actuelle.nom || ''}. La quitter pour rejoindre ${r.nom || 'cette équipe'} ?`)) return;
    ouvrirEquipe({ cuisine, cle, nom: r.nom });
  } catch (e) {
    alert(e.statut === 401
      ? "Cette invitation ne marche plus. Demandez un nouveau lien à la personne qui vous a invité."
      : "Il faut Internet pour rejoindre l'équipe. Réessayez le lien quand vous avez du réseau.");
  }
}

function demarrerSync() {
  majEquipe();
  accueillir();   // compte.js
  verifierInvitation();
  planifierSync();
  setInterval(() => { if (document.visibilityState === 'visible') synchroniser(); }, 60_000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') planifierSync(); });
  window.addEventListener('online', () => planifierSync());
  window.addEventListener('hashchange', verifierInvitation);
}

/* ---------- Capteurs de température ---------- */
let capteurs = {};   // appareilId -> { url, derniere, t }
async function chargerCapteurs() {
  if (!equipe()) { capteurs = {}; return; }
  try {
    const r = await appel('/capteurs');
    const avant = JSON.stringify(capteurs);
    capteurs = Object.fromEntries(r.capteurs.map((c) => [c.appareilId, c]));
    if (JSON.stringify(capteurs) !== avant) rafraichirTemps();
  } catch { /* sans réseau : on garde ce qu'on a */ }
}

let appareilCapteur = null;
function majCapteur() {
  const ap = appareilCapteur, info = equipe(), cap = ap && capteurs[ap.id];
  $('#cap-titre').textContent = ap ? `Capteur : ${ap.nom}` : 'Capteur';
  $('#cap-sans-equipe').hidden = !!info;
  $('#cap-avec').hidden = !info;
  $('#cap-vaccin').hidden = !(ap && estVaccin(ap.type));
  $('#cap-creer').hidden = !!cap;
  $('#cap-adresse').hidden = !cap;
  $('#cap-url').value = cap ? cap.url : '';
  $('#cap-etat').textContent = !cap ? '' : cap.t
    ? `Dernière mesure : ${nombre(cap.derniere)} °C à ${heureSync(cap.t)}.`
    : "Pas encore de mesure reçue. Mettez l'adresse dans l'app du capteur.";
}
function ouvrirCapteur(ap) {
  appareilCapteur = ap;
  majCapteur();
  if (!$('#dlg-capteur').open) $('#dlg-capteur').showModal();
}
$('#cap-brancher').addEventListener('click', async () => {
  const ap = appareilCapteur;
  try {
    const r = await appel('/capteurs', { appareilId: ap.id, nom: ap.nom, type: ap.type });
    capteurs[ap.id] = { appareilId: ap.id, url: r.url, derniere: null, t: null };
    majCapteur(); afficherAppareils(); rafraichirTemps();
  } catch { alert("Impossible de joindre le serveur de Cuisto. Vérifiez votre connexion Internet et réessayez."); }
});
$('#cap-copier').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('#cap-url').value); toast('Adresse copiée'); }
  catch { $('#cap-url').select(); }
});
$('#cap-retirer').addEventListener('click', async () => {
  const ap = appareilCapteur;
  if (!confirm(`Retirer le capteur de « ${ap.nom} » ? Ses mesures déjà notées restent au registre.`)) return;
  try {
    await appel('/capteurs/retirer', { appareilId: ap.id });
    delete capteurs[ap.id];
    majCapteur(); afficherAppareils(); rafraichirTemps();
  } catch { alert("Impossible de joindre le serveur de Cuisto. Vérifiez votre connexion Internet et réessayez."); }
});

/* ---------- Alertes sur le téléphone (notifications) ---------- */
const VAPID_PUBLIQUE = 'BHVDeUFv3kbhuOU4RRiFJp0-aTS5Gxn9Fp7hngPtcOlNzt6k1Xs8WhpRufDdjs4_Asxm393rPxP2Tc_JXelbOqc';
const alertesPossibles = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const surIphoneSansEcran = () => /iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone && !matchMedia('(display-mode: standalone)').matches;
function cleOctets(b64) {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - b64.length % 4) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}
function majAlertes() {
  const actives = localStorage.getItem('alertes') === '1';
  let etat = "Recevez une alerte sur ce téléphone quand un capteur trouve un frigo hors de sa plage ou ne donne plus de nouvelles, même quand l'app est fermée.";
  if (surIphoneSansEcran()) etat = "Sur iPhone, les alertes marchent seulement depuis l'écran d'accueil : dans Safari, touchez Partager, puis « Sur l'écran d'accueil », et ouvrez Cuisto de là.";
  else if (!alertesPossibles()) etat = "Ce navigateur ne peut pas recevoir d'alertes. Essayez avec Safari sur iPhone (depuis l'écran d'accueil) ou Chrome sur Android.";
  else if (actives) etat = 'Alertes activées sur ce téléphone.';
  $('#al-etat').textContent = etat;
  $('#al-activer').hidden = actives || !alertesPossibles() || surIphoneSansEcran();
  $('#al-essai').hidden = !actives;
  $('#al-arreter').hidden = !actives;
}
async function abonnementActuel() {
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}
$('#al-activer').addEventListener('click', async () => {
  try {
    if (await Notification.requestPermission() !== 'granted') {
      alert("Les alertes sont bloquées. Autorisez les notifications pour Cuisto dans les réglages du téléphone, puis réessayez.");
      return;
    }
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription())
      || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: cleOctets(VAPID_PUBLIQUE) });
    await appel('/alertes/abonner', { abonnement: sub.toJSON() });
    localStorage.setItem('alertes', '1');
    majAlertes();
    toast('Alertes activées');
  } catch {
    alert("Impossible d'activer les alertes. Vérifiez votre connexion Internet et réessayez.");
  }
});
$('#al-essai').addEventListener('click', async () => {
  try {
    const r = await appel('/alertes/essai', {});
    toast(r.recus ? 'Alerte envoyée' : "Aucun téléphone n'a reçu l'alerte");
  } catch { alert("Impossible de joindre le serveur de Cuisto. Vérifiez votre connexion Internet et réessayez."); }
});
async function arreterAlertes(info = equipe()) {
  try {
    const sub = await abonnementActuel();
    if (sub) { if (info) await appel('/alertes/desabonner', { endpoint: sub.endpoint }, info).catch(() => {}); await sub.unsubscribe(); }
  } catch { /* rien à arrêter */ }
  _removeItem.call(localStorage, 'alertes');
  majAlertes();
}
$('#al-arreter').addEventListener('click', async () => { await arreterAlertes(equipe()); toast('Alertes arrêtées sur ce téléphone'); });
$('#btn-menu').addEventListener('click', majAlertes);
