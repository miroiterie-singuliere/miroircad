# miroircad

POC de dessin simplifié d'un vitrage, pour des personnes qui ne savent pas dessiner.

On pose une ou plusieurs formes avec les outils de gauche : tracé, courbe de Bézier, rectangle, rond, trou, cote. On tire ensuite les côtés, les coins et les poignées des courbes, ou on clique sur un chiffre du dessin pour le changer. Clic droit sur un point ou un côté : un menu propose d'ajouter ou de supprimer un point ; sur un trou ou ses cotes : le modifier, le dupliquer en ligne (nombre et espacement) ou le supprimer. Zoom à la molette ou aux boutons.

Quand deux formes se chevauchent, ou qu'un trou dépasse du verre, un clic droit propose d'ajouter la forme ou de la soustraire ; pour deux formes, on peut aussi garder la partie commune. Une forme qui en contient entièrement une autre est percée par elle. « Supprimer ce morceau » enlève le bout de contour visé, jusqu'à l'autre forme : de quoi arrondir un angle avec un rond tangent. Survoler un choix montre le résultat. L'export est bloqué tant qu'un chevauchement reste.

Le calque est la feuille de travail : sa taille se règle en mm et s'agrandit toute seule quand le dessin en sort ; il n'est pas exporté.

Le bas de page donne le rectangle qui contient le dessin et la surface de ce rectangle (pas celle du verre découpé).

Le DXF et le PDF sont joints à la commande WPshop / Dolibarr.
HTML, CSS et JavaScript purs, sans dépendance ni compilation.

## Essayer

- Hors WordPress : ouvrir `index.html` dans un navigateur.
- Dans WordPress : copier le dossier dans `wp-content/plugins/`, activer « miroircad », puis placer `[miroircad produit="123"]` dans une page (123 = ID WordPress du produit WPshop).

## Coordonnées de la société

`config/societe.json` contient par défaut celles de la Miroiterie Singulière : elles s'impriment dans le cartouche du plan PDF, avec le logo. Un champ vide est sauté.

```json
{
	"logo": "logo.png",
	"nom": "Nom de la société",
	"adresse": "1 rue de l'Exemple",
	"cp": "00000",
	"ville": "Ville",
	"site": "www.exemple.fr",
	"tel": "00 00 00 00 00",
	"mail": "contact@exemple.fr"
}
```

Les fichiers téléchargés s'appellent `AAMMJJHHMMSS-site-titre-sha.pdf` et `.dxf`, d'après `site` ; s'il est vide, d'après l'adresse de la page. `titre` : celui du dessin, sauté s'il est vide. `sha` : les 8 premiers caractères du SHA-256 du DXF, identiques pour le PDF du même dessin. Dans la commande Dolibarr, ils gardent leur référence `MC-…`, qui figure sur la ligne de commande.

Le logo (PNG, JPEG ou SVG) est cherché à partir du dossier `config/` : le plus simple est de l'y déposer. `config/index.php` empêche de lister le dossier, mais `societe.json` reste lisible par tous les visiteurs du site : n'y mettre que des informations publiques. Il n'est pas lu si `index.html` est ouvert par double-clic : passer par un serveur web.

## Fichiers

| Fichier | Rôle |
|---|---|
| `assets/js/config.js` | Réglages : tailles limites, matière autour des trous, calque de départ |
| `assets/js/curves.js` | Calculs sur un côté : droite, arc, courbe de Bézier, croisements |
| `assets/js/geometry.js` | Contours, encombrement, contrôle des trous |
| `assets/js/sketch.js` | Dessin libre : opérations sur le contour et contrôles, sans affichage |
| `assets/js/combine.js` | Découpe et réunion de deux formes |
| `assets/js/magnets.js` | Aimantation d'un rond : centre sur un coin ou un croisement, bord tangent |
| `assets/js/measures.js` | Cotes posées par l'utilisateur, attachées aux coins, trous et côtés |
| `assets/js/layout.js` | Placement du dessin et des cotes, pour le PDF |
| `assets/js/dxf.js`, `pdf.js` | Exports |
| `assets/js/editor.js` | Interface de dessin : souris, doigt, clavier, réglages |
| `assets/js/viewport.js` | Zoom et déplacement de la vue |
| `config/societe.json`, `assets/js/company.js` | Coordonnées et logo de la société, et leur lecture |
| `assets/js/sha256.js` | Empreinte ajoutée au nom des fichiers |
| `assets/js/library.js` | Dessins enregistrés dans le navigateur : enregistrer, rouvrir, supprimer |
| `assets/js/output.js` | Récapitulatif, téléchargements, panier |
| `assets/js/ui.js`, `app.js` | Outils d'affichage, démarrage |
| `includes/class-miroircad-files.php` | Contrôle des fichiers reçus et texte de la commande |
| `includes/class-miroircad-wpshop.php` | Panier et envoi des fichiers dans la commande Dolibarr |

## Plan PDF

A4 portrait ou paysage, au choix, avec cadre et cartouche : société, titre, récapitulatif, échelle, format, date, unité, numéro de plan (le début du nom de fichier) et folio.
L'échelle est la plus grande qui tient sur la feuille parmi 1:1, 1:2, 1:2,5, 1:5, 1:10, 1:20, 1:25, 1:50 et 1:100 (`SCALES` dans `pdf.js`). Elle n'est juste que si on imprime à 100 %, sans ajustement à la page.

## DXF

Format R12, échelle 1, en mm (le R12 n'enregistre pas l'unité : choisir mm si le logiciel la demande).
Calques : `CONTOUR` (polyligne fermée ou cercle) et `PERCAGES` (cercles). Ni cotes ni textes.
Les courbes de Bézier, absentes du R12, deviennent des suites d'arcs à 0,02 mm près. Un dessin de plusieurs verres donne un seul fichier avec tous les contours.

## Sécurité

Tout ce que le navigateur envoie est contrôlé par le serveur :

- le DXF et le PDF doivent être écrits exactement comme le font `dxf.js` et `pdf.js` ; **si l'un d'eux change, adapter `includes/class-miroircad-files.php`**, sinon l'ajout au panier est refusé ;
- le texte de la commande est calculé par le serveur à partir du DXF ; seul le titre du dessin, entre guillemets, est écrit par le client ;
- un visiteur ne peut commander que les dessins qu'il a créés ;
- 1000 pièces par ajout, 30 dessins par heure et par visiteur, 500 dessins en attente au total (constantes de `includes/class-miroircad-wpshop.php`) ;
- un dessin jamais commandé est effacé après 7 jours, au prochain ajout au panier ; un fichier commandé que Dolibarr n'a pas reçu est gardé dans `uploads/miroircad/a-joindre/`.

Derrière un proxy ou un CDN, tous les visiteurs peuvent avoir la même adresse : relever la limite par heure avec le filtre `miroircad_max_per_hour`.

Le texte et l'image du PDF viennent du navigateur : en cas d'écart avec la commande, le DXF fait foi.

## Limites du POC

- Le prix reste celui du produit WPshop : il ne dépend pas des dimensions.
- WPshop regroupe les ajouts d'un même produit sur une ligne : elle cumule les quantités et liste chaque dessin avec la sienne. Si le client change ensuite la quantité dans le panier, ce détail n'est pas mis à jour.
- Ne pas laisser le bouton d'achat WPshop standard sur le même produit : il remplace la description, donc le lien avec les dessins.
- Une cote mesure, elle ne pilote pas : pour changer une dimension, taper la longueur du côté ou la position du trou.
- Une ouverture se déplace et se supprime, mais ses côtés ne se modifient plus : annuler la découpe pour la changer.
- Les côtés arrondis et le bord d'un rond ne se cotent pas avec l'outil.
- Un dessin non enregistré est perdu si la page est rechargée. Les dessins enregistrés restent dans le navigateur utilisé : ils ne suivent pas le client sur un autre appareil, sont visibles de tous ceux qui partagent ce navigateur, et disparaissent si ses données sont effacées.
- Sur un dessin libre en biais, le PDF ne donne pas les angles : le DXF fait foi.
- Sous nginx, interdire l'accès à `uploads/miroircad/` (`.htaccess` y est ignoré).
- L'utilisateur Dolibarr de la clé API doit pouvoir écrire dans les documents des commandes. En cas d'échec, la commande passe quand même et l'administrateur WordPress reçoit un e-mail.

## Tests

`node tests/run.js` (ajouter un dossier en argument pour y écrire les DXF et PDF d'exemple).
