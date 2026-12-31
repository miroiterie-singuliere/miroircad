/**
 * Aimantation d'un rond sur les autres formes : centre sur un coin ou un croisement, bord tangent à un côté.
 */
( function ( M ) {
	'use strict';

	var C = M.curves;
	var S = M.sketch;

	/**
	 * Repères de ces formes, à calculer une fois au début du geste.
	 *
	 * @param {Object[]} shapes Formes sur lesquelles s'aimanter.
	 * @return {Object} { center, tangent, radius } ; leur argument reach est la distance d'attraction en mm.
	 */
	M.createMagnets = function ( shapes ) {
		var contours = shapes.map( function ( shape ) {
			return [].concat.apply( [], [ S.outline( shape ) ].concat( shape.cutouts.map( function ( cutout ) {
				return cutout.points;
			} ) ).map( C.edges ) );
		} );
		var edges = [].concat.apply( [], contours );
		var points = spots( shapes, contours );

		return {
			/** Coin, croisement ou centre le plus proche de p ; null si aucun n'est à portée. */
			center: function ( p, reach ) {
				var best = points.reduce( function ( found, point ) {
					var distance = Math.hypot( point.x - p.x, point.y - p.y );
					return distance < found.distance ? { distance: distance, point: point } : found;
				}, { distance: reach, point: null } );
				return best.point && { x: best.point.x, y: best.point.y };
			},

			/**
			 * Déplace le rond { x, y, r } pour qu'il touche un côté, ou deux s'ils sont à portée.
			 *
			 * @param {Function} round Arrondi à la grille, pour glisser le long d'un côté horizontal ou vertical.
			 * @return {Object|null} { x, y, marks } : nouveau centre et points de contact.
			 */
			tangent: function ( circle, reach, round ) {
				var near = edges.filter( function ( e ) {
					var touch = contact( e, circle );
					return touch && Math.abs( touch.gap ) < reach;
				} );
				var results = [];
				near.forEach( function ( e, i ) {
					near.slice( i + 1 ).forEach( function ( f ) {
						results.push( settle( circle, [ e, f ] ) );
					} );
				} );
				var best = closest( results, circle, 2 * reach );
				if ( best ) {
					return best;
				}
				return closest( near.map( function ( e ) {
					var n = contact( e, circle );
					return settle( {
						x: Math.abs( n.x ) < 1e-6 ? round( circle.x ) : circle.x,
						y: Math.abs( n.y ) < 1e-6 ? round( circle.y ) : circle.y,
						r: circle.r,
					}, [ e ] ) || settle( circle, [ e ] );
				} ), circle, Infinity );
			},

			/** Rayon qui rend le rond tangent sans bouger son centre : { r, marks }, ou null. */
			radius: function ( circle, reach ) {
				return edges.map( function ( e ) {
					return contact( e, circle );
				} ).filter( function ( touch ) {
					return touch && Math.abs( touch.gap ) < reach;
				} ).sort( function ( a, b ) {
					return Math.abs( a.gap ) - Math.abs( b.gap );
				} ).map( function ( touch ) {
					return { r: circle.r - touch.gap, marks: [ touch.foot ] };
				} )[ 0 ] || null;
			},
		};
	};

	/** Coins, croisements entre formes, centres des ronds et des trous. */
	function spots( shapes, contours ) {
		var list = [];
		shapes.forEach( function ( shape, i ) {
			// Les deux points d'un rond ne sont que des poignées : seul son centre compte.
			list = list.concat( shape.round ? S.circle( shape ) : contours[ i ].map( function ( e ) {
				return e.a;
			} ), shape.holes );
			contours.slice( i + 1 ).forEach( function ( other ) {
				contours[ i ].forEach( function ( e ) {
					other.forEach( function ( f ) {
						C.crossings( e, f ).forEach( function ( hit ) {
							list.push( C.at( e, hit[ 0 ] ) );
						} );
					} );
				} );
			} );
		} );
		return list;
	}

	/**
	 * Contact entre un côté et un rond : pied sur le côté, direction x, y du pied vers le centre,
	 * et gap, rayon moins distance. null si le point le plus proche est un bout du côté.
	 */
	function contact( e, circle ) {
		var nearest = C.nearest( e, circle );
		if ( nearest.t < 1e-6 || nearest.t > 1 - 1e-6 || nearest.distance < 1e-6 ) {
			return null;
		}
		var foot = C.at( e, nearest.t );
		return {
			foot: foot,
			x: ( circle.x - foot.x ) / nearest.distance,
			y: ( circle.y - foot.y ) / nearest.distance,
			gap: circle.r - nearest.distance,
		};
	}

	/** Amène le rond au contact d'un ou deux côtés par approches successives. null si c'est impossible. */
	function settle( start, targets ) {
		var c = { x: start.x, y: start.y, r: start.r };
		for ( var pass = 0; pass < 20; pass++ ) {
			var touches = targets.map( function ( e ) {
				return contact( e, c );
			} );
			if ( ! touches.every( Boolean ) ) {
				return null;
			}
			if ( touches.every( function ( touch ) { return Math.abs( touch.gap ) < 1e-7; } ) ) {
				return { x: c.x, y: c.y, marks: touches.map( function ( touch ) { return touch.foot; } ) };
			}
			var a = touches[ 0 ];
			var b = touches[ 1 ] || { x: -a.y, y: a.x, gap: 0 }; // Un seul côté : rien ne bouge le long de celui-ci.
			var det = a.x * b.y - a.y * b.x;
			if ( Math.abs( det ) < 0.05 ) {
				return null; // Côtés presque parallèles.
			}
			c.x += ( a.gap * b.y - b.gap * a.y ) / det;
			c.y += ( b.gap * a.x - a.gap * b.x ) / det;
		}
		return null;
	}

	/** Résultat le plus proche de p, à moins de reach. */
	function closest( results, p, reach ) {
		var distance = function ( result ) {
			return Math.hypot( result.x - p.x, result.y - p.y );
		};
		return results.filter( function ( result ) {
			return result && distance( result ) < reach;
		} ).sort( function ( a, b ) {
			return distance( a ) - distance( b );
		} )[ 0 ] || null;
	}
} )( window.MiroirCad = window.MiroirCad || {} );
