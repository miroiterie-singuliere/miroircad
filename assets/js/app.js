/**
 * Démarrage : installe le dessin et le bas de page dans chaque élément .miroircad.
 */
( function ( M ) {
	'use strict';

	function mount( root ) {
		var output = M.createOutput( root.dataset );
		var editor = M.createEditor( output.update );
		output.connect( editor );
		root.replaceChildren( editor.node, output.node );
	}

	function start() {
		document.querySelectorAll( '.miroircad' ).forEach( mount );
	}

	if ( document.readyState === 'loading' ) {
		document.addEventListener( 'DOMContentLoaded', start );
	} else {
		start();
	}
} )( window.MiroirCad = window.MiroirCad || {} );
