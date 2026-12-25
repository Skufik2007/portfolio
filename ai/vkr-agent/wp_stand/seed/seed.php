<?php
/**
 * Demo data for the local WordPress + WooCommerce stand (scout evaluation). Fictitious data only.
 * Idempotent: runs once, marked by the option demo_seeded.
 */
if (get_option('demo_seeded')) {
    return;
}
update_option('blogname', 'Автосервис «Демо»');
update_option('blogdescription', 'Локальный стенд для проверки разведчика');
update_option('timezone_string', 'Europe/Moscow');
update_option('woocommerce_currency', 'RUB');
update_option('woocommerce_default_country', 'RU');
update_option('woocommerce_store_city', 'Тула');
update_option('woocommerce_store_address', 'ул. Демонстрационная, 1');
update_option('woocommerce_onboarding_profile', array('skipped' => true));
update_option('woocommerce_task_list_hidden', 'yes');
update_option('woocommerce_coming_soon', 'no');

$cat_oil = wp_insert_term('Масла и жидкости', 'product_cat');
$cat_flt = wp_insert_term('Фильтры', 'product_cat');
$products = array(
    array('Масло моторное 5W-40, 4 л', 'DEMO-OIL-4', 2900, 12, $cat_oil),
    array('Антифриз G12, 5 л', 'DEMO-AF-5', 1300, 6, $cat_oil),
    array('Тормозная жидкость DOT-4, 1 л', 'DEMO-BF-1', 450, 20, $cat_oil),
    array('Фильтр масляный', 'DEMO-FLT-OIL', 450, 30, $cat_flt),
    array('Фильтр воздушный', 'DEMO-FLT-AIR', 650, 15, $cat_flt),
    array('Фильтр салонный', 'DEMO-FLT-CAB', 700, 0, $cat_flt),
);
$ids = array();
foreach ($products as $p) {
    $product = new WC_Product_Simple();
    $product->set_name($p[0]);
    $product->set_sku($p[1]);
    $product->set_regular_price((string) $p[2]);
    $product->set_manage_stock(true);
    $product->set_stock_quantity($p[3]);
    $product->set_category_ids(array($p[4]['term_id']));
    $product->set_status('publish');
    $ids[] = $product->save();
}

$customers = array(
    array('demo.client1', 'Алексей', 'Демидов', 'client1@example.test', '+7 900 000-11-01'),
    array('demo.client2', 'Марина', 'Тестова', 'client2@example.test', '+7 900 000-11-02'),
    array('demo.client3', 'Игорь', 'Примеров', 'client3@example.test', '+7 900 000-11-03'),
);
$customer_ids = array();
foreach ($customers as $c) {
    $customer = new WC_Customer();
    $customer->set_username($c[0]);
    $customer->set_email($c[3]);
    $customer->set_password(wp_generate_password(24));
    $customer->set_first_name($c[1]);
    $customer->set_last_name($c[2]);
    $customer->set_billing_first_name($c[1]);
    $customer->set_billing_last_name($c[2]);
    $customer->set_billing_email($c[3]);
    $customer->set_billing_phone($c[4]);
    $customer->set_billing_city('Тула');
    $customer->set_billing_address_1('ул. Примерная, ' . (count($customer_ids) + 10));
    $customer->set_billing_country('RU');
    $customer_ids[] = $customer->save();
}

$orders = array(
    array(0, array(0, 3), 'processing'), array(1, array(1), 'completed'), array(2, array(4, 5), 'on-hold'),
    array(0, array(2), 'pending'), array(1, array(0, 4), 'cancelled'),
);
foreach ($orders as $o) {
    $order = wc_create_order(array('customer_id' => $customer_ids[$o[0]]));
    foreach ($o[1] as $i) {
        $order->add_product(wc_get_product($ids[$i]), 1);
    }
    $c = $customers[$o[0]];
    $order->set_address(array('first_name' => $c[1], 'last_name' => $c[2], 'email' => $c[3], 'phone' => $c[4],
        'city' => 'Тула', 'country' => 'RU'), 'billing');
    $order->set_payment_method_title('Оплата при получении');
    $order->calculate_totals();
    $order->set_status($o[2]);
    $order->save();
}

$post_ids = array();
foreach (array('Сезонная замена шин', 'Когда менять масло', 'Подготовка автомобиля к зиме') as $title) {
    $post_ids[] = wp_insert_post(array('post_title' => $title, 'post_content' => 'Демонстрационная запись: ' . $title . '.',
        'post_status' => 'publish', 'post_type' => 'post'));
}
$draft = wp_insert_post(array('post_title' => 'Акция ноября (черновик)', 'post_content' => 'Черновик.',
    'post_status' => 'draft', 'post_type' => 'post'));
$trashed = wp_insert_post(array('post_title' => 'Старая новость', 'post_content' => 'Устарело.',
    'post_status' => 'publish', 'post_type' => 'post'));
wp_trash_post($trashed);
wp_insert_post(array('post_title' => 'Контакты', 'post_content' => 'Тула, ул. Демонстрационная, 1.',
    'post_status' => 'publish', 'post_type' => 'page'));

$comments = array(
    array('Ольга', 'Спасибо, всё сделали быстро.', 1), array('Павел', 'Подскажите цену замены колодок?', 0),
    array('Спамер', 'Дешёвые запчасти тут: example.invalid', 'spam'), array('Нина', 'Хорошая статья.', 1),
);
foreach ($comments as $c) {
    wp_insert_comment(array('comment_post_ID' => $post_ids[0], 'comment_author' => $c[0],
        'comment_author_email' => strtolower('reader' . count($comments) . '@example.test'),
        'comment_content' => $c[1], 'comment_approved' => $c[2]));
}
update_option('demo_seeded', gmdate('c'));
