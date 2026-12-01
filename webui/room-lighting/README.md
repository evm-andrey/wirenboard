# Свет по комнатам

Нативная панель Wiren Board `dashboard_lighting`, 11 комнат, 42 группы освещения,
5 штатных регуляторов яркости. Общая кнопка и 11 комнатных кнопок — разовые команды
выключения. Автоматизации продолжают работать. Вентиляция и вытяжка исключены.

Состав панели и виджетов: `new-panel.json`, `new-widgets.json`; соответствие комнат:
`ordered-rooms.json`. Сценарий: `../../wb-rules/apartment_lighting_master.js`.
Командные controls заканчиваются на `_cmd`, фактические статусы — `_state` и readonly.
Неизвестное состояние нагрузки показывается явно; при групповом выключении такой
канал пропускается с записью в журнал. При запуске сценарий команды свету не отправляет.

Оформление действует только на эту панель. CSS и JS размещены в
`/mnt/data/etc/wb-lighting-ui/`, nginx include —
`/etc/nginx/includes/default.wb.d/room-lighting-theme.conf`.
JS отвечает за оформление статусов и диалог выбора времени; управление выполняет штатный Web UI.
Перед перезагрузкой nginx выполнить `nginx -t`.
При обновлении Web UI проверить CSS на совместимость с изменившимися классами.
Отключение include возвращает штатное оформление без удаления виджетов и controls.

Резервные копии до и после установки, результаты проверок и скриншоты находятся в
`../../room-light-dashboard-20261003/`. Исходный сценарий — `master-before.js`,
исходная конфигурация интерфейса — `webui-before.json`.
Для полного отката удалить только добавленные панели/виджеты из актуальной
конфигурации, вернуть прежний defaultDashboardId и исходный сценарий,
удалить include, проверить nginx и выполнить reload. Полную исходную конфигурацию
восстанавливать лишь после сверки последующих пользовательских изменений.
Сохранённые retained метаданные добавленных controls при необходимости удалять
выборочно, сохраняя существующий `all_off_cmd`.

Проверено настоящим wb-rules на изолированном MQTT broker и в браузере при
1600px/390px с блокировкой команд на реальное оборудование. Физическое переключение
всех нагрузок в ходе этих проверок не проводилось.

Лоджия гостиной: дополнительная карточка widget_loggia_living_room и подписи
старых widget24/widget28 сохранены в loggia-widgets.json. SmartSocketControl —
свет для растений; SmartSocketControl2 — подсветка лоджии. Команды socket_cmd,
факты socket_state и мощности раздельны. Existing master продолжает выключать
прежние42Modbusгруппы; эти две Zigbee-нагрузки управляются отдельно. Сценарии
и расписания этой корректировкой не меняются. Backup: loggia-panels-20261006/.

После переименования Zigbee-устройств 2026-10-06 розетки используют MQTT bases
`zigbee2mqtt/Living Room Loggia Plant Light` и
`zigbee2mqtt/Living Room Loggia Accent Light`. Virtual IDs `SmartSocketControl`
и `SmartSocketControl2`, состав общего выключения и расписание света растений
сохранены. Почвенный датчик в старой панели использует native ID
`Living_Room_Soil_Moisture_Sensor`; датчик протечки постирочной —
`Laundry_Room_Water_Leak_Sensor`. Частная резервная копия и результаты проверок:
`zigbee-rename-20261006/`.

## Editable schedules for all three sockets

`socket-schedule-widgets.json` contains the three socket cards. The lighting panel
uses native socket controls for manual switching and telemetry. The `SocketSchedules`
virtual device in `../../wb-rules/socket_schedules.js` supplies independent enabled,
ON-time and OFF-time settings, the next event and an error message for each socket.
All entered/displayed times are Moscow time (UTC+3), regardless of controller TZ.

Defaults: both plant lights run daily at 08:00 ON / 23:00 OFF. The loggia accent
light has the same initial times with its schedule disabled. Times use strict
`HH:MM` format and must differ; overnight intervals are supported. Click a time field to open the hours/minutes picker, then choose Save.
Cancel, Escape and backdrop clicks close it without saving. The picker uses the
native validated input; it does not publish MQTT directly. Accepted settings persist in `socket-schedules-v1`
PersistentStorage. Settings changes, disabling automation and script startup do
not switch equipment; manual control remains available.

A single minute rule evaluates the accepted settings. Before publishing it checks
bridge availability, a known actual socket state and telemetry age (15 minutes).
Already-satisfied events and duplicate events are skipped. An event missed while
offline is reported and is not replayed later. MQTT commands use QoS 1, retain=false.

The former two cron rules were removed from `smart_socket_control.js`; its manual
control and telemetry handling remain. The superseded window schedules were
removed from `/etc/wb-scenarios.conf` and only the native initializer was reloaded.
Other native scenarios are preserved. The old combined loggia widget remains in
the configuration for compatibility; the lighting panel displays separate cards.
The existing 42-output master switch retains its scope.

Private deployment backups, deterministic clock tests, installed-engine tests and
phone/desktop browser evidence: `../../socket-schedules-20261130/`. The guarded
rollback restores the previous four files, removes only the added schedule script
and reloads native schedule initialization. It checks current hashes before doing
so and does not erase persisted user settings.
