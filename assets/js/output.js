/**
 * Bas de page : récapitulatif, téléchargements et panier.
 *
 * L'ajout au panier apparaît si settings contient ajaxUrl, nonce et product
 * (attributs data-* posés par le code court WordPress).
 */
( function ( M ) {
	'use strict';

	var ui = M.ui;

	/** @return {Object} { node, update( model, rows ), connect( editor ) } */
	M.createOutput = function ( settings ) {
		var model = null;
		var rows = [];
		var quantity = 1;

		var company = null; // Cartouche du PDF et site du nom de fichier.
		var named = { drawing: '', date: null }; // Dernier dessin téléchargé et son heure.
		var title = ''; // Titre donné par l'utilisateur.
		var landscape = false; // Format du plan.
		var note = ui.el( 'p', { class: 'mcad-message' } );
		// Sans coordonnées lisibles, le PDF sort simplement sans coordonnées de société.
		var ready = settings.company ? M.loadCompany( settings.company ).then( function ( loaded ) {
			company = loaded;
		} ).catch( function ( error ) {
			var reason = error instanceof SyntaxError ? 'societe.json contient une faute de frappe (virgule ou guillemet).' : error instanceof TypeError ? 'societe.json n’a pas pu être lu.' : error.message;
			window.console.warn( 'miroircad : ' + reason, error );
			if ( ! settings.ajaxUrl ) { // Pas devant les clients de la boutique.
				note.textContent = reason + ' Le PDF sera sans coordonnées de société.';
			}
		} ) : Promise.resolve();

		var format = ui.select( 'Format du plan', [ [ 'portrait', 'A4 portrait' ], [ 'paysage', 'A4 paysage' ] ], 'portrait', function ( value ) {
			landscape = value === 'paysage';
		} );
		format.className = 'mcad-format';

		var titleField = ui.text( 'Titre du dessin', function ( value ) {
			title = value;
		}, { maxlength: 60, placeholder: 'Exemple : Crédence cuisine' } );
		var library = ui.el( 'div', {}, titleField ); // Complété par connect().

		var recap = ui.el( 'dl', { class: 'mcad-recap' } );
		var message = ui.el( 'p', { class: 'mcad-message', role: 'status' } );
		var buttons = [
			ui.button( 'Télécharger le plan (PDF)', function () {
				ready.then( function () {
					ui.download( pdfFile(), fileName() + '.pdf' );
				} );
			} ),
			ui.button( 'Télécharger le fichier de découpe (DXF)', function () {
				ready.then( function () {
					ui.download( dxfFile(), fileName() + '.dxf' );
				} );
			} ),
		];
		var cart = '';

		if ( settings.ajaxUrl && settings.product ) {
			var cartButton = ui.button( 'Ajouter au panier', addToCart, 'mcad-button-main' );
			buttons.push( cartButton );
			cart = ui.el( 'div', { class: 'mcad-cart' }, [
				ui.number( 'Quantité', quantity, function ( value ) { quantity = value; }, { step: 1 } ),
				cartButton,
			] );
		}

		var node = ui.el( 'div', { class: 'mcad-output' }, [
			ui.step( 'Votre vitrage', ui.el( 'div', {}, [
				recap,
				library,
				cart,
				format,
				ui.el( 'div', { class: 'mcad-actions' }, buttons.slice( 0, 2 ) ),
				message,
				note,
			] ) ),
		] );

		function refresh() {
			var valid = isValid();
			message.textContent = valid ? '' : 'Corrigez le dessin pour pouvoir continuer.';
			recap.hidden = ! valid;
			format.hidden = ! valid;
			buttons.forEach( function ( button ) {
				button.disabled = ! valid;
			} );
			if ( valid ) {
				format.querySelectorAll( 'option' ).forEach( function ( option, i ) {
					option.textContent = ( i ? 'A4 paysage' : 'A4 portrait' ) + ', échelle ' + M.planScale( model, !! i );
				} );
				recap.replaceChildren.apply( recap, [].concat.apply( [], rows.map( function ( row ) {
					return [ ui.el( 'dt', {}, row[ 0 ] ), ui.el( 'dd', {}, row[ 1 ] ) ];
				} ) ) );
			}
		}

		function isValid() {
			return !! model && ! model.errors.length;
		}

		/** Le PDF et le DXF d'un même dessin portent le même nom : l'heure du premier téléchargement. */
		function fileName() {
			var drawing = M.toDxf( model );
			if ( drawing !== named.drawing ) {
				named = { drawing: drawing, date: new Date() };
			}
			return M.fileName( named.date, company && company.site || window.location.hostname, title, drawing );
		}

		function dxfFile() {
			return new Blob( [ M.toDxf( model ) ], { type: 'application/dxf' } );
		}

		function pdfFile() {
			var number = fileName().split( '-' )[ 0 ]; // Le numéro du plan est le début du nom de fichier.
			return new Blob( [ M.toPdf( model, rows, { title: title, landscape: landscape, company: company, number: number, date: named.date } ) ], { type: 'application/pdf' } );
		}

		function addToCart() {
			if ( ! Number.isInteger( quantity ) || quantity < 1 || quantity > M.config.maxQuantity ) {
				message.textContent = 'Indiquez une quantité entre 1 et ' + M.config.maxQuantity + '.';
				return;
			}
			cartButton.disabled = true;
			message.textContent = 'Ajout en cours…';
			ready.then( send ).then( function ( data ) {
				message.replaceChildren(
					'Votre vitrage est dans le panier (référence ' + data.reference + '). ',
					data.cartUrl ? ui.el( 'a', { href: data.cartUrl }, 'Voir le panier' ) : ''
				);
			} ).catch( function ( error ) {
				message.textContent = error.message;
			} ).then( function () {
				cartButton.disabled = ! isValid();
			} );
		}

		function send() {
			var failure = 'L’ajout au panier a échoué. Rechargez la page et réessayez.';
			var body = new FormData();
			body.append( 'action', 'miroircad_add_to_cart' );
			body.append( '_wpnonce', settings.nonce );
			body.append( 'product', settings.product );
			body.append( 'quantity', quantity );
			body.append( 'title', title );
			body.append( 'dxf', dxfFile(), 'vitrage.dxf' );
			body.append( 'pdf', pdfFile(), 'vitrage.pdf' );

			return fetch( settings.ajaxUrl, { method: 'POST', body: body, credentials: 'same-origin' } ).then( function ( response ) {
				return response.json();
			} ).catch( function () {
				throw new Error( failure );
			} ).then( function ( result ) {
				if ( ! result || ! result.success ) {
					throw new Error( result && result.data && result.data.message || failure );
				}
				return result.data;
			} );
		}

		return {
			node: node,
			/** Ajoute l'enregistrement des dessins, une fois l'éditeur créé. */
			connect: function ( editor ) {
				library.replaceChildren( M.createLibrary( editor, {
					node: titleField,
					get: function () {
						return title;
					},
					set: function ( value ) {
						title = value;
						titleField.querySelector( 'input' ).value = value;
					},
				} ).node );
			},
			/** model null : dessin non terminé. newRows : couples [ libellé, valeur ]. */
			update: function ( newModel, newRows ) {
				model = newModel;
				rows = newRows;
				refresh();
			},
		};
	};
} )( window.MiroirCad = window.MiroirCad || {} );
