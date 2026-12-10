<?php
/**
 * Plugin Name: ToneryMAXIM – dokončenie importu Abix
 * Description: Publikuje verziu posledného dokončeného importu cien a skladov pre Astro.
 * Version: 1.0.0
 */
defined('ABSPATH') || exit;

function tm_abix_publish_catalog_version() {
    update_option('tm_abix_completed_import', wp_generate_uuid4(), false);
}

// On installation also reconcile imports that completed before the listener existed.
register_activation_hook(__FILE__, 'tm_abix_publish_catalog_version');

add_action('pmxi_after_xml_import', static function ($import_id) {
    if ((int) $import_id === 6) {
        tm_abix_publish_catalog_version();
    }
}, PHP_INT_MAX);

add_action('rest_api_init', static function () {
    register_rest_route('tonerymaxim/v1', '/catalog-import', [
        'methods' => 'GET',
        'permission_callback' => '__return_true',
        'callback' => static function () {
            $version = get_option('tm_abix_completed_import', null);
            $response = new WP_REST_Response(['version' => $version]);
            $response->header('Cache-Control', 'no-store');
            return $response;
        },
    ]);
});
