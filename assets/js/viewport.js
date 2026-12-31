/**
 * Vue sur le calque : zoom, déplacement et passage des mm aux pixels.
 */
( function ( M ) {
	'use strict';

	var MARGIN = 28; // Marge autour de ce qu'on cadre (px).

	M.createViewport = function ( canvas ) {
		var view = {
			scale: 1, // Pixels par mm.
			x: 0, // Position à l'écran du point 0,0.
			y: 0,
			width: 0,
			height: 0,
			isManual: false, // L'utilisateur a zoomé ou déplacé la vue : ne plus recadrer tout seul.
		};
		var base = 1; // Échelle à laquelle le calque entier tient : 100 %.

		/** Relit la taille affichée. Renvoie false si le dessin est caché. */
		view.measure = function ( sheet ) {
			view.width = canvas.clientWidth;
			view.height = canvas.clientHeight;
			if ( view.width ) {
				base = scaleFor( sheet.width, sheet.height, MARGIN );
			}
			return view.width > 0;
		};

		/** Cadre une zone en mm. */
		view.fit = function ( b, margin ) {
			view.scale = clamp( scaleFor( b.maxX - b.minX, b.maxY - b.minY, margin || MARGIN ) );
			view.x = view.width / 2 - ( b.minX + b.maxX ) / 2 * view.scale;
			view.y = view.height / 2 + ( b.minY + b.maxY ) / 2 * view.scale;
		};

		/** Zoome en gardant fixe le point x, y de l'écran ; par défaut, le centre. */
		view.zoom = function ( factor, x, y ) {
			var scale = clamp( view.scale * factor );
			var ratio = scale / view.scale;
			x = x === undefined ? view.width / 2 : x;
			y = y === undefined ? view.height / 2 : y;
			view.x = x + ( view.x - x ) * ratio;
			view.y = y + ( view.y - y ) * ratio;
			view.scale = scale;
			view.isManual = true;
		};

		view.percent = function () {
			return Math.round( view.scale / base * 100 );
		};

		/** Position d'un événement dans le dessin affiché (px). */
		view.local = function ( event ) {
			var box = canvas.getBoundingClientRect();
			return { x: event.clientX - box.left - canvas.clientLeft, y: event.clientY - box.top - canvas.clientTop };
		};

		view.toMm = function ( event ) {
			var p = view.local( event );
			return { x: ( p.x - view.x ) / view.scale, y: ( view.y - p.y ) / view.scale };
		};

		view.toPx = function ( p ) {
			return [ view.x + p[ 0 ] * view.scale, view.y - p[ 1 ] * view.scale ];
		};

		function scaleFor( width, height, margin ) {
			return Math.max( 1e-3, Math.min( ( view.width - 2 * margin ) / Math.max( width, 1 ), ( view.height - 2 * margin ) / Math.max( height, 1 ) ) );
		}

		function clamp( scale ) {
			return Math.max( base / 4, Math.min( base * 40, scale ) );
		}

		return view;
	};
} )( window.MiroirCad = window.MiroirCad || {} );
