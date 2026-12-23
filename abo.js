'use strict';
/* Abonnement.
   Cuisto se paie, mais un registre de salubrité est un document légal : même sans
   abonnement, on peut toujours TOUT lire et sortir le rapport PDF. Ce qui s'arrête,
   c'est d'écrire du nouveau, la synchro, les capteurs et les alertes. */

const JOUR_MS = 86_400_000;

const OFFRES_ABO = {
  pharmacie: [
    { cle: 'vaccins', nom: 'Pharmacie', prix: '49 $', par: 'par mois', note: 'Une pharmacie ou une clinique' },
    { cle: 'groupe', nom: 'Groupe', prix: '99 $', par: 'par mois et par site', note: 'Plusieurs succursales' },
  ],
  defaut: [
    { cle: 'resto', nom: 'Resto', prix: '49 $', par: 'par mois', note: 'Un restaurant, un bar, un traiteur' },
    { cle: 'groupe', nom: 'Groupe', prix: '99 $', par: 'par mois et par site', note: 'Plusieurs sites, RPA et CPE' },
  ],
};
const offresAbo = () => OFFRES_ABO[typeof typeEtab === 'function' ? typeEtab() : 'resto'] || OFFRES_ABO.defaut;

/* ---------- Sans compte : 7 jours pour voir ---------- */
const JOURS_SANS_COMPTE = 7;
function joursLocaux() {
  let debut = Number(localStorage.getItem('debutLocal'));
  if (!debut) { debut = Date.now(); localStorage.setItem('debutLocal', String(debut)); }
  return Math.max(0, Math.ceil((debut + JOURS_SANS_COMPTE * JOUR_MS - Date.now()) / JOUR_MS));
}

/* ---------- Ce que le serveur nous a dit la dernière fois ---------- */
function abo() { try { return JSON.parse(localStorage.getItem('abo')); } catch { return null; } }
function garderAbo(a) {
  if (!a) return;
  localStorage.setItem('abo', JSON.stringify({ ...a, vu: Date.now() }));
  majBandeauAbo();
}

// Tant qu'on n'a jamais parlé au serveur, on laisse travailler : personne ne doit se
// faire bloquer par une mauvaise connexion le matin d'une inspection.
function accesOuvert() {
  if (!equipe()) return joursLocaux() > 0;
  const a = abo();
  if (!a) return true;
  if (a.ouvert) return true;
  // Le serveur a dit fermé : on recalcule nous-mêmes au cas où il daterait.
  const fin = Math.max(Number(a.finEssai) || 0, Number(a.finPeriode) || 0);
  return fin > Date.now();
}

const joursEssai = () => {
  const a = abo();
  if (!a) return null;
  const fin = Math.max(Number(a.finEssai) || 0, Number(a.finPeriode) || 0);
  return fin ? Math.max(0, Math.ceil((fin - Date.now()) / JOUR_MS)) : null;
};

/* ---------- Le bandeau en haut ---------- */
function remplirBandeau(b, texte, bouton, action, urgent) {
  b.innerHTML = '';
  const p = document.createElement('span');
  p.textContent = texte;
  b.append(p);
  if (bouton) {
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'bandeau-bouton';
    x.textContent = bouton;
    x.addEventListener('click', action);
    b.append(x);
  }
  b.classList.toggle('urgent', urgent);
  b.hidden = false;
}
function bandeauSansCompte(b) {
  const j = joursLocaux();
  remplirBandeau(b, j
    ? `Sans compte : encore ${j} jour${j > 1 ? 's' : ''}. Créez-le pour 30 jours gratuits.`
    : "Créez votre compte pour continuer à noter. 30 jours gratuits, sans carte.",
  'Créer', () => ouvrirCompte('creer'), j === 0);
}
function majBandeauAbo() {
  const b = $('#bandeau-abo');
  if (!b) return;
  const a = abo();
  const jours = joursEssai();
  if (!equipe()) { bandeauSansCompte(b); return; }
  // Payé et tout va bien : rien à dire.
  if (!a || (a.statut === 'actif' && a.ouvert)) { b.hidden = true; return; }

  let texte = '';
  let urgent = false;
  if (!accesOuvert()) {
    texte = a.statut === 'essai' ? "L'essai est terminé." : "L'abonnement est arrêté.";
    texte += ' Vous pouvez toujours tout lire et sortir le rapport.';
    if (!estResponsable()) texte += ' Parlez-en au responsable.';
    urgent = true;
  } else if (a.statut === 'impaye') {
    texte = `Le dernier paiement n'est pas passé. Il reste ${jours} jour${jours > 1 ? 's' : ''} pour changer la carte.`;
    urgent = true;
  } else if (a.statut === 'essai' && jours !== null && jours <= 10) {
    texte = `Essai gratuit : ${jours} jour${jours > 1 ? 's' : ''} restant${jours > 1 ? 's' : ''}.`;
    urgent = jours <= 3;
  } else { b.hidden = true; return; }

  const chef = estResponsable();
  remplirBandeau(b, texte, chef ? (a.paye ? 'Gérer' : "S'abonner") : '', ouvrirAbo, urgent);
}

/* ---------- Le panneau d'abonnement ---------- */
function ouvrirAbo() {
  if (!equipe()) { ouvrirCompte(joursLocaux() ? 'accueil' : 'creer'); return; }
  const a = abo(), chef = estResponsable();
  const d = $('#dlg-abo');
  if (!d) return;
  const jours = joursEssai();

  let etat;
  if (!a) etat = 'Pas encore de nouvelles du serveur. Vérifiez votre connexion.';
  else if (a.statut === 'actif') etat = `Abonnement actif${a.courriel ? `, facturé à ${a.courriel}` : ''}. Mois en cours : encore ${jours} jour${jours > 1 ? 's' : ''}.`;
  else if (a.statut === 'impaye') etat = "Le dernier paiement a été refusé. Changez la carte dans le portail, sinon l'accès se ferme à la fin de la période payée.";
  else if (a.statut === 'litige') etat = 'Un paiement est contesté auprès de la banque. Écrivez-nous pour régler ça.';
  else if (!accesOuvert()) etat = "L'essai est terminé. Tout votre registre reste lisible et le rapport PDF fonctionne toujours.";
  else etat = `Essai gratuit : ${jours} jour${jours > 1 ? 's' : ''} restant${jours > 1 ? 's' : ''}. Si vous vous abonnez maintenant, rien n'est facturé avant la fin de l'essai.`;
  if (!chef) etat += " L'abonnement se gère avec le compte du responsable.";
  $('#abo-etat').textContent = etat;

  const liste = $('#abo-offres');
  liste.innerHTML = '';
  liste.hidden = !chef || !!(a && a.paye);
  if (!liste.hidden) {
    for (const o of offresAbo()) {
      const li = document.createElement('li');
      const titre = document.createElement('b');
      titre.textContent = o.nom;
      const prix = document.createElement('span');
      prix.className = 'abo-prix';
      prix.textContent = `${o.prix} ${o.par}`;
      const note = document.createElement('span');
      note.className = 'abo-note';
      note.textContent = o.note;
      const bouton = document.createElement('button');
      bouton.type = 'button';
      bouton.className = 'primaire';
      bouton.textContent = 'Choisir';
      bouton.addEventListener('click', () => allerPayer(o.cle, bouton));
      li.append(titre, prix, note, bouton);
      liste.append(li);
    }
  }

  $('#abo-portail').hidden = !(chef && a && a.paye);
  if ($('#dlg-menu').open) $('#dlg-menu').close();
  if (!d.open) d.showModal();
}

async function allerPayer(offre, bouton) {
  bouton.disabled = true;
  try {
    const r = await appel('/abo/checkout', { offre, jeton: equipe().jeton, retour: `${location.origin}${location.pathname}` });
    location.href = r.url;   // la page de paiement est chez Stripe, jamais ici
  } catch (e) {
    bouton.disabled = false;
    if (e.message === 'deja-abonne') { await rafraichirAbo().catch(() => {}); $('#dlg-abo').close(); toast('Vous êtes déjà abonné.'); return; }
    alert(e.message === 'responsable' ? 'Votre connexion a expiré. Déconnectez-vous, puis reconnectez-vous avec votre compte.'
      : e.message === 'prix-non-configure' || e.message === 'stripe-non-configure'
      ? "Le paiement n'est pas encore ouvert. Écrivez-nous et on vous installe ça."
      : "Impossible d'ouvrir la page de paiement. Vérifiez votre connexion et réessayez.");
  }
}

async function allerPortail(bouton) {
  bouton.disabled = true;
  try {
    const r = await appel('/abo/portail', { jeton: equipe().jeton, retour: `${location.origin}${location.pathname}` });
    location.href = r.url;
  } catch {
    alert('Impossible d’ouvrir le portail. Vérifiez votre connexion et réessayez.');
    bouton.disabled = false;
  }
}

/* ---------- Retour de Stripe ---------- */
function retourStripe() {
  const q = new URLSearchParams(location.search).get('abo');
  if (!q) return;
  const propre = new URL(location.href);
  propre.searchParams.delete('abo');
  history.replaceState(null, '', propre.pathname + propre.search + propre.hash);
  if (q === 'merci') {
    toast('Merci ! On confirme votre abonnement…');
    confirmerPaiement();
  } else if (q === 'annule') {
    toast('Paiement annulé. Rien n’a été facturé.');
  }
}

// Stripe prévient notre serveur, parfois quelques secondes plus tard : on redemande un peu.
async function confirmerPaiement() {
  for (const attente of [1500, 3000, 5000, 10000]) {
    await new Promise((ok) => setTimeout(ok, attente));
    await rafraichirAbo().catch(() => {});
    if (abo()?.paye) { toast('Votre abonnement est actif.'); planifierSync(); return; }
  }
  toast('Paiement reçu. La confirmation peut prendre quelques minutes.');
}

async function rafraichirAbo() {
  if (typeof equipe !== 'function' || !equipe()) return;
  const r = await appel('/cuisine');
  if (r.abonnement) garderAbo(r.abonnement);
}

window.addEventListener('DOMContentLoaded', () => {
  majBandeauAbo();
  retourStripe();
  $('#abo-portail')?.addEventListener('click', (e) => allerPortail(e.currentTarget));
  $('#btn-abo')?.addEventListener('click', () => { $('#dlg-menu')?.close(); ouvrirAbo(); });
  rafraichirAbo().catch(() => {});
});
