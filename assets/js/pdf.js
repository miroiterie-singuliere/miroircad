/**
 * Export PDF : un plan A4 vectoriel à l'échelle, avec cadre et cartouche.
 * Écrit directement au format PDF 1.4, sans bibliothèque.
 */
( function ( M ) {
	'use strict';

	var MM = 72 / 25.4; // Un millimètre en points PDF.
	var A4 = { short: 210 * MM, long: 297 * MM };
	var MARGIN = 10 * MM; // Du bord de la feuille au cadre.
	var BLOCK = 37 * MM; // Hauteur du cartouche.
	var NOTE = 18; // Bande réservée à la consigne d'impression, au-dessus du cartouche (points).
	var FONT_SIZE = 9;
	var SCALES = [ 1, 2, 2.5, 5, 10, 20, 25, 50, 100 ]; // Échelles de réduction usuelles : 1:1, 1:2…

	/**
	 * @param {Object} model Modèle sans erreur.
	 * @param {Array}  rows Récapitulatif : couples [ libellé, valeur ].
	 * @param {Object} [options] { title, landscape, company, number, date } : titre du dessin, paysage, société (voir company.js), numéro et date du plan.
	 * @return {Uint8Array} Le fichier PDF.
	 */
	M.toPdf = function ( model, rows, options ) {
		options = options || {};
		var page = pageOf( options.landscape );
		var plan = layoutOn( page, model );
		var draw = [
			'0 G 1 w ' + rectangle( MARGIN, MARGIN, page.width - 2 * MARGIN, page.height - 2 * MARGIN ) + ' S',
			'q 1 0 0 1 ' + n( MARGIN ) + ' ' + n( MARGIN + BLOCK + NOTE ) + ' cm', drawing( plan ), 'Q',
			text( MARGIN + 6, MARGIN + BLOCK + 6, 'Vu de face, cotes en mm. Imprimer à 100 % (taille réelle) pour respecter l’échelle.', 7 ),
			titleBlock( page, rows, options, scaleText( plan ) ),
		];
		return assemble( draw.join( '\n' ), page, options.company && options.company.logo );
	};

	/** Échelle du plan sur ce format, par exemple « 1:5 ». */
	M.planScale = function ( model, landscape ) {
		return scaleText( layoutOn( pageOf( landscape ), model ) );
	};

	function pageOf( landscape ) {
		return landscape ? { width: A4.long, height: A4.short } : { width: A4.short, height: A4.long };
	}

	function layoutOn( page, model ) {
		return M.layout( model, page.width - 2 * MARGIN, page.height - 2 * MARGIN - BLOCK - NOTE, FONT_SIZE, function ( largest ) {
			var fitting = SCALES.filter( function ( ratio ) {
				return MM / ratio <= largest;
			} );
			// Au-delà de 1:100, la centaine suivante.
			return MM / ( fitting.length ? fitting[ 0 ] : Math.ceil( MM / largest / 100 ) * 100 );
		} );
	}

	function scaleText( plan ) {
		return '1:' + M.format( MM / plan.scale );
	}

	// ---- Cartouche ------------------------------------------------------------------------------

	/** Société à gauche, titre et description au milieu, échelle, format, date et numéro à droite. */
	function titleBlock( page, rows, options, scale ) {
		var width = page.width - 2 * MARGIN;
		var company = options.company;
		var hasCompany = company && ( company.logo || company.name || company.lines.length );
		var date = options.date || new Date();
		var right = 152; // Largeur de la colonne des petites cases.
		var left = hasCompany ? ( width - right ) / 2 : 0;
		var x = MARGIN + left;
		var out = [ '0 G 1 w ' + rectangle( MARGIN, MARGIN, width, BLOCK ) + ' S' ];

		if ( hasCompany ) {
			out.push( companyCell( company, MARGIN, left ), '0.5 w ' + segment( x, MARGIN, x, MARGIN + BLOCK ) );
		}

		// Titre, puis récapitulatif à la plus grande taille qui tient.
		var middle = width - left - right;
		var heading = title( options.title || 'Vitrage', x + 6, MARGIN + BLOCK - 11, middle - 12 );
		out.push( caption( x + 6, MARGIN + BLOCK - 10, 'Titre' ), heading.content );
		out.push( paragraph( rows.map( function ( row ) {
			return row.join( ' : ' ).replace( / ([×:]|mm|m²)/g, '\u00a0$1' ).replace( /([×Ø]) /g, '$1\u00a0' ); // Ne pas couper « 800 × 600 mm ».
		} ), x + 6, heading.bottom - 3, middle - 12, heading.bottom - 6 - MARGIN, 8.5 ) );

		var day = [ date.getDate(), date.getMonth() + 1 ].map( function ( value ) {
			return String( value ).padStart( 2, '0' );
		} ).concat( date.getFullYear() ).join( '/' );
		var cellX = MARGIN + width - right;
		var cellHeight = BLOCK / 3;
		out.push( '0.5 w ' + segment( cellX, MARGIN, cellX, MARGIN + BLOCK ) );
		[
			[ [ 'Échelle', scale ], [ 'Format', options.landscape ? 'A4 paysage' : 'A4 portrait' ] ],
			[ [ 'Date', day ], [ 'Unité', 'mm' ] ],
			[ [ 'N° de plan', options.number || '' ], [ 'Folio', '1/1' ] ],
		].forEach( function ( cells, i ) {
			var y = MARGIN + BLOCK - ( i + 1 ) * cellHeight;
			if ( i < 2 ) {
				out.push( segment( cellX, y, cellX + right, y ) );
			}
			cells.forEach( function ( cell, k ) {
				var cx = cellX + k * right / 2;
				var isScale = ! i && ! k;
				var size = Math.min( isScale ? 14 : 10, ( right / 2 - 10 ) / textWidth( cell[ 1 ] || ' ' ) );
				out.push( caption( cx + 5, y + cellHeight - 10, cell[ 0 ] ), text( cx + 5, y + 9, cell[ 1 ], size, isScale ? 'F2' : 'F1' ) );
			} );
		} );
		out.push( segment( cellX + right / 2, MARGIN, cellX + right / 2, MARGIN + BLOCK ) );
		return out.join( '\n' );
	}

	/** Titre en gras sur deux lignes au plus, réduit s'il est long. */
	function title( string, x, y, width ) {
		var size = 14.5;
		var lines;
		var tooWide = function ( line ) {
			return textWidth( line ) > width / size * 0.85; // Le gras est plus large que l'estimation.
		};
		do {
			size -= 0.5;
			lines = wrap( string, width / size * 0.85 );
		} while ( size > 5 && ( lines.length > 2 || lines.some( tooWide ) ) );
		return {
			content: lines.map( function ( line, i ) {
				return text( x, y - size - i * size * 1.15, line, size, 'F2' );
			} ).join( '\n' ),
			bottom: y - size - ( lines.length - 1 ) * size * 1.15 - 4,
		};
	}

	/** Logo en haut, coordonnées dessous. */
	function companyCell( company, x, width ) {
		var top = MARGIN + BLOCK - 6;
		var out = [];
		if ( company.logo ) {
			var ratio = Math.min( ( width - 12 ) / company.logo.width, 32 / company.logo.height );
			var height = company.logo.height * ratio;
			out.push( 'q ' + n( company.logo.width * ratio ) + ' 0 0 ' + n( height ) + ' ' + n( x + 6 ) + ' ' + n( top - height ) + ' cm /Logo Do Q' );
			top -= height + 3;
		}
		if ( company.name ) {
			var size = Math.min( 12, ( width - 12 ) / textWidth( company.name ) / 1.08 ); // Le gras est un peu plus large.
			out.push( text( x + 6, top - size, company.name, size, 'F2' ) );
			top -= size + 3;
		}
		out.push( paragraph( company.lines, x + 6, top, width - 12, top - MARGIN - 4, 8.5 ) );
		return out.join( '\n' );
	}

	/** Lignes coupées aux mots, à la plus grande taille qui tient dans la case. y : haut de la case. */
	function paragraph( lines, x, y, width, height, size ) {
		var wrapped;
		do {
			wrapped = [].concat.apply( [], lines.map( function ( string ) {
				return wrap( string, width / size * 0.92 ); // Marge : la largeur du texte est estimée.
			} ) );
			size -= 0.5;
		} while ( wrapped.length * ( size + 0.5 ) * 1.25 > height && size > 3.5 );
		size += 0.5;
		return wrapped.map( function ( string, i ) {
			return text( x, y - size - i * size * 1.25, string, size );
		} ).join( '\n' );
	}

	function wrap( string, width ) {
		return string.split( ' ' ).reduce( function ( lines, word ) {
			var last = lines[ lines.length - 1 ];
			if ( last !== undefined && textWidth( last + ' ' + word ) <= width ) {
				lines[ lines.length - 1 ] = last + ' ' + word;
			} else {
				lines.push( word );
			}
			return lines;
		}, [] );
	}

	/** Intitulé d'une case. */
	function caption( x, y, string ) {
		return '0.4 g ' + text( x, y, string, 6.5 ) + ' 0 g';
	}

	function rectangle( x, y, width, height ) {
		return [ x, y, width, height ].map( n ).join( ' ' ) + ' re';
	}

	function segment( x1, y1, x2, y2 ) {
		return n( x1 ) + ' ' + n( y1 ) + ' m ' + n( x2 ) + ' ' + n( y2 ) + ' l S';
	}

	// ---- Dessin ---------------------------------------------------------------------------------

	function drawing( layout ) {
		var out = [ '0.45 G 0.4 w' ];
		var line = function ( l ) {
			out.push( n( l[ 0 ] ) + ' ' + n( l[ 1 ] ) + ' m ' + n( l[ 2 ] ) + ' ' + n( l[ 3 ] ) + ' l S' );
		};
		layout.lines.forEach( line );

		out.push( '0 G 1.2 w 0.91 0.96 0.98 rg' );
		layout.shapes.forEach( function ( contours ) {
			out.push( contours.map( path ).join( ' ' ) + ' B*' ); // Les ouvertures restent vides.
		} );
		out.push( '1 g 0.8 w' );
		layout.holes.forEach( function ( hole ) {
			out.push( path( M.flatten( { circle: hole } ) ) + ' B' );
		} );

		out.push( '0.45 G 0.4 w' );
		layout.overlay.forEach( line );

		out.push( '0 g' );
		layout.texts.forEach( function ( t ) {
			var half = textWidth( t.text ) * FONT_SIZE / 2;
			var angle = t.rotate * Math.PI / 180;
			out.push( text( t.x - half * Math.cos( angle ), t.y - half * Math.sin( angle ), t.text, FONT_SIZE, 'F1', angle ) );
		} );
		return out.join( '\n' );
	}

	function path( points ) {
		return points.map( function ( p, i ) {
			return n( p[ 0 ] ) + ' ' + n( p[ 1 ] ) + ( i ? ' l' : ' m' );
		} ).join( ' ' ) + ' h';
	}

	function text( x, y, string, size, font, angle ) {
		var cos = Math.cos( angle || 0 );
		var sin = Math.sin( angle || 0 );
		var matrix = [ cos, sin, -sin, cos ].map( function ( value ) {
			return value.toFixed( 5 );
		} ).join( ' ' ) + ' ';
		return 'BT /' + ( font || 'F1' ) + ' ' + n( size ) + ' Tf ' + matrix + n( x ) + ' ' + n( y ) + ' Tm (' + encode( string ) + ') Tj ET';
	}

	/** Largeur approchée en Helvetica, pour une taille de 1 : exacte pour les chiffres. */
	function textWidth( string ) {
		return string.split( '' ).reduce( function ( sum, c ) {
			return sum + ( c === ' ' || c === ',' ? 0.278 : c === 'Ø' ? 0.778 : 0.556 );
		}, 0 );
	}

	/** Les polices standard du PDF couvrent le latin-1 et quelques signes ; le reste est remplacé. */
	function encode( string ) {
		return string.replace( /[’‘]/g, '\'' ).replace( /[^\x20-\x7e\xa0-\xff]/g, function ( c ) {
			return { '€': '\x80', 'Œ': '\x8c', '–': '\x96', '—': '\x97', 'œ': '\x9c' }[ c ] || '?';
		} ).replace( /[\\()]/g, '\\$&' );
	}

	function n( value ) {
		return value.toFixed( 2 );
	}

	/** Assemble les objets PDF et leur table d'adresses. Un caractère = un octet. */
	function assemble( content, page, logo ) {
		var font = function ( name ) {
			return '<< /Type /Font /Subtype /Type1 /BaseFont /' + name + ' /Encoding /WinAnsiEncoding >>';
		};
		var objects = [
			'<< /Type /Catalog /Pages 2 0 R >>',
			'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
			'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + n( page.width ) + ' ' + n( page.height ) + '] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >>' + ( logo ? ' /XObject << /Logo 7 0 R >>' : '' ) + ' >> >>',
			'<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream',
			font( 'Helvetica' ),
			font( 'Helvetica-Bold' ),
		];
		if ( logo ) {
			objects.push( '<< /Type /XObject /Subtype /Image /Width ' + logo.width + ' /Height ' + logo.height +
				' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + logo.data.length + ' >>\nstream\n' + logo.data + '\nendstream' );
		}
		var pdf = '%PDF-1.4\n';
		var xref = 'xref\n0 ' + ( objects.length + 1 ) + '\n0000000000 65535 f \n';

		objects.forEach( function ( object, i ) {
			xref += String( pdf.length ).padStart( 10, '0' ) + ' 00000 n \n';
			pdf += ( i + 1 ) + ' 0 obj\n' + object + '\nendobj\n';
		} );
		pdf += xref + 'trailer\n<< /Size ' + ( objects.length + 1 ) + ' /Root 1 0 R >>\nstartxref\n' + pdf.length + '\n%%EOF\n';

		return Uint8Array.from( pdf, function ( c ) {
			return c.charCodeAt( 0 );
		} );
	}
} )( window.MiroirCad = window.MiroirCad || {} );
