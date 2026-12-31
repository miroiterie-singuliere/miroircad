/**
 * Petits outils d'affichage partagés par les écrans.
 */
( function ( M ) {
	'use strict';

	var SVG_NS = 'http://www.w3.org/2000/svg';
	var ui = M.ui = {};

	ui.el = function ( tag, attributes, children ) {
		return fill( document.createElement( tag ), attributes, children );
	};

	ui.svg = function ( tag, attributes, children ) {
		return fill( document.createElementNS( SVG_NS, tag ), attributes, children );
	};

	function fill( node, attributes, children ) {
		Object.keys( attributes || {} ).forEach( function ( name ) {
			node.setAttribute( name, attributes[ name ] );
		} );
		node.append.apply( node, [].concat( children === undefined ? [] : children ) );
		return node;
	}

	ui.button = function ( label, onClick, className ) {
		var node = ui.el( 'button', { type: 'button', class: 'mcad-button ' + ( className || '' ) }, label );
		node.addEventListener( 'click', onClick );
		return node;
	};

	/**
	 * Champ nombre.
	 *
	 * @param {string}   label
	 * @param {number}   value
	 * @param {Function} onValue Reçoit le nombre, NaN si le champ est vide.
	 * @param {Object}   options { event: 'input' (à chaque frappe) ou 'change' (une fois validé), step }
	 */
	ui.number = function ( label, value, onValue, options ) {
		options = options || {};
		var field = ui.el( 'input', { type: 'number', min: 0, step: options.step || 'any', inputmode: 'decimal', value: value } );
		field.addEventListener( options.event || 'input', function () {
			onValue( field.value === '' ? NaN : Number( field.value ) );
		} );
		return ui.el( 'label', {}, [ ui.el( 'span', {}, label ), field ] );
	};

	/** Champ texte. */
	ui.text = function ( label, onValue, attributes ) {
		var field = ui.el( 'input', Object.assign( { type: 'text' }, attributes ) );
		field.addEventListener( 'input', function () {
			onValue( field.value.trim() );
		} );
		return ui.el( 'label', {}, [ ui.el( 'span', {}, label ), field ] );
	};

	/** Liste déroulante. choices : textes, ou couples [ valeur, texte ]. */
	ui.select = function ( label, choices, value, onValue ) {
		var field = ui.el( 'select', {}, choices.map( function ( choice ) {
			var pair = Array.isArray( choice ) ? choice : [ choice, choice ];
			return ui.el( 'option', { value: pair[ 0 ] }, pair[ 1 ] );
		} ) );
		field.value = value;
		field.addEventListener( 'change', function () {
			onValue( field.value );
		} );
		return ui.el( 'label', {}, [ ui.el( 'span', {}, label ), field ] );
	};

	ui.step = function ( title, content ) {
		return ui.el( 'fieldset', {}, [ ui.el( 'legend', {}, title ), content ] );
	};

	/** Points au format SVG. project convertit [ x, y ] en [ x, y ] à l'écran. */
	ui.points = function ( list, project ) {
		return list.map( function ( p ) {
			var q = project( p );
			return q[ 0 ].toFixed( 2 ) + ',' + q[ 1 ].toFixed( 2 );
		} ).join( ' ' );
	};

	ui.download = function ( blob, name ) {
		var url = URL.createObjectURL( blob );
		ui.el( 'a', { href: url, download: name } ).click();
		setTimeout( function () {
			URL.revokeObjectURL( url );
		}, 10000 );
	};
} )( window.MiroirCad = window.MiroirCad || {} );
