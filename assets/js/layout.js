/**
 * Mise en page : place un modèle et ses cotes dans un cadre donné.
 * Utilisé par le PDF.
 */
( function ( M ) {
	'use strict';

	/**
	 * @param {Object} model Modèle sans erreur, issu de M.sketch.toModel().
	 * @param {number} width Largeur du cadre.
	 * @param {number} height Hauteur du cadre.
	 * @param {number} fontSize Taille du texte, dans l'unité du cadre.
	 * @param {Function} [chooseScale] Reçoit la plus grande échelle possible, renvoie celle à utiliser.
	 * @return {Object} { scale, shapes, holes, lines, overlay, texts } dans l'unité du cadre, axe Y vers le haut.
	 *                  shapes : pour chaque verre, son contour puis ses ouvertures, en points.
	 */
	M.layout = function ( model, width, height, fontSize, chooseScale ) {
		var gap = fontSize * 1.9; // Écart entre deux rangées de cotes.
		var labels = model.labels || [];
		var measures = model.measures || [];
		var holes = [].concat.apply( [], model.shapes.map( function ( shape ) { return shape.holes; } ) );
		var inset = labels.length || measures.length ? 1 : 0; // Rangée réservée aux textes posés le long des traits.
		var glass = M.bounds( model );
		var b = { minX: glass.minX, minY: glass.minY, maxX: glass.maxX, maxY: glass.maxY };
		// Les cotes posées par l'utilisateur doivent tenir dans le cadre.
		measures.forEach( function ( line ) {
			[ line.a, line.b ].forEach( function ( p ) {
				b.minX = Math.min( b.minX, p.x );
				b.minY = Math.min( b.minY, p.y );
				b.maxX = Math.max( b.maxX, p.x );
				b.maxY = Math.max( b.maxY, p.y );
			} );
		} );
		var levels = { top: 0, bottom: 1, left: 1, right: 0 };
		var scale, x0, y0, placed;

		// L'échelle dépend du nombre de rangées de cotes, et inversement : on converge en quelques tours.
		for ( var pass = 0; pass < 8; pass++ ) {
			var left = gap * ( levels.left + inset + 0.6 );
			var right = gap * ( levels.right + inset + 0.6 );
			var top = gap * ( levels.top + inset + 0.6 );
			var bottom = gap * ( levels.bottom + inset + 0.6 );
			var w = b.maxX - b.minX;
			var h = b.maxY - b.minY;

			var largest = Math.min( ( width - left - right ) / w, ( height - top - bottom ) / h );
			// Une échelle choisie dans une liste ne fait que baisser : sinon elle pourrait osciller sans fin.
			scale = chooseScale ? Math.min( scale || Infinity, chooseScale( largest ) ) : largest;
			x0 = left + ( width - left - right - w * scale ) / 2 - b.minX * scale;
			y0 = bottom + ( height - top - bottom - h * scale ) / 2 - b.minY * scale;
			placed = placeDims( model.dims, scale, fontSize );
			levels = placed.levels;
		}

		var toX = function ( x ) { return x0 + x * scale; };
		var toY = function ( y ) { return y0 + y * scale; };
		var result = {
			scale: scale,
			shapes: model.shapes.map( function ( shape ) {
				return [ shape ].concat( shape.cutouts.map( function ( cutout ) {
					return { outline: cutout };
				} ) ).map( function ( contour ) {
					return M.flatten( contour ).map( function ( p ) {
						return [ toX( p[ 0 ] ), toY( p[ 1 ] ) ];
					} );
				} );
			} ),
			holes: holes.map( function ( hole ) {
				return { x: toX( hole.x ), y: toY( hole.y ), r: hole.r * scale };
			} ),
			lines: [],
			overlay: [], // Lignes à tracer par-dessus le verre.
			texts: [],
		};

		placed.dims.forEach( function ( item ) {
			drawDim( result, item, b, toX, toY, gap, fontSize, inset );
		} );

		measures.forEach( function ( line ) {
			var project = function ( p ) {
				return [ toX( p.x ), toY( p.y ) ];
			};
			var a = project( line.a );
			var end = project( line.b );
			var tick = fontSize * 0.3;
			result.overlay.push( project( line.p ).concat( a ), project( line.q ).concat( end ), a.concat( end ) );
			[ a, end ].forEach( function ( p ) {
				result.overlay.push( [ p[ 0 ] - tick, p[ 1 ] - tick, p[ 0 ] + tick, p[ 1 ] + tick ] );
			} );
			result.texts.push( placeLabel( {
				x: ( line.a.x + line.b.x ) / 2, y: ( line.a.y + line.b.y ) / 2,
				nx: line.nx * line.outward, ny: line.ny * line.outward, along: true, text: line.text,
			}, toX, toY, fontSize ) );
		} );

		labels.forEach( function ( label ) {
			result.texts.push( placeLabel( label, toX, toY, fontSize ) );
		} );

		// Un seul texte pour des trous identiques, sinon un par trou.
		var sameHoles = holes.every( function ( hole ) {
			return hole.r === holes[ 0 ].r;
		} );
		holes.forEach( function ( hole, i ) {
			if ( i && sameHoles ) {
				return;
			}
			var text = ( sameHoles && holes.length > 1 ? holes.length + ' × ' : '' ) + 'Ø ' + M.format( hole.r * 2 );
			// Le texte ne doit pas couper le bord gauche.
			var minX = toX( glass.minX ) + text.length * fontSize * 0.3 + fontSize * 0.5;
			var placedHole = result.holes[ i ];
			result.texts.push( { x: Math.max( placedHole.x, minX ), y: placedHole.y + placedHole.r + fontSize * 0.5, text: text, rotate: 0 } );
		} );
		return result;
	};

	function isVertical( dim ) {
		return dim.side === 'left' || dim.side === 'right';
	}

	/** Donne à chaque cote la première rangée libre de son côté, pour éviter les chevauchements. */
	function placeDims( dims, scale, fontSize ) {
		var used = { top: [], bottom: [], left: [], right: [] };

		var placed = dims.map( function ( dim ) {
			var axis = isVertical( dim ) ? 1 : 0;
			var a = Math.min( dim.from[ axis ], dim.to[ axis ] ) * scale;
			var b = Math.max( dim.from[ axis ], dim.to[ axis ] ) * scale;
			var half = Math.max( b - a, dim.text.length * fontSize * 0.6 + fontSize * 0.4 ) / 2;
			var middle = ( a + b ) / 2;
			var rows = used[ dim.side ];
			var level = 0;

			while ( rows[ level ] && rows[ level ].some( function ( other ) {
				return Math.abs( other.middle - middle ) < other.half + half - 0.01;
			} ) ) {
				level++;
			}
			rows[ level ] = ( rows[ level ] || [] ).concat( { middle: middle, half: half } );
			return { dim: dim, level: level + 1 };
		} );

		return {
			dims: placed,
			levels: { top: used.top.length, bottom: used.bottom.length, left: used.left.length, right: used.right.length },
		};
	}

	/**
	 * Texte posé près du contour, du côté de sa normale.
	 *
	 * @param {Object} label { x, y, nx, ny, along, text } ; along : texte parallèle au côté.
	 */
	function placeLabel( label, toX, toY, fontSize ) {
		var distance = fontSize * ( label.along ? 0.85 : 2 );
		var rotate = label.along ? M.readableAngle( label.nx, label.ny ) : 0;
		var angle = rotate * Math.PI / 180;
		return {
			// Le dernier terme passe du milieu du texte à sa ligne de base.
			x: toX( label.x ) + label.nx * distance + Math.sin( angle ) * fontSize * 0.35,
			y: toY( label.y ) + label.ny * distance - Math.cos( angle ) * fontSize * 0.35,
			text: label.text,
			rotate: rotate,
		};
	}

	/** Angle en degrés d'un texte perpendiculaire à la normale donnée, jamais à l'envers. */
	M.readableAngle = function ( nx, ny ) {
		var angle = Math.round( Math.atan2( nx, -ny ) * 1800 / Math.PI ) / 10;
		if ( angle > 90 ) {
			return angle - 180;
		}
		return angle <= -90 ? angle + 180 : angle;
	};

	/** Lignes de rappel, ligne de cote, traits obliques et texte. */
	function drawDim( result, item, b, toX, toY, gap, fontSize, inset ) {
		var dim = item.dim;
		var vertical = isVertical( dim );
		var sign = dim.side === 'left' || dim.side === 'bottom' ? -1 : 1;
		var edge = {
			left: toX( b.minX ),
			right: toX( b.maxX ),
			bottom: toY( b.minY ),
			top: toY( b.maxY ),
		}[ dim.side ];
		var position = edge + sign * ( item.level + inset ) * gap;
		var tick = fontSize * 0.3;

		var ends = [ dim.from, dim.to ].map( function ( p ) {
			var x = toX( p[ 0 ] );
			var y = toY( p[ 1 ] );
			var end = vertical ? [ position, y ] : [ x, position ];
			result.lines.push( [ x, y, end[ 0 ], end[ 1 ] ] );
			result.lines.push( [ end[ 0 ] - tick, end[ 1 ] - tick, end[ 0 ] + tick, end[ 1 ] + tick ] );
			return end;
		} );

		result.lines.push( [ ends[ 0 ][ 0 ], ends[ 0 ][ 1 ], ends[ 1 ][ 0 ], ends[ 1 ][ 1 ] ] );
		result.texts.push( {
			x: ( ends[ 0 ][ 0 ] + ends[ 1 ][ 0 ] ) / 2 - ( vertical ? fontSize * 0.35 : 0 ),
			y: ( ends[ 0 ][ 1 ] + ends[ 1 ][ 1 ] ) / 2 + ( vertical ? 0 : fontSize * 0.35 ),
			text: dim.text,
			rotate: vertical ? 90 : 0,
		} );
	}
} )( window.MiroirCad = window.MiroirCad || {} );
