/**
 * Réglages métier : c'est le seul fichier à modifier pour adapter les limites.
 * Les valeurs ci-dessous sont des exemples à valider par l'atelier.
 */
( function ( M ) {
	'use strict';

	M.config = {
		minSize: 50, // Plus petite dimension acceptée (mm).
		maxSize: 3000, // Plus grande dimension acceptée (mm).
		minHoleEdge: 10, // Matière minimale entre un trou et un bord ou un autre trou (mm).

		sheet: { width: 1200, height: 900 }, // Calque proposé au départ (mm).
		maxSheet: 6000, // Plus grand côté du calque (mm). Reporter dans includes/class-miroircad-files.php.
		maxQuantity: 1000, // Plus grande quantité par ajout au panier. Reporter dans includes/class-miroircad-wpshop.php.
	};
} )( window.MiroirCad = window.MiroirCad || {} );
