/**
 * Empreinte SHA-256 d'un texte ASCII, en hexadécimal.
 * Écrite ici car celle du navigateur n'existe pas sur un site sans https.
 */
( function ( M ) {
	'use strict';

	// Constantes de la norme : parties décimales des racines des premiers nombres premiers.
	var K = [];
	var START = [];
	for ( var candidate = 2; K.length < 64; candidate++ ) {
		var prime = true;
		for ( var d = 2; d * d <= candidate; d++ ) {
			prime = prime && candidate % d !== 0;
		}
		if ( prime ) {
			if ( START.length < 8 ) {
				START.push( fraction( Math.pow( candidate, 1 / 2 ) ) );
			}
			K.push( fraction( Math.pow( candidate, 1 / 3 ) ) );
		}
	}

	function fraction( value ) {
		return ( ( value - Math.floor( value ) ) * 0x100000000 ) | 0;
	}

	function rotate( value, bits ) {
		return ( value >>> bits ) | ( value << ( 32 - bits ) );
	}

	M.sha256 = function ( string ) {
		var size = ( ( string.length + 8 >> 6 ) + 1 ) * 16;
		var words = new Array( size ).fill( 0 );
		for ( var i = 0; i < string.length; i++ ) {
			words[ i >> 2 ] |= string.charCodeAt( i ) << ( 24 - i % 4 * 8 );
		}
		words[ i >> 2 ] |= 0x80 << ( 24 - i % 4 * 8 );
		words[ size - 1 ] = string.length * 8;

		var hash = START.slice();
		for ( var block = 0; block < size; block += 16 ) {
			var w = words.slice( block, block + 16 );
			var s = hash.slice(); // a, b, c, d, e, f, g, h.
			for ( var t = 0; t < 64; t++ ) {
				if ( t > 15 ) {
					var x = w[ t - 15 ];
					var y = w[ t - 2 ];
					w[ t ] = ( w[ t - 16 ] + w[ t - 7 ] + ( rotate( x, 7 ) ^ rotate( x, 18 ) ^ ( x >>> 3 ) ) + ( rotate( y, 17 ) ^ rotate( y, 19 ) ^ ( y >>> 10 ) ) ) | 0;
				}
				var t1 = s[ 7 ] + ( rotate( s[ 4 ], 6 ) ^ rotate( s[ 4 ], 11 ) ^ rotate( s[ 4 ], 25 ) ) + ( ( s[ 4 ] & s[ 5 ] ) ^ ( ~ s[ 4 ] & s[ 6 ] ) ) + K[ t ] + w[ t ];
				var t2 = ( rotate( s[ 0 ], 2 ) ^ rotate( s[ 0 ], 13 ) ^ rotate( s[ 0 ], 22 ) ) + ( ( s[ 0 ] & s[ 1 ] ) ^ ( s[ 0 ] & s[ 2 ] ) ^ ( s[ 1 ] & s[ 2 ] ) );
				s = [ ( t1 + t2 ) | 0, s[ 0 ], s[ 1 ], s[ 2 ], ( s[ 3 ] + t1 ) | 0, s[ 4 ], s[ 5 ], s[ 6 ] ];
			}
			hash = hash.map( function ( value, n ) {
				return ( value + s[ n ] ) | 0;
			} );
		}
		return hash.map( function ( value ) {
			return ( value >>> 0 ).toString( 16 ).padStart( 8, '0' );
		} ).join( '' );
	};
} )( window.MiroirCad = window.MiroirCad || {} );
