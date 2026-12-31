/**
 * Cotes posées par l'utilisateur sur un dessin libre.
 *
 * Cote : { from, to, direction, offset }.
 *   from, to  : repères { type: 'corner' | 'hole', id } ou { type: 'side', ids: [ id, id ] }.
 *               La cote suit donc le dessin quand il change.
 *   direction : 'direct', 'x' (horizontale) ou 'y' (verticale). Sans effet si un repère est un côté :
 *               on mesure alors la distance perpendiculaire à ce côté.
 *   offset    : écart entre le repère from et la ligne de cote (mm).
 */
( function ( M ) {
	'use strict';

	var measures = M.measures = {};

	measures.cornerRef = function ( sketch, i ) {
		return { type: 'corner', id: sketch.points[ i ].id };
	};

	measures.holeRef = function ( sketch, i ) {
		return { type: 'hole', id: sketch.holes[ i ].id };
	};

	measures.sideRef = function ( sketch, i ) {
		var side = M.sketch.side( sketch, i );
		return { type: 'side', ids: [ side.a.id, side.b.id ] };
	};

	/** Position d'un repère dans l'une des formes, ou null s'il n'existe plus. */
	measures.locate = function ( sketch, ref ) {
		return M.sketch.shapes( sketch ).reduce( function ( found, shape ) {
			return found || locateIn( shape, ref );
		}, null );
	};

	function locateIn( shape, ref ) {
		if ( ref.type !== 'side' ) {
			return ( ref.type === 'corner' ? shape.points : shape.holes ).filter( function ( item ) {
				return item.id === ref.id;
			} )[ 0 ] || null;
		}
		for ( var i = 0; i < shape.points.length; i++ ) {
			var side = M.sketch.side( shape, i );
			if ( side.isStraight && ref.ids.indexOf( side.a.id ) !== -1 && ref.ids.indexOf( side.b.id ) !== -1 ) {
				return { x: side.middle.x, y: side.middle.y, side: side };
			}
		}
		return null;
	}

	/**
	 * Tracé d'une cote, ou null si elle n'a plus de sens (repère supprimé, côtés non parallèles, distance nulle).
	 *
	 * @return {Object|null} { p, q : points mesurés ; a, b : bouts de la ligne de cote ; nx, ny ; length ; bySide }
	 */
	measures.resolve = function ( sketch, measure ) {
		var p = measures.locate( sketch, measure.from );
		var q = measures.locate( sketch, measure.to );
		if ( ! p || ! q ) {
			return null;
		}

		var bySide = !! ( p.side || q.side );
		if ( p.side && q.side && Math.abs( p.side.ux * q.side.uy - p.side.uy * q.side.ux ) > 0.001 ) {
			return null;
		}
		if ( q.side ) {
			q = project( p, q.side );
		} else if ( p.side ) {
			p = project( q, p.side );
		}

		var dx = q.x - p.x;
		var dy = q.y - p.y;
		var distance = Math.hypot( dx, dy );
		var ux = distance ? dx / distance : 1;
		var uy = distance ? dy / distance : 0;
		if ( ! bySide && measure.direction !== 'direct' ) {
			ux = measure.direction === 'x' ? 1 : 0;
			uy = 1 - ux;
		}
		var along = dx * ux + dy * uy;
		if ( Math.abs( along ) < 0.01 ) {
			return null;
		}

		var a = { x: p.x - uy * measure.offset, y: p.y + ux * measure.offset };
		return {
			p: { x: p.x, y: p.y },
			q: { x: q.x, y: q.y },
			a: a,
			b: { x: a.x + ux * along, y: a.y + uy * along },
			nx: -uy, ny: ux,
			length: Math.abs( along ),
			bySide: bySide,
		};
	};

	/** Écart qui place la ligne de cote à l'extérieur du verre, à margin mm du plus proche repère. */
	measures.defaultOffset = function ( sketch, measure, margin ) {
		var line = measures.resolve( sketch, Object.assign( {}, measure, { offset: 0 } ) );
		var b = M.sketch.boundsAll( sketch );
		var gap = ( line.q.x - line.p.x ) * line.nx + ( line.q.y - line.p.y ) * line.ny;
		var toMiddle = ( ( line.p.x + line.q.x - b.minX - b.maxX ) * line.nx + ( line.p.y + line.q.y - b.minY - b.maxY ) * line.ny ) / 2;
		return toMiddle >= 0 ? Math.max( 0, gap ) + margin : Math.min( 0, gap ) - margin;
	};

	/** Pied de la perpendiculaire abaissée de p sur un côté, prolongé si besoin. */
	function project( p, side ) {
		var t = ( p.x - side.a.x ) * side.ux + ( p.y - side.a.y ) * side.uy;
		return { x: side.a.x + side.ux * t, y: side.a.y + side.uy * t };
	}
} )( window.MiroirCad = window.MiroirCad || {} );
