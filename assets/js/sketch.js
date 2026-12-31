/**
 * Dessin libre : opérations sur des formes modifiables, sans rien afficher.
 *
 * Forme  : { points, holes, cutouts, round }, en mm, axe Y vers le haut.
 *   points  : [ { id, x, y, bulge, c1, c2, radius, smooth } ]. Le côté i va du point i au suivant.
 *             bulge le courbe en arc ; c1 et c2 en font une courbe de Bézier (voir curves.js).
 *             radius arrondit le coin ; smooth garde les deux poignées d'une courbe alignées.
 *   holes   : trous [ { id, x, y, r } ].
 *   cutouts : ouvertures [ { points } ] laissées par une découpe.
 *   round   : true pour un rond, deux points opposés reliés par deux demi-cercles.
 *
 * Dessin : la forme choisie, avec en plus { others, measures, sheet }.
 *   others   : les autres formes. S.activate() en fait passer une au premier plan.
 *   measures : cotes, voir measures.js.
 *   sheet    : calque { width, height }, 0,0 étant son coin bas gauche. Il n'est pas exporté.
 *
 * Chaque opération renvoie un nouveau dessin, ce qui rend l'annulation immédiate.
 */
( function ( M ) {
	'use strict';

	var C = M.curves;
	var S = M.sketch = {};

	/** Forme à partir de points [ x, y, bulge ], laissée à sa place. */
	S.shape = function ( points ) {
		return {
			points: points.map( function ( p ) {
				return { x: p[ 0 ], y: p[ 1 ], bulge: p[ 2 ] || 0, radius: 0 };
			} ),
			holes: [],
			cutouts: [],
			measures: [],
		};
	};

	/** Idem, ramenée en 0,0. */
	S.create = function ( points ) {
		return S.normalise( S.shape( points ) );
	};

	// ---- Plusieurs formes -----------------------------------------------------------------------

	/** Toutes les formes du dessin, la forme choisie en premier. Aucune si le calque est vide. */
	S.shapes = function ( sketch ) {
		return ( sketch.points.length ? [ sketch ] : [] ).concat( sketch.others || [] );
	};

	/** Remplace les formes du dessin ; la première devient la forme choisie. */
	S.withShapes = function ( sketch, shapes ) {
		var only = S.clone( shapes ).map( function ( shape ) {
			return { points: shape.points, holes: shape.holes, cutouts: shape.cutouts || [], round: !! shape.round };
		} );
		var first = only.shift() || { points: [], holes: [], cutouts: [], round: false };
		return Object.assign( S.clone( sketch ), first, { others: only } );
	};

	/** Ajoute une forme et la choisit. */
	S.add = function ( sketch, shape ) {
		var added = S.clone( shape );
		added.points.concat( added.holes ).forEach( function ( item ) {
			delete item.id; // Les numéros déjà pris servent aux cotes.
		} );
		return S.withShapes( sketch, [ added ].concat( S.shapes( sketch ) ) );
	};

	/** Choisit la forme others[ index ]. */
	S.activate = function ( sketch, index ) {
		var shapes = S.shapes( sketch );
		var chosen = shapes.splice( shapes.length - sketch.others.length + index, 1 );
		return S.withShapes( sketch, chosen.concat( shapes ) );
	};

	/** Retire la forme choisie. */
	S.removeShape = function ( sketch ) {
		return S.withShapes( sketch, sketch.others || [] );
	};

	/** Formes que la forme choisie recouvre au moins en partie. */
	S.overlapped = function ( sketch ) {
		return S.isCrossed( sketch ) ? [] : ( sketch.others || [] ).filter( function ( other ) {
			return ! S.isCrossed( other ) && M.overlap( sketch, other );
		} );
	};

	/**
	 * Découpe les formes recouvertes par la forme choisie ; si elle les contient, ce sont elles qui la percent.
	 *
	 * @param {string} operation 'subtract' : garder l'extérieur ; 'intersect' : l'intérieur ; 'union' : tout réunir.
	 * @return {Object|null} Nouveau dessin ; null s'il ne resterait rien ou si le calcul échoue.
	 */
	S.cut = function ( sketch, operation ) {
		var targets = S.overlapped( sketch );
		var untouched = ( sketch.others || [] ).filter( function ( other ) {
			return targets.indexOf( other ) === -1;
		} );
		var results = operation === 'union' ? targets.reduce( function ( merged, target ) {
			return merged && M.combine( merged[ 0 ], target, 'union' );
		}, [ sketch ] ) : targets.reduce( function ( list, target ) {
			var pieces = list && M.combine( target, sketch, operation );
			return pieces && list.concat( pieces );
		}, [] );
		if ( operation === 'subtract' && results && ! results.length ) {
			// La forme choisie contient entièrement les autres : ce sont elles qui la percent.
			results = targets.reduce( function ( list, target ) {
				return list && list.reduce( function ( rest, piece ) {
					var pieces = rest && M.combine( piece, target, 'subtract' );
					return pieces && rest.concat( pieces );
				}, [] );
			}, [ sketch ] );
		}
		return targets.length && results && results.length ? S.withShapes( sketch, results.concat( untouched ) ) : null;
	};

	/**
	 * Enlève le morceau de la forme choisie visé par p, jusqu'aux formes qui la croisent ou la touchent,
	 * et réunit le reste avec elles. Les formes qui ne bordent pas ce morceau restent telles quelles.
	 *
	 * @param {Object} p Point dans le morceau ou sur son bord.
	 * @return {Object|null} Nouveau dessin ; null si p n'est pas dans un morceau séparé, ou s'il ne resterait rien.
	 */
	S.trim = function ( sketch, p ) {
		var targets = S.overlapped( sketch );
		var isOnEdge = function ( shape, q ) {
			return C.edges( S.outline( shape ) ).some( function ( e ) {
				return C.nearest( e, q ).distance < 0.01;
			} );
		};
		var isAt = function ( shape ) {
			return M.isInside( p, M.flatten( { outline: S.outline( shape ) } ) ) || isOnEdge( shape, p );
		};
		var piece = targets.reduce( function ( rest, target ) {
			return rest && ( M.combine( rest, target, 'subtract', true ) || [] ).filter( isAt )[ 0 ];
		}, sketch );
		if ( ! targets.length || ! piece ) {
			return null;
		}
		var bordering = targets.filter( function ( target ) {
			return piece.points.some( function ( q ) {
				return isOnEdge( target, q );
			} );
		} );
		var whole = S.cut( S.withShapes( sketch, [ sketch ].concat( bordering ) ), 'union' );
		var left = whole && M.combine( whole, piece, 'subtract' );
		return left && left.length ? S.withShapes( sketch, left.concat( sketch.others.filter( function ( other ) {
			return bordering.indexOf( other ) === -1;
		} ) ) ) : null;
	};

	/**
	 * Copie un trou plusieurs fois en ligne. La dernière copie est le dernier trou.
	 *
	 * @param {string} axis    'x' ou 'y'.
	 * @param {number} count   Nombre de copies, l'original en plus.
	 * @param {number} spacing Distance de centre à centre, négative vers la gauche ou le bas.
	 * @return {Object|null} null si une copie sort du verre ou touche un autre trou.
	 */
	S.copyHole = function ( sketch, index, axis, count, spacing ) {
		var next = S.clone( sketch );
		for ( var k = 1; k <= count; k++ ) {
			var copy = Object.assign( {}, sketch.holes[ index ] );
			delete copy.id; // Le numéro d'origine sert aux cotes.
			copy[ axis ] = clean( copy[ axis ] + k * spacing );
			if ( ! fits( next, copy ) ) {
				return null;
			}
			next.holes.push( copy );
		}
		return next;
	};

	/** Le trou tient-il dans la forme, sans toucher un autre trou ? */
	function fits( sketch, hole ) {
		return M.isInside( hole, M.flatten( { outline: S.outline( sketch ) } ) ) &&
			! sketch.holes.some( function ( other ) { return Math.hypot( other.x - hole.x, other.y - hole.y ) < other.r + hole.r; } ) &&
			! S.isHoleCrossing( Object.assign( {}, sketch, { holes: [ hole ] } ), 0 );
	}

	/** Le trou dépasse-t-il de la forme choisie ? */
	S.isHoleCrossing = function ( sketch, index ) {
		return M.crossesEdge( sketch.holes[ index ], { outline: S.outline( sketch ), cutouts: sketch.cutouts.map( function ( cutout ) {
			return cutout.points;
		} ) } );
	};

	/** Fond un trou qui dépasse dans le contour. operation : 'union' ou 'subtract'. Même retour que S.cut(). */
	S.cutHole = function ( sketch, index, operation ) {
		var base = S.clone( sketch );
		var hole = base.holes.splice( index, 1 )[ 0 ];
		var pieces = M.combine( base, S.round( hole, hole.r * 2 ), operation );
		return pieces && pieces.length ? S.withShapes( sketch, pieces.concat( sketch.others || [] ) ) : null;
	};

	/** Le contour repasse-t-il sur lui-même ? */
	S.isCrossed = function ( shape ) {
		return crosses( M.flatten( { outline: S.outline( shape ) } ) );
	};

	// ---- Une forme ------------------------------------------------------------------------------

	/** Centre et rayon d'un rond. */
	S.circle = function ( sketch ) {
		var a = sketch.points[ 0 ];
		var b = sketch.points[ 1 ];
		return { x: ( a.x + b.x ) / 2, y: ( a.y + b.y ) / 2, r: Math.hypot( b.x - a.x, b.y - a.y ) / 2 };
	};

	/** Change le diamètre d'un rond autour de son centre : les trous gardent leur place par rapport à lui. */
	S.setDiameter = function ( sketch, diameter ) {
		var next = S.clone( sketch );
		var c = S.circle( sketch );
		next.points[ 0 ].x = c.x - diameter / 2;
		next.points[ 1 ].x = c.x + diameter / 2;
		next.points[ 0 ].y = next.points[ 1 ].y = c.y;
		return next;
	};

	/** Transforme un rond en contour libre : quatre points reliés par des quarts de cercle. */
	S.freeRound = function ( sketch ) {
		var c = S.circle( sketch );
		var bulge = Math.tan( Math.PI / 8 );
		var next = S.create( [
			[ c.x - c.r, c.y, bulge ], [ c.x, c.y - c.r, bulge ], [ c.x + c.r, c.y, bulge ], [ c.x, c.y + c.r, bulge ],
		] );
		next = S.move( next, c.x - c.r, c.y - c.r ); // create() ramène en 0,0.
		// On garde le calque, les trous et les cotes, y compris celles prises sur le diamètre.
		next.points[ 0 ].id = sketch.points[ 0 ].id;
		next.points[ 2 ].id = sketch.points[ 1 ].id;
		return Object.assign( S.clone( sketch ), { round: false, points: next.points } );
	};

	S.clone = function ( sketch ) {
		return JSON.parse( JSON.stringify( sketch ) );
	};

	/** Côté i : extrémités, distance entre elles, direction, normale et hauteur d'arrondi (positive vers l'extérieur). */
	S.side = function ( sketch, i ) {
		var a = sketch.points[ i ];
		var b = sketch.points[ ( i + 1 ) % sketch.points.length ];
		var length = Math.hypot( b.x - a.x, b.y - a.y );
		var ux = length ? ( b.x - a.x ) / length : 1;
		var uy = length ? ( b.y - a.y ) / length : 0;
		var edge = C.edge( sketch.points, i );
		var rise = a.c1 ? 0 : a.bulge * length / 2;
		var middle = C.at( edge, 0.5 );
		var direction = a.c1 ? C.direction( edge, 0.5 ) : { x: ux, y: uy };
		return {
			a: a, b: b, length: length, ux: ux, uy: uy,
			nx: uy, ny: -ux, // Vers l'extérieur, le contour tournant dans le sens inverse des aiguilles.
			rise: rise,
			isCurve: !! a.c1,
			isStraight: ! a.c1 && ! rise,
			edge: edge,
			middle: middle,
			out: { x: direction.y, y: -direction.x }, // Vers l'extérieur, au milieu du côté.
		};
	};

	/** Le contour tourne-t-il à l'envers (dans le sens des aiguilles d'une montre) ? */
	S.isReversed = function ( sketch ) {
		return M.signedArea( M.flatten( { outline: sketch.points } ) ) < 0;
	};

	/**
	 * À appeler après chaque modification : remet les contours dans le bon sens de rotation, numérote
	 * les nouveaux éléments et retire les cotes qui n'ont plus de sens.
	 */
	S.tidy = function ( sketch ) {
		var next = S.clone( sketch );
		var shapes = S.shapes( next );
		var items = [].concat.apply( [], shapes.map( function ( shape ) {
			return shape.points.concat( shape.holes );
		} ) );
		var last = items.reduce( function ( max, item ) {
			return Math.max( max, item.id || 0 );
		}, 0 );
		var seen = {};

		items.forEach( function ( item ) {
			item.id = item.id && ! seen[ item.id ] ? item.id : ++last;
			seen[ item.id ] = true;
		} );

		shapes.filter( S.isReversed ).forEach( function ( shape ) {
			var count = shape.points.length;
			shape.points = shape.points.map( function ( p, i ) {
				// Le côté qui part de ce point est maintenant celui qui y arrivait.
				var before = shape.points[ ( i + count - 1 ) % count ];
				return { id: p.id, x: p.x, y: p.y, radius: p.radius, smooth: p.smooth, bulge: -before.bulge || 0, c1: before.c2, c2: before.c1 };
			} ).reverse();
		} );

		next.measures = ( next.measures || [] ).filter( function ( measure ) {
			return M.measures.resolve( next, measure );
		} );
		return next;
	};

	/** Dessin rangé, avec le bord gauche et le bord bas de l'ensemble en 0. */
	S.normalise = function ( sketch ) {
		var next = S.tidy( sketch );
		// Mesuré coins arrondis compris : les distances partent du bord réel du verre.
		var b = S.boundsAll( next );
		return S.moveAll( next, -b.minX, -b.minY );
	};

	/** Déplace la forme choisie. */
	S.move = function ( sketch, dx, dy ) {
		var next = S.clone( sketch );
		shift( next, dx, dy );
		return next;
	};

	/** Déplace toutes les formes. */
	S.moveAll = function ( sketch, dx, dy ) {
		var next = S.clone( sketch );
		S.shapes( next ).forEach( function ( shape ) {
			shift( shape, dx, dy );
		} );
		return next;
	};

	S.moveCutout = function ( sketch, index, dx, dy ) {
		var next = S.clone( sketch );
		shift( { points: next.cutouts[ index ].points, holes: [] }, dx, dy );
		return next;
	};

	function shift( shape, dx, dy ) {
		var lists = [ shape.points, shape.holes ].concat( ( shape.cutouts || [] ).map( function ( cutout ) {
			return cutout.points;
		} ) );
		[].concat.apply( [], lists ).forEach( function ( p ) {
			[ p, p.c1, p.c2 ].filter( Boolean ).forEach( function ( q ) {
				q.x = clean( q.x + dx );
				q.y = clean( q.y + dy );
			} );
		} );
	}

	/** Encombrement de la forme choisie sur le calque, coins arrondis compris. */
	S.bounds = function ( sketch ) {
		return M.bounds( { outline: S.outline( sketch ) } );
	};

	/**
	 * Bords les plus proches d'une zone, dans l'encombrement b du verre.
	 *
	 * @param {Object} zone { minX, minY, maxX, maxY }, réduite à un point pour le centre d'un trou.
	 * @return {Object} { isRight, isTop }
	 */
	S.nearestEdges = function ( zone, b ) {
		return { isRight: b.maxX - zone.maxX < zone.minX - b.minX - 1e-6, isTop: b.maxY - zone.maxY < zone.minY - b.minY - 1e-6 };
	};

	/** Encombrement de tout le dessin. */
	S.boundsAll = function ( sketch ) {
		return M.bounds( { shapes: S.shapes( sketch ).map( function ( shape ) {
			return { outline: S.outline( shape ) };
		} ) } );
	};

	/** Pose le dessin au centre d'un calque, sur un multiple de 10 mm. */
	S.placeOn = function ( sketch, sheet ) {
		var b = S.boundsAll( sketch );
		var center = function ( size, min, max ) {
			return Math.round( ( size - max + min ) / 20 ) * 10 - min;
		};
		return Object.assign( S.moveAll( sketch, center( sheet.width, b.minX, b.maxX ), center( sheet.height, b.minY, b.maxY ) ), { sheet: sheet } );
	};

	/**
	 * Agrandit le calque des seuls côtés où le dessin en sort, avec une marge.
	 * Le coin bas gauche du calque reste en 0,0 : le dessin est décalé s'il en sort par là.
	 *
	 * @return {Object} { sketch, dx, dy } : dessin et décalage appliqué (mm).
	 */
	S.growSheet = function ( sketch ) {
		var b = S.boundsAll( sketch );
		var grow = function ( size, min, max ) {
			if ( ! S.shapes( sketch ).length || ( min >= -0.001 && max <= size + 0.001 ) ) {
				return { size: size, shift: 0 };
			}
			var hundreds = function ( value ) { return Math.ceil( ( value + 100 ) / 100 - 1e-6 ) * 100; };
			var before = min < -0.001 ? hundreds( -min ) : 0;
			var wanted = before + ( max > size + 0.001 ? hundreds( max ) : size );
			var limited = Math.min( wanted, Math.max( size, M.config.maxSheet ) );
			// À la taille maximale, on rogne la marge avant de laisser dépasser.
			return { size: limited, shift: Math.max( Math.min( before, limited - max ), Math.min( before, -min ), 0 ) };
		};
		var x = grow( sketch.sheet.width, b.minX, b.maxX );
		var y = grow( sketch.sheet.height, b.minY, b.maxY );
		var next = x.shift || y.shift ? S.moveAll( sketch, x.shift, y.shift ) : S.clone( sketch );
		next.sheet = { width: x.size, height: y.size };
		return { sketch: next, dx: x.shift, dy: y.shift };
	};

	/** Rectangle entre deux coins opposés. */
	S.rectangle = function ( a, b ) {
		var x = Math.min( a.x, b.x );
		var y = Math.min( a.y, b.y );
		var w = Math.abs( a.x - b.x );
		var h = Math.abs( a.y - b.y );
		return S.move( S.create( [ [ 0, 0 ], [ w, 0 ], [ w, h ], [ 0, h ] ] ), x, y );
	};

	/** Rond défini par son centre et son diamètre. */
	S.round = function ( center, diameter ) {
		var r = diameter / 2;
		return Object.assign( S.shape( [ [ center.x - r, center.y, 1 ], [ center.x + r, center.y, 1 ] ] ), { round: true } );
	};

	/** Déplace un point avec les poignées de courbe qui s'y rattachent. */
	S.movePoint = function ( sketch, i, x, y ) {
		var next = S.clone( sketch );
		shiftPoint( next, i, x - next.points[ i ].x, y - next.points[ i ].y );
		return next;
	};

	function shiftPoint( shape, i, dx, dy ) {
		var p = shape.points[ i ];
		var before = shape.points[ ( i + shape.points.length - 1 ) % shape.points.length ];
		[ p, p.c1, before.c2 ].filter( Boolean ).forEach( function ( q ) {
			q.x += dx;
			q.y += dy;
		} );
	}

	/** Déplace un côté parallèlement à lui-même. */
	S.moveSide = function ( sketch, i, distance ) {
		var next = S.clone( sketch );
		var side = S.side( next, i );
		shiftPoint( next, i, side.nx * distance, side.ny * distance );
		shiftPoint( next, ( i + 1 ) % next.points.length, side.nx * distance, side.ny * distance );
		return next;
	};

	/**
	 * Change la longueur d'un côté. Les côtés suivants à angle droit sont entraînés :
	 * élargir un rectangle donne un rectangle.
	 */
	S.setLength = function ( sketch, i, length ) {
		var next = S.clone( sketch );
		var side = S.side( next, i );
		var delta = length - side.length;
		var count = next.points.length;

		for ( var k = 1; k < count; k++ ) {
			var current = ( i + k ) % count;
			var following = S.side( next, current ); // Mesuré avant de déplacer le point.
			shiftPoint( next, current, side.ux * delta, side.uy * delta );
			if ( Math.abs( following.ux * side.ux + following.uy * side.uy ) > 0.001 ) {
				break;
			}
		}
		return next;
	};

	/** Courbe un côté. rise : hauteur de l'arrondi, positive vers l'extérieur, limitée au demi-cercle. */
	S.setRise = function ( sketch, i, rise ) {
		var next = S.clone( sketch );
		var side = S.side( next, i );
		delete side.a.c1;
		delete side.a.c2;
		side.a.bulge = side.length ? Math.max( -1, Math.min( 1, 2 * rise / side.length ) ) : 0;
		if ( side.a.bulge ) {
			side.a.radius = side.b.radius = 0; // Un coin ne s'arrondit qu'entre deux côtés droits.
		}
		return next;
	};

	/** Transforme un côté en courbe de Bézier, bombée vers l'extérieur. */
	S.setCurve = function ( sketch, i ) {
		var next = S.clone( sketch );
		var side = S.side( next, i );
		var control = function ( t ) {
			var p = C.at( side.edge, t );
			var push = side.isStraight ? side.length / 5 : side.rise / 3;
			return { x: clean( p.x + side.nx * push ), y: clean( p.y + side.ny * push ) };
		};
		side.a.c1 = control( 1 / 3 );
		side.a.c2 = control( 2 / 3 );
		side.a.bulge = 0;
		side.a.radius = side.b.radius = 0;
		return next;
	};

	/** Relie des points par une courbe continue qui passe par chacun. closed : reboucle sur le premier. */
	S.throughPoints = function ( points, closed ) {
		var count = points.length;
		var direction = points.map( function ( p, i ) {
			var before = points[ closed ? ( i + count - 1 ) % count : Math.max( 0, i - 1 ) ];
			var after = points[ closed ? ( i + 1 ) % count : Math.min( count - 1, i + 1 ) ];
			var length = Math.hypot( after.x - before.x, after.y - before.y ) || 1;
			return { x: ( after.x - before.x ) / length, y: ( after.y - before.y ) / length };
		} );
		return points.map( function ( p, i ) {
			var j = ( i + 1 ) % count;
			var reach = Math.hypot( points[ j ].x - p.x, points[ j ].y - p.y ) / 3;
			return {
				x: p.x, y: p.y, bulge: 0, radius: 0, smooth: true,
				c1: { x: p.x + direction[ i ].x * reach, y: p.y + direction[ i ].y * reach },
				c2: { x: points[ j ].x - direction[ j ].x * reach, y: points[ j ].y - direction[ j ].y * reach },
			};
		} );
	};

	/** Déplace une poignée de courbe. key : 'c1' (près du début du côté i) ou 'c2' (près de sa fin). */
	S.moveControl = function ( sketch, i, key, x, y ) {
		var next = S.clone( sketch );
		var count = next.points.length;
		var corner = next.points[ key === 'c1' ? i : ( i + 1 ) % count ];
		var opposite = key === 'c1' ? next.points[ ( i + count - 1 ) % count ].c2 : corner.c1;
		next.points[ i ][ key ] = { x: x, y: y };
		if ( corner.smooth && opposite ) {
			align( corner, opposite, corner.x - x, corner.y - y );
		}
		return next;
	};

	/** Un point entre deux courbes peut être continu ou former un angle. */
	S.canSmooth = function ( sketch, i ) {
		var count = sketch.points.length;
		return !! ( sketch.points[ i ].c1 && sketch.points[ ( i + count - 1 ) % count ].c2 );
	};

	S.setSmooth = function ( sketch, i, smooth ) {
		var next = S.clone( sketch );
		var p = next.points[ i ];
		p.smooth = smooth;
		if ( smooth ) {
			var before = next.points[ ( i + next.points.length - 1 ) % next.points.length ].c2;
			var dx = p.c1.x - before.x;
			var dy = p.c1.y - before.y;
			align( p, p.c1, dx, dy );
			align( p, before, -dx, -dy );
		}
		return next;
	};

	/** Oriente une poignée dans la direction dx, dy sans changer sa longueur. */
	function align( corner, control, dx, dy ) {
		var length = Math.hypot( dx, dy );
		var reach = Math.hypot( control.x - corner.x, control.y - corner.y );
		if ( length ) {
			control.x = corner.x + dx / length * reach;
			control.y = corner.y + dy / length * reach;
		}
	}

	/** Ajoute un point sur un côté, sans changer la forme. t : position de 0 à 1, au milieu par défaut. */
	S.addPoint = function ( sketch, i, t ) {
		var next = S.clone( sketch );
		var edge = C.edge( next.points, i );
		var first = C.part( edge, 0, t || 0.5 );
		var second = C.part( edge, t || 0.5, 1 );
		Object.assign( next.points[ i ], { bulge: first.bulge, c1: first.c1, c2: first.c2 } );
		next.points.splice( i + 1, 0, { x: second.a.x, y: second.a.y, bulge: second.bulge, c1: second.c1, c2: second.c2, smooth: !! second.c1, radius: 0 } );
		return next;
	};

	S.removePoint = function ( sketch, i ) {
		var next = S.clone( sketch );
		var count = next.points.length;
		if ( count > 3 ) {
			var removed = next.points[ i ];
			var before = next.points[ ( i + count - 1 ) % count ];
			var after = next.points[ ( i + 1 ) % count ];
			if ( before.c1 || removed.c1 ) {
				// Une courbe reste une courbe.
				before.c1 = before.c1 || { x: before.x, y: before.y };
				before.c2 = removed.c2 || { x: after.x, y: after.y };
			}
			before.bulge = 0;
			next.points.splice( i, 1 );
		}
		return next;
	};

	/** Un coin peut être arrondi ou entaillé si ses deux côtés sont droits. */
	S.isPlainCorner = function ( sketch, i ) {
		var count = sketch.points.length;
		return [ sketch.points[ i ], sketch.points[ ( i + count - 1 ) % count ] ].every( function ( p ) {
			return ! p.bulge && ! p.c1;
		} );
	};

	/** Remplace un coin par une encoche de 100 mm, ou moins sur un petit vitrage. */
	S.addNotch = function ( sketch, i ) {
		var next = S.clone( sketch );
		var before = S.side( next, ( i + next.points.length - 1 ) % next.points.length );
		var after = S.side( next, i );
		var p = next.points[ i ];
		var size = Math.min( 100, Math.round( Math.min( before.length, after.length ) / 3 ) );
		var point = function ( back, forward ) {
			return {
				x: p.x - before.ux * back + after.ux * forward,
				y: p.y - before.uy * back + after.uy * forward,
				bulge: 0, radius: 0,
			};
		};
		next.points.splice( i, 1, point( size, 0 ), point( size, size ), point( 0, size ) );
		return next;
	};

	/** Contour avec les coins arrondis. Ajoute un message à errors si un rayon ne tient pas. */
	S.outline = function ( sketch, errors ) {
		var count = sketch.points.length;
		var cut = sketch.points.map( function ( p, i ) {
			if ( ! p.radius || ! S.isPlainCorner( sketch, i ) ) {
				return 0;
			}
			return p.radius * Math.tan( Math.abs( turn( sketch, i ) ) / 2 );
		} );
		var tooBig = cut.some( function ( length, i ) {
			return length && ( length + cut[ ( i + 1 ) % count ] > S.side( sketch, i ).length + 0.001 ||
				length + cut[ ( i + count - 1 ) % count ] > S.side( sketch, ( i + count - 1 ) % count ).length + 0.001 );
		} );

		if ( tooBig ) {
			( errors || [] ).push( 'Un coin arrondi a un rayon trop grand pour ses côtés.' );
			return sketch.points;
		}

		var outline = [];
		sketch.points.forEach( function ( p, i ) {
			if ( ! cut[ i ] ) {
				outline.push( { x: p.x, y: p.y, bulge: p.bulge, c1: p.c1, c2: p.c2 } );
				return;
			}
			var before = S.side( sketch, ( i + count - 1 ) % count );
			var after = S.side( sketch, i );
			outline.push(
				{ x: p.x - before.ux * cut[ i ], y: p.y - before.uy * cut[ i ], bulge: Math.tan( turn( sketch, i ) / 4 ) },
				{ x: p.x + after.ux * cut[ i ], y: p.y + after.uy * cut[ i ], bulge: 0 }
			);
		} );
		return M.withoutDuplicates( outline );
	};

	/**
	 * Texte de chaque côté d'un contour. Des arcs qui se suivent sur un même cercle n'en portent
	 * qu'un, le rayon, sur le plus long ; les autres reçoivent un texte vide.
	 */
	S.sideTexts = function ( shape ) {
		var count = shape.points.length;
		var sides = shape.points.map( function ( p, i ) { return S.side( shape, i ); } );
		var texts = sides.map( S.sideText );
		var continues = sides.map( function ( side, i ) {
			var next = sides[ ( i + 1 ) % count ];
			if ( ! side.rise || ! next.rise || side.rise * next.rise < 0 ) {
				return false;
			}
			var a = C.circle( side.edge );
			var b = C.circle( next.edge );
			return Math.hypot( a.x - b.x, a.y - b.y ) < 0.1 && Math.abs( a.r - b.r ) < 0.1;
		} );
		var isLoop = continues.every( Boolean );

		sides.forEach( function ( side, i ) {
			if ( ! continues[ i ] || ( isLoop ? i : continues[ ( i + count - 1 ) % count ] ) ) {
				return; // Pas le premier arc d'une suite.
			}
			var run = [ i ];
			while ( continues[ run[ run.length - 1 ] ] && run.length < count ) {
				run.push( ( run[ run.length - 1 ] + 1 ) % count );
			}
			var longest = run.reduce( function ( best, k ) {
				return C.length( sides[ k ].edge ) > C.length( sides[ best ].edge ) + 0.01 ? k : best;
			} );
			run.forEach( function ( k ) {
				texts[ k ] = k === longest ? 'R ' + M.format( C.circle( side.edge ).r ) : '';
			} );
		} );
		return texts;
	};

	/** Longueur affichée le long d'un côté. */
	S.sideText = function ( side ) {
		if ( side.isCurve ) {
			return 'courbe ' + M.format( C.length( side.edge ) );
		}
		return M.format( side.length ) + ( side.rise ? ' (arrondi ' + M.format( Math.abs( side.rise ) ) + ')' : '' );
	};

	/** Modèle prêt pour layout.js, dxf.js et pdf.js. */
	S.toModel = function ( source ) {
		var sketch = S.normalise( source );
		var shapes = S.shapes( sketch );
		var model = { errors: [], shapes: [], dims: [], labels: [], measures: [] };

		if ( ! shapes.length ) {
			model.errors.push( 'Le calque est vide : dessinez une forme.' );
			return model;
		}

		shapes.forEach( function ( shape ) {
			model.shapes.push( toShape( shape, model.errors ) );
		} );
		if ( ! model.errors.length && shapes.some( function ( shape, i ) {
			return shapes.slice( i + 1 ).some( function ( other ) {
				return M.overlap( shape, other );
			} );
		} ) ) {
			model.errors.push( 'Deux formes se chevauchent : faites un clic droit sur celle à ajouter ou à soustraire.' );
		}
		if ( model.errors.length ) {
			return model;
		}

		shapes.forEach( function ( shape ) {
			addLabels( model.labels, shape, shapes.length > 1 );
		} );
		model.measures = sketch.measures.map( function ( measure ) {
			var line = M.measures.resolve( sketch, measure );
			line.text = M.format( line.length );
			line.outward = measure.offset < 0 ? -1 : 1;
			return line;
		} );
		addDims( model, shapes );
		return model;
	};

	/** Un verre du modèle. Ajoute à errors ce qui empêche de le fabriquer. */
	function toShape( shape, errors ) {
		var c = M.config;
		var found = [];
		var result = {
			outline: S.outline( shape, found ),
			circle: shape.round ? S.circle( shape ) : null, // Un vrai cercle dans le DXF.
			holes: shape.holes,
			cutouts: shape.cutouts.map( function ( cutout ) { return cutout.points; } ),
		};
		var b = M.bounds( result );
		var width = b.maxX - b.minX;
		var height = b.maxY - b.minY;

		if ( shape.points.some( function ( p, i ) { return S.side( shape, i ).length < 0.5; } ) ) {
			found = [ 'Deux points sont au même endroit : écartez-les ou supprimez-en un.' ];
		} else if ( crosses( M.flatten( result ) ) || isPinched( shape.points ) ) {
			found.push( 'Le contour se croise ou se touche : déplacez un point.' );
		}
		if ( Math.min( width, height ) < c.minSize - 0.001 || Math.max( width, height ) > c.maxSize + 0.001 ) {
			found.push( 'Chaque verre doit mesurer entre ' + c.minSize + ' et ' + c.maxSize + ' mm. Celui-ci fait ' + M.format( width ) + ' × ' + M.format( height ) + ' mm.' );
		}
		if ( ! found.length ) {
			M.checkHoles( result, found );
		}
		found.forEach( function ( error ) {
			if ( errors.indexOf( error ) === -1 ) {
				errors.push( error );
			}
		} );
		return result;
	}

	/** Longueurs le long des côtés et rayons des coins. isGroup : le dessin compte plusieurs verres. */
	function addLabels( labels, shape, isGroup ) {
		var addSides = function ( contour ) {
			S.sideTexts( contour ).forEach( function ( text, i ) {
				var side = S.side( contour, i );
				if ( text ) {
					labels.push( { x: side.middle.x, y: side.middle.y, nx: side.out.x, ny: side.out.y, along: true, text: text } );
				}
			} );
		};
		shape.cutouts.forEach( addSides );
		if ( shape.round ) {
			// Seul, un rond porte une cote de diamètre : voir addDims().
			if ( isGroup ) {
				var c = S.circle( shape );
				labels.push( { x: c.x, y: c.y - c.r, nx: 0, ny: -1, along: true, text: 'Ø ' + M.format( c.r * 2 ) } );
			}
			return;
		}

		var sides = shape.points.map( function ( p, i ) {
			return S.side( shape, i );
		} );
		addSides( shape );
		shape.points.forEach( function ( p, i ) {
			if ( p.radius && S.isPlainCorner( shape, i ) ) {
				var before = sides[ ( i + sides.length - 1 ) % sides.length ];
				var nx = -before.nx - sides[ i ].nx;
				var ny = -before.ny - sides[ i ].ny;
				var size = Math.hypot( nx, ny ) || 1;
				// Sur un coin saillant, l'arrondi recule vers l'intérieur : le texte aussi.
				var angle = turn( shape, i );
				var inset = angle > 0 ? p.radius / Math.cos( angle / 2 ) - p.radius : 0;
				labels.push( { x: p.x + nx / size * inset, y: p.y + ny / size * inset, nx: nx / size, ny: ny / size, along: false, text: 'R ' + M.format( p.radius ) } );
			}
		} );
	}

	/** Cotes extérieures : position des trous et ouvertures, puis encombrement s'il ne se lit pas déjà sur un côté. */
	function addDims( model, shapes ) {
		var b = M.bounds( model );
		var width = b.maxX;
		var height = b.maxY;
		var seen = {};
		var once = function ( key, dim ) {
			if ( ! seen[ key ] ) {
				seen[ key ] = true;
				model.dims.push( dim );
			}
		};
		var hasSide = function ( direction, length ) {
			return shapes.length === 1 && shapes[ 0 ].points.some( function ( p, i ) {
				var side = S.side( shapes[ 0 ], i );
				return side.isStraight && Math.abs( Math.abs( side[ direction ] ) - 1 ) < 1e-6 && Math.abs( side.length - length ) < 0.01;
			} );
		};
		// Un trou se repère par son centre, une ouverture par son coin le plus proche d'un bord du verre.
		var places = [].concat.apply( [], model.shapes.map( function ( shape ) {
			var box = M.bounds( shape );
			return shape.holes.map( function ( hole ) {
				return { minX: hole.x, maxX: hole.x, minY: hole.y, maxY: hole.y };
			} ).concat( shape.cutouts.map( function ( cutout ) {
				return M.bounds( { outline: cutout } );
			} ) ).map( function ( zone ) {
				var near = S.nearestEdges( zone, box );
				return {
					x: near.isRight ? zone.maxX : zone.minX, fromX: near.isRight ? box.maxX : box.minX,
					y: near.isTop ? zone.maxY : zone.minY, fromY: near.isTop ? box.maxY : box.minY,
				};
			} );
		} ) );
		var gap = function ( from, to ) {
			return M.format( Math.abs( to - from ) );
		};

		places.slice().sort( function ( p, q ) { return Math.abs( p.x - p.fromX ) - Math.abs( q.x - q.fromX ); } ).forEach( function ( place ) {
			once( 'x' + M.format( place.fromX ) + '/' + M.format( place.x ), { side: 'top', from: [ place.fromX, height ], to: [ place.x, place.y ], text: gap( place.fromX, place.x ) } );
		} );
		places.slice().sort( function ( p, q ) { return Math.abs( p.y - p.fromY ) - Math.abs( q.y - q.fromY ); } ).forEach( function ( place ) {
			once( 'y' + M.format( place.fromY ) + '/' + M.format( place.y ), { side: 'right', from: [ width, place.fromY ], to: [ place.x, place.y ], text: gap( place.fromY, place.y ) } );
		} );
		if ( shapes.length === 1 && model.shapes[ 0 ].circle ) {
			var c = model.shapes[ 0 ].circle;
			model.dims.push( { side: 'bottom', from: [ 0, c.y ], to: [ width, c.y ], text: 'Ø ' + M.format( width ) } );
			return;
		}
		if ( ! hasSide( 'ux', width ) ) {
			model.dims.push( { side: 'bottom', from: [ 0, 0 ], to: [ width, 0 ], text: M.format( width ) } );
		}
		if ( ! hasSide( 'uy', height ) ) {
			model.dims.push( { side: 'left', from: [ 0, 0 ], to: [ 0, height ], text: M.format( height ) } );
		}
	}

	/** Récapitulatif : couples [ libellé, valeur ]. */
	S.summary = function ( sketch ) {
		var shapes = S.shapes( sketch );
		if ( ! shapes.length ) {
			return [];
		}
		var b = S.boundsAll( sketch );
		var width = b.maxX - b.minX;
		var height = b.maxY - b.minY;
		var kind = sketch.round ? 'Rond, Ø ' + M.format( width ) + ' mm' : 'Dessin libre, ' + sketch.points.length + ' côtés';
		var rows = [
			[ 'Forme', shapes.length > 1 ? shapes.length + ' verres séparés' : kind ],
			// Le plus petit rectangle droit qui contient tout le dessin, tel qu'il est posé sur le calque.
			[ 'Rectangle qui contient le dessin', M.format( width ) + ' × ' + M.format( height ) + ' mm' ],
			[ 'Surface de ce rectangle', M.formatArea( width * height ) ],
		];
		var diameters = {};
		var cutouts = 0;
		shapes.forEach( function ( shape ) {
			cutouts += shape.cutouts.length;
			shape.holes.forEach( function ( hole ) {
				var text = 'Ø ' + M.format( hole.r * 2 ) + ' mm';
				diameters[ text ] = ( diameters[ text ] || 0 ) + 1;
			} );
		} );
		if ( Object.keys( diameters ).length ) {
			rows.push( [ 'Trous', Object.keys( diameters ).map( function ( text ) {
				return diameters[ text ] + ' × ' + text;
			} ).join( ', ' ) ] );
		}
		if ( cutouts ) {
			rows.push( [ 'Ouvertures', String( cutouts ) ] );
		}
		return rows;
	};

	/** Angle dont on tourne au point i, positif vers la gauche. */
	function turn( sketch, i ) {
		var count = sketch.points.length;
		var before = S.side( sketch, ( i + count - 1 ) % count );
		var after = S.side( sketch, i );
		return Math.atan2( before.ux * after.uy - before.uy * after.ux, before.ux * after.ux + before.uy * after.uy );
	}

	/** Le contour passe-t-il deux fois par le même point ? Il n'y aurait plus de verre à cet endroit. */
	function isPinched( points ) {
		return points.some( function ( p, i ) {
			return points.slice( i + 1 ).some( function ( q ) {
				return Math.hypot( p.x - q.x, p.y - q.y ) < 0.01;
			} );
		} );
	}

	/** Le contour repasse-t-il sur lui-même ? */
	function crosses( points ) {
		var count = points.length;
		var cross = function ( a, b, c ) {
			return ( b[ 0 ] - a[ 0 ] ) * ( c[ 1 ] - a[ 1 ] ) - ( b[ 1 ] - a[ 1 ] ) * ( c[ 0 ] - a[ 0 ] );
		};
		var overlap = function ( a, b, c, d, axis ) {
			return Math.max( Math.min( a[ axis ], b[ axis ] ), Math.min( c[ axis ], d[ axis ] ) ) <=
				Math.min( Math.max( a[ axis ], b[ axis ] ), Math.max( c[ axis ], d[ axis ] ) );
		};

		for ( var i = 0; i < count; i++ ) {
			var a = points[ i ];
			var b = points[ ( i + 1 ) % count ];
			var next = points[ ( i + 2 ) % count ];

			// Demi-tour sur place.
			var back = ( b[ 0 ] - a[ 0 ] ) * ( next[ 0 ] - b[ 0 ] ) + ( b[ 1 ] - a[ 1 ] ) * ( next[ 1 ] - b[ 1 ] );
			if ( back < 0 && Math.abs( cross( a, b, next ) ) < 1e-6 * -back ) {
				return true;
			}

			for ( var j = i + 2; j < count; j++ ) {
				if ( i === 0 && j === count - 1 ) {
					continue; // Côtés voisins.
				}
				var c = points[ j ];
				var d = points[ ( j + 1 ) % count ];
				if ( overlap( a, b, c, d, 0 ) && overlap( a, b, c, d, 1 ) &&
					cross( a, b, c ) * cross( a, b, d ) <= 0 && cross( c, d, a ) * cross( c, d, b ) <= 0 ) {
					return true;
				}
			}
		}
		return false;
	}

	/** Efface le bruit de calcul. */
	function clean( value ) {
		return Math.round( value * 1e6 ) / 1e6 || 0;
	}
} )( window.MiroirCad = window.MiroirCad || {} );
