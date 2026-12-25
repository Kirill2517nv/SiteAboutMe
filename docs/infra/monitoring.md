# Диагностика и журналы

Сначала установите, какой узел сейчас обслуживает запросы. Приведённые команды читают состояние и журналы. Перезапуск служб и изменение ролей базы относятся к отдельным процедурам.

## Шлюз и часы {#tls}

На ноутбуке:

```bash
hostname
date -u
timedatectl show -p Timezone -p NTPSynchronized
readlink -f /etc/nginx/sites-enabled/site
test -e /home/admin/site/.failover && echo failover || echo normal
systemctl is-active nginx cron certbot.timer redis-server docker postgresql@16-main
systemctl is-active site daphne celery celerybeat
sudo openssl x509 -in /etc/letsencrypt/live/kirill-lab.ru/fullchain.pem -noout -dates
```

В обычном режиме ссылка указывает на `sites-available/site`, флага нет, а последние четыре службы приложения возвращают `inactive`. В таком режиме ненулевой код их проверки ожидаем. Команда OpenSSL показывает даты локального файла сертификата. Она не проверяет цепочку, которую видит внешний браузер.

На `lbm-srv`:

```bash
date -u
timedatectl show -p Timezone -p NTPSynchronized
systemctl is-active nginx redis-server docker postgresql@16-siteschool
for unit in siteschool-web siteschool-daphne siteschool-celery siteschool-celerybeat; do
  systemctl show "$unit" -p Id -p ActiveState -p ActiveEnterTimestamp -p NRestarts
done
ls -l /run/siteschool/
df -h /
redis-cli ping
redis-cli -n 1 LLEN code_execution
```

Ожидаются активные службы, сокеты `web.sock` и `daphne.sock`, ответ Redis `PONG`. Длина очереди показывает ожидающие задачи. Она не включает всю работу, которую воркеры уже забрали. При расхождении времени дедлайнов проверьте синхронизацию обоих узлов и настройки `/etc/systemd/timesyncd.conf.d/siteschool.conf` на основном.

## Репликация {#replication}

На основном сервере указывайте **5433**:

```bash
sudo -u postgres psql -X -p 5433 -d siteschool \
  -c 'SELECT current_database(), pg_is_in_recovery();' \
  -c 'SELECT application_name, state, sync_state,
             pg_wal_lsn_diff(pg_current_wal_lsn(), replay_lsn) AS bytes_behind,
             replay_lag FROM pg_stat_replication;' \
  -c 'SELECT slot_name, slot_type, active FROM pg_replication_slots;'
```

На ноутбуке указывайте **5432**:

```bash
sudo -u postgres psql -X -p 5432 -d siteschool \
  -c 'SELECT pg_is_in_recovery(), pg_last_wal_receive_lsn(), pg_last_wal_replay_lsn();' \
  -c 'SELECT status, slot_name, sender_port FROM pg_stat_wal_receiver;'
```

В норме основной сервер возвращает `false`, ноутбук – `true`. Для слота `siteschool_laptop` ожидаются активное состояние, поток `streaming` и порт отправителя 5433. Репликация асинхронная. Смотрите на изменение отставания в байтах за несколько замеров. Пустой `replay_lag` при отсутствии записей сам по себе не означает сбой. Равенство двух позиций на ноутбуке показывает, что он применил полученное, но не доказывает связь с основным сервером.

Если реплика перестала получать WAL, проверьте сеть и свободное место на обоих узлах. Не удаляйте слот для устранения предупреждения: он удерживает журнал для отставшей реплики.

## Как выбрать журнал

| Симптом | Где смотреть |
|---|---|
| Публичный адрес отдаёт 503 | На ноутбуке проверьте активную ссылку Nginx и доступность основного узла. На основном проверьте Nginx и сокет Gunicorn. |
| Только одна страница даёт 500 | Сопоставьте время и маршрут в `/var/log/nginx/siteschool.access.log` с исключением Django и журналом `siteschool-web`. |
| Страница работает, статусы не обновляются | Проверьте `siteschool-daphne`, канал Redis и [резервный HTTP-опрос](../frontend/websocket.md). |
| Отправки остаются в очереди | Проверьте `siteschool-celery`, подписку на `code_execution`, доступность Docker и наличие образов. |
| Нет периодических заданий | Проверьте `siteschool-celerybeat` и расписание в `config/celery.py`. Ежедневные дампы выполняет cron на ноутбуке. |
| Не хватает вложений на резервном сервере | Проверьте `/home/admin/site/media-sync.log`, флаг аварийного режима и [пробный запуск rsync](backups.md). |

Примеры чтения журналов на основном узле:

```bash
sudo journalctl -u siteschool-web --since "1 hour ago" --no-pager -n 100
sudo journalctl -u siteschool-daphne -u siteschool-celery --since "1 hour ago" --no-pager -n 100
sudo tail -50 /var/log/nginx/siteschool.error.log
```

В ревизии `da6fe4a` на серверах файл Django находится в корне проекта под именем `django_errors.log`. В локальной версии настроен `logs/django_errors.log` с ротацией по 5 МиБ и пятью архивами. При диагностике сверяйтесь с `LOGGING` в установленной версии `config/settings.py`. Не прикладывайте к публичным отчётам необработанные строки с личными данными, параметрами запросов или секретами.

Отсутствие записей уровня `err` в systemd не гарантирует отсутствие HTTP 500. Например, 21 декабря 2026 года в журнале Django была ошибка гостевого запроса к [варианту ЕГЭ](../api/ege.md), хотя за проверенные сутки фильтр `journalctl -p err` четырёх служб приложения вернул ноль записей.
