/**
 * Interface de dessin : outils à gauche, calque au milieu, réglages de l'élément choisi à droite.
 *
 * La géométrie est dans sketch.js, les cotes dans measures.js, le zoom dans viewport.js ;
 * ce fichier ne gère que la souris, le doigt, le clavier et l'affichage.
 */
( function ( M ) {
	'use strict';

	var ui = M.ui;
	var S = M.sketch;

	var DRAG_START = 4; // Déplacement à partir duquel un clic devient un glissement (px).
	var MAGNET = 8; // Distance d'alignement sur un autre point (px).
	var MIN_DRAWN = 20; // Plus petit rectangle ou rond dessiné d'un geste (mm).

	/** Outils de la barre de gauche. icon : tracés SVG dans un carré de 24. */
	var TOOLS = [
		{ id: 'edit', label: 'Modifier', icon: 'M6 3l12 9-5.5 1L15 19l-2.5 1-2.5-6L6 17z', hint: 'Tirez un côté pour agrandir, un coin pour déformer, l’intérieur pour déplacer. Cliquez sur un chiffre pour le changer. Clic droit : autres choix.' },
		{ id: 'trace', label: 'Tracer', icon: 'M4 19L7 7l10-3 3 12M4 19h.01M7 7h.01M17 4h.01M20 16h.01', hint: 'Cliquez pour poser chaque coin de la forme.' },
		{ id: 'curve', label: 'Courbe', icon: 'M4 18C6 4 12 4 13 11s5 8 7-3M4 18h.01M20 8h.01', hint: 'Cliquez pour poser des points : une courbe passera par chacun.' },
		{ id: 'rectangle', label: 'Rectangle', icon: 'M4 6h16v12H4z', hint: 'Appuyez à un coin et glissez jusqu’au coin opposé.' },
		{ id: 'round', label: 'Rond', icon: 'M12 4a8 8 0 100 16 8 8 0 000-16z', hint: 'Appuyez au centre et glissez vers le bord.' },
		{ id: 'hole', label: 'Trou', icon: 'M4 4h16v16H4zM12 9a3 3 0 100 6 3 3 0 000-6z', hint: 'Cliquez dans le verre, là où vous voulez le trou.' },
		{ id: 'measure', label: 'Coter', icon: 'M4 6v12M20 6v12M4 12h16M7 9l-3 3 3 3M17 9l3 3-3 3', hint: 'Cliquez sur un coin, un trou ou un côté pour commencer la cote. Échap pour terminer.' },
		{ id: 'pan', label: 'Déplacer la vue', icon: 'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3', hint: 'Glissez pour déplacer la vue. Le verre ne bouge pas.' },
	];

	/** Découpes proposées quand deux formes se chevauchent. icon : partie gardée. */
	var CUTS = [
		{ id: 'union', label: 'Ajouter la forme', icon: 'M2 2H18V10A8 8 0 1 1 10 18H2Z' },
		{ id: 'subtract', label: 'Soustraire la forme', icon: 'M2 2H18V10A8 8 0 0 0 10 18H2Z' },
		{ id: 'intersect', label: 'Garder la partie commune', icon: 'M18 10V18H10A8 8 0 0 1 18 10Z' },
	];

	/**
	 * @param {Function} onChange Reçoit ( modèle ou null, récapitulatif ) à chaque changement.
	 * @return {Object} { node, getSketch(), open( sketch ) }
	 */
	M.createEditor = function ( onChange ) {
		var sketch = S.tidy( S.placeOn( S.rectangle( { x: 0, y: 0 }, { x: 800, y: 600 } ), M.config.sheet ) );
		var past = [];
		var future = [];
		var mode = 'edit'; // Identifiant de l'outil actif.
		var selected = null; // { type: 'shape' | 'side' | 'corner' | 'hole' | 'cutout' | 'measure', index }
		var trace = []; // Points posés avec les outils 'trace' et 'curve'.
		var cursor = null; // Position visée avec les outils 'trace' et 'curve'.
		var anchor = null; // Premier repère choisi avec l'outil 'measure'.
		var hovered = null; // Repère visé avec l'outil 'measure'.
		var notice = ''; // Remplace la consigne après un clic sans effet.
		var guides = []; // Alignements à montrer : { x } ou { y } ; point aimanté : { mark }.
		var drag = null;
		var preview = null; // Résultat de la découpe survolée.
		var holeDiameter = 10;

		var canvas = ui.svg( 'svg', { class: 'mcad-canvas', tabindex: 0, role: 'application', 'aria-label': 'Dessin du vitrage. Plus et moins pour zoomer, flèches pour déplacer l’élément choisi, Suppr pour l’enlever.' } );
		var hint = ui.el( 'p', { class: 'mcad-hint', role: 'status' } );
		var errors = ui.el( 'div', { class: 'mcad-errors', role: 'status' } );
		var panel = ui.el( 'div', { class: 'mcad-panel' } );
		var menu = ui.el( 'div', { class: 'mcad-menu', role: 'menu', hidden: '' } );
		var entry = ui.el( 'input', { type: 'number', step: 'any', inputmode: 'decimal', class: 'mcad-entry', hidden: '' } ); // Saisie d'une cote sur le dessin.
		var closeEntry = null; // Termine la saisie en cours : closeEntry( valider ).
		var view = M.createViewport( canvas );
		var scaleNote = ui.el( 'p', { class: 'mcad-scale' } );
		var sheetNote = ui.el( 'p', { class: 'mcad-sheet-note', role: 'status' } );
		var sheetFields = ui.el( 'div', { class: 'mcad-sheet-fields' } );
		var undoButton = historyButton( 'Annuler (Ctrl+Z)', 'M9 5L4 10l5 5M4 10h9a6 6 0 010 12h-2', undo );
		var redoButton = historyButton( 'Rétablir (Ctrl+Y)', 'M15 5l5 5-5 5M20 10h-9a6 6 0 000 12h2', redo );
		var percent = ui.el( 'span', { class: 'mcad-percent' } );
		var toolButtons = TOOLS.map( function ( tool ) {
			var button = ui.el( 'button', { type: 'button', class: 'mcad-tool' }, [
				ui.svg( 'svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, ui.svg( 'path', { d: tool.icon } ) ),
				ui.el( 'span', {}, tool.label ),
			] );
			button.addEventListener( 'click', function () {
				setMode( tool.id );
			} );
			return button;
		} );
		var zoomButton = function ( label, name, factor ) {
			var button = ui.button( label, function () {
				view.zoom( factor );
				draw();
			} );
			button.setAttribute( 'aria-label', name );
			return button;
		};

		var node = ui.el( 'div', {}, [
			ui.el( 'div', { class: 'mcad-workspace' }, [
				ui.el( 'div', { class: 'mcad-tools', role: 'group', 'aria-label': 'Outils' }, toolButtons ),
				ui.el( 'div', { class: 'mcad-board' }, [
					ui.el( 'div', { class: 'mcad-toolbar' }, [ undoButton, redoButton, sheetFields ] ),
					hint,
					canvas,
					menu,
					entry,
					ui.el( 'div', { class: 'mcad-viewbar' }, [
						zoomButton( '−', 'Dézoomer', 1 / 1.25 ),
						percent,
						zoomButton( '+', 'Zoomer', 1.25 ),
						ui.button( 'Tout le calque', showSheet ),
						ui.button( 'Le verre', showGlass ),
						scaleNote,
					] ),
					sheetNote,
					errors,
				] ),
				panel,
			] ),
		] );

		canvas.addEventListener( 'pointerdown', onPointerDown );
		canvas.addEventListener( 'pointermove', onPointerMove );
		canvas.addEventListener( 'pointerup', onPointerUp );
		canvas.addEventListener( 'pointercancel', function () {
			if ( drag && drag.type !== 'pan' ) {
				sketch = drag.base;
			}
			drag = null;
			guides = [];
			render();
		} );
		canvas.addEventListener( 'contextmenu', onContextMenu );
		canvas.addEventListener( 'keydown', onKeyDown );
		menu.addEventListener( 'keydown', onMenuKey );
		entry.addEventListener( 'blur', function () {
			if ( closeEntry ) {
				closeEntry( true );
			}
		} );
		canvas.addEventListener( 'wheel', function ( event ) {
			event.preventDefault();
			closeMenu();
			if ( closeEntry ) {
				closeEntry( true );
			}
			if ( ! drag ) {
				var p = view.local( event );
				// deltaMode 1 : la molette compte en lignes et non en pixels.
				view.zoom( Math.exp( -event.deltaY * ( event.deltaMode ? 33 : 1 ) * 0.0015 ), p.x, p.y );
				draw();
			}
		}, { passive: false } );
		new ResizeObserver( function () {
			frame();
			draw();
		} ).observe( canvas );

		setMode( 'edit' );

		// ---- État -------------------------------------------------------------------------------

		/** Enregistre un nouveau dessin. previous : état à retrouver en annulant. */
		function commit( next, previous ) {
			previous = previous || sketch;
			notice = '';
			past.push( previous );
			future = [];
			next.sheet = next.sheet || previous.sheet;
			// Un point est passé de l'autre côté du verre : les coins sont renumérotés.
			if ( S.isReversed( next ) && selected && ( selected.type === 'side' || selected.type === 'corner' ) ) {
				selected = null;
			}
			var grown = S.growSheet( S.tidy( next ) );
			sketch = grown.sketch;
			// Le dessin ne bouge pas à l'écran si l'utilisateur a choisi sa vue.
			view.x -= grown.dx * view.scale;
			view.y += grown.dy * view.scale;
			if ( selected && ( grown.dx || grown.dy ) ) {
				delete selected.at;
			}
			if ( selected && selected.type === 'measure' && sketch.measures.length !== next.measures.length ) {
				selected = null;
			}
			render();
		}

		function undo() {
			travel( past, future );
		}

		function redo() {
			travel( future, past );
		}

		function travel( from, to ) {
			if ( from.length ) {
				to.push( sketch );
				sketch = from.pop();
				selected = null;
				setMode( 'edit' );
			}
		}

		/** Pose une forme de plus et la choisit. */
		function addShape( shape, previous ) {
			setMode( 'edit' );
			selected = { type: 'shape', index: 0 };
			commit( S.add( previous || sketch, shape ), previous );
		}

		/**
		 * Découpes possibles pour l'élément choisi : { label, icon, run, result }. result() calcule sans appliquer.
		 * L'élément est un trou qui dépasse du verre, ou une forme qui en chevauche d'autres.
		 */
		function cutChoices() {
			var hole = selected && selected.type === 'hole' ? selected.index : -1;
			var cuts = CUTS;
			if ( hole >= 0 ) {
				cuts = S.isHoleCrossing( sketch, hole ) ? CUTS.slice( 0, 2 ) : [];
			} else if ( ! S.overlapped( sketch ).length ) {
				cuts = [];
			}
			return cuts.map( function ( cut ) {
				var result = function () {
					return hole >= 0 ? S.cutHole( sketch, hole, cut.id ) : S.cut( sketch, cut.id );
				};
				return { label: cut.label, icon: cut.icon, result: result, run: function () {
					var next = result();
					if ( next ) {
						selected = { type: 'shape', index: 0 };
						commit( next );
					} else {
						notice = 'Cette découpe ne laisserait rien, ou n’est pas possible : décalez légèrement une des formes.';
						render();
					}
				} };
			} );
		}

		/** Choix « Supprimer ce morceau » pour l'endroit p de la forme choisie ; aucun si rien ne le délimite. */
		function trimChoices( p ) {
			var next = S.trim( sketch, p );
			return next ? [ { label: 'Supprimer ce morceau', result: function () {
				return next;
			}, run: function () {
				selected = { type: 'shape', index: 0 };
				commit( next );
			} } ] : [];
		}

		/** Directions où dupliquer un trou : à l'opposé des bords les plus proches. */
		function copyChoices( event, index ) {
			var near = holeEdges( index );
			return [
				{ axis: 'y', sign: near.isTop ? -1 : 1, label: near.isTop ? 'Dupliquer vers le bas…' : 'Dupliquer vers le haut…' },
				{ axis: 'x', sign: near.isRight ? -1 : 1, label: near.isRight ? 'Dupliquer vers la gauche…' : 'Dupliquer vers la droite…' },
			].map( function ( way ) {
				return { label: way.label, run: function () {
					openCopyForm( event, index, way );
				} };
			} );
		}

		/** Demande le nombre de copies et leur espacement, avec l'aperçu sur le dessin. */
		function openCopyForm( event, index, way ) {
			var hole = sketch.holes[ index ];
			var values = holeValues( index, holeEdges( index ) );
			var b = S.bounds( sketch );
			// Jusqu'à la même distance du bord opposé.
			var span = way.axis === 'x' ? b.maxX - b.minX - 2 * values[ 1 ] : b.maxY - b.minY - 2 * values[ 2 ];
			var count = 1;
			var spacing = null; // null : copies réparties sur span.
			var next = null;

			var countField = ui.number( 'Nombre de copies', 1, function ( typed ) {
				count = typed;
				update();
			}, { step: 1 } );
			var spacingField = ui.number( 'Espacement (mm)', '', function ( typed ) {
				spacing = typed;
				update();
			} );
			var note = ui.el( 'p', { role: 'status' } );
			var button = ui.button( 'Dupliquer', apply );
			var form = ui.el( 'div', { class: 'mcad-menu-form' }, [ countField, spacingField, note, button ] );

			function update() {
				var isCount = count >= 1 && count <= 100 && count % 1 === 0;
				var step = spacing === null ? ( span > 2 * hole.r ? span / count : 50 ) : spacing;
				if ( spacing === null && isCount ) {
					spacingField.querySelector( 'input' ).value = Math.round( step * 10 ) / 10;
				}
				next = isCount && step > 0 ? S.copyHole( sketch, index, way.axis, count, way.sign * step ) : null;
				note.textContent = next ? 'De centre à centre.' : ! isCount ? 'Nombre entre 1 et 100.' : ! ( step > 0 ) ? 'Indiquez un espacement.' : 'Ne tient pas : une copie sort du verre ou touche un autre trou.';
				note.className = next ? '' : 'mcad-form-error';
				button.disabled = ! next;
				preview = next;
				draw();
			}

			function apply() {
				var done = next;
				if ( done ) {
					closeMenu();
					canvas.focus( { preventScroll: true } );
					selected = { type: 'hole', index: done.holes.length - 1 };
					commit( done );
				}
			}

			form.addEventListener( 'keydown', function ( keyEvent ) {
				if ( keyEvent.key === 'Enter' ) {
					keyEvent.preventDefault();
					apply();
				}
			} );
			menu.replaceChildren( form );
			update();
			menu.hidden = false; // Pour connaître sa hauteur.
			// À côté de la ligne de copies, pour ne pas la cacher.
			var isLow = event.clientY - canvas.getBoundingClientRect().top > menu.offsetHeight + 24;
			placeMenu( way.axis === 'y' ? { clientX: event.clientX + 32, clientY: event.clientY } :
				{ clientX: event.clientX, clientY: isLow ? event.clientY - menu.offsetHeight - 24 : event.clientY + 32 } );
			countField.querySelector( 'input' ).focus( { preventScroll: true } );
			countField.querySelector( 'input' ).select();
		}

		/** Point du contour de la forme choisie le plus proche de p. */		/** Point du contour de la forme choisie le plus proche de p. */
		function onOutline( p ) {
			var side = nearestSide( sketch, p );
			return M.curves.at( M.curves.edge( sketch.points, side.index ), side.t );
		}

		/** Montre le résultat d'une découpe au survol de son bouton, sans l'appliquer. */
		function previewOn( button, choice ) {
			[ [ 'mouseenter', choice.result ], [ 'focus', choice.result ], [ 'mouseleave' ], [ 'blur' ] ].forEach( function ( pair ) {
				button.addEventListener( pair[ 0 ], function () {
					preview = pair[ 1 ] ? pair[ 1 ]() : null;
					draw();
				} );
			} );
			return button;
		}

		function setSheet( key, value ) {
			var next = S.clone( sketch );
			next.sheet[ key ] = value;
			view.isManual = false;
			var b = S.boundsAll( next );
			var fits = b.maxX - b.minX <= next.sheet.width && b.maxY - b.minY <= next.sheet.height;
			var isOut = b.maxX > next.sheet.width || b.maxY > next.sheet.height;
			// Calque réduit : on y recentre le dessin s'il y tient, sinon commit() l'agrandit.
			commit( S.shapes( next ).length && fits && isOut ? S.placeOn( next, next.sheet ) : next );
		}

		function showSheet() {
			view.isManual = false;
			frame();
			draw();
		}

		function showGlass() {
			if ( S.shapes( sketch ).length ) {
				view.fit( S.boundsAll( sketch ), 70 );
				view.isManual = true;
				draw();
			}
		}

		/** Cadre le calque entier, sauf si l'utilisateur a choisi sa vue. */
		function frame() {
			if ( view.measure( sketch.sheet ) && ! view.isManual ) {
				view.fit( { minX: 0, minY: 0, maxX: sketch.sheet.width, maxY: sketch.sheet.height } );
			}
		}

		function setMode( next ) {
			mode = next;
			trace = [];
			cursor = null;
			anchor = null;
			hovered = null;
			notice = '';
			guides = [];
			if ( mode !== 'edit' ) {
				selected = null;
			}
			render();
		}

		function isTracing() {
			return mode === 'trace' || mode === 'curve';
		}

		function select( type, index ) {
			notice = '';
			selected = type ? { type: type, index: index } : null;
			render();
		}

		// ---- Souris, doigt, clavier ---------------------------------------------------------------

		function onPointerDown( event ) {
			if ( event.button > 1 || drag ) {
				return;
			}
			if ( event.button === 1 ) {
				event.preventDefault(); // Bouton du milieu : déplacer la vue, quel que soit l'outil.
			}
			// Repérer la cible avant de valider un champ en cours de saisie, ce qui redessine tout.
			var target = event.target.closest( '[data-type]' );
			var hit = target && { type: target.dataset.type, index: Number( target.dataset.index ), label: target.dataset.label };
			canvas.focus( { preventScroll: true } );

			var p = view.toMm( event );
			if ( hit && hit.type === 'hole' && holeUnder( p ) >= 0 ) {
				hit = { type: 'hole', index: holeUnder( p ) }; // Le trou l'emporte sur la cote d'un autre.
			}
			var start = function ( type ) {
				canvas.setPointerCapture( event.pointerId );
				drag = { type: type, index: hit && hit.index, label: hit && hit.label, start: p, x: event.clientX, y: event.clientY, viewX: view.x, viewY: view.y, base: sketch, moved: false };
			};

			if ( event.button === 1 || mode === 'pan' ) {
				start( 'pan' );
			} else if ( isTracing() ) {
				addTracePoint( p );
			} else if ( mode === 'hole' ) {
				placeHole( p );
			} else if ( mode === 'measure' ) {
				pickAnchor( p );
			} else if ( mode === 'rectangle' || mode === 'round' ) {
				start( mode );
				drag.magnets = M.createMagnets( S.shapes( sketch ) );
				drag.start = mode === 'round' && drag.magnets.center( p, MAGNET / view.scale ) || snap( p, [] );
			} else if ( ! hit && findSide( p ) && findSide( p ).other !== undefined ) {
				// Juste à l'extérieur du bord d'une autre forme.
				hit = { type: 'other', index: findSide( p ).other };
				pick();
			} else if ( ! hit ) {
				select( null );
				start( 'pan' );
			} else {
				pick();
			}

			function pick() {
				var edge = null;
				if ( hit.type === 'other' ) {
					sketch = S.activate( sketch, hit.index );
					hit.type = 'glass';
					// Clic sur son bord : c'est ce côté qu'on choisit, mais glisser déplace la forme.
					edge = nearestSide( sketch, p );
					edge = ! sketch.round && edge.distance * view.scale < 8 ? edge : null;
				}
				if ( edge ) {
					select( 'side', edge.index );
					selected.at = p;
				} else if ( hit.type === 'glass' ) {
					select( 'shape', 0 );
				} else if ( hit.type !== 'control' ) { // Une poignée de courbe laisse son côté choisi.
					select( hit.type === 'bend' ? 'side' : hit.type, hit.index );
					selected.at = p; // Suppr enlève le morceau cliqué.
				}
				start( hit.type );
				drag.magnets = sketch.round ? M.createMagnets( sketch.others || [] ) : null;
			}
		}

		function onPointerMove( event ) {
			if ( ! drag ) {
				if ( isTracing() && trace.length ) {
					cursor = snapTrace( view.toMm( event ) );
					draw();
				} else if ( mode === 'measure' ) {
					hovered = findAnchor( view.toMm( event ) );
					draw();
				}
				return;
			}
			if ( ! drag.moved && Math.hypot( event.clientX - drag.x, event.clientY - drag.y ) < DRAG_START ) {
				return;
			}
			drag.moved = true;
			if ( drag.type === 'pan' ) {
				view.x = drag.viewX + event.clientX - drag.x;
				view.y = drag.viewY + event.clientY - drag.y;
				view.isManual = true;
				draw();
				return;
			}
			sketch = dragged( view.toMm( event ) );
			draw();
			refresh();
		}

		function onPointerUp() {
			var done = drag;
			drag = null;
			guides = [];
			if ( ! done || done.type === 'pan' ) {
				return;
			}
			if ( done.type === 'rectangle' || done.type === 'round' ) {
				if ( sketch === done.base ) {
					notice = 'Gardez le bouton appuyé et glissez pour donner la taille.';
					render();
				} else {
					addShape( S.shapes( sketch )[ 0 ], done.base );
				}
			} else if ( done.moved ) {
				commit( sketch, done.base );
			} else if ( done.label ) {
				editLabel( done.type, done.index, Number( done.label ) );
			}
		}

		/** Dessin obtenu en tirant l'élément saisi jusqu'à p. */
		function dragged( p ) {
			var base = drag.base;
			var dx = p.x - drag.start.x;
			var dy = p.y - drag.start.y;
			guides = [];

			if ( drag.type === 'round' ) {
				var radius = magnetRadius( drag.start, Math.hypot( p.x - drag.start.x, p.y - drag.start.y ) );
				return 2 * radius >= MIN_DRAWN ? S.add( base, S.round( drag.start, 2 * radius ) ) : base;
			}
			if ( drag.type === 'rectangle' ) {
				return drawn( drag.start, snap( p, [] ) ) || base;
			}
			if ( drag.type === 'glass' && base.round ) {
				var from = S.circle( base );
				var target = magnetCenter( { x: from.x + dx, y: from.y + dy, r: from.r } );
				if ( target ) {
					return S.move( base, target.x - from.x, target.y - from.y );
				}
			}
			if ( drag.type === 'glass' ) {
				return S.move( base, round( dx ), round( dy ) );
			}
			if ( drag.type === 'cutout' ) {
				return S.moveCutout( base, drag.index, round( dx ), round( dy ) );
			}
			if ( drag.type === 'control' ) {
				var i = Math.floor( drag.index / 2 );
				var key = drag.index % 2 ? 'c2' : 'c1';
				var control = base.points[ i ][ key ];
				return S.moveControl( base, i, key, round( control.x + dx ), round( control.y + dy ) );
			}
			if ( drag.type === 'measure' ) {
				var line = M.measures.resolve( base, base.measures[ drag.index ] );
				return setMeasure( base, drag.index, { offset: Math.round( base.measures[ drag.index ].offset + dx * line.nx + dy * line.ny ) } );
			}
			if ( drag.type === 'corner' ) {
				var corner = base.points[ drag.index ];
				var to = snap( { x: corner.x + dx, y: corner.y + dy }, base.points.filter( function ( other ) {
					return other !== corner;
				} ) );
				return S.movePoint( base, drag.index, to.x, to.y );
			}
			if ( drag.type === 'hole' ) {
				return moveHole( base, drag.index, dx, dy );
			}

			if ( base.round ) {
				var c = S.circle( base );
				var pulled = Math.hypot( p.x - c.x, p.y - c.y ) - Math.hypot( drag.start.x - c.x, drag.start.y - c.y );
				return S.setDiameter( base, Math.max( MIN_DRAWN, 2 * magnetRadius( c, c.r + pulled ) ) );
			}

			var side = S.side( base, drag.index );
			var distance = dx * side.nx + dy * side.ny;
			if ( drag.type === 'bend' ) {
				return S.setRise( base, drag.index, round( side.rise + distance ) );
			}
			return S.moveSide( base, drag.index, round( distance ) );
		}

		/** Rectangle dessiné d'un geste, null s'il est trop petit. */
		function drawn( a, b ) {
			return Math.min( Math.abs( a.x - b.x ), Math.abs( a.y - b.y ) ) >= MIN_DRAWN ? S.add( drag.base, S.rectangle( a, b ) ) : null;
		}

		/** Place aimantée du rond déplacé : centre sur un repère, sinon tangent à un côté. null si rien n'est à portée. */
		function magnetCenter( circle ) {
			var reach = MAGNET / view.scale;
			var center = drag.magnets.center( circle, reach );
			var result = center ? { x: center.x, y: center.y, marks: [ center ] } : drag.magnets.tangent( circle, reach, round );
			showMarks( result );
			return result;
		}

		/** Rayon aimanté du rond dessiné ou agrandi : tangent à un côté, sinon diamètre sur la grille. */
		function magnetRadius( center, r ) {
			var result = drag.magnets.radius( { x: center.x, y: center.y, r: r }, MAGNET / view.scale );
			showMarks( result );
			return result ? result.r : round( 2 * r ) / 2;
		}

		function showMarks( result ) {
			guides = ( result ? result.marks : [] ).map( function ( mark ) {
				return { mark: mark };
			} );
		}

		function moveHole( base, index, dx, dy ) {
			var hole = base.holes[ index ];
			var b = S.bounds( base );
			var to = snap( { x: hole.x + dx, y: hole.y + dy }, base.holes.filter( function ( other ) {
				return other !== hole;
			} ).concat( { x: ( b.minX + b.maxX ) / 2, y: ( b.minY + b.maxY ) / 2 } ) );
			return setHole( base, index, to );
		}

		/** Clic droit, ou appui long au doigt : propose ce qu'on peut faire de l'élément visé. */
		function onContextMenu( event ) {
			event.preventDefault();
			if ( drag && drag.moved ) {
				return;
			}
			drag = null;
			if ( isTracing() ) {
				removeTracePoint();
				return;
			}
			if ( mode !== 'edit' ) {
				return;
			}

			var p = view.toMm( event );
			var label = holeUnder( p ) < 0 && event.target.closest( '[data-type="hole"]' );
			var target = label ? { isHole: true, index: Number( label.dataset.index ) } : findTarget( p );
			if ( ! target ) {
				select( null );
				notice = 'Faites le clic droit sur une forme, un point, un côté ou un trou.';
				render();
				return;
			}
			if ( target.other !== undefined ) {
				sketch = S.activate( sketch, target.other );
			}
			if ( target.isHole ) {
				var part = label && Number( label.dataset.label ) || 0;
				select( 'hole', target.index );
				openMenu( event, cutChoices().concat( [
					{ label: part ? 'Modifier cette distance' : 'Modifier le diamètre', run: function () {
						editLabel( 'hole', target.index, part );
					} },
				], copyChoices( event, target.index ), { label: 'Supprimer ce trou', run: removeSelected } ) );
				return;
			}
			if ( target.isInside ) {
				select( 'shape', 0 );
				openMenu( event, trimChoices( p ).concat( cutChoices(), { label: 'Supprimer cette forme', run: removeSelected } ) );
				return;
			}
			select( target.isPoint ? 'corner' : 'side', sketch.round ? 0 : target.index );

			var add = { label: target.isPoint ? 'Ajouter un point après celui-ci' : 'Ajouter un point ici', run: function () {
				// Un rond n'a pas de point à lui : il devient d'abord une forme libre.
				var base = sketch.round ? S.freeRound( sketch ) : sketch;
				var existing = sketch.round ? pointAt( base, p ) : -1;
				if ( existing >= 0 ) {
					// L'un de ses quatre points tombe juste là : inutile de le doubler.
					selected = { type: 'corner', index: existing };
					commit( base );
					return;
				}
				var place = target.isPoint ? { index: target.index, t: 0.5 } : nearestSide( base, p );
				selected = { type: 'corner', index: place.index + 1 };
				commit( S.addPoint( base, place.index, place.t ) );
			} };
			var remove = { label: 'Supprimer ce point', run: removeSelected };
			if ( sketch.points.length < 4 ) {
				remove = { label: 'Supprimer ce point (3 points au minimum)' };
			}
			openMenu( event, trimChoices( target.isPoint ? sketch.points[ target.index ] : onOutline( p ) ).concat( cutChoices(), target.isPoint ? [ remove, add ] : [ add ] ) );
		}

		/** Menu sous le pointeur. items : { label, run } ; sans run, le choix est grisé. */
		function openMenu( event, items ) {
			closeMenu();
			menu.replaceChildren.apply( menu, items.map( function ( item ) {
				var button = ui.el( 'button', { type: 'button', role: 'menuitem' }, item.label );
				button.disabled = ! item.run;
				button.addEventListener( 'click', function () {
					closeMenu();
					canvas.focus( { preventScroll: true } );
					item.run();
				} );
				return button;
			} ) );
			placeMenu( event );
			menu.querySelector( 'button:not(:disabled)' ).focus( { preventScroll: true } );
			// Après le focus : l'aperçu attend un geste.
			items.forEach( function ( item, i ) {
				if ( item.result ) {
					previewOn( menu.children[ i ], item );
				}
			} );
		}

		/**
		 * Saisit une cote à sa place, sur le dessin. Entrée valide, Échap abandonne,
		 * Tab passe à la cote suivante du même trou.
		 *
		 * @param {string} type 'hole' ou 'side'.
		 * @param {number} part Pour un trou : 0 diamètre, 1 et 2 distances aux bords.
		 */
		function editLabel( type, index, part ) {
			var label = canvas.querySelector( '[data-type="' + type + '"][data-index="' + index + '"][data-label="' + part + '"]' );
			var target = type === 'hole' ? holeValue( index, part ) : sideValue( index );
			if ( ! target ) {
				focusPanel(); // Arcs et courbes : plusieurs valeurs, réglées dans le panneau.
				return;
			}
			if ( ! label ) {
				return;
			}

			entry.value = Math.round( target.value * 10 ) / 10;
			entry.setAttribute( 'aria-label', target.name );
			entry.hidden = false;
			// Sur l'étiquette, sans sortir du dessin.
			var area = canvas.getBoundingClientRect();
			var board = entry.offsetParent.getBoundingClientRect();
			var box = label.getBoundingClientRect();
			var place = function ( middle, size, min, max ) {
				return Math.max( min, Math.min( middle - size / 2, max - size ) );
			};
			entry.style.left = place( box.left + box.width / 2, entry.offsetWidth, area.left, area.right ) - board.left + 'px';
			entry.style.top = place( box.top + box.height / 2, entry.offsetHeight, area.top, area.bottom ) - board.top + 'px';

			var initial = entry.value;
			closeEntry = function ( accept ) {
				closeEntry = null; // D'abord : masquer le champ lui fait perdre le focus.
				entry.hidden = true;
				if ( ! accept || entry.value === initial ) {
					return;
				}
				var typed = entry.value === '' ? NaN : Number( entry.value );
				if ( target.accepts( typed ) ) {
					commit( target.apply( typed ) );
				} else {
					notice = 'Valeur impossible : la cote n’a pas changé.';
					render();
				}
			};
			entry.onkeydown = function ( event ) {
				if ( event.key === 'Enter' || event.key === 'Escape' || ( event.key === 'Tab' && type === 'hole' ) ) {
					event.preventDefault();
					closeEntry( event.key !== 'Escape' );
					canvas.focus( { preventScroll: true } );
					if ( event.key === 'Tab' ) {
						editLabel( type, index, ( part + ( event.shiftKey ? 2 : 1 ) ) % 3 );
					}
				}
			};
			entry.focus( { preventScroll: true } );
			entry.select();
		}

		/** Valeur d'un trou à saisir : { name, value, accepts, apply }. */
		function holeValue( i, part ) {
			var hole = sketch.holes[ i ];
			var near = holeEdges( i );
			var value = holeValues( i, near )[ part ];
			if ( part === 0 ) {
				return { name: 'Diamètre du trou (mm)', value: value, accepts: positive, apply: function ( typed ) {
					holeDiameter = typed;
					return setHole( sketch, i, { r: typed / 2 } );
				} };
			}
			var axis = part === 1 ? 'x' : 'y';
			var isFar = part === 1 ? near.isRight : near.isTop;
			var edge = hole[ axis ] + ( isFar ? value : -value );
			return { name: 'Distance au bord (mm)', value: value, accepts: anyPosition, apply: function ( typed ) {
				var values = {};
				values[ axis ] = edge + ( isFar ? -typed : typed );
				return setHole( sketch, i, values );
			} };
		}

		/** Longueur d'un côté droit ou diamètre d'un rond ; null pour les autres. */
		function sideValue( i ) {
			if ( sketch.round ) {
				return { name: 'Diamètre (mm)', value: S.circle( sketch ).r * 2, accepts: positive, apply: function ( typed ) {
					return S.setDiameter( sketch, typed );
				} };
			}
			var side = S.side( sketch, i );
			return side.isStraight ? { name: 'Longueur (mm)', value: side.length, accepts: positive, apply: function ( typed ) {
				return S.setLength( sketch, i, typed );
			} } : null;
		}

		function placeMenu( event ) {
			menu.hidden = false;
			// Sous le pointeur, sans sortir du dessin.
			var area = canvas.getBoundingClientRect();
			var board = menu.offsetParent.getBoundingClientRect();
			var left = Math.min( event.clientX, area.right - menu.offsetWidth );
			var top = Math.min( event.clientY, area.bottom - menu.offsetHeight );
			menu.style.left = Math.max( left, area.left ) - board.left + 'px';
			menu.style.top = Math.max( top, area.top ) - board.top + 'px';
			document.addEventListener( 'pointerdown', onOutsidePress, true );
		}

		function closeMenu() {
			menu.hidden = true;
			if ( preview ) {
				preview = null;
				draw();
			}
			document.removeEventListener( 'pointerdown', onOutsidePress, true );
		}

		function onOutsidePress( event ) {
			if ( ! menu.contains( event.target ) ) {
				closeMenu();
			}
		}

		function onMenuKey( event ) {
			var buttons = Array.from( menu.querySelectorAll( 'button:not(:disabled)' ) );
			var step = { ArrowDown: 1, ArrowUp: -1 }[ event.key ];
			if ( event.key === 'Escape' ) {
				closeMenu();
				canvas.focus( { preventScroll: true } );
			} else if ( step && event.target.tagName !== 'INPUT' ) { // Dans un champ, les flèches changent le nombre.
				buttons[ ( buttons.indexOf( document.activeElement ) + step + buttons.length ) % buttons.length ].focus();
			} else {
				return;
			}
			event.preventDefault();
		}

		/** Appelle look( forme, index dans others ) sur la forme choisie, puis les autres, jusqu'à une réponse. */
		function search( look ) {
			return [ sketch ].concat( sketch.others || [] ).reduce( function ( found, shape, k ) {
				var result = found || look( shape );
				if ( result && ! found && k ) {
					result.other = k - 1;
				}
				return result;
			}, null );
		}

		function findPoint( p ) {
			return search( function ( shape ) {
				var index = shape.round ? -1 : pointAt( shape, p );
				return index < 0 ? null : { isPoint: true, index: index };
			} );
		}

		/** Forme qui contient p ; la plus petite si plusieurs se chevauchent. */
		function findInside( p ) {
			var smallest = Infinity;
			var best = null;
			S.shapes( sketch ).forEach( function ( shape ) {
				var polygon = M.flatten( { outline: S.outline( shape ) } );
				var area = Math.abs( M.signedArea( polygon ) );
				if ( area < smallest && M.isInside( p, polygon ) ) {
					smallest = area;
					best = shape;
				}
			} );
			return best && search( function ( shape ) {
				return shape === best ? { isInside: true } : null;
			} );
		}

		/** Élément visé par un clic droit. Dans une petite forme posée sur une grande, la petite l'emporte. */
		function findTarget( p ) {
			var inside = findInside( p );
			var target = findPoint( p ) || findHole( p ) || findSide( p );
			return target && ( ! inside || inside.other === target.other ) ? target : inside;
		}

		/** Trou de la forme choisie dessiné sous p, -1 sinon. */
		function holeUnder( p ) {
			return sketch.holes.findIndex( function ( hole ) {
				return Math.hypot( hole.x - p.x, hole.y - p.y ) * view.scale < Math.max( 6, hole.r * view.scale );
			} );
		}

		function findHole( p ) {
			return search( function ( shape ) {
				var index = shape.holes.findIndex( function ( hole ) {
					return Math.hypot( hole.x - p.x, hole.y - p.y ) * view.scale < Math.max( 16, hole.r * view.scale );
				} );
				return index < 0 ? null : { isHole: true, index: index };
			} );
		}

		/** Numéro du point de shape visé par p, -1 s'il n'y en a pas. */
		function pointAt( shape, p ) {
			return shape.points.findIndex( function ( point ) {
				return Math.hypot( point.x - p.x, point.y - p.y ) * view.scale < 14;
			} );
		}

		/** Côté le plus proche, toutes formes confondues. */
		function findSide( p ) {
			var reach = 14 / view.scale;
			S.shapes( sketch ).forEach( function ( shape ) {
				reach = Math.min( reach, nearestSide( shape, p ).distance + 1e-6 );
			} );
			return search( function ( shape ) {
				var side = nearestSide( shape, p );
				return side && side.distance < reach ? side : null;
			} );
		}

		/** Côté le plus proche de p : { index, t, distance }. */
		function nearestSide( shape, p ) {
			return M.curves.edges( shape.points ).map( function ( edge, i ) {
				var place = M.curves.nearest( edge, p );
				return { index: i, t: Math.max( 0.001, Math.min( 0.999, place.t ) ), distance: place.distance };
			} ).sort( function ( a, b ) {
				return a.distance - b.distance;
			} )[ 0 ];
		}

		function onKeyDown( event ) {
			var arrows = { ArrowLeft: [ -1, 0 ], ArrowRight: [ 1, 0 ], ArrowUp: [ 0, 1 ], ArrowDown: [ 0, -1 ] };
			var arrow = arrows[ event.key ];
			var key = event.key.toLowerCase();

			if ( ( event.ctrlKey || event.metaKey ) && ( key === 'z' || key === 'y' ) ) {
				( key === 'y' || event.shiftKey ? redo : undo )();
			} else if ( event.key === 'Escape' ) {
				selected = null;
				setMode( 'edit' );
			} else if ( event.key === 'Enter' && isTracing() ) {
				closeTrace();
			} else if ( ( event.key === 'Delete' || event.key === 'Backspace' ) && selected ) {
				removeSelected();
			} else if ( arrow && selected ) {
				nudge( arrow[ 0 ] * snapStep(), arrow[ 1 ] * snapStep() );
			} else if ( event.key === '+' || event.key === '-' ) {
				view.zoom( event.key === '+' ? 1.25 : 1 / 1.25 );
				draw();
			} else {
				return;
			}
			event.preventDefault();
		}

		function nudge( dx, dy ) {
			var i = selected.index;
			if ( selected.type === 'corner' ) {
				commit( S.movePoint( sketch, i, sketch.points[ i ].x + dx, sketch.points[ i ].y + dy ) );
			} else if ( selected.type === 'hole' ) {
				commit( setHole( sketch, i, { x: sketch.holes[ i ].x + dx, y: sketch.holes[ i ].y + dy } ) );
			} else if ( selected.type === 'measure' ) {
				var line = M.measures.resolve( sketch, sketch.measures[ i ] );
				commit( setMeasure( sketch, i, { offset: sketch.measures[ i ].offset + dx * line.nx + dy * line.ny } ) );
			} else if ( selected.type === 'shape' ) {
				commit( S.move( sketch, dx, dy ) );
			} else if ( selected.type === 'cutout' ) {
				commit( S.moveCutout( sketch, i, dx, dy ) );
			} else if ( sketch.round ) {
				commit( S.setDiameter( sketch, Math.max( MIN_DRAWN, S.circle( sketch ).r * 2 + dx + dy ) ) );
			} else {
				var side = S.side( sketch, i );
				commit( S.moveSide( sketch, i, dx * side.nx + dy * side.ny ) );
			}
		}

		function removeSelected() {
			var target = selected;
			var trims = target.type === 'side' && target.at ? trimChoices( onOutline( target.at ) ) : [];
			if ( trims.length ) {
				trims[ 0 ].run();
			} else if ( target.type === 'corner' && sketch.points.length > 3 ) {
				selected = null;
				commit( S.removePoint( sketch, target.index ) );
			} else if ( target.type === 'shape' ) {
				selected = null;
				commit( S.removeShape( sketch ) );
			} else if ( target.type === 'hole' || target.type === 'cutout' || target.type === 'measure' ) {
				var next = S.clone( sketch );
				next[ target.type + 's' ].splice( target.index, 1 );
				selected = null;
				commit( next );
			}
		}

		function setHole( base, index, values ) {
			var next = S.clone( base );
			Object.assign( next.holes[ index ], values );
			return next;
		}

		function placeHole( p ) {
			var inside = function ( shape ) {
				return M.isInside( p, M.flatten( { outline: S.outline( shape ) } ) ) ? {} : null;
			};
			var target = search( inside );
			if ( ! target ) {
				notice = 'Cliquez à l’intérieur d’une forme.';
				render();
				return;
			}
			var next = target.other === undefined ? S.clone( sketch ) : S.activate( sketch, target.other );
			next.holes.push( { x: round( p.x ), y: round( p.y ), r: holeDiameter / 2 } );
			mode = 'edit';
			selected = { type: 'hole', index: next.holes.length - 1 };
			commit( next );
		}

		// ---- Cotation -------------------------------------------------------------------------------

		function setMeasure( base, index, values ) {
			var next = S.clone( base );
			Object.assign( next.measures[ index ], values );
			return next;
		}

		/** Repère le plus proche de p : d'abord les trous et les coins, sinon un côté droit. */
		function findAnchor( p ) {
			var near = function ( item, reach ) {
				return Math.hypot( item.x - p.x, item.y - p.y ) * view.scale < reach;
			};
			return S.shapes( sketch ).reduce( function ( found, shape ) {
				var i;
				for ( i = 0; ! found && i < shape.holes.length; i++ ) {
					if ( near( shape.holes[ i ], Math.max( 16, shape.holes[ i ].r * view.scale ) ) ) {
						return M.measures.holeRef( shape, i );
					}
				}
				for ( i = 0; ! found && i < shape.points.length; i++ ) {
					if ( near( shape.points[ i ], 16 ) ) {
						return M.measures.cornerRef( shape, i );
					}
				}
				for ( i = 0; ! found && i < shape.points.length; i++ ) {
					var side = S.side( shape, i );
					if ( side.isStraight && M.curves.nearest( side.edge, p ).distance * view.scale < 14 ) {
						return M.measures.sideRef( shape, i );
					}
				}
				return found;
			}, null );
		}

		function pickAnchor( p ) {
			var picked = findAnchor( p );
			notice = '';
			if ( ! picked ) {
				notice = 'Rien à coter ici : cliquez sur un coin, un trou ou un côté droit.';
			} else if ( ! anchor ) {
				anchor = picked;
			} else {
				var measure = { from: anchor, to: picked, direction: 'direct', offset: 0 };
				if ( M.measures.resolve( sketch, measure ) ) {
					measure.offset = Math.round( M.measures.defaultOffset( sketch, measure, 50 / view.scale ) );
					var next = S.clone( sketch );
					next.measures.push( measure );
					setMode( 'measure' ); // L'outil reste actif pour la cote suivante.
					commit( next );
					return;
				}
				notice = 'Ces deux éléments ne se cotent pas ensemble : choisissez un autre coin, un trou ou un côté parallèle.';
			}
			render();
		}

		// ---- Tracé point par point ------------------------------------------------------------------

		function snapTrace( p ) {
			guides = [];
			return snap( p, trace );
		}

		function isOnFirst( p ) {
			return trace.length > 2 && Math.hypot( p.x - trace[ 0 ].x, p.y - trace[ 0 ].y ) * view.scale < 14;
		}

		function addTracePoint( raw ) {
			var p = snapTrace( raw );
			var last = trace[ trace.length - 1 ];

			if ( isOnFirst( raw ) ) {
				closeTrace();
				return;
			}
			if ( ! last || last.x !== p.x || last.y !== p.y ) {
				trace.push( p );
			}
			cursor = p;
			render();
		}

		function closeTrace() {
			if ( trace.length < 3 ) {
				return;
			}
			var shape = S.shape( trace.map( function ( p ) {
				return [ p.x, p.y ];
			} ) );
			if ( mode === 'curve' ) {
				shape.points = S.throughPoints( trace, true );
			}
			addShape( shape );
		}

		function removeTracePoint() {
			trace.pop();
			cursor = null;
			render();
		}

		// ---- Coordonnées ------------------------------------------------------------------------------

		/** Pas d'aimantation : de plus en plus fin quand on zoome (mm). */
		function snapStep() {
			return view.scale >= 6 ? 1 : view.scale >= 2 ? 5 : 10;
		}

		function round( value ) {
			return Math.round( value / snapStep() ) * snapStep();
		}

		/** Aligne p sur un autre point s'il en est proche, sinon sur la grille. */
		function snap( p, others ) {
			var result = {};
			[ 'x', 'y' ].forEach( function ( axis ) {
				var near = others.filter( function ( other ) {
					return Math.abs( other[ axis ] - p[ axis ] ) * view.scale < MAGNET;
				} ).sort( function ( a, b ) {
					return Math.abs( a[ axis ] - p[ axis ] ) - Math.abs( b[ axis ] - p[ axis ] );
				} )[ 0 ];
				result[ axis ] = near ? near[ axis ] : round( p[ axis ] );
				if ( near ) {
					var guide = {};
					guide[ axis ] = near[ axis ];
					guides.push( guide );
				}
			} );
			return result;
		}

		// ---- Affichage ----------------------------------------------------------------------------------

		function render() {
			preview = null;
			if ( ! drag ) {
				frame();
			}
			draw();
			showPanel();
			showSheetFields();
			hint.textContent = notice || hintText();
			toolButtons.forEach( function ( button, i ) {
				button.setAttribute( 'aria-pressed', TOOLS[ i ].id === mode );
			} );
			undoButton.disabled = ! past.length;
			redoButton.disabled = ! future.length;
			refresh();
		}

		function hintText() {
			if ( isTracing() && trace.length ) {
				return trace.length < 3 ? 'Cliquez pour poser le point suivant. Clic droit : enlever le dernier.' : 'Continuez, ou cliquez sur le premier point pour fermer la forme.';
			}
			if ( mode === 'measure' && anchor ) {
				return 'Cliquez maintenant sur le deuxième élément.';
			}
			if ( mode === 'edit' && ! S.shapes( sketch ).length ) {
				return 'Le calque est vide : choisissez un outil à gauche.';
			}
			if ( mode === 'edit' && sketch.round ) {
				return 'Tirez le bord pour agrandir ou réduire, l’intérieur pour déplacer. Cliquez sur le diamètre pour le changer. Clic droit : autres choix.';
			}
			return TOOLS.filter( function ( tool ) {
				return tool.id === mode;
			} )[ 0 ].hint;
		}

		/** Taille du calque, en mm. */
		function showSheetFields() {
			var accepts = function ( value ) {
				return value >= 100 && value <= M.config.maxSheet;
			};
			var b = S.boundsAll( sketch );
			var outside = b.minX < 0 || b.minY < 0 || b.maxX > sketch.sheet.width || b.maxY > sketch.sheet.height;

			sheetFields.replaceChildren(
				field( 'Largeur du calque (mm)', sketch.sheet.width, accepts, function ( value ) {
					setSheet( 'width', value );
				} ),
				field( 'Hauteur du calque (mm)', sketch.sheet.height, accepts, function ( value ) {
					setSheet( 'height', value );
				} )
			);
			sheetNote.replaceChildren.apply( sheetNote, outside ? [ 'Le dessin dépasse du calque, déjà à sa taille maximale.' ] : [] );
		}

		/** Contrôle le dessin et prévient le reste de la page. */
		function refresh() {
			var model = isTracing() ? null : S.toModel( sketch );
			errors.replaceChildren.apply( errors, ( model ? model.errors : [] ).map( function ( error ) {
				return ui.el( 'p', {}, error );
			} ) );
			onChange( model, model ? S.summary( sketch ) : [] );
		}

		function draw() {
			if ( ! view.width ) {
				return;
			}
			canvas.setAttribute( 'viewBox', '0 0 ' + view.width + ' ' + view.height );
			canvas.setAttribute( 'data-mode', mode );
			percent.textContent = view.percent() + ' %';
			canvas.replaceChildren.apply( canvas, grid().concat( preview ? drawPreview() : isTracing() ? drawOthers( S.shapes( sketch ) ).concat( drawTrace() ) : drawSketch(), mode === 'measure' ? drawAnchors() : [], guides.map( drawGuide ) ) );
		}

		function line( a, b, className ) {
			return ui.svg( 'line', { x1: a[ 0 ], y1: a[ 1 ], x2: b[ 0 ], y2: b[ 1 ], class: className } );
		}

		function grid() {
			var size = [ 1, 5, 10, 50, 100, 500, 1000 ].filter( function ( step ) {
				return step * view.scale >= 18;
			} )[ 0 ] || 1000;
			var sheet = sketch.sheet;
			var corner = view.toPx( [ 0, sheet.height ] );
			var end = view.toPx( [ sheet.width, 0 ] );
			var nodes = [
				ui.svg( 'rect', { x: corner[ 0 ], y: corner[ 1 ], width: end[ 0 ] - corner[ 0 ], height: end[ 1 ] - corner[ 1 ], class: 'mcad-sheet' } ),
			];
			// Seulement les lignes visibles : le calque peut déborder largement de l'écran.
			var first = function ( hidden ) {
				return Math.max( 1, Math.ceil( hidden / view.scale / size ) ) * size;
			};
			for ( var x = first( -view.x ); x < sheet.width && view.x + x * view.scale < view.width; x += size ) {
				nodes.push( line( view.toPx( [ x, 0 ] ), view.toPx( [ x, sheet.height ] ), 'mcad-grid' ) );
			}
			for ( var y = first( view.y - view.height ); y < sheet.height && view.y - y * view.scale > 0; y += size ) {
				nodes.push( line( view.toPx( [ 0, y ] ), view.toPx( [ sheet.width, y ] ), 'mcad-grid' ) );
			}
			nodes.push( ui.svg( 'text', { x: end[ 0 ], y: end[ 1 ] + 17, class: 'mcad-sheet-size' }, 'Calque ' + M.format( sheet.width ) + ' × ' + M.format( sheet.height ) + ' mm' ) );
			scaleNote.textContent = '1 carreau = ' + size + ' mm, aimanté tous les ' + snapStep() + ' mm.';
			return nodes;
		}

		function drawGuide( guide ) {
			if ( guide.mark ) {
				var c = view.toPx( [ guide.mark.x, guide.mark.y ] );
				return ui.svg( 'circle', { cx: c[ 0 ], cy: c[ 1 ], r: 6, class: 'mcad-magnet' } );
			}
			var p = view.toPx( [ guide.x || 0, guide.y || 0 ] );
			return 'x' in guide ? line( [ p[ 0 ], 0 ], [ p[ 0 ], view.height ], 'mcad-guide' ) : line( [ 0, p[ 1 ] ], [ view.width, p[ 1 ] ], 'mcad-guide' );
		}

		/** Repères visés avec l'outil de cotation. */
		function drawAnchors() {
			return [ anchor, hovered ].filter( Boolean ).map( function ( ref ) {
				var place = M.measures.locate( sketch, ref );
				if ( place.side ) {
					return line( view.toPx( [ place.side.a.x, place.side.a.y ] ), view.toPx( [ place.side.b.x, place.side.b.y ] ), 'mcad-anchor' );
				}
				var p = view.toPx( [ place.x, place.y ] );
				return ui.svg( 'circle', { cx: p[ 0 ], cy: p[ 1 ], r: 11, class: 'mcad-anchor' } );
			} );
		}

		function drawMeasure( measure, i ) {
			var geometry = M.measures.resolve( sketch, measure );
			if ( ! geometry ) {
				return ''; // Pendant un glissement, une distance peut passer par zéro.
			}
			var px = function ( p ) {
				return view.toPx( [ p.x, p.y ] );
			};
			var a = px( geometry.a );
			var b = px( geometry.b );
			var outward = measure.offset < 0 ? -1 : 1;
			var text = M.format( geometry.length );
			var width = text.length * 8 + 10;
			var ticks = [ a, b ].map( function ( p ) {
				return line( [ p[ 0 ] - 5, p[ 1 ] + 5 ], [ p[ 0 ] + 5, p[ 1 ] - 5 ], 'mcad-measure-line' );
			} );
			return ui.svg( 'g', { class: 'mcad-measure' + ( selected && selected.type === 'measure' && selected.index === i ? ' is-selected' : '' ), 'data-type': 'measure', 'data-index': i }, [
				line( px( geometry.p ), a, 'mcad-measure-line' ),
				line( px( geometry.q ), b, 'mcad-measure-line' ),
				line( a, b, 'mcad-measure-grab' ),
				line( a, b, 'mcad-measure-line' ),
			].concat( ticks, ui.svg( 'g', {
				transform: 'translate(' + ( a[ 0 ] + b[ 0 ] ) / 2 + ' ' + ( a[ 1 ] + b[ 1 ] ) / 2 + ') rotate(' + -M.readableAngle( geometry.nx * outward, geometry.ny * outward ) + ')',
			}, [
				ui.svg( 'rect', { x: -width / 2, y: -10, width: width, height: 20 } ),
				ui.svg( 'text', { y: 5 }, text ),
			] ) ) );
		}

		/** Longueur le long d'un côté ; index absent pendant le tracé. */
		function lengthText( side, index, label ) {
			var p = view.toPx( [ side.middle.x, side.middle.y ] );
			var angle = -M.readableAngle( side.out.x, side.out.y );
			var attributes = {
				transform: 'translate(' + ( p[ 0 ] + side.out.x * 22 ) + ' ' + ( p[ 1 ] - side.out.y * 22 ) + ') rotate(' + angle + ')',
				class: 'mcad-length',
			};
			if ( index !== undefined ) {
				attributes[ 'data-type' ] = 'side';
				attributes[ 'data-index' ] = index;
				attributes[ 'data-label' ] = '0';
			}
			var text = label || S.sideText( side );
			var width = text.length * 8 + 12;
			return ui.svg( 'g', attributes, [
				ui.svg( 'rect', { x: -width / 2, y: -12, width: width, height: 24, rx: 3 } ),
				ui.svg( 'text', { y: 5 }, text ),
			] );
		}

		/** Une forme et ses ouvertures, sans ses poignées. */
		function drawGlass( shape, attributes ) {
			var contours = [ S.outline( shape ) ].concat( shape.cutouts.map( function ( cutout ) {
				return cutout.points;
			} ) );
			return ui.svg( 'path', Object.assign( {
				d: contours.map( function ( outline ) {
					return 'M' + ui.points( M.flatten( { outline: outline } ), view.toPx ) + 'Z';
				} ).join( ' ' ),
				'fill-rule': 'evenodd',
			}, attributes ) );
		}

		/** Formes qui ne sont pas choisies : un clic les choisit. */
		function drawOthers( shapes ) {
			return [].concat.apply( [], shapes.map( function ( shape, i ) {
				return [ drawGlass( shape, { class: 'mcad-glass', 'data-type': 'other', 'data-index': i } ) ].concat( shape.holes.map( function ( hole ) {
					var c = view.toPx( [ hole.x, hole.y ] );
					return ui.svg( 'circle', { cx: c[ 0 ], cy: c[ 1 ], r: Math.max( 3, hole.r * view.scale ), class: 'mcad-hole mcad-quiet' } );
				} ) );
			} ) );
		}

		/** Verre gardé par la découpe survolée, et contours d'origine en pointillé. */
		function drawPreview() {
			var draw = function ( className ) {
				return function ( shape ) {
					return drawGlass( shape, { class: className } );
				};
			};
			return S.shapes( sketch ).map( draw( 'mcad-ghost' ) ).concat( S.shapes( preview ).map( draw( 'mcad-glass mcad-preview' ) ), [].concat.apply( [], S.shapes( preview ).map( function ( shape ) {
				return shape.holes.map( function ( hole ) {
					var c = view.toPx( [ hole.x, hole.y ] );
					return ui.svg( 'circle', { cx: c[ 0 ], cy: c[ 1 ], r: Math.max( 3, hole.r * view.scale ), class: 'mcad-hole' } );
				} );
			} ) ) );
		}

		/** Poignées des courbes qui touchent l'élément choisi. */
		function drawControls() {
			var count = sketch.points.length;
			var wanted = [];
			if ( selected && selected.type === 'side' ) {
				wanted = [ [ selected.index, 'c1' ], [ selected.index, 'c2' ] ];
			} else if ( selected && selected.type === 'corner' ) {
				wanted = [ [ selected.index, 'c1' ], [ ( selected.index + count - 1 ) % count, 'c2' ] ];
			}
			return [].concat.apply( [], wanted.filter( function ( item ) {
				return sketch.points[ item[ 0 ] ][ item[ 1 ] ];
			} ).map( function ( item ) {
				var control = sketch.points[ item[ 0 ] ][ item[ 1 ] ];
				var corner = sketch.points[ item[ 1 ] === 'c1' ? item[ 0 ] : ( item[ 0 ] + 1 ) % count ];
				var p = view.toPx( [ control.x, control.y ] );
				return [
					line( view.toPx( [ corner.x, corner.y ] ), p, 'mcad-control-line' ),
					handle( p, 'control', item[ 0 ] * 2 + ( item[ 1 ] === 'c2' ? 1 : 0 ), true ),
				];
			} ) );
		}

		/** Étiquette d'une cote de trou. field : voir editLabel(). */
		function holeTag( x, y, angle, text, index, field ) {
			var width = text.length * 8 + 10;
			return ui.svg( 'g', { transform: 'translate(' + x + ' ' + y + ') rotate(' + angle + ')', class: 'mcad-length', 'data-type': 'hole', 'data-index': index, 'data-label': field }, [
				ui.svg( 'rect', { x: -width / 2, y: -11, width: width, height: 22, rx: 3 } ),
				ui.svg( 'text', { y: 5 }, text ),
			] );
		}

		/**
		 * Cotes des trous. Le trou choisi montre toutes les siennes ; les autres, celles qui ne recouvrent
		 * ni un trou ni une cote déjà placée.
		 */
		function drawHoleSizes() {
			var chosen = selected && selected.type === 'hole' ? selected.index : -1;
			var marks = sketch.holes.map( function ( hole ) {
				var c = view.toPx( [ hole.x, hole.y ] );
				return box( c[ 0 ], c[ 1 ], Math.max( 6, hole.r * view.scale ) * 2 );
			} );
			var taken = [];
			var nodes = [];
			sketch.holes.map( function ( hole, i ) {
				return i;
			} ).sort( function ( i, j ) {
				return ( j === chosen ) - ( i === chosen ) || i - j;
			} ).forEach( function ( i ) {
				var others = marks.filter( function ( mark, k ) { return k !== i; } );
				var own = holeSizes( i, others ).filter( function ( size ) {
					return i === chosen || ! size.boxes.some( function ( b ) {
						return others.concat( taken ).some( function ( other ) { return meets( b, other ); } );
					} );
				} );
				own.forEach( function ( size ) {
					taken = taken.concat( size.boxes );
				} );
				// Le trou choisi est placé en premier, mais dessiné par-dessus.
				nodes.unshift.apply( nodes, [].concat.apply( [], own.map( function ( size ) { return size.nodes; } ) ) );
			} );
			return nodes;
		}

		/** Les trois cotes d'un trou : { nodes, boxes }, boxes étant la place prise. others : place des autres trous. */
		function holeSizes( i, others ) {
			var hole = sketch.holes[ i ];
			var edge = S.bounds( sketch );
			var c = view.toPx( [ hole.x, hole.y ] );
			var near = holeEdges( i );
			var start = view.toPx( [ near.isRight ? edge.maxX : edge.minX, near.isTop ? edge.maxY : edge.minY ] );
			var r = Math.max( 3, hole.r * view.scale );
			var values = holeValues( i, near ).map( M.format );
			var tick = function ( x, y ) {
				return line( [ x - 4, y + 4 ], [ x + 4, y - 4 ], 'mcad-hole-line' );
			};
			var distance = function ( part ) {
				var k = part - 1; // 0 : horizontale, 1 : verticale.
				var size = k ? view.height : view.width;
				var width = tagWidth( values[ part ] );
				var end = c[ k ] + ( start[ k ] < c[ k ] ? -r : r );
				// Partie visible, entre le bord du verre et celui du trou.
				var from = Math.max( 0, Math.min( size, start[ k ] ) );
				var to = Math.max( 0, Math.min( size, end ) );
				var place = function ( t ) {
					var middle = from + ( to - from ) * t;
					return k ? box( c[ 0 ], middle, 24, width ) : box( middle, c[ 1 ], width, 24 );
				};
				// Au milieu, ou plus loin si un autre trou est là.
				var t = [ 0.5, 0.35, 0.65, 0.2, 0.8 ].filter( function ( t ) {
					return ! others.some( function ( other ) { return meets( place( t ), other ); } );
				} )[ 0 ] || 0.5;
				var tag = place( t );
				var foot = k ? [ c[ 0 ], start[ 1 ] ] : [ start[ 0 ], c[ 1 ] ];
				return {
					nodes: [
						line( foot, c, 'mcad-hole-line' ), tick( foot[ 0 ], foot[ 1 ] ), tick( c[ 0 ], c[ 1 ] ),
						holeTag( ( tag[ 0 ] + tag[ 2 ] ) / 2, ( tag[ 1 ] + tag[ 3 ] ) / 2, k ? -90 : 0, values[ part ], i, part ),
					],
					boxes: [ tag, [ Math.min( foot[ 0 ], c[ 0 ] ), Math.min( foot[ 1 ], c[ 1 ] ), Math.max( foot[ 0 ], c[ 0 ] ), Math.max( foot[ 1 ], c[ 1 ] ) ] ],
				};
			};
			// Le diamètre, à l'opposé de la cote verticale.
			var y = near.isTop ? c[ 1 ] + r + 16 : c[ 1 ] - r - 16;
			var text = 'Ø ' + values[ 0 ];
			return [ distance( 1 ), distance( 2 ), { nodes: [ holeTag( c[ 0 ], y, 0, text, i, 0 ) ], boxes: [ box( c[ 0 ], y, tagWidth( text ), 24 ) ] } ];
		}

		/** Rectangle [ gauche, haut, droite, bas ] centré en x, y. */
		function box( x, y, width, height ) {
			height = height || width;
			return [ x - width / 2, y - height / 2, x + width / 2, y + height / 2 ];
		}

		function meets( a, b ) {
			return a[ 0 ] < b[ 2 ] && b[ 0 ] < a[ 2 ] && a[ 1 ] < b[ 3 ] && b[ 1 ] < a[ 3 ];
		}

		function tagWidth( text ) {
			return text.length * 8 + 12;
		}

		function drawSketch() {
			if ( ! S.shapes( sketch ).length ) {
				return [];
			}
			var isSelected = function ( type, i ) {
				return selected && selected.type === type && selected.index === i;
			};
			var isGroup = sketch.others && sketch.others.length;
			var nodes = drawOthers( sketch.others || [] ).concat( drawGlass( sketch, {
				class: 'mcad-glass' + ( isSelected( 'shape', 0 ) || isGroup ? ' is-active' : '' ), 'data-type': 'glass',
			} ) );
			var labels = [];
			var handles = [];

			if ( sketch.round ) {
				var c = S.circle( sketch );
				var circle = M.flatten( { circle: c } );
				nodes.push( ui.svg( 'polygon', {
					points: ui.points( circle, view.toPx ),
					class: 'mcad-side' + ( isSelected( 'side', 0 ) ? ' is-selected' : '' ),
					'data-type': 'side', 'data-index': 0,
				} ) );
				labels.push( lengthText( S.side( sketch, 0 ), 0, 'Ø ' + M.format( c.r * 2 ) ) );
				sketch.points.forEach( function ( p ) {
					handles.push( handle( view.toPx( [ p.x, p.y ] ), 'side', 0, isSelected( 'side', 0 ) ) );
				} );
			}

			var texts = S.sideTexts( sketch );
			( sketch.round ? [] : sketch.points ).forEach( function ( p, i ) {
				var side = S.side( sketch, i );
				// Le côté seul, courbe comprise.
				var path = M.curves.steps( side.edge, 0.05 ).concat( 1 ).map( function ( t ) {
					var q = M.curves.at( side.edge, t );
					return [ q.x, q.y ];
				} );
				nodes.push( ui.svg( 'polyline', {
					points: ui.points( path, view.toPx ),
					class: 'mcad-side' + ( isSelected( 'side', i ) ? ' is-selected' : '' ),
					'data-type': 'side', 'data-index': i,
				} ) );
				if ( texts[ i ] ) {
					labels.push( lengthText( side, i, texts[ i ] ) );
				}
				handles.push( handle( view.toPx( [ p.x, p.y ] ), 'corner', i, isSelected( 'corner', i ) ) );
				if ( isSelected( 'side', i ) && ! side.isCurve ) {
					handles.push( handle( view.toPx( [ side.middle.x, side.middle.y ] ), 'bend', i, true ) );
				}
			} );

			sketch.cutouts.forEach( function ( cutout, i ) {
				nodes.push( ui.svg( 'polygon', {
					points: ui.points( M.flatten( { outline: cutout.points } ), view.toPx ),
					class: 'mcad-cutout' + ( isSelected( 'cutout', i ) ? ' is-selected' : '' ),
					'data-type': 'cutout', 'data-index': i,
				} ) );
				S.sideTexts( cutout ).forEach( function ( text, k ) {
					if ( text ) {
						labels.push( lengthText( S.side( cutout, k ), undefined, text ) );
					}
				} );
			} );
			sketch.holes.forEach( function ( hole, i ) {
				var c = view.toPx( [ hole.x, hole.y ] );
				var r = Math.max( 3, hole.r * view.scale );
				nodes.push( ui.svg( 'g', { class: 'mcad-hole-handle' + ( isSelected( 'hole', i ) ? ' is-selected' : '' ), 'data-type': 'hole', 'data-index': i }, [
					ui.svg( 'circle', { cx: c[ 0 ], cy: c[ 1 ], r: Math.max( 18, r ), class: 'mcad-grab' } ),
					ui.svg( 'circle', { cx: c[ 0 ], cy: c[ 1 ], r: r, class: 'mcad-hole' } ),
				] ) );
			} );

			return nodes.concat( labels, drawHoleSizes(), sketch.measures.map( drawMeasure ), handles, drawControls() );
		}

		/** Poignée ronde (coin) ou en losange (courber le côté), avec une zone de prise plus large. */
		function handle( p, type, index, active ) {
			return ui.svg( 'g', { class: 'mcad-handle' + ( active ? ' is-selected' : '' ), 'data-type': type, 'data-index': index, transform: 'translate(' + p[ 0 ] + ' ' + p[ 1 ] + ')' }, [
				ui.svg( 'circle', { r: 16, class: 'mcad-grab' } ),
				type === 'control' ? ui.svg( 'rect', { x: -5, y: -5, width: 10, height: 10 } ) : type === 'bend' ? ui.svg( 'rect', { x: -7, y: -7, width: 14, height: 14, transform: 'rotate(45)' } ) : ui.svg( 'circle', { r: 7 } ),
			] );
		}

		function drawTrace() {
			var points = cursor && trace.length ? trace.concat( cursor ) : trace;
			if ( mode === 'curve' ) {
				points = S.throughPoints( points, false );
			}
			var sides = points.slice( 1 ).map( function ( p, i ) {
				return S.side( { points: [ Object.assign( { bulge: 0 }, points[ i ] ), p ] }, 0 );
			} ).filter( function ( side ) {
				return side.length;
			} );
			var nodes = sides.map( function ( side ) {
				return ui.svg( 'polyline', { points: ui.points( M.curves.steps( side.edge, 0.05 ).concat( 1 ).map( function ( t ) {
					var q = M.curves.at( side.edge, t );
					return [ q.x, q.y ];
				} ), view.toPx ), class: 'mcad-trace' } );
			} );
			if ( mode === 'trace' ) {
				nodes = nodes.concat( sides.map( function ( side ) {
					return lengthText( side );
				} ) );
			}
			return nodes.concat( trace.map( function ( p, i ) {
				return handle( view.toPx( [ p.x, p.y ] ), 'trace', i, i === 0 && trace.length > 2 );
			} ) );
		}

		// ---- Panneau de réglage de l'élément choisi --------------------------------------------------------

		function showPanel() {
			var content;
			if ( isTracing() ) {
				content = tracePanel();
			} else if ( ! selected ) {
				content = [
					ui.el( 'h3', {}, 'Réglages' ),
					ui.el( 'p', {}, 'Cliquez sur une forme, un côté ou un coin pour le régler. Cliquez sur un chiffre du dessin pour le changer.' ),
				];
			} else {
				content = { shape: shapePanel, cutout: cutoutPanel, side: sidePanel, corner: cornerPanel, hole: holePanel, measure: measurePanel }[ selected.type ]( selected.index );
			}
			panel.hidden = ! content.length;
			panel.replaceChildren.apply( panel, content );
		}

		function focusPanel() {
			var field = panel.querySelector( 'input' );
			if ( field ) {
				field.focus();
				field.select();
			}
		}

		/** Champ validé par Entrée ou en quittant le champ. accepts : valeurs possibles. apply : renvoie le nouveau dessin, ou l'enregistre lui-même. */
		function field( label, value, accepts, apply ) {
			var node = ui.number( label, Math.round( value * 10 ) / 10, function ( typed ) {
				if ( accepts( typed ) ) {
					var next = apply( typed );
					if ( next ) {
						commit( next );
					}
				} else {
					render(); // Remet la valeur en place.
				}
			}, { event: 'change' } );
			// Entrée valide et rend la main au dessin.
			node.addEventListener( 'keydown', function ( event ) {
				if ( event.key === 'Enter' ) {
					event.preventDefault();
					canvas.focus( { preventScroll: true } );
				}
			} );
			return node;
		}

		function positive( value ) {
			return value > 0 && value <= M.config.maxSize;
		}

		function anyPosition( value ) {
			return Math.abs( value ) <= M.config.maxSize;
		}

		/** Boutons de découpe avec leur explication ; rien s'il n'y a rien à découper. */
		function cutButtons( text ) {
			var choices = cutChoices();
			return choices.length ? [ ui.el( 'h3', {}, 'Découper' ), ui.el( 'p', {}, text ) ].concat( choices.map( function ( choice ) {
				return previewOn( ui.button( [
					ui.svg( 'svg', { viewBox: '0 0 28 28', 'aria-hidden': 'true' }, [
						ui.svg( 'path', { d: choice.icon, class: 'mcad-kept' } ),
						ui.svg( 'path', { d: 'M2 2H18V18H2ZM18 10a8 8 0 100 16 8 8 0 000-16z' } ),
					] ),
					choice.label,
				], choice.run, 'mcad-cut' ), choice );
			} ) ) : [];
		}

		function shapePanel() {
			var content = cutButtons( 'Deux formes se chevauchent. Survolez un choix pour voir le résultat.' );
			return content.concat( sketch.round ? roundPanel() : [
				ui.el( 'h3', {}, 'Forme' ),
				ui.el( 'p', {}, 'Tirez-la pour la déplacer. Posez-la sur une autre forme pour couper celle-ci.' ),
			], ui.button( 'Supprimer cette forme', removeShape ) );
		}

		function removeShape() {
			selected = { type: 'shape', index: 0 };
			removeSelected();
		}

		function cutoutPanel() {
			return [
				ui.el( 'h3', {}, 'Ouverture' ),
				ui.el( 'p', {}, 'Tirez-la pour la déplacer dans le verre.' ),
				ui.button( 'Supprimer cette ouverture', removeSelected ),
			];
		}

		function roundPanel() {
			return [
				ui.el( 'h3', {}, 'Rond' ),
				field( 'Diamètre (mm)', S.circle( sketch ).r * 2, positive, function ( value ) {
					return S.setDiameter( sketch, value );
				} ),
				ui.button( 'Déformer librement', function () {
					selected = null;
					commit( S.freeRound( sketch ) );
				} ),
				ui.el( 'p', {}, 'Déformer librement ajoute quatre coins à tirer : le verre ne sera plus un rond parfait.' ),
			];
		}

		function sidePanel( i ) {
			if ( sketch.round ) {
				return roundPanel();
			}
			var side = S.side( sketch, i );
			var outward = side.rise < 0 ? -1 : 1;
			var content = [
				ui.el( 'h3', {}, side.isCurve ? 'Courbe' : 'Côté' ),
				field( side.isCurve ? 'Distance entre les deux bouts (mm)' : side.rise ? 'Largeur de l’arrondi (mm)' : 'Longueur (mm)', side.length, positive, function ( value ) {
					return S.setLength( sketch, i, value );
				} ),
			];

			var straighten = ui.button( 'Rendre droit', function () {
				commit( S.setRise( sketch, i, 0 ) );
			} );
			var toCurve = ui.button( 'Transformer en courbe', function () {
				commit( S.setCurve( sketch, i ) );
			} );

			if ( side.isCurve ) {
				content.push( straighten );
			} else if ( side.rise ) {
				content.push(
					field( 'Hauteur de l’arrondi (mm)', Math.abs( side.rise ), positive, function ( value ) {
						return S.setRise( sketch, i, outward * value );
					} ),
					ui.button( outward > 0 ? 'Creuser vers l’intérieur' : 'Bomber vers l’extérieur', function () {
						commit( S.setRise( sketch, i, -side.rise ) );
					} ),
					straighten,
					toCurve
				);
			} else {
				content.push( ui.button( 'Arrondir ce côté', function () {
					commit( S.setRise( sketch, i, Math.max( 1, Math.round( side.length / 5 ) ) ) );
				} ), toCurve );
			}
			return content.concat(
				ui.button( 'Ajouter un coin au milieu', function () {
					selected = { type: 'corner', index: i + 1 };
					commit( S.addPoint( sketch, i ) );
				} ),
				ui.el( 'p', {}, side.isCurve ? 'Tirez les deux carrés pour modeler la courbe.' : 'Tirez le losange pour courber le côté.' )
			);
		}

		function cornerPanel( i ) {
			var p = sketch.points[ i ];
			var edge = S.bounds( sketch );
			var content = [ ui.el( 'h3', {}, 'Coin' ) ];

			if ( S.isPlainCorner( sketch, i ) ) {
				content.push(
					field( 'Rayon de l’arrondi (0 = coin vif)', p.radius, function ( value ) {
						return value === 0 || positive( value );
					}, function ( value ) {
						var next = S.clone( sketch );
						next.points[ i ].radius = value;
						return next;
					} ),
					ui.button( 'Faire une encoche', function () {
						selected = null;
						commit( S.addNotch( sketch, i ) );
					} )
				);
			}
			if ( S.canSmooth( sketch, i ) ) {
				content.push( ui.button( p.smooth ? 'Faire un angle ici' : 'Adoucir la courbe ici', function () {
					commit( S.setSmooth( sketch, i, ! p.smooth ) );
				} ) );
			}
			content.push(
				field( 'Distance depuis la gauche du verre (mm)', p.x - edge.minX, anyPosition, function ( value ) {
					return S.movePoint( sketch, i, edge.minX + value, p.y );
				} ),
				field( 'Distance depuis le bas du verre (mm)', p.y - edge.minY, anyPosition, function ( value ) {
					return S.movePoint( sketch, i, p.x, edge.minY + value );
				} )
			);
			if ( sketch.points.length > 3 ) {
				content.push( ui.button( 'Supprimer ce coin', removeSelected ) );
			}
			return content;
		}

		function holeEdges( i ) {
			var hole = sketch.holes[ i ];
			return S.nearestEdges( { minX: hole.x, maxX: hole.x, minY: hole.y, maxY: hole.y }, S.bounds( sketch ) );
		}

		/** Diamètre, distance à gauche ou à droite, distance en bas ou en haut : l'ordre des étiquettes. */
		function holeValues( i, near ) {
			var hole = sketch.holes[ i ];
			var edge = S.bounds( sketch );
			return [
				hole.r * 2,
				near.isRight ? edge.maxX - hole.x : hole.x - edge.minX,
				near.isTop ? edge.maxY - hole.y : hole.y - edge.minY,
			];
		}

		/** Un trou se règle sur le dessin ; le panneau ne sert que s'il dépasse du verre. */
		function holePanel() {
			return cutButtons( 'Ce trou dépasse du verre. Survolez un choix pour voir le résultat.' );
		}

		function measurePanel( i ) {
			var measure = sketch.measures[ i ];
			var content = [
				ui.el( 'h3', {}, 'Cote : ' + M.format( M.measures.resolve( sketch, measure ).length ) + ' mm' ),
				ui.el( 'p', {}, 'Tirez la cote pour l’éloigner ou la rapprocher. Elle suit le verre et figure sur le plan PDF.' ),
			];
			// Seulement les sens qui donnent une distance.
			var directions = [ [ 'direct', 'En ligne droite' ], [ 'x', 'À l’horizontale' ], [ 'y', 'À la verticale' ] ].filter( function ( choice ) {
				return M.measures.resolve( sketch, Object.assign( {}, measure, { direction: choice[ 0 ] } ) );
			} );
			if ( directions.length > 2 && ! M.measures.resolve( sketch, measure ).bySide ) {
				content.push( ui.select( 'Sens de la mesure', directions, measure.direction, function ( value ) {
					var next = Object.assign( {}, measure, { direction: value } );
					next.offset = Math.round( M.measures.defaultOffset( sketch, next, 50 / view.scale ) );
					commit( setMeasure( sketch, i, next ) );
				} ) );
			}
			content.push( ui.button( 'Supprimer cette cote', removeSelected ) );
			return content;
		}

		function tracePanel() {
			var close = ui.button( 'Fermer la forme', closeTrace, 'mcad-button-main' );
			var back = ui.button( 'Enlever le dernier point', removeTracePoint );
			close.disabled = trace.length < 3;
			back.disabled = ! trace.length;
			return [
				ui.el( 'h3', {}, mode === 'curve' ? 'Courbe' : 'Tracé' ),
				ui.el( 'p', {}, mode === 'curve' ? 'Posez les points à peu près : vous modèlerez la courbe ensuite.' : 'Tracez à peu près : vous taperez les longueurs exactes ensuite.' ),
				close,
				back,
				ui.button( 'Abandonner le tracé', function () {
					setMode( 'edit' );
				} ),
			];
		}

		return {
			node: node,
			/** Dessin en cours, ou null s'il est vide ou si un tracé n'est pas terminé. */
			getSketch: function () {
				return isTracing() && trace.length || ! S.shapes( sketch ).length ? null : S.clone( sketch );
			},
			/** Remplace le dessin en cours ; Annuler le ramène. */
			open: function ( next ) {
				setMode( 'edit' );
				selected = null;
				view.isManual = false;
				commit( S.clone( next ) );
			},
		};
	};

	/** Bouton flèche, nommé pour les infobulles et les lecteurs d'écran. */
	function historyButton( name, icon, onClick ) {
		var button = ui.button( ui.svg( 'svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, ui.svg( 'path', { d: icon } ) ), onClick, 'mcad-history' );
		button.setAttribute( 'aria-label', name );
		button.title = name;
		return button;
	}

} )( window.MiroirCad = window.MiroirCad || {} );
