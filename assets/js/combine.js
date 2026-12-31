/**
 * Combinaison de deux formes qui se chevauchent. Les arcs et les courbes restent de vraies courbes.
 *
 * Principe : on coupe les côtés des deux formes à chaque croisement, on garde les morceaux utiles
 * selon qu'ils sont dedans ou dehors, puis on les remet bout à bout.
 * Tous les contours ont la matière à leur gauche : extérieurs dans le sens inverse des aiguilles
 * d'une montre, ouvertures dans l'autre sens.
 */
( function ( M ) {
	'use strict';

	var C = M.curves;
	var SAME = 0.002; // Deux points plus proches sont confondus (mm).
	var GRAZE = 0.005; // Angle sous lequel deux côtés se frôlent sans se couper (radians).

	/**
	 * @param {Object} a Forme, voir sketch.js.
	 * @param {Object} b Forme.
	 * @param {string} operation 'union', 'subtract' (a moins b) ou 'intersect'.
	 * @param {boolean} [atContacts] Couper aussi là où un arrondi touche un côté sans le traverser.
	 * @return {Object[]|null} Formes obtenues, éventuellement aucune ; null si le calcul échoue.
	 */
	M.combine = function ( a, b, operation, atContacts ) {
		var sideA = contours( a );
		var sideB = contours( b );
		var kept = pieces( sideA, sideB, function ( place ) {
			return {
				union: place === 'out' || place === 'same',
				subtract: place === 'out' || place === 'opposite',
				intersect: place === 'in' || place === 'same',
			}[ operation ];
		}, atContacts );
		var others = pieces( sideB, sideA, function ( place ) {
			return place === ( operation === 'union' ? 'out' : 'in' );
		}, atContacts );

		var loops = join( kept.concat( operation === 'subtract' ? others.map( C.reverse ) : others ) );
		return loops && toShapes( loops, [ a, b ] );
	};

	/** Les deux formes ont-elles une surface commune ? */
	M.overlap = function ( a, b ) {
		var common = M.combine( a, b, 'intersect' );
		return ! common || common.length > 0;
	};

	/** Contours d'une forme, sous forme de listes de côtés. */
	function contours( shape ) {
		return [ M.sketch.outline( shape ) ].concat( shape.cutouts.map( function ( cutout ) {
			return cutout.points;
		} ), shape.holes.map( function ( hole ) {
			return [ { x: hole.x + hole.r, y: hole.y, bulge: -1 }, { x: hole.x - hole.r, y: hole.y, bulge: -1 } ];
		} ) ).map( C.edges );
	}

	/** Morceaux des côtés de source, coupés par ceux de other, que accepts( position ) garde. */
	function pieces( source, other, accepts, atContacts ) {
		var otherEdges = [].concat.apply( [], other ).map( withBox );
		var polygons = other.map( function ( edges ) {
			return [].concat.apply( [], edges.map( function ( e ) {
				return C.steps( e, 0.002 ).map( function ( t ) {
					var p = C.at( e, t );
					return [ p.x, p.y ];
				} );
			} ) );
		} );
		var result = [];

		[].concat.apply( [], source ).map( withBox ).forEach( function ( item ) {
			var e = item.edge;
			var near = otherEdges.filter( function ( candidate ) {
				return touches( item.box, candidate.box );
			} );
			var cuts = [ 0, 1 ];

			near.forEach( function ( candidate ) {
				var f = candidate.edge;
				C.crossings( e, f ).forEach( function ( hit ) {
					var u = C.direction( e, hit[ 0 ] );
					var v = C.direction( f, hit[ 1 ] );
					// Côtés tangents : les couper donnerait des miettes autour du contact.
					if ( Math.abs( u.x * v.y - u.y * v.x ) > GRAZE ) {
						cuts.push( hit[ 0 ] );
					}
				} );
				if ( atContacts ) {
					cuts = cuts.concat( contacts( e, f ) );
				}
				// Extrémité posée sur le côté : jonction en T ou côtés superposés.
				[ f.a, f.b ].forEach( function ( p ) {
					var closest = C.nearest( e, p );
					if ( closest.distance < SAME ) {
						cuts.push( closest.t );
					}
				} );
			} );

			var gap = SAME / Math.max( C.length( e ), SAME );
			cuts = C.sorted( cuts, gap );
			// Le dernier point du côté prime sur une coupe confondue avec lui.
			cuts[ cuts.length - 1 ] = 1;

			for ( var i = 1; i < cuts.length; i++ ) {
				var part = C.part( e, cuts[ i - 1 ], cuts[ i ] );
				if ( accepts( place( part, near, polygons ) ) ) {
					result.push( part );
				}
			}
		} );
		return result;
	}

	/** Positions sur e où un cercle porteur de e ou de f touche l'autre côté sans le couper. */
	function contacts( e, f ) {
		var found = [];
		[ [ e, f ], [ f, e ] ].forEach( function ( pair ) {
			if ( pair[ 1 ].c1 || ! pair[ 1 ].bulge ) {
				return;
			}
			var p = C.at( pair[ 0 ], C.nearest( pair[ 0 ], C.circle( pair[ 1 ] ) ).t );
			var onE = C.nearest( e, p );
			var onF = C.nearest( f, p );
			var u = C.direction( e, onE.t );
			var v = C.direction( f, onF.t );
			if ( onE.distance < SAME && onF.distance < SAME && Math.abs( u.x * v.y - u.y * v.x ) <= GRAZE ) {
				found.push( onE.t );
			}
		} );
		return found;
	}

	/** Où est ce morceau par rapport à l'autre forme : 'in', 'out', ou posé sur son bord ('same', 'opposite'). */
	function place( part, near, polygons ) {
		// Un point seul sur le bord n'est qu'un contact : on juge alors sur l'autre.
		var spots = [ C.at( part, 0.5 ), C.at( part, 0.3 ) ];
		var free = spots.filter( function ( p ) {
			return near.every( function ( candidate ) {
				return C.nearest( candidate.edge, p ).distance >= SAME;
			} );
		} )[ 0 ];
		for ( var i = 0; ! free && i < near.length; i++ ) {
			var closest = C.nearest( near[ i ].edge, spots[ 0 ] );
			if ( closest.distance < SAME ) {
				var u = C.direction( part, 0.5 );
				var v = C.direction( near[ i ].edge, closest.t );
				return u.x * v.x + u.y * v.y > 0 ? 'same' : 'opposite';
			}
		}
		return polygons.filter( function ( polygon ) {
			return M.isInside( free || spots[ 0 ], polygon );
		} ).length % 2 ? 'in' : 'out';
	}

	/** Remet les morceaux bout à bout. null si un contour ne se ferme pas. */
	function join( list ) {
		var nodes = [];
		var node = function ( p ) {
			for ( var i = 0; i < nodes.length; i++ ) {
				if ( Math.hypot( nodes[ i ].x - p.x, nodes[ i ].y - p.y ) < 2 * SAME ) {
					return i;
				}
			}
			return nodes.push( { x: p.x, y: p.y } ) - 1;
		};
		var rest = list.map( function ( e ) {
			return { edge: e, from: node( e.a ), to: node( e.b ) };
		} ).filter( function ( item ) {
			return item.from !== item.to || C.length( item.edge ) > 4 * SAME;
		} );
		var loops = [];

		while ( rest.length ) {
			var loop = [ rest.shift() ];
			while ( loop[ loop.length - 1 ].to !== loop[ 0 ].from ) {
				var last = loop[ loop.length - 1 ];
				var next = leftmost( last, rest );
				if ( ! next ) {
					return null;
				}
				rest.splice( rest.indexOf( next ), 1 );
				loop.push( next );
			}
			loops.push( loop.map( function ( item ) {
				return Object.assign( {}, item.edge, { a: nodes[ item.from ], b: nodes[ item.to ] } );
			} ) );
		}
		return loops;
	}

	/** Si plusieurs morceaux repartent d'un point, le plus à gauche reste autour de la même matière. */
	function leftmost( last, rest ) {
		// Un peu à l'écart du point : au contact, deux côtés tangents ont la même direction.
		var toward = function ( e, from, sign ) {
			var p = C.at( e, from );
			var q = C.at( e, from + sign * Math.min( 0.25, 0.5 / C.length( e ) ) );
			return { x: ( q.x - p.x ) * sign, y: ( q.y - p.y ) * sign };
		};
		var u = toward( last.edge, 1, -1 );
		var angle = function ( item ) {
			var v = toward( item.edge, 0, 1 );
			return Math.atan2( u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y );
		};
		return rest.filter( function ( item ) {
			return item.from === last.to;
		} ).sort( function ( p, q ) {
			return angle( q ) - angle( p );
		} )[ 0 ];
	}

	/** Range les contours en formes : chaque ouverture va dans la forme qui la contient. */
	function toShapes( loops, sources ) {
		var known = [].concat.apply( [], sources.map( function ( shape ) {
			return shape.points;
		} ) );
		var knownHoles = [].concat.apply( [], sources.map( function ( shape ) {
			return shape.holes;
		} ) );
		var shapes = [];
		var openings = [];

		loops.map( simplify ).forEach( function ( edges ) {
			var circle = asCircle( edges );
			var points = edges.map( function ( e ) {
				var origin = known.filter( function ( p ) {
					return Math.hypot( p.x - e.a.x, p.y - e.a.y ) < 2 * SAME;
				} )[ 0 ] || {};
				return { id: origin.id, x: e.a.x, y: e.a.y, bulge: e.bulge, c1: e.c1, c2: e.c2, smooth: origin.smooth, radius: 0 };
			} );
			var polygon = M.flatten( { outline: points } );
			var area = M.signedArea( polygon );

			if ( Math.abs( area ) < 0.5 ) {
				return; // Miette de calcul.
			}
			if ( area > 0 ) {
				var shape = circle ? M.sketch.round( circle, 2 * circle.r ) : { points: points, holes: [], cutouts: [] };
				shapes.push( { shape: shape, polygon: polygon } );
			} else {
				openings.push( { circle: circle, points: points } );
			}
		} );

		openings.forEach( function ( opening ) {
			var e = C.edge( opening.points, 0 );
			var owner = shapes.filter( function ( item ) {
				// Deux points : l'un d'eux peut toucher le bord.
				return M.isInside( C.at( e, 0.5 ), item.polygon ) || M.isInside( C.at( e, 0.3 ), item.polygon );
			} )[ 0 ];
			if ( ! owner ) {
				return;
			}
			if ( opening.circle ) {
				var c = opening.circle;
				owner.shape.holes.push( knownHoles.filter( function ( hole ) {
					return Math.hypot( hole.x - c.x, hole.y - c.y ) < SAME && Math.abs( hole.r - c.r ) < SAME;
				} )[ 0 ] || { x: c.x, y: c.y, r: c.r } );
			} else {
				owner.shape.cutouts.push( { points: opening.points } );
			}
		} );

		return shapes.map( function ( item ) {
			return item.shape;
		} );
	}

	/** Réunit les côtés qui se prolongent : droites alignées, arcs d'un même cercle. */
	function simplify( edges ) {
		var result = edges.slice();
		for ( var i = 0; i < result.length && result.length > 2; ) {
			var j = ( i + 1 ) % result.length;
			var merged = merge( result[ i ], result[ j ] );
			if ( merged ) {
				result[ i ] = merged;
				result.splice( j, 1 );
				i = 0;
			} else {
				i++;
			}
		}
		return result;
	}

	function merge( e, f ) {
		if ( C.isStraight( e ) && C.isStraight( f ) ) {
			var u = C.direction( e, 0.5 );
			var v = C.direction( f, 0.5 );
			return u.x * v.x + u.y * v.y > 0 && Math.abs( u.x * v.y - u.y * v.x ) < 1e-6 ? { a: e.a, b: f.b, bulge: 0 } : null;
		}
		if ( e.c1 || f.c1 || ! e.bulge || ! f.bulge || e.bulge * f.bulge < 0 ) {
			return null;
		}
		var c = C.circle( e );
		var d = C.circle( f );
		var sweep = c.sweep + d.sweep;
		// Au-delà du demi-cercle, bulge devient imprécis : on garde deux arcs.
		return Math.hypot( c.x - d.x, c.y - d.y ) < 2 * SAME && Math.abs( c.r - d.r ) < 2 * SAME && Math.abs( sweep ) < Math.PI + 1e-6 ?
			{ a: e.a, b: f.b, bulge: Math.tan( sweep / 4 ) } : null;
	}

	/** Cercle complet, sinon null. */
	function asCircle( edges ) {
		if ( edges.some( function ( e ) { return e.c1 || ! e.bulge; } ) ) {
			return null;
		}
		var circles = edges.map( C.circle );
		var c = circles[ 0 ];
		var sweep = circles.reduce( function ( sum, d ) { return sum + d.sweep; }, 0 );
		return Math.abs( Math.abs( sweep ) - 2 * Math.PI ) < 1e-3 && circles.every( function ( d ) {
			return Math.hypot( c.x - d.x, c.y - d.y ) < 2 * SAME && Math.abs( c.r - d.r ) < 2 * SAME;
		} ) ? { x: tidy( c.x ), y: tidy( c.y ), r: tidy( c.r ) } : null;
	}

	function tidy( value ) {
		return Math.round( value * 1e4 ) / 1e4;
	}

	function withBox( e ) {
		var points = C.steps( e, 0.1 ).concat( 1 ).map( function ( t ) { return C.at( e, t ); } );
		var xs = points.map( function ( p ) { return p.x; } );
		var ys = points.map( function ( p ) { return p.y; } );
		return { edge: e, box: [ Math.min.apply( null, xs ), Math.min.apply( null, ys ), Math.max.apply( null, xs ), Math.max.apply( null, ys ) ] };
	}

	function touches( a, b ) {
		return a[ 0 ] <= b[ 2 ] + SAME && b[ 0 ] <= a[ 2 ] + SAME && a[ 1 ] <= b[ 3 ] + SAME && b[ 1 ] <= a[ 3 ] + SAME;
	}
} )( window.MiroirCad = window.MiroirCad || {} );
