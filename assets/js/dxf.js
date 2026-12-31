/**
 * Export DXF au format R12 (AC1009), le plus largement lu par les logiciels de CAO et de découpe.
 *
 * Le fichier ne contient que ce qui se fabrique, en mm et à l'échelle 1 :
 *   calque CONTOUR  : une polyligne fermée (vrais arcs), ou un cercle ;
 *   calque PERCAGES : un cercle par trou.
 * Les cotes et les textes sont réservés au PDF.
 */
( function ( M ) {
	'use strict';

	var CURVE_TOLERANCE = 0.02; // Écart maximal entre une courbe et ses arcs (mm).

	M.toDxf = function ( model ) {
		var out = [];
		var add = function () {
			// Suite de couples code de groupe, valeur.
			for ( var i = 0; i < arguments.length; i += 2 ) {
				out.push( String( arguments[ i ] ), String( arguments[ i + 1 ] ) );
			}
		};
		var circle = function ( layer, c ) {
			add( 0, 'CIRCLE', 8, layer, 10, num( c.x ), 20, num( c.y ), 30, '0.0', 40, num( c.r ) );
		};
		var polyline = function ( outline ) {
			add( 0, 'POLYLINE', 8, 'CONTOUR', 66, 1, 10, '0.0', 20, '0.0', 30, '0.0', 70, 1 );
			M.curves.edges( outline ).forEach( function ( e ) {
				// Le R12 ne connaît pas les courbes de Bézier : elles deviennent des suites d'arcs.
				M.curves.toArcs( e, CURVE_TOLERANCE ).forEach( function ( arc ) {
					add( 0, 'VERTEX', 8, 'CONTOUR', 10, num( arc.a.x ), 20, num( arc.a.y ), 30, '0.0', 42, num( arc.bulge, 10 ) );
				} );
			} );
			add( 0, 'SEQEND', 8, 'CONTOUR' );
		};
		var b = M.bounds( model );

		add( 999, 'miroircad - unites : mm, vue de face' );
		add( 0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009' );
		add( 9, '$EXTMIN', 10, num( b.minX ), 20, num( b.minY ), 30, '0.0' );
		add( 9, '$EXTMAX', 10, num( b.maxX ), 20, num( b.maxY ), 30, '0.0' );
		add( 0, 'ENDSEC' );

		add( 0, 'SECTION', 2, 'TABLES' );
		add( 0, 'TABLE', 2, 'LTYPE', 70, 1 );
		add( 0, 'LTYPE', 2, 'CONTINUOUS', 70, 0, 3, 'Solid line', 72, 65, 73, 0, 40, '0.0' );
		add( 0, 'ENDTAB' );
		add( 0, 'TABLE', 2, 'LAYER', 70, 3 );
		[ [ '0', 7 ], [ 'CONTOUR', 7 ], [ 'PERCAGES', 1 ] ].forEach( function ( layer ) {
			add( 0, 'LAYER', 2, layer[ 0 ], 70, 0, 62, layer[ 1 ], 6, 'CONTINUOUS' );
		} );
		add( 0, 'ENDTAB', 0, 'ENDSEC' );

		add( 0, 'SECTION', 2, 'ENTITIES' );
		model.shapes.forEach( function ( shape ) {
			if ( shape.circle ) {
				circle( 'CONTOUR', shape.circle );
			} else {
				polyline( shape.outline );
			}
			shape.cutouts.forEach( polyline );
			shape.holes.forEach( function ( hole ) {
				circle( 'PERCAGES', hole );
			} );
		} );
		add( 0, 'ENDSEC', 0, 'EOF' );

		return out.join( '\r\n' ) + '\r\n';
	};

	function num( value, digits ) {
		return ( Math.abs( value ) < 1e-9 ? 0 : value ).toFixed( digits || 4 );
	}
} )( window.MiroirCad = window.MiroirCad || {} );
