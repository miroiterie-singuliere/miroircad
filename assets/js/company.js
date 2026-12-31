/**
 * Coordonnées de la société, lues dans societe.json et reprises dans le cartouche du plan PDF.
 */
( function ( M ) {
	'use strict';

	var LOGO = { width: 600, height: 300, weight: 90000 }; // Limites du logo dans le PDF (px, octets) : WordPress refuse un PDF de plus de 200 Ko.

	/**
	 * @param {string} url Adresse de societe.json.
	 * @return {Promise} { name, lines, logo }, logo valant null ou { data, width, height } en JPEG.
	 */
	M.loadCompany = function ( url ) {
		var address = new URL( url, document.baseURI ).href;
		return fetch( address, { cache: 'no-cache' } ).then( function ( response ) {
			if ( ! response.ok ) {
				throw new Error( 'societe.json est introuvable.' );
			}
			return response.json();
		} ).then( function ( settings ) {
			var company = M.readCompany( settings );
			if ( ! settings.logo ) {
				return company;
			}
			// Chemin du logo : à partir du dossier de societe.json.
			return loadLogo( new URL( settings.logo, address ).href ).then( function ( logo ) {
				company.logo = logo;
				return company;
			} );
		} );
	};

	/** Met en lignes le contenu de societe.json. Les champs vides ou absents sont sautés. */
	M.readCompany = function ( settings ) {
		var value = function ( key ) {
			return settings[ key ] === undefined || settings[ key ] === null ? '' : String( settings[ key ] ).trim();
		};
		return {
			name: value( 'nom' ),
			lines: value( 'adresse' ).split( '\n' ).concat(
				[ value( 'cp' ), value( 'ville' ) ].filter( Boolean ).join( ' ' ),
				value( 'tel' ) && 'Tél. ' + value( 'tel' ), value( 'mail' ), value( 'site' )
			).filter( Boolean ),
			site: value( 'site' ),
			logo: null,
		};
	};

	/**
	 * Nom de fichier sans extension : AAMMJJHHMMSS-site-titre-sha (année, mois, jour, heure, minutes, secondes).
	 *
	 * @param {Date}   date
	 * @param {string} site Adresse du site, avec ou sans https:// et www.
	 * @param {string} title Titre du dessin, sauté s'il est vide.
	 * @param {string} dxf  Contenu du DXF : le nom finit par les 8 premiers caractères de son SHA-256.
	 */
	M.fileName = function ( date, site, title, dxf ) {
		var stamp = [ date.getFullYear() % 100, date.getMonth() + 1, date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds() ].map( function ( value ) {
			return String( value ).padStart( 2, '0' );
		} ).join( '' );
		var host = String( site || '' ).trim().toLowerCase().replace( /^[a-z]+:\/\//, '' ).replace( /^www\./, '' ).replace( /[\/?#:].*$/, '' ).replace( /[^a-z0-9.-]+/g, '-' );
		var slug = String( title || '' ).toLowerCase().replace( /œ/g, 'oe' ).normalize( 'NFD' ).replace( /[\u0300-\u036f]/g, '' ).replace( /[^a-z0-9]+/g, '-' ).replace( /^-|-$/g, '' );
		return [ stamp, host || 'vitrage', slug, M.sha256( dxf ).slice( 0, 8 ) ].filter( Boolean ).join( '-' );
	};

	/** Convertit le logo (PNG, JPEG, SVG, WebP…) en JPEG sur fond blanc, seul format simple à mettre dans un PDF. */
	function loadLogo( url ) {
		return new Promise( function ( resolve, reject ) {
			var fail = function () {
				reject( new Error( 'Le logo indiqué dans societe.json ne s’ouvre pas.' ) );
			};
			var image = new Image();
			image.crossOrigin = 'anonymous';
			image.onerror = fail;
			image.onload = function () {
				var width = image.naturalWidth || 300;
				var height = image.naturalHeight || 150;
				var scale = Math.min( LOGO.width / width, LOGO.height / height );
				scale = /\.svg($|\?)/i.test( url ) ? scale : Math.min( 1, scale ); // Une photo ne gagne rien à être agrandie.
				var canvas = document.createElement( 'canvas' );
				canvas.width = Math.max( 1, Math.round( width * scale ) );
				canvas.height = Math.max( 1, Math.round( height * scale ) );
				var context = canvas.getContext( '2d' );
				context.fillStyle = '#fff';
				context.fillRect( 0, 0, canvas.width, canvas.height );
				context.drawImage( image, 0, 0, canvas.width, canvas.height );
				try {
					var data = '';
					[ 0.92, 0.8, 0.6, 0.4 ].some( function ( quality ) {
						data = atob( canvas.toDataURL( 'image/jpeg', quality ).split( ',' )[ 1 ] );
						return data.length < LOGO.weight;
					} );
					resolve( { data: data, width: canvas.width, height: canvas.height } );
				} catch ( error ) {
					fail();
				}
			};
			image.src = url;
		} );
	}
} )( window.MiroirCad = window.MiroirCad || {} );
