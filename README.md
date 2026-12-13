# Registre du restaurant

Petite app web pour remplacer les registres papier d'un restaurant (huîtres, températures, réceptions, pertes, commandes, tâches).

- Ajouter un lot à la réception (numéro de lot, date, fournisseur, provenance, quantité, photo de l'étiquette)
- Voir les lots en cours et toucher « Vidé » quand le dernier contenant est fini
- Voir jusqu'à quand garder chaque étiquette (90 jours après la date où le contenant est vidé)
- Chercher par numéro de lot
- Exporter le registre en PDF (impression) ou en CSV pour une inspection
- Faire une copie de sauvegarde et la récupérer
- Liste de tâches à cocher (tâches « chaque jour » qui se décochent le lendemain, et tâches ponctuelles)
- Rappel quand une étiquette d'huîtres a passé ses 90 jours et peut être jetée
- Températures des frigos et congélateurs, 2 fois par jour, avec alerte au-dessus de 4 °C / -18 °C et mesure prise
- Réception de marchandise : fournisseur, produits, température à l'arrivée, problème
- Pertes : produit, raison, valeur, total de la semaine et du mois
- Commandes : produits par fournisseur, cocher ce qui manque, envoyer le message par texto ou courriel
- Écran « Aujourd'hui » au démarrage : relevés manquants, refroidissements en cours, préparations à jeter, étiquettes, commandes, tâches
- Refroidissement des aliments cuits : de 60 °C à 21 °C en moins de 2 h, puis à 4 °C en moins de 4 h de plus, avec alerte si le délai est dépassé
- Préparations : date limite calculée à partir du nombre de jours choisi, liste de ce qui expire aujourd'hui ou demain

Les données restent dans le téléphone (aucun compte, aucun serveur).
Pas d'outil de construction : ce sont de simples fichiers HTML, CSS et JavaScript.

## Règles suivies

- ACIA, Règlement sur la salubrité des aliments au Canada, art. 262 : l'étiquette des mollusques en écaille indique la date de transformation et le lieu de récolte.
  https://inspection.canada.ca/etiquetage-des-aliments/etiquetage/industrie/poisson/fra/1630326254350/1630326374266
- Délai de 90 jours après le contenant vidé : guide du BCCDC pour les restaurants (C.-B.), même règle aux États-Unis.
  https://www.bccdc.ca/resource-gallery/Documents/Educational%20Materials/EH/FPS/Fish/GuideForRestaurantsServingRawOystersAndBivalveShellfish.pdf
- Aucun texte du Québec trouvé qui fixe ce délai : à confirmer auprès du MAPAQ.
- Températures maximales (4 °C au frigo, -18 °C au congélateur) : guide d'inspection du MAPAQ pour la restauration.
  https://cdn-contenu.quebec.ca/cdn-contenu/adm/min/agriculture-pecheries-alimentation/alimentation/salubrite/MR_Exploitants_Restauration_MAPAQ.pdf
- Refroidissement (60 → 21 °C en 2 h, puis 21 → 4 °C en 4 h) : méthode 5M du gouvernement du Québec.
  https://www.quebec.ca/sante/alimentation/salubrite-aliments-prevention-risques/etablissements-alimentaires/approche-5m/methode
