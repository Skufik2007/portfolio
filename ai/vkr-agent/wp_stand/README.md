# Локальный стенд WordPress + WooCommerce (проверка разведчика веба)

Только для localhost, данные вымышленные. Удалять папку только по решению пользователя.

| Что | Версия | Источник |
|---|---|---|
| WordPress Playground CLI | @wp-playground/cli 3.1.63 | npm, папка `cli` |
| WordPress (русская сборка) | 7.1.5, SHA1 4c265cb610212ba69de1bc8e0752897371b836b6 совпал с официальным | downloads.wordpress.org |
| WooCommerce | 11.2.2 | downloads.wordpress.org |
| Перевод WooCommerce ru_RU | 11.2.2 | downloads.wordpress.org |

Запуск (Git Bash; MSYS_NO_PATHCONV нужен, иначе Git Bash подменяет пути `/wordpress`):

    cd D:/В/wp_stand
    MSYS_NO_PATHCONV=1 ./cli/node_modules/.bin/wp-playground-cli server --port 9400 --php 8.3 \
      --mount-dir-before-install "D:/В/wp_stand/site/wordpress" "/wordpress" \
      --mount-dir-before-install "D:/В/wp_stand/seed" "/seed" \
      --wordpress-install-mode install-from-existing-files-if-needed --blueprint "D:/В/wp_stand/blueprint.json"

Адрес: http://127.0.0.1:9400/wp-admin/. Учётная запись администратора: стандартная учётная запись Playground
(логин admin, пароль password; задаётся CLI при установке). Вход в админку выполняет человек.

База SQLite: `site/wordpress/wp-content/database/.ht.6c3fd1bb3e795e35bc00aefca67909ae/.ht.sqlite`.
Демо-данные: `seed/seed.php` (выполняется один раз, отметка в опции `demo_seeded`): 6 товаров в 2 категориях,
3 клиента, 5 заказов в разных статусах, 4 записи (одна в корзине, один черновик), страница «Контакты»,
4 комментария (один ожидает проверки, один спам).
CLI требует Node >= 24.18 (предупреждение npm), на Node 22.14 работает.
