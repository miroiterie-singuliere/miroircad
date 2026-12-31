<?php
/**
 * Plugin Name: miroircad
 * Description: Dessin guidé d'un vitrage, avec DXF et PDF joints à la commande WPshop. Code court : [miroircad produit="123"].
 * Version:     0.8.0
 * License:     GPLv3
 *
 * @package miroircad
 */

defined( 'ABSPATH' ) || exit;

define( 'MIROIRCAD_VERSION', '0.8.0' );

require_once __DIR__ . '/includes/class-miroircad-files.php';
require_once __DIR__ . '/includes/class-miroircad-wpshop.php';

new Miroircad_WPshop();

add_shortcode( 'miroircad', 'miroircad_shortcode' );

/**
 * Affiche l'interface de dessin.
 *
 * @param array|string $atts produit : ID WordPress du produit WPshop. Par défaut, le produit de la page.
 *                           Sans produit, le bouton « Ajouter au panier » n'apparaît pas.
 *
 * @return string
 */
function miroircad_shortcode( $atts ) {
	$atts    = shortcode_atts( array( 'produit' => 0 ), $atts, 'miroircad' );
	$product = (int) $atts['produit'];

	if ( ! $product && 'wps-product' === get_post_type() ) {
		$product = (int) get_the_ID();
	}

	wp_enqueue_style( 'miroircad', plugins_url( 'assets/css/miroircad.css', __FILE__ ), array(), MIROIRCAD_VERSION );

	// Chaque script dépend du précédent.
	$previous = array();
	foreach ( array( 'config', 'curves', 'geometry', 'measures', 'sketch', 'combine', 'magnets', 'layout', 'dxf', 'pdf', 'ui', 'company', 'sha256', 'library', 'output', 'viewport', 'editor', 'app' ) as $script ) {
		wp_enqueue_script( 'miroircad-' . $script, plugins_url( 'assets/js/' . $script . '.js', __FILE__ ), $previous, MIROIRCAD_VERSION, true );
		$previous = array( 'miroircad-' . $script );
	}

	$company = plugins_url( 'config/societe.json', __FILE__ );

	if ( ! $product || ! class_exists( '\wpshop\Cart' ) ) {
		return sprintf( '<div class="miroircad" data-company="%s"></div>', esc_url( $company ) );
	}

	return sprintf(
		'<div class="miroircad" data-company="%s" data-ajax-url="%s" data-nonce="%s" data-product="%d"></div>',
		esc_url( $company ),
		esc_url( admin_url( 'admin-ajax.php' ) ),
		esc_attr( wp_create_nonce( Miroircad_WPshop::ACTION ) ),
		$product
	);
}
