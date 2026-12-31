/**
 * Géométrie commune : contours, encombrement et contrôle des trous, sans rien afficher.
 *
 * Unités en mm, axe Y vers le haut, vitrage vu de face.
 *
 * Modèle d'un dessin, produit par M.sketch.toModel() :
 *   shapes   : verres { outline, circle, holes, cutouts }.
 *     outline : sommets { x, y, bulge, c1, c2 } dans le sens inverse des aiguilles d'une montre ; voir curves.js.
 *     circle  : { x, y, r } si le verre est un rond ; prioritaire sur outline.
 *     holes   : trous { x, y, r }.
 *     cutouts : ouvertures intérieures, contours tournant dans l'autre sens.
 *   dims     : cotes extérieures { side, from, to, text }, from et to étant des points [ x, y ].
 *   labels   : textes posés le long des contours, voir layout.js.
 *   measures : cotes posées par l'utilisateur, voir measures.js.
 *   errors   : messages pour l'utilisateur, vide si le dessin est réalisable.
 */
( function ( M ) {
	'use strict';

	/** Nombre affiché à la française, au dixième de mm. */
	M.format = function ( number ) {
		return String( Math.round( number * 10 ) / 10 ).replace( '.', ',' );
	};

	/** Surface donnée en mm², affichée en m² au millième. */
	M.formatArea = function ( area ) {
		return String( Math.round( area / 1000 ) / 1000 ).replace( '.', ',' ) + ' m²';
	};

	/** Contour converti en points, courbes comprises. Sert à l'affichage et aux contrôles. */
	M.flatten = function ( shape ) {
		var c = shape.circle;
		var outline = c ? [ { x: c.x - c.r, y: c.y, bulge: 1 }, { x: c.x + c.r, y: c.y, bulge: 1 } ] : shape.outline;
		return [].concat.apply( [], M.curves.edges( outline ).map( function ( e ) {
			return M.curves.steps( e, 0.05 ).map( function ( t ) {
				var p = M.curves.at( e, t );
				return [ p.x, p.y ];
			} );
		} ) );
	};

	/** Retire les sommets confondus avec le suivant. */
	M.withoutDuplicates = function ( outline ) {
		return outline.filter( function ( p, i ) {
			var next = outline[ ( i + 1 ) % outline.length ];
			return Math.hypot( next.x - p.x, next.y - p.y ) > 1e-6;
		} );
	};

	/** Encombrement d'un verre, ou de tout un modèle. */
	M.bounds = function ( model ) {
		var points = [].concat.apply( [], ( model.shapes || [ model ] ).map( M.flatten ) );
		var xs = points.map( function ( p ) { return p[ 0 ]; } );
		var ys = points.map( function ( p ) { return p[ 1 ]; } );
		return {
			minX: Math.min.apply( null, xs ),
			minY: Math.min.apply( null, ys ),
			maxX: Math.max.apply( null, xs ),
			maxY: Math.max.apply( null, ys ),
		};
	};

	/** Le trou coupe-t-il le bord du verre ou d'une ouverture ? */
	M.crossesEdge = function ( hole, shape ) {
		return [ shape ].concat( shape.cutouts.map( function ( cutout ) {
			return { outline: cutout };
		} ) ).some( function ( contour ) {
			return distanceToOutline( hole, M.flatten( contour ) ) < hole.r - 0.1; // Tangent : trop près du bord, mais ne dépasse pas.
		} );
	};

	/** Vérifie que les trous et les ouvertures gardent assez de matière autour d'eux. */
	M.checkHoles = function ( shape, errors ) {
		var points = M.flatten( shape );
		var margin = M.config.minHoleEdge;
		var cutouts = shape.cutouts.map( function ( cutout ) {
			return M.flatten( { outline: cutout } );
		} );

		var badHole = shape.holes.some( function ( hole, i ) {
			return ! M.isInside( hole, points ) ||
				distanceToOutline( hole, points ) < hole.r + margin - 0.01 ||
				cutouts.some( function ( cutout ) {
					return M.isInside( hole, cutout ) || distanceToOutline( hole, cutout ) < hole.r + margin - 0.01;
				} ) ||
				shape.holes.some( function ( other, j ) {
					return j > i && Math.hypot( other.x - hole.x, other.y - hole.y ) < hole.r + other.r + margin;
				} );
		} );
		var badCutout = cutouts.some( function ( cutout, i ) {
			return cutout.some( function ( q ) {
				var p = { x: q[ 0 ], y: q[ 1 ] };
				return ! M.isInside( p, points ) || cutouts.some( function ( other, j ) {
					return j !== i && ( M.isInside( p, other ) || distanceToOutline( p, other ) < margin - 0.01 );
				} );
			} ) || gap( cutout, points ) < margin - 0.01;
		} );

		if ( shape.holes.some( function ( hole ) { return M.crossesEdge( hole, shape ); } ) ) {
			errors.push( 'Un trou dépasse du verre : faites un clic droit dessus pour ajouter ou soustraire sa forme.' );
		} else if ( badHole ) {
			errors.push( 'Un trou est trop près d’un bord ou d’un autre trou : gardez au moins ' + margin + ' mm de verre autour.' );
		}
		if ( badCutout ) {
			errors.push( 'Une ouverture est trop près d’un bord ou d’une autre ouverture : gardez au moins ' + margin + ' mm de verre autour.' );
		}
	};

	/** Aire d'un contour en points, négative s'il tourne dans le sens des aiguilles d'une montre. */
	M.signedArea = function ( points ) {
		return points.reduce( function ( sum, a, i ) {
			var b = points[ ( i + 1 ) % points.length ];
			return sum + a[ 0 ] * b[ 1 ] - b[ 0 ] * a[ 1 ];
		}, 0 ) / 2;
	};

	/** Plus petite distance entre deux contours qui ne se croisent pas. */
	function gap( a, b ) {
		var from = function ( list, other ) {
			return Math.min.apply( null, list.map( function ( q ) {
				return distanceToOutline( { x: q[ 0 ], y: q[ 1 ] }, other );
			} ) );
		};
		return Math.min( from( a, b ), from( b, a ) );
	}

	/** p { x, y } est-il à l'intérieur du contour en points ? */
	M.isInside = function ( p, points ) {
		var inside = false;
		points.forEach( function ( a, i ) {
			var b = points[ ( i + 1 ) % points.length ];
			if ( ( a[ 1 ] > p.y ) !== ( b[ 1 ] > p.y ) && p.x < ( b[ 0 ] - a[ 0 ] ) * ( p.y - a[ 1 ] ) / ( b[ 1 ] - a[ 1 ] ) + a[ 0 ] ) {
				inside = ! inside;
			}
		} );
		return inside;
	};

	function distanceToOutline( p, points ) {
		return Math.min.apply( null, points.map( function ( a, i ) {
			var b = points[ ( i + 1 ) % points.length ];
			var dx = b[ 0 ] - a[ 0 ];
			var dy = b[ 1 ] - a[ 1 ];
			var t = Math.max( 0, Math.min( 1, ( ( p.x - a[ 0 ] ) * dx + ( p.y - a[ 1 ] ) * dy ) / ( dx * dx + dy * dy || 1 ) ) );
			return Math.hypot( p.x - a[ 0 ] - t * dx, p.y - a[ 1 ] - t * dy );
		} ) );
	}
} )( window.MiroirCad = window.MiroirCad || {} );
