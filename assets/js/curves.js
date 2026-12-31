/**
 * Calculs sur un côté : segment droit, arc de cercle ou courbe de Bézier.
 *
 * Côté : { a, b, bulge, c1, c2 }.
 *   a, b   : extrémités { x, y }.
 *   bulge  : arc si non nul, tan(angle / 4) (convention DXF).
 *   c1, c2 : points de contrôle d'une courbe de Bézier cubique, prioritaires sur bulge.
 * Une position t le long du côté va de 0 (en a) à 1 (en b).
 */
( function ( M ) {
	'use strict';

	var C = M.curves = {};

	/** Côté qui part du point i d'un contour. */
	C.edge = function ( points, i ) {
		var p = points[ i ];
		return { a: p, b: points[ ( i + 1 ) % points.length ], bulge: p.bulge || 0, c1: p.c1, c2: p.c2 };
	};

	C.edges = function ( points ) {
		return points.map( function ( p, i ) {
			return C.edge( points, i );
		} );
	};

	C.isStraight = function ( e ) {
		return ! e.c1 && ! e.bulge;
	};

	/** Cercle porteur d'un arc. */
	C.circle = function ( e ) {
		var k = ( 1 - e.bulge * e.bulge ) / ( 4 * e.bulge );
		var x = ( e.a.x + e.b.x ) / 2 - ( e.b.y - e.a.y ) * k;
		var y = ( e.a.y + e.b.y ) / 2 + ( e.b.x - e.a.x ) * k;
		return { x: x, y: y, r: Math.hypot( e.a.x - x, e.a.y - y ), start: Math.atan2( e.a.y - y, e.a.x - x ), sweep: 4 * Math.atan( e.bulge ) };
	};

	C.at = function ( e, t ) {
		if ( e.c1 ) {
			var s = 1 - t;
			var w = [ s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t ];
			return {
				x: w[ 0 ] * e.a.x + w[ 1 ] * e.c1.x + w[ 2 ] * e.c2.x + w[ 3 ] * e.b.x,
				y: w[ 0 ] * e.a.y + w[ 1 ] * e.c1.y + w[ 2 ] * e.c2.y + w[ 3 ] * e.b.y,
			};
		}
		if ( e.bulge ) {
			var c = C.circle( e );
			var angle = c.start + c.sweep * t;
			return { x: c.x + c.r * Math.cos( angle ), y: c.y + c.r * Math.sin( angle ) };
		}
		return mix( e.a, e.b, t );
	};

	/** Direction au point t, de longueur 1. */
	C.direction = function ( e, t ) {
		var p = C.at( e, Math.max( 0, t - 1e-4 ) );
		var q = C.at( e, Math.min( 1, t + 1e-4 ) );
		var length = Math.hypot( q.x - p.x, q.y - p.y ) || 1;
		return { x: ( q.x - p.x ) / length, y: ( q.y - p.y ) / length };
	};

	/** Morceau du côté entre t0 et t1, de même nature. */
	C.part = function ( e, t0, t1 ) {
		var result = { a: C.at( e, t0 ), b: C.at( e, t1 ), bulge: 0 };
		if ( e.c1 ) {
			result.c1 = blossom( e, t0, t0, t1 );
			result.c2 = blossom( e, t0, t1, t1 );
		} else if ( e.bulge ) {
			result.bulge = Math.tan( Math.atan( e.bulge ) * ( t1 - t0 ) );
		}
		return result;
	};

	C.reverse = function ( e ) {
		return { a: e.b, b: e.a, bulge: -e.bulge || 0, c1: e.c2, c2: e.c1 };
	};

	/**
	 * Positions qui découpent le côté en segments, la dernière exclue.
	 * Les points extrêmes en x et en y y figurent toujours, pour un encombrement exact.
	 *
	 * @param {number} tolerance Écart maximal entre la courbe et les segments (mm).
	 */
	C.steps = function ( e, tolerance ) {
		if ( C.isStraight( e ) ) {
			return [ 0 ];
		}

		var count, extremes;
		if ( e.c1 ) {
			var bend = Math.max(
				Math.hypot( e.a.x - 2 * e.c1.x + e.c2.x, e.a.y - 2 * e.c1.y + e.c2.y ),
				Math.hypot( e.c1.x - 2 * e.c2.x + e.b.x, e.c1.y - 2 * e.c2.y + e.b.y )
			);
			count = Math.max( 4, Math.ceil( Math.sqrt( 0.75 * bend / tolerance ) ) );
			extremes = flatSpots( e, 'x' ).concat( flatSpots( e, 'y' ) );
		} else {
			var c = C.circle( e );
			count = Math.max( 4, Math.ceil( Math.abs( c.sweep ) / ( 2 * Math.acos( Math.max( 0.5, 1 - tolerance / c.r ) ) ) ) );
			extremes = [];
			for ( var quarter = -8; quarter <= 8; quarter++ ) {
				extremes.push( ( quarter * Math.PI / 2 - c.start ) / c.sweep );
			}
		}

		var steps = [];
		for ( var i = 0; i < count; i++ ) {
			steps.push( i / count );
		}
		return C.sorted( steps.concat( extremes.filter( function ( t ) {
			return t > 1e-9 && t < 1 - 1e-9;
		} ) ), 1e-9 );
	};

	/** Trie des positions et retire celles qui se confondent. */
	C.sorted = function ( list, gap ) {
		return list.slice().sort( function ( a, b ) {
			return a - b;
		} ).filter( function ( t, i, all ) {
			return ! i || t - all[ i - 1 ] > gap;
		} );
	};

	C.length = function ( e ) {
		if ( e.bulge && ! e.c1 ) {
			var c = C.circle( e );
			return c.r * Math.abs( c.sweep );
		}
		var points = C.steps( e, 0.01 ).concat( 1 ).map( function ( t ) {
			return C.at( e, t );
		} );
		return points.slice( 1 ).reduce( function ( sum, p, i ) {
			return sum + Math.hypot( p.x - points[ i ].x, p.y - points[ i ].y );
		}, 0 );
	};

	/** Remplace une courbe de Bézier par des arcs qui s'en écartent d'au plus tolerance mm. */
	C.toArcs = function ( e, tolerance, depth ) {
		if ( ! e.c1 ) {
			return [ e ];
		}
		var m = C.at( e, 0.5 );
		var ux = m.x - e.a.x, uy = m.y - e.a.y, vx = e.b.x - m.x, vy = e.b.y - m.y;
		// Arc passant par les deux bouts et le milieu.
		var arc = { a: e.a, b: e.b, bulge: Math.tan( Math.atan2( ux * vy - uy * vx, ux * vx + uy * vy ) / 2 ) };
		if ( Math.abs( arc.bulge ) < 1e-7 ) {
			arc.bulge = 0;
		}
		var fits = Math.abs( arc.bulge ) < 0.5 && [ 0.125, 0.25, 0.375, 0.625, 0.75, 0.875 ].every( function ( t ) {
			return C.nearest( arc, C.at( e, t ) ).distance < tolerance;
		} );
		return fits || depth > 9 ? [ arc ] :
			C.toArcs( C.part( e, 0, 0.5 ), tolerance, ( depth || 0 ) + 1 ).concat( C.toArcs( C.part( e, 0.5, 1 ), tolerance, ( depth || 0 ) + 1 ) );
	};

	/** Position du point du côté le plus proche de p : { t, distance }. */
	C.nearest = function ( e, p ) {
		var distance = function ( t ) {
			var q = C.at( e, t );
			return Math.hypot( q.x - p.x, q.y - p.y );
		};
		var candidates = [ 0, 1 ];

		if ( C.isStraight( e ) ) {
			var dx = e.b.x - e.a.x;
			var dy = e.b.y - e.a.y;
			candidates.push( ( ( p.x - e.a.x ) * dx + ( p.y - e.a.y ) * dy ) / ( dx * dx + dy * dy || 1 ) );
		} else if ( e.c1 ) {
			var best = 0;
			for ( var i = 1; i <= 100; i++ ) {
				best = distance( i / 100 ) < distance( best ) ? i / 100 : best;
			}
			for ( var step = 0.005; step > 1e-10; step /= 2 ) {
				best = [ best - step, best, best + step ].filter( isOn ).sort( function ( t, u ) {
					return distance( t ) - distance( u );
				} )[ 0 ];
			}
			candidates.push( best );
		} else {
			var c = C.circle( e );
			var angle = Math.atan2( p.y - c.y, p.x - c.x );
			[ -2, -1, 0, 1, 2 ].forEach( function ( turn ) {
				candidates.push( ( angle + turn * 2 * Math.PI - c.start ) / c.sweep );
			} );
		}

		return candidates.filter( isOn ).map( function ( t ) {
			return { t: t, distance: distance( t ) };
		} ).sort( function ( u, v ) {
			return u.distance - v.distance;
		} )[ 0 ];
	};

	/** Croisements de deux côtés : couples [ position sur e, position sur f ]. */
	C.crossings = function ( e, f ) {
		var result = [];
		var stepsE = C.steps( e, 0.02 ).concat( 1 );
		var stepsF = C.steps( f, 0.02 ).concat( 1 );
		var pointsE = stepsE.map( function ( t ) { return C.at( e, t ); } );
		var pointsF = stepsF.map( function ( t ) { return C.at( f, t ); } );

		for ( var i = 1; i < pointsE.length; i++ ) {
			for ( var j = 1; j < pointsF.length; j++ ) {
				var hit = crossSegments( pointsE[ i - 1 ], pointsE[ i ], pointsF[ j - 1 ], pointsF[ j ] );
				if ( hit ) {
					var refined = refine( e, f,
						stepsE[ i - 1 ] + hit[ 0 ] * ( stepsE[ i ] - stepsE[ i - 1 ] ),
						stepsF[ j - 1 ] + hit[ 1 ] * ( stepsF[ j ] - stepsF[ j - 1 ] )
					);
					if ( refined ) {
						result.push( refined );
					}
				}
			}
		}
		return result;
	};

	/** Passe de l'intersection des segments à celle des vraies courbes (méthode de Newton). */
	function refine( e, f, t, u ) {
		var h = 1e-6;
		for ( var pass = 0; pass < 12; pass++ ) {
			var p = C.at( e, t );
			var q = C.at( f, u );
			var gap = { x: q.x - p.x, y: q.y - p.y };
			if ( Math.hypot( gap.x, gap.y ) < 1e-9 ) {
				break;
			}
			var p1 = C.at( e, t + h );
			var q1 = C.at( f, u + h );
			var de = { x: ( p1.x - p.x ) / h, y: ( p1.y - p.y ) / h };
			var df = { x: ( q1.x - q.x ) / h, y: ( q1.y - q.y ) / h };
			var det = de.y * df.x - de.x * df.y;
			if ( Math.abs( det ) < 1e-9 ) {
				break;
			}
			t += ( gap.y * df.x - gap.x * df.y ) / det;
			u += ( gap.y * de.x - gap.x * de.y ) / det;
		}
		var end = C.at( e, t );
		var other = C.at( f, u );
		return t > -1e-6 && t < 1 + 1e-6 && u > -1e-6 && u < 1 + 1e-6 && Math.hypot( end.x - other.x, end.y - other.y ) < 1e-5 ?
			[ Math.max( 0, Math.min( 1, t ) ), Math.max( 0, Math.min( 1, u ) ) ] : null;
	}

	function crossSegments( a, b, c, d ) {
		var rx = b.x - a.x;
		var ry = b.y - a.y;
		var sx = d.x - c.x;
		var sy = d.y - c.y;
		var det = rx * sy - ry * sx;
		if ( Math.abs( det ) < 1e-12 ) {
			return null;
		}
		var t = ( ( c.x - a.x ) * sy - ( c.y - a.y ) * sx ) / det;
		var u = ( ( c.x - a.x ) * ry - ( c.y - a.y ) * rx ) / det;
		return t >= -1e-6 && t <= 1 + 1e-6 && u >= -1e-6 && u <= 1 + 1e-6 ? [ t, u ] : null;
	}

	/** Positions où une courbe de Bézier est horizontale ou verticale. */
	function flatSpots( e, axis ) {
		var a = -e.a[ axis ] + 3 * e.c1[ axis ] - 3 * e.c2[ axis ] + e.b[ axis ];
		var b = 2 * ( e.a[ axis ] - 2 * e.c1[ axis ] + e.c2[ axis ] );
		var c = e.c1[ axis ] - e.a[ axis ];
		if ( Math.abs( a ) < 1e-9 ) {
			return Math.abs( b ) < 1e-9 ? [] : [ -c / b ];
		}
		var root = b * b - 4 * a * c;
		return root < 0 ? [] : [ ( -b + Math.sqrt( root ) ) / ( 2 * a ), ( -b - Math.sqrt( root ) ) / ( 2 * a ) ];
	}

	/** Forme polaire de la courbe : donne les points de contrôle d'un morceau. */
	function blossom( e, t, u, v ) {
		var ab = mix( e.a, e.c1, t );
		var bc = mix( e.c1, e.c2, t );
		var cd = mix( e.c2, e.b, t );
		return mix( mix( ab, bc, u ), mix( bc, cd, u ), v );
	}

	function mix( p, q, t ) {
		return { x: p.x + ( q.x - p.x ) * t, y: p.y + ( q.y - p.y ) * t };
	}

	function isOn( t ) {
		return t >= 0 && t <= 1;
	}
} )( window.MiroirCad = window.MiroirCad || {} );
