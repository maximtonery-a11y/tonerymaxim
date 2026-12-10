<?php
define('ABSPATH', __DIR__);
$actions = [];
$options = [];
function add_action($name, $callback, $priority = 10) { global $actions; $actions[$name] = $callback; }
function register_activation_hook($file, $callback) { global $activation; $activation = $callback; }
function update_option($name, $value, $autoload) { global $options; $options[$name] = $value; }
function get_option($name, $fallback) { global $options; return $options[$name] ?? $fallback; }
function wp_generate_uuid4() { static $count = 0; return 'version-' . ++$count; }
function register_rest_route($namespace, $route, $args) {
    global $read;
    if ($namespace !== 'tonerymaxim/v1' || $route !== '/catalog-import' || $args['methods'] !== 'GET') exit(1);
    $read = $args['callback'];
}
class WP_REST_Response {
    public $data;
    public $headers = [];
    function __construct($data) { $this->data = $data; }
    function header($name, $value) { $this->headers[$name] = $value; }
}
require __DIR__ . '/../wordpress-plugin/tonerymaxim-import-completion/tonerymaxim-import-completion.php';
$actions['rest_api_init']();
$actions['pmxi_after_xml_import'](7);
if ($read()->data['version'] !== null) exit(1);
$actions['pmxi_after_xml_import']('6');
$first = $read();
if ($first->data['version'] !== 'version-1' || $first->headers['Cache-Control'] !== 'no-store') exit(1);
$actions['pmxi_after_xml_import'](6);
if ($read()->data['version'] === $first->data['version']) exit(1);
$activation();
if ($read()->data['version'] !== 'version-3') exit(1);
echo "WP import completion hook OK\n";
