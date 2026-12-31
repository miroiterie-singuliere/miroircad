/**
 * Dessins enregistrés dans ce navigateur (localStorage). Rien n'est envoyé au serveur.
 */
( function ( M ) {
	'use strict';

	var ui = M.ui;
	var KEY = 'miroircad-dessins';
	var CONFIRM_DELAY = 5000; // Temps laissé pour confirmer (ms).

	/** Liste de { title, saved, sketch }, du plus récent au plus ancien. */
	var store = M.store = {
		list: function () {
			try {
				var list = JSON.parse( window.localStorage.getItem( KEY ) );
				return Array.isArray( list ) ? list.filter( function ( item ) {
					return item && typeof item.title === 'string' && item.sketch;
				} ) : [];
			} catch ( error ) {
				return []; // Stockage interdit par le navigateur, ou illisible.
			}
		},
		find: function ( title ) {
			return store.list().filter( function ( item ) {
				return item.title === title;
			} )[ 0 ];
		},
		/** Remplace le dessin du même titre. Lève une erreur si le navigateur refuse. */
		save: function ( title, sketch ) {
			write( [ { title: title, saved: Date.now(), sketch: sketch } ].concat( others( title ) ) );
		},
		remove: function ( title ) {
			write( others( title ) );
		},
	};

	function others( title ) {
		return store.list().filter( function ( item ) {
			return item.title !== title;
		} );
	}

	function write( list ) {
		window.localStorage.setItem( KEY, JSON.stringify( list ) );
	}

	/**
	 * @param {Object} editor { getSketch() : dessin en cours ou null, open( sketch ) }
	 * @param {Object} titleField Champ du titre : { node, get(), set( titre ) }
	 * @return {Object} { node }
	 */
	M.createLibrary = function ( editor, titleField ) {
		var chosen = ''; // Titre choisi dans la liste.
		var message = ui.el( 'p', { class: 'mcad-message', role: 'status' } );
		var saved = ui.el( 'div', { class: 'mcad-library' } );

		var saveButton = confirmed( 'Enregistrer', function () {
			var old = store.find( titleField.get() );
			var sketch = editor.getSketch();
			return old && sketch && JSON.stringify( old.sketch ) !== JSON.stringify( sketch ) ? 'Remplacer l’ancien ?' : '';
		}, function () {
			var title = titleField.get();
			var sketch = editor.getSketch();
			if ( ! title ) {
				message.textContent = 'Donnez d’abord un titre au dessin.';
				titleField.node.querySelector( 'input' ).focus();
			} else if ( ! sketch ) {
				message.textContent = 'Terminez d’abord le dessin.';
			} else {
				change( function () {
					store.save( title, sketch );
				}, '« ' + title + ' » est enregistré dans ce navigateur.' );
				chosen = title;
				showList();
			}
		} );

		/** Applique un changement et dit s'il a réussi. */
		function change( action, success ) {
			try {
				action();
				message.textContent = success;
			} catch ( error ) {
				message.textContent = 'Le navigateur refuse d’enregistrer (navigation privée ou mémoire pleine).';
			}
		}

		function open() {
			var item = store.find( chosen );
			try {
				M.sketch.toModel( item.sketch ); // Échoue si le dessin enregistré est abîmé.
				editor.open( item.sketch );
				titleField.set( item.title );
				message.textContent = '« ' + item.title + ' » est rouvert. La flèche Annuler, au-dessus du dessin, ramène le précédent.';
			} catch ( error ) {
				message.textContent = 'Ce dessin ne peut pas être rouvert.';
			}
		}

		function showList() {
			var list = store.list();
			if ( ! list.some( function ( item ) { return item.title === chosen; } ) ) {
				chosen = list.length ? list[ 0 ].title : '';
			}
			saved.hidden = ! list.length;
			if ( ! list.length ) {
				saved.replaceChildren();
				return;
			}
			var removeButton = confirmed( 'Supprimer', function () {
				return 'Confirmer la suppression';
			}, function () {
				var title = chosen;
				change( function () {
					store.remove( title );
				}, '« ' + title + ' » est supprimé.' );
				showList();
			} );
			saved.replaceChildren(
				ui.select( 'Dessins enregistrés', list.map( function ( item ) {
					var date = new Date( item.saved ).toLocaleString( 'fr-FR', { dateStyle: 'short', timeStyle: 'short' } );
					return [ item.title, item.title + ' (' + date + ')' ];
				} ), chosen, function ( value ) {
					chosen = value;
					removeButton.reset();
				} ),
				ui.button( 'Rouvrir', open ),
				removeButton
			);
		}

		window.addEventListener( 'storage', showList ); // Changement fait dans un autre onglet.
		titleField.node.addEventListener( 'input', function () {
			saveButton.reset();
		} );
		showList();

		return {
			node: ui.el( 'div', {}, [ ui.el( 'div', { class: 'mcad-library' }, [ titleField.node, saveButton ] ), saved, message ] ),
		};
	};

	/** Bouton à deux temps : si question() renvoie un texte, il s'affiche et un second clic confirme. */
	function confirmed( label, question, action ) {
		var timer = null;
		var button = ui.button( label, function () {
			var text = timer ? '' : question();
			button.reset();
			if ( text ) {
				button.textContent = text;
				timer = setTimeout( button.reset, CONFIRM_DELAY );
			} else {
				action();
			}
		} );
		button.reset = function () {
			clearTimeout( timer );
			timer = null;
			button.textContent = label;
		};
		return button;
	}
} )( window.MiroirCad = window.MiroirCad || {} );
