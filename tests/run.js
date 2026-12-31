/**
 * Tests sans dépendance : node tests/run.js [dossier]
 * Avec un dossier, y écrit aussi les DXF et PDF d'exemple pour les ouvrir dans un autre logiciel.
 */
'use strict';

const assert = require( 'assert' );
const fs = require( 'fs' );
const path = require( 'path' );
const vm = require( 'vm' );

const context = vm.createContext( { window: {}, document: { readyState: 'complete', querySelectorAll: () => [] } } );
[ 'config', 'curves', 'geometry', 'measures', 'sketch', 'combine', 'magnets', 'layout', 'dxf', 'pdf', 'ui', 'company', 'sha256', 'library', 'output', 'viewport', 'editor', 'app' ].forEach( ( name ) => {
	vm.runInContext( fs.readFileSync( path.join( __dirname, '../assets/js', name + '.js' ), 'utf8' ), context );
} );
const M = context.window.MiroirCad;

/** Surface de verre, ouvertures déduites mais pas les trous. */
const area = ( model ) => model.shapes.reduce( ( sum, shape ) =>
	shape.cutouts.reduce( ( rest, outline ) => rest + M.signedArea( M.flatten( { outline } ) ), sum + M.signedArea( M.flatten( shape ) ) ), 0 );

const output = process.argv[ 2 ];

function check( name, model, rows, expected, holes ) {
	assert.deepStrictEqual( Array.from( model.errors ), [], name );
	assert( Math.abs( area( model ) / expected - 1 ) < 0.001, name + ' : surface ' + area( model ) + ' au lieu de ' + expected );
	assert.strictEqual( model.shapes.reduce( ( sum, shape ) => sum + shape.holes.length, 0 ), holes, name );

	const dxf = M.toDxf( model );
	assert( /^[\x00-\x7f]*$/.test( dxf ) && ! /NaN|Infinity|undefined/.test( dxf ), name + ' : DXF' );
	assert.strictEqual( dxf.split( '\r\n' ).length % 2, 1, name + ' : couples DXF' );

	const layout = M.layout( model, 480, 440, 13 );
	layout.lines.concat( layout.overlay ).forEach( ( l ) => l.forEach( ( value, i ) => {
		assert( value >= 0 && value <= ( i % 2 ? 440 : 480 ), name + ' : cote hors cadre' );
	} ) );

	[ false, true ].forEach( ( landscape ) => checkPdf( name + ( landscape ? '-paysage' : '' ), model, rows, landscape ) );
	if ( output ) {
		fs.writeFileSync( path.join( output, name + '.dxf' ), dxf );
	}
}

function checkPdf( name, model, rows, landscape ) {
	const pdf = Buffer.from( M.toPdf( model, rows, { landscape, number: '270105094107' } ) );
	const xref = Number( /startxref\n(\d+)/.exec( pdf.toString( 'latin1' ) )[ 1 ] );
	assert.strictEqual( pdf.toString( 'latin1', xref, xref + 4 ), 'xref', name + ' : PDF' );

	if ( output ) {
		fs.writeFileSync( path.join( output, name + '.pdf' ), pdf );
	}
}

// Dessin libre.
const S = M.sketch;
const starts = [
	{ id: 'rectangle', points: [ [ 0, 0 ], [ 800, 0 ], [ 800, 600 ], [ 0, 600 ] ] },
	{ id: 'triangle', points: [ [ 0, 0 ], [ 800, 0 ], [ 400, 600 ] ] },
	{ id: 'l', points: [ [ 0, 0 ], [ 800, 0 ], [ 800, 300 ], [ 400, 300 ], [ 400, 700 ], [ 0, 700 ] ] },
	{ id: 'arch', points: [ [ 0, 0 ], [ 800, 0 ], [ 800, 700, 0.5 ], [ 0, 700 ] ] },
	{ id: 'round', round: true, points: [ [ 0, 350, 1 ], [ 700, 350, 1 ] ] },
];
const start = ( id ) => {
	const { points, round } = starts.find( ( item ) => item.id === id );
	return Object.assign( S.create( points ), round ? { round } : {} );
};
const xy = ( sketch ) => sketch.points.map( ( p ) => [ p.x, p.y ].join() ).join( ' ' );
const withHoles = ( sketch, holes ) => Object.assign( S.clone( sketch ), { holes } );
const withRadius = ( sketch, i, radius ) => {
	const next = S.clone( sketch );
	next.points[ i ].radius = radius;
	return next;
};
const rectangle = start( 'rectangle' );
var drawings = 0;

function checkSketch( name, sketch, expected ) {
	check( 'dessin-' + name, S.toModel( sketch ), S.summary( sketch ), expected, S.shapes( sketch ).reduce( ( sum, shape ) => sum + shape.holes.length, 0 ) );
	drawings++;
}

assert.strictEqual( xy( S.setLength( rectangle, 0, 1000 ) ), '0,0 1000,0 1000,600 0,600', 'élargir garde un rectangle' );
assert.strictEqual( xy( S.normalise( S.setLength( rectangle, 2, 1000 ) ) ), '0,0 1000,0 1000,600 0,600', 'idem par le haut' );
assert.strictEqual( xy( S.moveSide( rectangle, 1, 50 ) ), '0,0 850,0 850,600 0,600', 'tirer un côté' );
assert.strictEqual( xy( S.setLength( start( 'l' ), 0, 900 ) ), '0,0 900,0 900,300 400,300 400,700 0,700', 'élargir le bas du L' );
const domed = M.bounds( S.toModel( S.setRise( rectangle, 2, 100 ) ) );
assert( Math.abs( domed.maxY - 700 ) < 1e-6, 'hauteur exacte sous un arrondi : ' + domed.maxY );

// Calque et cotes.
const R = M.measures;
const placed = S.tidy( S.placeOn( rectangle, { width: 1200, height: 900 } ) );
const length = ( sketch, measure ) => {
	const line = R.resolve( sketch, measure );
	return line && Math.round( line.length * 1000 ) / 1000;
};
const holed = S.tidy( withHoles( placed, [ { x: 300, y: 250, r: 5 } ] ) );
const diagonal = { from: R.cornerRef( holed, 0 ), to: R.cornerRef( holed, 2 ), direction: 'direct', offset: 60 };
const toRight = { from: R.holeRef( holed, 0 ), to: R.sideRef( holed, 1 ), direction: 'direct', offset: 30 };
const between = { from: R.sideRef( holed, 0 ), to: R.sideRef( holed, 2 ), direction: 'direct', offset: -40 };
const flipped = S.tidy( Object.assign( S.clone( holed ), { points: S.clone( holed ).points.reverse(), measures: [ diagonal, toRight, between ] } ) );

assert.strictEqual( xy( placed ), '200,150 1000,150 1000,750 200,750', 'verre centré sur le calque' );
assert.deepStrictEqual( [ 'direct', 'x', 'y' ].map( ( direction ) => length( holed, Object.assign( {}, diagonal, { direction } ) ) ), [ 1000, 800, 600 ] );
assert.strictEqual( length( holed, toRight ), 700, 'trou au côté droit' );
assert.strictEqual( length( holed, between ), 600, 'entre deux côtés parallèles' );
assert.strictEqual( length( holed, { from: R.sideRef( holed, 0 ), to: R.sideRef( holed, 1 ), direction: 'direct', offset: 0 } ), null, 'côtés non parallèles' );
assert.deepStrictEqual( Array.from( flipped.measures, ( item ) => length( flipped, item ) ), [ 1000, 700, 600 ], 'les cotes suivent un contour retourné' );
assert.strictEqual( length( S.setLength( holed, 0, 900 ), toRight ), 800, 'la cote suit le côté' );
assert.strictEqual( S.tidy( S.removePoint( flipped, flipped.points.findIndex( ( p ) => p.id === diagonal.to.id ) ) ).measures.length, 0, 'cotes orphelines retirées' );
assert( R.defaultOffset( holed, { from: R.cornerRef( holed, 0 ), to: R.cornerRef( holed, 1 ), direction: 'direct' }, 50 ) === -50, 'cote du bas placée dessous' );
const facts = ( sketch ) => Array.from( S.summary( sketch ), ( row ) => row[ 1 ] );
assert.deepStrictEqual( facts( start( 'triangle' ) ), [ 'Dessin libre, 3 côtés', '800 × 600 mm', '0,48 m²' ], 'rectangle contenant et surface' );
assert.deepStrictEqual( facts( S.setRise( rectangle, 2, 100 ) ).slice( 1 ), [ '800 × 700 mm', '0,56 m²' ], 'arrondi compris' );
assert.deepStrictEqual( facts( start( 'round' ) ), [ 'Rond, Ø 700 mm', '700 × 700 mm', '0,49 m²' ] );
checkSketch( 'cotes', flipped, 480000 );
const slanted = S.toModel( withRadius( start( 'triangle' ), 0, 80 ) );
assert( Math.abs( M.bounds( slanted ).minX ) < 1e-6, 'les cotes partent du bord réel du verre' );
assert.strictEqual( S.removePoint( start( 'triangle' ), 0 ).points.length, 3, 'un triangle garde ses 3 coins' );

const round = withHoles( start( 'round' ), [ { x: 350, y: 350, r: 20 } ] );
const bigRound = S.normalise( S.setDiameter( round, 900 ) );
assert.deepStrictEqual( [ bigRound.holes[ 0 ].x, bigRound.holes[ 0 ].y ], [ 450, 450 ], 'le trou reste au centre du rond' );
assert( /CIRCLE\r\n8\r\nCONTOUR/.test( M.toDxf( S.toModel( round ) ) ), 'un rond est un vrai cercle dans le DXF' );
checkSketch( 'rond', round, Math.PI * 350 * 350 );
checkSketch( 'rond-900', bigRound, Math.PI * 450 * 450 );
checkSketch( 'rond-libre', S.freeRound( round ), Math.PI * 350 * 350 );
checkSketch( 'triangle', start( 'triangle' ), 240000 );
checkSketch( 'l', start( 'l' ), 400000 );
checkSketch( 'horaire', S.create( [ [ 0, 600 ], [ 800, 600 ], [ 800, 0 ], [ 0, 0 ] ] ), 480000 );
checkSketch( 'encoche', S.addNotch( rectangle, 1 ), 470000 );
checkSketch( 'coin-arrondi', withRadius( rectangle, 2, 100 ), 480000 - ( 1 - Math.PI / 4 ) * 10000 );
checkSketch( 'coin-rentrant', withRadius( start( 'l' ), 3, 100 ), 400000 + ( 1 - Math.PI / 4 ) * 10000 );
checkSketch( 'demi-cercle', S.setRise( rectangle, 2, 400 ), 480000 + Math.PI * 80000 );
checkSketch( 'creux', S.setRise( rectangle, 2, -400 ), 480000 - Math.PI * 80000 );
checkSketch( 'arc-coupe', S.addPoint( S.setRise( rectangle, 2, 400 ), 2 ), 480000 + Math.PI * 80000 );
checkSketch( 'retourne', S.normalise( S.movePoint( S.setRise( start( 'triangle' ), 0, -100 ), 2, 400, -600 ) ),
	240000 + ( () => { const r = ( 400 * 400 + 100 * 100 ) / 200; const a = 2 * Math.asin( 400 / r ); return r * r * ( a - Math.sin( a ) ) / 2; } )() );
checkSketch( 'libre', withHoles( withRadius( S.setRise( S.create( [ [ 0, 0 ], [ 900, 0 ], [ 1000, 500 ], [ 600, 800 ], [ 100, 650 ] ] ), 2, 60 ), 0, 80 ),
	[ { x: 200, y: 150, r: 10 }, { x: 800, y: 150, r: 10 }, { x: 500, y: 500, r: 40 } ] ), area( S.toModel( withRadius( S.setRise( S.create( [ [ 0, 0 ], [ 900, 0 ], [ 1000, 500 ], [ 600, 800 ], [ 100, 650 ] ] ), 2, 60 ), 0, 80 ) ) ) );

// Un trou se cote depuis les bords les plus proches.
const cornered = withHoles( rectangle, [ { x: 100, y: 450, r: 7 }, { x: 700, y: 150, r: 7 } ] );
assert.deepStrictEqual( Array.from( S.toModel( cornered ).dims, ( dim ) => [ dim.side, dim.from.join(), dim.text ].join( ' ' ) ),
	[ 'top 0,600 100', 'top 800,600 100', 'right 800,600 150', 'right 800,0 150' ] );
checkSketch( 'trous-bords', cornered, 480000 );

// Un trou qui dépasse se fond dans le contour.
const notched = S.tidy( withHoles( rectangle, [ { x: 600, y: 600, r: 150 } ] ) );
assert( S.isHoleCrossing( notched, 0 ) && ! S.isHoleCrossing( cornered, 0 ), 'trou qui dépasse' );
assert( /dépasse/.test( S.toModel( notched ).errors.join() ), 'trou qui dépasse signalé' );
checkSketch( 'trou-soustrait', S.tidy( S.cutHole( notched, 0, 'subtract' ) ), 480000 - Math.PI * 11250 );
checkSketch( 'trou-ajoute', S.tidy( S.cutHole( notched, 0, 'union' ) ), 480000 + Math.PI * 11250 );

assert.deepStrictEqual( Array.from( S.sideTexts( S.cutHole( withHoles( rectangle, [ { x: 550, y: 530, r: 150 } ] ), 0, 'subtract' ) ) ).filter( ( text ) => /^R/.test( text ) ), [ 'R 150' ], 'un seul rayon par arc' );
assert.deepStrictEqual( Array.from( S.sideTexts( S.freeRound( start( 'round' ) ) ) ).join( '' ), 'R 350' );

// Courbes de Bézier.
const C = M.curves;
const near = ( value, expected, tolerance, message ) => assert( Math.abs( value - expected ) <= tolerance, message + ' : ' + value + ' au lieu de ' + expected );
const surface = ( shapes ) => shapes.reduce( ( sum, shape ) => sum + area( { shapes: [ { outline: S.outline( shape ), cutouts: shape.cutouts.map( ( cutout ) => cutout.points ) } ] } ) -
	shape.holes.reduce( ( total, hole ) => total + Math.PI * hole.r * hole.r, 0 ), 0 );
const blob = Object.assign( S.shape( [] ), { points: S.throughPoints( [ { x: 100, y: 100 }, { x: 700, y: 50 }, { x: 800, y: 500 }, { x: 300, y: 650 } ], true ) } );
const curved = S.setCurve( rectangle, 1 );
const curvedArea = 480000 + 600 * 120 / 2;
near( surface( [ S.addPoint( curved, 1, 0.3 ) ] ), surface( [ curved ] ), 1, 'ajouter un point ne change pas la courbe' );
C.edges( blob.points ).forEach( ( e ) => {
	const arcs = C.toArcs( e, 0.02 );
	for ( let t = 0; t <= 1; t += 0.01 ) {
		assert( Math.min( ...arcs.map( ( arc ) => C.nearest( arc, C.at( e, t ) ).distance ) ) < 0.025, 'arcs du DXF fidèles à la courbe' );
	}
	assert( arcs.length < 60, 'nombre d’arcs raisonnable : ' + arcs.length );
} );
const pulled = S.moveControl( blob, 1, 'c1', 900, 60 );
near( Math.abs( ( pulled.points[ 0 ].c2.x - 700 ) * 10 - ( pulled.points[ 0 ].c2.y - 50 ) * 200 ), 0, 1e-6, 'les poignées restent alignées' );
checkSketch( 'courbe-cote', curved, curvedArea );
checkSketch( 'courbe-libre', blob, surface( [ blob ] ) );
checkSketch( 'courbe-point-retire', S.removePoint( blob, 2 ), surface( [ S.removePoint( blob, 2 ) ] ) );

// Plusieurs formes et découpe : la seconde forme, choisie, coupe la première.
const over = ( base, shape ) => S.tidy( S.add( base, shape ) );
const disc = over( rectangle, S.round( { x: 800, y: 0 }, 400 ) );
const quarter = Math.PI * 10000;
const cut = ( sketch, operation ) => S.tidy( S.cut( sketch, operation ) );

// Le calque suit le dessin.
const onSheet = ( x, y ) => {
	const grown = S.growSheet( Object.assign( S.move( rectangle, x, y ), { sheet: { width: 1200, height: 900 } } ) );
	const b = S.boundsAll( grown.sketch );
	return [ grown.sketch.sheet.width, grown.sketch.sheet.height, grown.dx, grown.dy, b.minX, b.minY ].join();
};
assert.strictEqual( onSheet( 200, 150 ), '1200,900,0,0,200,150', 'calque inchangé' );
assert.strictEqual( onSheet( 200, 350 ), '1200,1100,0,0,200,350', 'dépasse en haut' );
assert.strictEqual( onSheet( -30, 150 ), '1400,900,200,0,170,150', 'dépasse à gauche' );
assert.strictEqual( onSheet( 1e5, 150 ).split( ',' )[ 0 ], String( M.config.maxSheet ), 'taille maximale' );

// En-tête du PDF.
const company = M.readCompany( { nom: 'Cœur (de) Verre', adresse: '1 rue Haute\nBât. B', cp: 34000, ville: 'Montpellier', tel: '01 02', mail: 'a@b.fr' } );
assert.deepStrictEqual( Array.from( company.lines ), [ '1 rue Haute', 'Bât. B', '34000 Montpellier', 'Tél. 01 02', 'a@b.fr' ] );
const pdfText = ( who ) => Buffer.from( M.toPdf( S.toModel( rectangle ), [], { company: who, date: new Date( 2027, 0, 5 ) } ) ).toString( 'latin1' );
assert( pdfText( company ).includes( 'C\x9cur \\(de\\) Verre' ), 'nom dans le PDF' );
assert.strictEqual( pdfText( M.readCompany( {} ) ), pdfText( null ), 'fichier vide : pas d’en-tête' );
const withLogo = pdfText( Object.assign( {}, company, { logo: { data: '\xff\xd8\xff', width: 200, height: 100 } } ) );
assert( withLogo.includes( '/Logo Do' ) && withLogo.includes( '/Length 3 >>\nstream\n\xff\xd8\xff\nendstream' ), 'logo dans le PDF' );

// Échelle du plan : la plus grande de la liste qui tient sur la feuille.
assert.deepStrictEqual( [ M.planScale( S.toModel( rectangle ), false ), M.planScale( S.toModel( rectangle ), true ) ], [ '1:5', '1:5' ] );
assert.strictEqual( M.planScale( S.toModel( S.rectangle( { x: 0, y: 0 }, { x: 100, y: 100 } ) ), false ), '1:1' );
const wide = S.toModel( S.rectangle( { x: 0, y: 0 }, { x: 1200, y: 400 } ) );
assert.deepStrictEqual( [ M.planScale( wide, false ), M.planScale( wide, true ) ], [ '1:10', '1:5' ] );

// SHA-256 : comparé à celui de Node, autour des tailles de bloc.
[ 0, 1, 55, 56, 63, 64, 119, 120, 5000 ].forEach( ( size ) => {
	const string = 'miroircad'.repeat( 600 ).slice( 0, size );
	assert.strictEqual( M.sha256( string ), require( 'crypto' ).createHash( 'sha256' ).update( string ).digest( 'hex' ) );
} );

// Nom des fichiers.
const moment = new Date( 2027, 0, 5, 9, 41, 7 );
[ 'www.exemple.fr', 'https://www.Exemple.fr/contact?x=1', ' exemple.fr ' ].forEach( ( site ) => assert.strictEqual( M.fileName( moment, site, '', 'abc' ), '270105094107-exemple.fr-ba7816bf' ) );
assert.strictEqual( M.fileName( moment, '', '', 'abc' ), '270105094107-vitrage-ba7816bf' );

assert.strictEqual( M.fileName( moment, 'exemple.fr', ' Crédence d’été / Cœur n°2 ', 'abc' ), '270105094107-exemple.fr-credence-d-ete-coeur-n-2-ba7816bf' );
assert.strictEqual( M.fileName( moment, 'exemple.fr', '../..', 'abc' ), '270105094107-exemple.fr-ba7816bf' );

// Dupliquer un trou en ligne.
const first = S.tidy( withHoles( rectangle, [ { x: 50, y: 60, r: 5 } ] ) );
const row = S.tidy( S.copyHole( first, 0, 'x', 3, 200 ) );
assert.strictEqual( row.holes.map( ( hole ) => [ hole.x, hole.y, hole.r ].join() ).join( ' ' ), '50,60,5 250,60,5 450,60,5 650,60,5' );
assert.strictEqual( new Set( row.holes.map( ( hole ) => hole.id ) ).size, 4, 'numéros des copies' );
assert.strictEqual( S.copyHole( first, 0, 'x', 4, 200 ), null, 'copie hors du verre' );
assert.strictEqual( S.copyHole( row, 0, 'x', 1, 200 ), null, 'copie sur un autre trou' );
assert.strictEqual( S.copyHole( row, 3, 'y', 2, 240 ).holes[ 5 ].y, 540 );
checkSketch( 'quatre-trous', row, 480000 );

// Aimantation d'un rond.
const magnets = M.createMagnets( [ rectangle, S.round( { x: 800, y: 300 }, 200 ) ] );
const toGrid = ( value ) => Math.round( value / 10 ) * 10;
assert.strictEqual( JSON.stringify( [ { x: 4, y: -5 }, { x: 797, y: 204 }, { x: 803, y: 297 }, { x: 300, y: 300 } ].map( ( p ) => magnets.center( p, 15 ) ) ),
	'[{"x":0,"y":0},{"x":800,"y":200},{"x":800,"y":300},null]', 'coin, croisement, centre, rien' );
assert.strictEqual( magnets.radius( { x: 400, y: 300, r: 292 }, 15 ).r, 300 );
assert.strictEqual( magnets.tangent( { x: 400, y: 300, r: 100 }, 15, toGrid ), null );
const touching = ( base, circle ) => {
	const place = M.createMagnets( [ base ] ).tangent( circle, 15, toGrid );
	place.marks.forEach( ( mark ) => near( Math.hypot( mark.x - place.x, mark.y - place.y ), circle.r, 1e-5, 'rond tangent' ) );
	return place;
};
near( touching( rectangle, { x: 695, y: 496, r: 100 } ).x, 700, 1e-6, 'deux côtés' );
near( touching( rectangle, { x: 403, y: 705, r: 100 } ).y, 700, 1e-6, 'par l’extérieur' );
// Enlever le bout de verre entre un rond tangent et le coin : le coin prend l'arrondi du rond.
const corners = [ [ 750, 550 ], [ 50, 50 ] ].reduce( ( sketch, [ x, y ] ) => over( sketch, S.round( { x, y }, 100 ) ), withHoles( rectangle, [ { x: 200, y: 200, r: 10 } ] ) );
const trimmed = S.trim( S.activate( corners, 1 ), { x: 780, y: 600 } );
assert.strictEqual( S.shapes( trimmed ).length, 2, 'l’autre rond reste' );
assert.strictEqual( S.trim( S.activate( corners, 1 ), { x: 750, y: 550 } ), null, 'rien à enlever dans le rond' );
checkSketch( 'coins-ronds', S.tidy( S.trim( trimmed, { x: 0, y: 0 } ) ), 480000 - 2 * ( 2500 - Math.PI * 625 ) );
// Tangent de l'intérieur : la réunion ne change rien, la soustraction ne laisserait pas de verre au contact.
[ [ 'rectangle', 259, 99, 113.3 ], [ 'rectangle', 695, 496, 100 ], [ 'triangle', 230, 200, 80 ], [ 'arch', 420, 790, 100 ], [ 'round', 550, 430, 140 ] ].forEach( ( [ id, x, y, r ] ) => {
	const base = start( id );
	const drawing = over( base, S.round( touching( base, { x, y, r } ), 2 * r ) );
	near( surface( S.shapes( S.cut( drawing, 'union' ) ) ), surface( [ base ] ), 1, id + ' réuni à un rond tangent' );
	assert( S.toModel( S.cut( drawing, 'subtract' ) ).errors.length, id + ' percé par un rond tangent' );
} );
assert( /chevauchent/.test( S.toModel( disc ).errors.join() ), 'chevauchement signalé' );
checkSketch( 'coupe-exterieur', cut( disc, 'subtract' ), 480000 - quarter );
checkSketch( 'coupe-interieur', cut( disc, 'intersect' ), quarter );
checkSketch( 'coupe-reunion', cut( disc, 'union' ), 480000 + 3 * quarter );
assert.strictEqual( cut( disc, 'subtract' ).points.length, 5, 'un seul arc à la place du coin' );
const drilled = cut( over( rectangle, S.round( { x: 400, y: 300 }, 200 ) ), 'subtract' );
assert.deepStrictEqual( [ drilled.holes.length, drilled.holes[ 0 ].r ], [ 1, 100 ], 'un rond à l’intérieur devient un trou' );
checkSketch( 'coupe-trou', drilled, 480000 );
const opened = cut( over( rectangle, S.rectangle( { x: 200, y: 200 }, { x: 500, y: 400 } ) ), 'subtract' );
assert.strictEqual( opened.cutouts.length, 1, 'un rectangle à l’intérieur devient une ouverture' );
checkSketch( 'coupe-ouverture', opened, 420000 );
const split = cut( over( rectangle, S.rectangle( { x: 300, y: -50 }, { x: 400, y: 700 } ) ), 'subtract' );
assert.deepStrictEqual( [ S.shapes( split ).length, facts( split )[ 0 ] ], [ 2, '2 verres séparés' ] );
checkSketch( 'coupe-en-deux', split, 420000 );
checkSketch( 'coupe-courbe', cut( over( rectangle, S.move( blob, 300, 200 ) ), 'subtract' ), surface( M.combine( rectangle, S.move( blob, 300, 200 ), 'subtract' ) ) );
assert.strictEqual( M.overlap( rectangle, S.move( rectangle, 800, 0 ) ), false, 'deux formes accolées ne se chevauchent pas' );
near( surface( M.combine( rectangle, S.move( rectangle, 800, 0 ), 'union' ) ), 960000, 1, 'réunion de deux formes accolées' );
const framed = cut( over( rectangle, S.rectangle( { x: -50, y: -50 }, { x: 950, y: 950 } ) ), 'subtract' );
assert.strictEqual( framed.cutouts.length, 1, 'la forme contenue perce celle qui la contient' );
checkSketch( 'coupe-cadre', framed, 520000 );
assert.strictEqual( S.cut( over( rectangle, rectangle ), 'subtract' ), null, 'rien ne resterait' );
const linked = S.tidy( Object.assign( S.clone( holed ), { measures: [ diagonal, toRight ] } ) );
const joined = over( linked, S.round( { x: 1000, y: 150 }, 100 ) );
assert.deepStrictEqual( Array.from( joined.measures, ( item ) => length( joined, item ) ), [ 1000, 700 ], 'les cotes restent sur leur forme' );
assert.strictEqual( S.shapes( S.removeShape( S.removeShape( joined ) ) ).length, 0, 'calque vide' );
assert( S.toModel( S.removeShape( rectangle ) ).errors.length, 'calque vide refusé' );

// Formes au hasard : les surfaces des trois découpes doivent se recouper.
let seed = 7;
const random = ( min, max ) => {
	seed = ( seed * 16807 ) % 2147483647;
	return min + ( max - min ) * seed / 2147483647;
};
const grid = ( value ) => Math.round( value / 50 ) * 50;
const anyShape = () => {
	const x = grid( random( 0, 600 ) ), y = grid( random( 0, 600 ) ), size = grid( random( 200, 600 ) );
	const star = [ 0, 1, 2, 3, 4 ].map( ( i ) => ( { x: x + size * random( 0.4, 1 ) * Math.cos( i * 1.2566 ), y: y + size * random( 0.4, 1 ) * Math.sin( i * 1.2566 ) } ) );
	return [
		() => S.rectangle( { x, y }, { x: x + size, y: y + grid( random( 200, 600 ) ) } ),
		() => S.round( { x, y }, size ),
		() => S.shape( star.map( ( p ) => [ p.x, p.y ] ) ),
		() => Object.assign( S.shape( [] ), { points: S.throughPoints( star, true ) } ),
		() => S.move( S.setRise( rectangle, 2, 150 ), x, y ),
		() => S.move( drilled, x, y ),
		() => S.move( opened, x, y ),
	][ Math.floor( random( 0, 7 ) ) ]();
};
let pairs = 0;
for ( let i = 0; i < 300; i++ ) {
	const a = S.tidy( anyShape() );
	const b = S.tidy( anyShape() );
	if ( S.isCrossed( a ) || S.isCrossed( b ) ) {
		continue;
	}
	const parts = {};
	[ 'union', 'subtract', 'intersect' ].forEach( ( operation ) => {
		const shapes = M.combine( a, b, operation );
		assert( shapes, 'découpe ' + i + ' ' + operation );
		parts[ operation ] = surface( shapes );
	} );
	near( parts.subtract + parts.intersect, surface( [ a ] ), 60, 'découpe ' + i );
	near( parts.union, surface( [ a ] ) + surface( [ b ] ) - parts.intersect, 60, 'réunion ' + i );
	pairs++;
}

[
	[ 'croisé', S.create( [ [ 0, 0 ], [ 800, 600 ], [ 800, 0 ], [ 0, 500 ] ] ) ],
	[ 'points confondus', S.movePoint( rectangle, 1, 0, 0 ) ],
	[ 'demi-tour', S.create( [ [ 0, 0 ], [ 800, 0 ], [ 400, 0 ], [ 400, 300 ] ] ) ],
	[ 'trop petit', S.create( [ [ 0, 0 ], [ 40, 0 ], [ 40, 600 ], [ 0, 600 ] ] ) ],
	[ 'trop grand', S.setLength( rectangle, 0, 4000 ) ],
	[ 'rayon trop grand', withRadius( rectangle, 0, 700 ) ],
	[ 'trou dehors', withHoles( rectangle, [ { x: 900, y: 100, r: 5 } ] ) ],
].forEach( ( [ name, sketch ] ) => assert( S.toModel( sketch ).errors.length, 'dessin à refuser : ' + name ) );

console.log( 'OK : ' + drawings + ' vitrages exportés, ' + pairs + ' découpes au hasard justes, dessins invalides refusés.' );
