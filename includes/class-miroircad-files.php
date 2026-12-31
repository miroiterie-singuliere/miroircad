<?php
/**
 * Contrôle des fichiers reçus du navigateur.
 *
 * Un visiteur peut envoyer n'importe quoi : seuls passent les fichiers écrits exactement comme le
 * font assets/js/dxf.js et assets/js/pdf.js. Si l'un d'eux change, adapter cette classe.
 *
 * @package miroircad
 */

defined( 'ABSPATH' ) || exit;

/**
 * Miroircad_Files Class.
 */
class Miroircad_Files {

	/** Plus grande dimension d'un dessin, en mm : maxSheet dans assets/js/config.js. */
	const MAX_DIMENSION = 6000;

	/** Seuls opérateurs de dessin utilisés par pdf.js. */
	const PDF_OPERATORS = array( 'q', 'Q', 'cm', 'G', 'g', 'rg', 'w', 'm', 'l', 'h', 're', 'S', 'B', 'B*', 'BT', 'ET', 'Tf', 'Tm', 'Tj', 'Do', '/F1', '/F2', '/Logo' );

	/**
	 * Lit un DXF et le décrit d'après ce qui sera réellement découpé.
	 *
	 * @param string $dxf Contenu du fichier.
	 *
	 * @return string|null Description, ou null si le fichier ne vient pas de miroircad.
	 */
	public static function describe_dxf( $dxf ) {
		$number = '(-?\d{1,6}\.\d{4})';
		$head   = self::dxf( 999, 'miroircad - unites : mm, vue de face', 0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009' );
		$extent = '~\G9\r\n\$EXTMIN\r\n10\r\n' . $number . '\r\n20\r\n' . $number . '\r\n30\r\n0\.0\r\n9\r\n\$EXTMAX\r\n10\r\n' . $number . '\r\n20\r\n' . $number . '\r\n30\r\n0\.0\r\n~';
		$tables = self::dxf( 0, 'ENDSEC', 0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LTYPE', 70, 1, 0, 'LTYPE', 2, 'CONTINUOUS', 70, 0, 3, 'Solid line', 72, 65, 73, 0, 40, '0.0', 0, 'ENDTAB', 0, 'TABLE', 2, 'LAYER', 70, 3 );
		foreach ( array( '0' => 7, 'CONTOUR' => 7, 'PERCAGES' => 1 ) as $layer => $color ) {
			$tables .= self::dxf( 0, 'LAYER', 2, $layer, 70, 0, 62, $color, 6, 'CONTINUOUS' );
		}
		$tables .= self::dxf( 0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES' );

		if ( 0 !== strpos( $dxf, $head ) || ! preg_match( $extent, $dxf, $match, 0, strlen( $head ) ) ) {
			return null;
		}
		$position = strlen( $head ) + strlen( $match[0] );
		if ( substr( $dxf, $position, strlen( $tables ) ) !== $tables ) {
			return null;
		}
		$position += strlen( $tables );

		$circle   = '~\G0\r\nCIRCLE\r\n8\r\n(CONTOUR|PERCAGES)\r\n10\r\n' . $number . '\r\n20\r\n' . $number . '\r\n30\r\n0\.0\r\n40\r\n' . $number . '\r\n~';
		$vertex   = '~\G0\r\nVERTEX\r\n8\r\nCONTOUR\r\n10\r\n' . $number . '\r\n20\r\n' . $number . '\r\n30\r\n0\.0\r\n42\r\n(-?\d{1,6}\.\d{10})\r\n~';
		$polyline = self::dxf( 0, 'POLYLINE', 8, 'CONTOUR', 66, 1, 10, '0.0', 20, '0.0', 30, '0.0', 70, 1 );
		$seqend   = self::dxf( 0, 'SEQEND', 8, 'CONTOUR' );
		$end      = self::dxf( 0, 'ENDSEC', 0, 'EOF' );

		$box      = array( INF, INF, -INF, -INF );
		$contours = 0;
		$round    = null;
		$holes    = array();

		while ( substr( $dxf, $position ) !== $end ) {
			if ( preg_match( $circle, $dxf, $match, 0, $position ) ) {
				$position += strlen( $match[0] );
				$radius    = (float) $match[4];
				if ( $radius <= 0 ) {
					return null;
				}
				if ( 'PERCAGES' === $match[1] ) {
					$holes[] = array( (float) $match[2], (float) $match[3], $radius );
				} else {
					++$contours;
					$round = $radius;
					self::grow( $box, $match[2] - $radius, $match[3] - $radius );
					self::grow( $box, $match[2] + $radius, $match[3] + $radius );
				}
			} elseif ( substr( $dxf, $position, strlen( $polyline ) ) === $polyline ) {
				$position += strlen( $polyline );
				$points    = array();
				while ( preg_match( $vertex, $dxf, $match, 0, $position ) ) {
					$position += strlen( $match[0] );
					$points[]  = array( (float) $match[1], (float) $match[2], (float) $match[3] );
				}
				if ( count( $points ) < 2 || substr( $dxf, $position, strlen( $seqend ) ) !== $seqend ) {
					return null;
				}
				$position += strlen( $seqend );
				++$contours;
				foreach ( $points as $i => $point ) {
					self::grow_edge( $box, $point, $points[ ( $i + 1 ) % count( $points ) ] );
				}
			} else {
				return null;
			}
		}

		$width  = $box[2] - $box[0];
		$height = $box[3] - $box[1];
		if ( ! $contours || $width <= 0 || $height <= 0 || max( $width, $height ) > self::MAX_DIMENSION + 0.01 ) {
			return null;
		}

		$sizes = array();
		foreach ( $holes as $hole ) {
			if ( $hole[0] < $box[0] || $hole[0] > $box[2] || $hole[1] < $box[1] || $hole[1] > $box[3] ) {
				return null;
			}
			$size           = 'Ø ' . self::format( $hole[2] * 2, 1 ) . ' mm';
			$sizes[ $size ] = isset( $sizes[ $size ] ) ? $sizes[ $size ] + 1 : 1;
		}

		$parts = array();
		if ( 1 === $contours && $round ) {
			$parts[] = 'Rond : Ø ' . self::format( $round * 2, 1 ) . ' mm';
		}
		$parts[] = sprintf( 'Rectangle qui contient le dessin : %s × %s mm', self::format( $width, 1 ), self::format( $height, 1 ) );
		$parts[] = 'Surface de ce rectangle : ' . self::format( $width * $height / 1000000, 3 ) . ' m²';
		if ( $contours > 1 ) {
			$parts[] = 'Contours (verres et ouvertures) : ' . $contours;
		}
		if ( $sizes ) {
			$list = array();
			foreach ( $sizes as $size => $count ) {
				$list[] = $count . ' × ' . $size;
			}
			$parts[] = 'Trous : ' . implode( ', ', $list );
		}
		return implode( ' ; ', $parts );
	}

	/**
	 * Le PDF est réécrit à partir de son dessin et de son logo, puis comparé à celui reçu :
	 * rien d'autre (script, lien, pièce jointe) ne peut s'y trouver.
	 *
	 * @param string $pdf Contenu du fichier.
	 *
	 * @return bool
	 */
	public static function is_own_pdf( $pdf ) {
		if ( ! preg_match( '~\[0 0 (595\.28 841\.89|841\.89 595\.28)\]~', substr( $pdf, 0, 400 ), $page ) ||
			! preg_match( '~4 0 obj\n<< /Length (\d{1,6}) >>\nstream\n~', substr( $pdf, 0, 600 ), $match, PREG_OFFSET_CAPTURE ) ) {
			return false;
		}
		$start   = $match[0][1] + strlen( $match[0][0] );
		$content = (string) substr( $pdf, $start, (int) $match[1][0] );
		if ( ! self::is_drawing( $content ) ) {
			return false;
		}

		$logo = null;
		if ( preg_match( '~7 0 obj\n<< /Type /XObject /Subtype /Image /Width (\d{1,3}) /Height (\d{1,3}) /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length (\d{1,6}) >>\nstream\n~', $pdf, $match, PREG_OFFSET_CAPTURE, $start + strlen( $content ) ) ) {
			$logo = array(
				'width'  => (int) $match[1][0],
				'height' => (int) $match[2][0],
				'data'   => (string) substr( $pdf, $match[0][1] + strlen( $match[0][0] ), (int) $match[3][0] ),
			);
			$size = @getimagesizefromstring( $logo['data'] ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
			if ( ! $size || IMAGETYPE_JPEG !== $size[2] || $size[0] !== $logo['width'] || $size[1] !== $logo['height'] || false !== strpos( $logo['data'], 'endstream' ) ) {
				return false;
			}
		}

		return self::build_pdf( $page[1], $content, $logo ) === $pdf;
	}

	/** Le contenu ne comporte que des nombres, des textes et les opérateurs de pdf.js. */
	private static function is_drawing( $content ) {
		$bare = preg_replace( '~\((?:[^\\\\()\x00-\x1f]|\\\\[\\\\()])*+\)~', ' ', $content );
		if ( ! is_string( $bare ) || false !== strpos( $content, 'endstream' ) ) {
			return false;
		}
		$words = array_unique( preg_split( '~[ \n]+~', $bare, -1, PREG_SPLIT_NO_EMPTY ) );
		foreach ( array_diff( $words, self::PDF_OPERATORS ) as $word ) {
			if ( ! preg_match( '~\A-?\d{1,6}(\.\d{1,5})?\z~', $word ) ) {
				return false;
			}
		}
		return array() !== $words;
	}

	/** Même assemblage que assemble() dans pdf.js. */
	private static function build_pdf( $page, $content, $logo ) {
		$objects = array(
			'<< /Type /Catalog /Pages 2 0 R >>',
			'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
			'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' . $page . '] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >>' . ( $logo ? ' /XObject << /Logo 7 0 R >>' : '' ) . ' >> >>',
			'<< /Length ' . strlen( $content ) . " >>\nstream\n" . $content . "\nendstream",
			'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
			'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
		);
		if ( $logo ) {
			$objects[] = '<< /Type /XObject /Subtype /Image /Width ' . $logo['width'] . ' /Height ' . $logo['height'] .
				' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' . strlen( $logo['data'] ) . " >>\nstream\n" . $logo['data'] . "\nendstream";
		}

		$count = count( $objects ) + 1;
		$pdf   = "%PDF-1.4\n";
		$xref  = "xref\n0 " . $count . "\n0000000000 65535 f \n";
		foreach ( $objects as $i => $object ) {
			$xref .= sprintf( "%010d 00000 n \n", strlen( $pdf ) );
			$pdf  .= ( $i + 1 ) . " 0 obj\n" . $object . "\nendobj\n";
		}
		return $pdf . $xref . "trailer\n<< /Size " . $count . " /Root 1 0 R >>\nstartxref\n" . strlen( $pdf ) . "\n%%EOF\n";
	}

	/** Suite de couples code de groupe, valeur. */
	private static function dxf( ...$values ) {
		return implode( "\r\n", $values ) . "\r\n";
	}

	/** Agrandit la boîte [ minX, minY, maxX, maxY ] pour contenir le point. */
	private static function grow( &$box, $x, $y ) {
		$box = array( min( $box[0], $x ), min( $box[1], $y ), max( $box[2], $x ), max( $box[3], $y ) );
	}

	/** Agrandit la boîte pour contenir un côté, droit ou en arc (bulge = tangente du quart de l'angle). */
	private static function grow_edge( &$box, $a, $b ) {
		self::grow( $box, $a[0], $a[1] );
		$bulge = $a[2];
		if ( abs( $bulge ) < 1e-9 ) {
			return;
		}
		$k     = ( 1 - $bulge * $bulge ) / ( 4 * $bulge );
		$cx    = ( $a[0] + $b[0] ) / 2 - $k * ( $b[1] - $a[1] );
		$cy    = ( $a[1] + $b[1] ) / 2 + $k * ( $b[0] - $a[0] );
		$r     = hypot( $a[0] - $cx, $a[1] - $cy );
		$from  = $bulge > 0 ? $a : $b; // Départ de l'arc parcouru en sens anti-horaire.
		$start = atan2( $from[1] - $cy, $from[0] - $cx );
		$sweep = 4 * atan( abs( $bulge ) );
		for ( $i = 0; $i < 4; $i++ ) {
			$angle = $i * M_PI / 2;
			$turn  = fmod( $angle - $start + 4 * M_PI, 2 * M_PI );
			if ( $turn < $sweep ) {
				self::grow( $box, $cx + $r * cos( $angle ), $cy + $r * sin( $angle ) );
			}
		}
	}

	private static function format( $number, $decimals ) {
		return str_replace( '.', ',', (string) round( $number, $decimals ) );
	}
}
