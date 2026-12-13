# Registre des huîtres

Petite app web pour remplacer le registre papier des huîtres dans un restaurant.

- Ajouter un lot à la réception (numéro de lot, date, fournisseur, provenance, quantité, photo de l'étiquette)
- Voir les lots en cours et toucher « Vidé » quand le dernier contenant est fini
- Voir jusqu'à quand garder chaque étiquette (90 jours après la date où le contenant est vidé)
- Chercher par numéro de lot
- Exporter le registre en PDF (impression) ou en CSV pour une inspection
- Faire une copie de sauvegarde et la récupérer
- Liste de tâches à cocher (tâches « chaque jour » qui se décochent le lendemain, et tâches ponctuelles)

Les données restent dans le téléphone (aucun compte, aucun serveur).
Pas d'outil de construction : ce sont de simples fichiers HTML, CSS et JavaScript.

## Règles suivies

- ACIA, Règlement sur la salubrité des aliments au Canada, art. 262 : l'étiquette des mollusques en écaille indique la date de transformation et le lieu de récolte.
  https://inspection.canada.ca/etiquetage-des-aliments/etiquetage/industrie/poisson/fra/1630326254350/1630326374266
- Délai de 90 jours après le contenant vidé : guide du BCCDC pour les restaurants (C.-B.), même règle aux États-Unis.
  https://www.bccdc.ca/resource-gallery/Documents/Educational%20Materials/EH/FPS/Fish/GuideForRestaurantsServingRawOystersAndBivalveShellfish.pdf
- Aucun texte du Québec trouvé qui fixe ce délai : à confirmer auprès du MAPAQ.
