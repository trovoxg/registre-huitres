'use strict';
/* Compte du responsable : un courriel et un mot de passe.
   Il sert à retrouver l'établissement sur un autre téléphone, à payer et à gérer les accès.
   Les employés n'en ont pas besoin : ils entrent par le lien d'invitation. */

const estResponsable = () => !!equipe()?.jeton;

// Le mot de passe ne quitte jamais ce téléphone : on envoie seulement le résultat d'un long calcul.
async function preparerMdp(courriel, mdp) {
  const enc = new TextEncoder();
  const cle = await crypto.subtle.importKey('raw', enc.encode(mdp.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', iterations: 600_000, salt: enc.encode(`cuisto:${courriel.trim().toLowerCase()}`) }, cle, 256,
  );
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const MESSAGES_COMPTE = {
  'courriel-pris': 'Un compte existe déjà avec ce courriel. Touchez « Me connecter ».',
  type: "Choisissez votre type d'établissement en haut.",
  identifiants: 'Le courriel ou le mot de passe ne correspond pas.',
  courriel: "Ce courriel n'a pas l'air complet. Vérifiez-le.",
  code: "Ce code ne fonctionne pas ou n'est plus bon. Vérifiez-le, ou demandez-en un autre.",
  'courriel-ferme': "L'envoi du code ne fonctionne pas en ce moment. Écrivez à info@cuistoapp.ca depuis le courriel de votre compte.",
  'trop-essais': "Trop d'essais. Attendez une heure, puis réessayez.",
};
const messageCompte = (e) => MESSAGES_COMPTE[e.message]
  || 'Impossible de joindre le serveur de Cuisto. Vérifiez votre connexion Internet et réessayez.';

let modeCompte = 'accueil', apresCompte = null, courrielCode = '';
function montrerCompte(mode, erreur = '') {
  modeCompte = mode;
  const creer = mode === 'creer', connexion = mode === 'connexion', mdp = mode === 'mdp';
  const oubli = mode === 'oubli', code = mode === 'code';
  $('#cpt-titre').textContent = creer ? 'Créer mon compte' : connexion ? 'Me connecter' : mdp ? 'Changer le mot de passe'
    : oubli ? 'Mot de passe oublié' : code ? 'Nouveau mot de passe' : 'Bienvenue sur Cuisto';
  $('#cpt-accueil').hidden = mode !== 'accueil';
  $('#form-compte').hidden = mode === 'accueil';
  for (const [id, visible] of [['nom', creer], ['prenom', creer || connexion], ['courriel', creer || connexion || oubli], ['code', code], ['ancien', mdp], ['mdp', !oubli], ['accepte', creer]]) {
    $(`#cpt-l-${id}`).hidden = !visible;
    $(`#cpt-${id}`).disabled = !visible;   // un champ caché ne doit pas bloquer l'envoi
  }
  $('#cpt-l-type').hidden = !creer;
  $('#cpt-l-type').disabled = !creer;
  $('#cpt-mdp').autocomplete = connexion ? 'current-password' : 'new-password';
  $('#cpt-mdp').minLength = connexion ? 1 : 10;
  $('#cpt-mdp-texte').textContent = mdp || code ? 'Nouveau mot de passe' : 'Mot de passe';
  $('#cpt-aide-mdp').hidden = connexion || oubli;
  $('#cpt-l-voir').hidden = oubli;
  $('#cpt-oubli').hidden = !(connexion || mdp);
  $('#cpt-explique').hidden = !(oubli || code);
  $('#cpt-explique').textContent = oubli ? 'Entrez le courriel de votre compte. Nous vous enverrons un code pour choisir un nouveau mot de passe.'
    : `Si un compte existe avec ${courrielCode}, un code vient de partir. Il peut prendre une minute. Regardez aussi dans les indésirables.`;
  $('#cpt-essai').hidden = !creer;
  $('#cpt-ok').textContent = creer ? 'Créer mon compte' : connexion ? 'Me connecter' : oubli ? 'Recevoir le code' : 'Changer le mot de passe';
  $('#cpt-autre').hidden = mdp;
  $('#cpt-autre').textContent = creer ? "J'ai déjà un compte" : oubli ? 'Retour' : code ? 'Recevoir un autre code' : 'Créer un compte';
  $('#cpt-erreur').textContent = erreur;
  $('#cpt-erreur').hidden = !erreur;
}
function ouvrirCompte(mode = 'accueil', apres = null) {
  apresCompte = apres;
  $('#form-compte').reset();
  $('#cpt-nom').value = localStorage.getItem('nomResto') || '';
  $('#cpt-prenom').value = localStorage.getItem('prenom') || '';
  montrerCompte(mode);
  for (const autre of ['#dlg-menu', '#dlg-abo']) if ($(autre).open) $(autre).close();
  if (!$('#dlg-compte').open) $('#dlg-compte').showModal();
}

async function entrerEtablissement(r, prenom, type) {
  const nouveau = !!type;
  deverrouillerEtab();
  if (type) _setItem.call(localStorage, 'typeEtab', type);
  _setItem.call(localStorage, 'prenom', prenom);
  if (r.nom) _setItem.call(localStorage, 'nomResto', r.nom);   // le nom de l'établissement gagne
  for (const k of ['syncFile', 'syncCurseur', 'syncDerniere']) _removeItem.call(localStorage, k);
  garderEquipe({ cuisine: r.cuisine, cle: r.cle, nom: r.nom, jeton: r.jeton, courriel: r.courriel });
  garderAbo(r.abonnement);
  await toutMettreEnFile(!nouveau);
  majEquipe();
  if ($('#nom-resto')) $('#nom-resto').value = localStorage.getItem('nomResto') || '';
  if (typeof majMarque === 'function') majMarque();
  appliquerType();
  await rafraichirTout();
  synchroniser();
}

$('#form-compte').addEventListener('submit', async (e) => {
  e.preventDefault();
  const bouton = $('#cpt-ok'), texte = bouton.textContent;
  const mdp = $('#cpt-mdp').value;
  $('#cpt-erreur').hidden = true;
  if (!['connexion', 'oubli'].includes(modeCompte) && mdp.length < 10) {
    $('#cpt-erreur').textContent = 'Le mot de passe doit avoir au moins 10 caractères.';
    $('#cpt-erreur').hidden = false;
    return;
  }
  bouton.disabled = true;
  bouton.textContent = 'Un instant…';
  try {
    if (modeCompte === 'mdp') {
      const { courriel, jeton } = equipe();
      await appel('/compte/mdp', { jeton, ancien: await preparerMdp(courriel, $('#cpt-ancien').value), nouveau: await preparerMdp(courriel, mdp) });
      $('#dlg-compte').close();
      toast('Mot de passe changé');
      return;
    }
    if (modeCompte === 'oubli') {
      const courriel = $('#cpt-courriel').value.trim();
      await appel('/compte/oubli', { courriel }, null);
      courrielCode = courriel;
      $('#cpt-code').value = $('#cpt-mdp').value = '';
      montrerCompte('code');
      $('#cpt-code').focus();
      return;
    }
    if (modeCompte === 'code') {
      const r = await appel('/compte/nouveau-mdp', { courriel: courrielCode, code: $('#cpt-code').value, mdp: await preparerMdp(courrielCode, mdp) }, null);
      // Déjà dans cet établissement : on remplace seulement les clés.
      if (equipe()?.cuisine === r.cuisine) { garderEquipe({ ...equipe(), cle: r.cle, jeton: r.jeton, courriel: r.courriel }); majEquipe(); synchroniser(); }
      else if (!equipe()) await entrerEtablissement(r, localStorage.getItem('prenom') || 'Responsable');
      $('#dlg-compte').close();
      toast('Mot de passe changé. Vous êtes connecté.');
      const suite = apresCompte;
      apresCompte = null;
      if (suite) suite();
      return;
    }
    const creer = modeCompte === 'creer';
    const courriel = $('#cpt-courriel').value.trim(), prenom = $('#cpt-prenom').value.trim();
    const corps = { courriel, mdp: await preparerMdp(courriel, mdp) };
    if (creer) Object.assign(corps, { nom: $('#cpt-nom').value.trim(), accepte: $('#cpt-accepte').checked });
    const choix = creer ? $('input[name="cpt-type"]:checked') : null;
    if (creer && !choix) throw new Error('type');
    const r = await appel(creer ? '/compte' : '/compte/connexion', corps, null);
    await entrerEtablissement(r, prenom, choix?.value);
    $('#dlg-compte').close();
    toast(creer ? 'Compte créé. Votre essai de 30 jours commence.' : `Bonjour ${prenom}`);
    const suite = apresCompte;
    apresCompte = null;
    if (suite) suite();
  } catch (err) {
    let message = messageCompte(err);
    if (modeCompte === 'mdp' && err.message === 'identifiants') message = "L'ancien mot de passe ne correspond pas.";
    if (err.message === 'responsable') message = 'Votre connexion a expiré. Quittez puis reconnectez-vous avec votre compte.';
    $('#cpt-erreur').textContent = message;
    $('#cpt-erreur').hidden = false;
  } finally {
    bouton.disabled = false;
    // Le mode a pu changer pendant l'envoi : le bouton garde alors son nouveau texte.
    if (bouton.textContent === 'Un instant…') bouton.textContent = texte;
  }
});

$('#cpt-creer').addEventListener('click', () => montrerCompte('creer'));
$('#cpt-connexion').addEventListener('click', () => montrerCompte('connexion'));
$('#cpt-autre').addEventListener('click', () => montrerCompte({ creer: 'connexion', oubli: equipe() ? 'mdp' : 'connexion', code: 'oubli' }[modeCompte] || 'creer'));
$('#cpt-oubli').addEventListener('click', () => {
  if (!$('#cpt-courriel').value) $('#cpt-courriel').value = equipe()?.courriel || '';
  montrerCompte('oubli');
});
$('#cpt-voir').addEventListener('change', (e) => {
  for (const id of ['#cpt-mdp', '#cpt-ancien']) $(id).type = e.target.checked ? 'text' : 'password';
});
$('#cpt-changer').addEventListener('click', () => ouvrirCompte('mdp'));
$('#eq-connexion').addEventListener('click', () => ouvrirCompte('connexion'));

// Sans compte ni invitation, on accueille à chaque ouverture.
function accueillir() {
  if (equipe()) return;
  if (/^#rejoindre=/.test(location.hash)) return;
  ouvrirCompte('accueil');
}
