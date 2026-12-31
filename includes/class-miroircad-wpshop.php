<?php
/**
 * Lien avec WPshop.
 *
 * 1. Ajout au panier : les fichiers sont gardés sur le serveur et la référence du dessin est écrite
 *    dans la description de la ligne du panier, que WPshop recopie dans Dolibarr.
 * 2. Commande créée : les fichiers dont la référence est dans le panier sont envoyés dans les
 *    documents de la commande Dolibarr, puis effacés du serveur WordPress.
 *
 * @package miroircad
 */

defined( 'ABSPATH' ) || exit;

/**
 * Miroircad_WPshop Class.
 */
class Miroircad_WPshop {

	const ACTION = 'miroircad_add_to_cart';

	/** Taille maximale d'un fichier, en octets. Un dessin normal fait moins de 20 Ko. */
	const MAX_SIZE = 204800;

	/** Quantité maximale par ajout : maxQuantity dans assets/js/config.js. */
	const MAX_QUANTITY = 1000;

	/** Dessins acceptés par heure et par visiteur (adresse IP). */
	const MAX_PER_HOUR = 30;

	/** Dessins gardés en attente sur le serveur, tous visiteurs confondus : au pire 200 Mo. */
	const MAX_STORED = 500;

	/** Durée de garde d'un dessin jamais commandé, en jours. */
	const KEEP_DAYS = 7;

	const REFERENCE_PATTERN = '/\bMC-[A-Z0-9]{12}\b/';

	public function __construct() {
		add_action( 'wp_ajax_' . self::ACTION, array( $this, 'add_to_cart' ) );
		add_action( 'wp_ajax_nopriv_' . self::ACTION, array( $this, 'add_to_cart' ) );

		// Après Doli_Order_Action::create_order() (priorité 10), qui renvoie la commande créée.
		add_filter( 'wps_checkout_create_order', array( $this, 'attach_to_order' ), 20 );
	}

	/**
	 * Reçoit un dessin et l'ajoute au panier.
	 */
	public function add_to_cart() {
		if ( ! check_ajax_referer( self::ACTION, false, false ) ) {
			$this->fail( 'La page a expiré. Rechargez-la et réessayez.' );
		}

		$product_id = isset( $_POST['product'] ) ? (int) $_POST['product'] : 0;
		$quantity   = isset( $_POST['quantity'] ) ? (int) $_POST['quantity'] : 0;
		$dxf        = $this->read_upload( 'dxf' );
		$pdf        = $this->read_upload( 'pdf' );
		$summary    = null === $dxf ? null : Miroircad_Files::describe_dxf( $dxf ); // Jamais un texte envoyé par le visiteur.
		$title      = isset( $_POST['title'] ) ? mb_substr( sanitize_text_field( wp_unslash( $_POST['title'] ) ), 0, 60 ) : '';

		if ( null === $summary || null === $pdf || ! Miroircad_Files::is_own_pdf( $pdf ) ) {
			$this->fail( 'Le dessin reçu n’est pas valable. Rechargez la page et réessayez.' );
		}
		if ( $quantity < 1 || $quantity > self::MAX_QUANTITY ) {
			$this->fail( sprintf( 'Indiquez une quantité entre 1 et %d.', self::MAX_QUANTITY ) );
		}
		if ( ! class_exists( '\wpshop\Cart' ) || 'wps-product' !== get_post_type( $product_id ) || ! \wpshop\Doli_Products::g()->is_purchasable( $product_id ) ) {
			$this->fail( 'Ce produit n’est pas disponible à la vente.' );
		}

		if ( ! $this->is_under_limit() ) {
			$this->fail( 'Vous avez envoyé beaucoup de dessins. Réessayez dans une heure.' );
		}
		$this->remove_old();
		if ( count( (array) glob( $this->directory() . 'MC-*.dxf' ) ) >= self::MAX_STORED ) {
			error_log( 'miroircad : trop de dessins en attente, ajouts au panier suspendus.' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			$this->fail( 'Le dessin n’a pas pu être enregistré. Réessayez plus tard.' );
		}

		$reference = 'MC-' . strtoupper( wp_generate_password( 12, false ) );

		if ( ! $this->store( $reference . '.dxf', $dxf ) || ! $this->store( $reference . '.pdf', $pdf ) ) {
			$this->remove( $reference );
			$this->fail( 'Le dessin n’a pas pu être enregistré. Réessayez plus tard.' );
		}

		$description = sprintf( '%s%s (quantité %d) : %s', $reference, '' === $title ? '' : ' « ' . $title . ' »', $quantity, mb_substr( $summary, 0, 600 ) );

		// WPshop regroupe les ajouts d'un même produit sur une ligne et remplace sa description :
		// on conserve les dessins déjà présents.
		foreach ( (array) \wpshop\Cart_Session::g()->cart_contents as $line ) {
			if ( (int) $line['id'] === $product_id && $this->find_references( $line ) ) {
				$description = $line['content'] . "\n" . $description;
			}
		}

		$product = \wpshop\Product::g()->get( array( 'id' => $product_id ), true );

		if ( ! \wpshop\Cart::g()->add_to_cart( $product, $quantity, $description ) ) {
			$this->remove( $reference );
			$this->fail( 'Ce produit n’a pas pu être ajouté au panier.' );
		}

		$_SESSION['miroircad_references'][] = $reference;

		wp_send_json_success( array(
			'reference' => $reference,
			'cartUrl'   => (string) \wpshop\Pages::g()->get_cart_link(),
		) );
	}

	/**
	 * Joint les dessins du panier à la commande Dolibarr. Ne bloque jamais la commande.
	 *
	 * @param mixed $order Commande WPshop.
	 *
	 * @return mixed La commande, inchangée.
	 */
	public function attach_to_order( $order ) {
		$order_ref = is_object( $order ) && ! empty( $order->data['title'] ) ? $order->data['title'] : '';
		$missing   = array();

		foreach ( (array) \wpshop\Cart_Session::g()->cart_contents as $line ) {
			foreach ( $this->find_references( $line ) as $reference ) {
				foreach ( array( 'dxf', 'pdf' ) as $extension ) {
					$file = $this->directory() . $reference . '.' . $extension;

					if ( $order_ref && $this->send_to_dolibarr( $order_ref, $file ) ) {
						wp_delete_file( $file );
					} else {
						$missing[] = $this->set_aside( $file );
					}
				}
			}
		}

		if ( $missing ) {
			$message = sprintf( "Dessins non joints à la commande %s, à ajouter à la main dans Dolibarr :\n%s", $order_ref, implode( "\n", $missing ) );
			error_log( 'miroircad : ' . $message ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			wp_mail( get_option( 'admin_email' ), 'miroircad : dessins à joindre à la main', $message );
		}

		return $order;
	}

	/**
	 * Envoie un fichier dans les documents d'une commande Dolibarr.
	 *
	 * @param string $order_ref Référence de la commande.
	 * @param string $file      Chemin du fichier.
	 *
	 * @return bool
	 */
	private function send_to_dolibarr( $order_ref, $file ) {
		if ( ! is_readable( $file ) ) {
			return false;
		}

		$timeout = function () {
			return 30;
		};
		add_filter( 'http_request_timeout', $timeout );
		$result = \wpshop\Request_Util::post( 'documents/upload', array(
			'filename'          => basename( $file ),
			'modulepart'        => 'order',
			'ref'               => $order_ref,
			'filecontent'       => base64_encode( file_get_contents( $file ) ),
			'fileencoding'      => 'base64',
			'overwriteifexists' => 1,
		) );
		remove_filter( 'http_request_timeout', $timeout );

		// Dolibarr renvoie le nom du fichier, ou un objet « error ».
		return is_string( $result ) && '' !== $result;
	}

	/**
	 * Références de dessins présentes dans une ligne du panier, et créées par ce visiteur.
	 * Le bouton d'achat de WPshop accepte un texte libre : il pourrait citer le dessin d'un autre.
	 *
	 * @param array $line Ligne du panier.
	 *
	 * @return string[]
	 */
	private function find_references( $line ) {
		preg_match_all( self::REFERENCE_PATTERN, isset( $line['content'] ) ? (string) $line['content'] : '', $matches );
		$own = isset( $_SESSION['miroircad_references'] ) ? (array) $_SESSION['miroircad_references'] : array();
		return array_unique( array_intersect( $matches[0], $own ) );
	}

	/**
	 * Lit un fichier envoyé.
	 *
	 * @param string $field Nom du champ.
	 *
	 * @return string|null
	 */
	private function read_upload( $field ) {
		$file = isset( $_FILES[ $field ] ) ? $_FILES[ $field ] : null; // phpcs:ignore WordPress.Security.ValidatedSanitizedInput

		if ( ! $file || UPLOAD_ERR_OK !== $file['error'] || $file['size'] > self::MAX_SIZE || ! is_uploaded_file( $file['tmp_name'] ) ) {
			return null;
		}
		return (string) file_get_contents( $file['tmp_name'] );
	}

	/**
	 * Compte les envois du visiteur sur une heure. Seule une empreinte de son adresse est gardée.
	 *
	 * @return bool
	 */
	private function is_under_limit() {
		$address = isset( $_SERVER['REMOTE_ADDR'] ) ? (string) inet_pton( $_SERVER['REMOTE_ADDR'] ) : ''; // phpcs:ignore WordPress.Security.ValidatedSanitizedInput
		$address = 16 === strlen( $address ) ? substr( $address, 0, 8 ) : $address; // Un abonné IPv6 dispose de tout un réseau /64.
		$key     = 'miroircad_' . substr( wp_hash( $address ), 0, 20 );
		$sent    = get_transient( $key );

		if ( ! is_array( $sent ) || $sent['until'] <= time() ) {
			$sent = array( 'count' => 0, 'until' => time() + HOUR_IN_SECONDS );
		}
		// Derrière un proxy, tous les visiteurs ont la même adresse : relever la limite avec ce filtre.
		if ( $sent['count'] >= (int) apply_filters( 'miroircad_max_per_hour', self::MAX_PER_HOUR ) ) {
			return false;
		}
		++$sent['count'];
		set_transient( $key, $sent, $sent['until'] - time() );
		return true;
	}

	/** Efface les dessins des paniers abandonnés. */
	private function remove_old() {
		foreach ( (array) glob( $this->directory() . 'MC-*.*' ) as $file ) {
			if ( filemtime( $file ) < time() - self::KEEP_DAYS * DAY_IN_SECONDS ) {
				wp_delete_file( $file );
			}
		}
	}

	/**
	 * Met à l'abri du nettoyage un fichier commandé que Dolibarr n'a pas reçu.
	 *
	 * @return string Emplacement à indiquer à l'administrateur.
	 */
	private function set_aside( $file ) {
		if ( ! file_exists( $file ) ) {
			return basename( $file ) . ' (introuvable)';
		}
		$directory = $this->directory() . 'a-joindre/';
		if ( ! is_dir( $directory ) && wp_mkdir_p( $directory ) ) {
			file_put_contents( $directory . 'index.php', "<?php\n// Silence is golden.\n" );
		}
		return rename( $file, $directory . basename( $file ) ) ? $directory . basename( $file ) : $file;
	}

	/**
	 * Dossier de stockage temporaire, fermé au public.
	 *
	 * @return string Chemin terminé par une barre.
	 */
	private function directory() {
		$uploads   = wp_upload_dir();
		$directory = trailingslashit( $uploads['basedir'] ) . 'miroircad/';

		if ( ! is_dir( $directory ) && wp_mkdir_p( $directory ) ) {
			file_put_contents( $directory . 'index.php', "<?php\n" );
			file_put_contents( $directory . '.htaccess', "Require all denied\n" );
		}
		return $directory;
	}

	private function store( $name, $content ) {
		return false !== file_put_contents( $this->directory() . $name, $content );
	}

	private function remove( $reference ) {
		wp_delete_file( $this->directory() . $reference . '.dxf' );
		wp_delete_file( $this->directory() . $reference . '.pdf' );
	}

	private function fail( $message ) {
		wp_send_json_error( array( 'message' => $message ) );
	}
}
