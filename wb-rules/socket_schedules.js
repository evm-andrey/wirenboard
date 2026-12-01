/* Editable daily socket schedules. All displayed times use Moscow (UTC+3).
 * Settings changes and startup never actuate a socket; only minute events do.
 * Native ScheduleScenario was checked first: editing times from dashboard
 * controls would require rewriting its config and reloading all scenarios.
 */
(function () {
  var device = 'SocketSchedules';
  var store = new PersistentStorage('socket-schedules-v1', {global: true});
  var cells = {};
  var bridgeOnline = false;
  var slots = [
    {id: 'loggia_plant', title: 'Растения на лоджии', topic: 'zigbee2mqtt/Living Room Loggia Plant Light', enabled: true},
    {id: 'window_plant', title: 'Растения у окна', topic: 'zigbee2mqtt/Living Room Window Plant Light', enabled: true},
    {id: 'loggia_accent', title: 'Подсветка лоджии', topic: 'zigbee2mqtt/Living Room Loggia Accent Light', enabled: false}
  ];
  var shiftMs = 3 * 60 * 60 * 1000;
  var dayMs = 24 * 60 * 60 * 1000;
  var maxAgeMs = 15 * 60 * 1000;

  function validTime(value) {
    return typeof value === 'string' && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(value);
  }
  function minutes(value) {
    return parseInt(value.substr(0, 2), 10) * 60 + parseInt(value.substr(3, 2), 10);
  }
  function pad(value) { return value < 10 ? '0' + value : String(value); }
  function key(slot, name) { return slot.id + '_' + name; }
  function path(slot, name) { return device + '/' + key(slot, name); }
  function write(slot, name, value) {
    if (dev[path(slot, name)] !== value) dev[path(slot, name)] = value;
  }
  function error(slot, value) {
    write(slot, 'error_state', value || 'Нет');
    if (value) log('Socket schedule {}: {}', slot.id, value);
  }
  function nextEvent(slot, now) {
    if (!slot.enabled) return 'Расписание выключено';
    var midnight = Math.floor((now + shiftMs) / dayMs) * dayMs - shiftMs;
    var onAt = midnight + minutes(slot.on) * 60000;
    var offAt = midnight + minutes(slot.off) * 60000;
    if (onAt <= now) onAt += dayMs;
    if (offAt <= now) offAt += dayMs;
    var onNext = onAt < offAt;
    var d = new Date((onNext ? onAt : offAt) + shiftMs);
    return (onNext ? 'Включение: ' : 'Выключение: ') + pad(d.getUTCDate()) + '.' +
      pad(d.getUTCMonth() + 1) + ' ' + (onNext ? slot.on : slot.off) + ' МСК';
  }
  function render(slot) {
    write(slot, 'enabled_state', slot.enabled);
    write(slot, 'on_time_state', slot.on);
    write(slot, 'off_time_state', slot.off);
    write(slot, 'next_event_state', nextEvent(slot, Date.now()));
  }
  function addCell(slot, name, type, value, readonly, title) {
    cells[key(slot, name)] = {type: type, value: value, readonly: readonly,
      forceDefault: true, title: title};
  }
  slots.forEach(function (slot) {
    var enabled = store[key(slot, 'enabled')];
    if (typeof enabled === 'boolean') slot.enabled = enabled;
    slot.on = validTime(store[key(slot, 'on')]) ? store[key(slot, 'on')] : '08:00';
    slot.off = validTime(store[key(slot, 'off')]) ? store[key(slot, 'off')] : '23:00';
    if (slot.on === slot.off) { slot.on = '08:00'; slot.off = '23:00'; }
    slot.actual = null;
    slot.observedAt = 0;
    slot.cells = {
      enabled: key(slot, 'enabled_cmd'), on: key(slot, 'on_time_cmd'), off: key(slot, 'off_time_cmd')
    };
    addCell(slot, 'enabled_cmd', 'switch', slot.enabled, false, slot.title + ': расписание');
    addCell(slot, 'on_time_cmd', 'text', slot.on, false, slot.title + ': включение (МСК, ЧЧ:ММ)');
    addCell(slot, 'off_time_cmd', 'text', slot.off, false, slot.title + ': выключение (МСК, ЧЧ:ММ)');
    addCell(slot, 'enabled_state', 'switch', slot.enabled, true, 'Расписание: принято');
    addCell(slot, 'on_time_state', 'text', slot.on, true, 'Время включения: принято');
    addCell(slot, 'off_time_state', 'text', slot.off, true, 'Время выключения: принято');
    addCell(slot, 'next_event_state', 'text', nextEvent(slot, Date.now()), true, 'Ближайшее событие');
    addCell(slot, 'error_state', 'text', 'Нет', true, 'Ошибка расписания');
  });
  defineVirtualDevice(device, {title: 'Расписания трёх розеток', cells: cells});

  slots.forEach(function (slot) {
    function setting(field, value) {
      var cell = device + '/' + slot.cells[field];
      if (dev[cell] !== value) return; // Ignore superseded queued changes.
      var previous = field === 'enabled' ? slot.enabled : slot[field];
      if (value === previous) return;
      var valid = field === 'enabled' ? typeof value === 'boolean' : validTime(value);
      if (valid && field !== 'enabled') valid = value !== slot[field === 'on' ? 'off' : 'on'];
      if (!valid) {
        error(slot, 'Укажите разные времена включения и выключения в формате ЧЧ:ММ (00:00–23:59)');
        dev[cell] = previous; // One rollback; its matching callback has no side effects.
        return;
      }
      if (field === 'enabled') slot.enabled = value;
      else slot[field] = value;
      store[key(slot, field)] = value;
      error(slot, '');
      render(slot);
      log('Socket schedule {}: saved {} = {}', slot.id, field, value);
    }
    ['enabled', 'on', 'off'].forEach(function (field) {
      defineRule('socket_schedule_' + slot.id + '_' + field, {
        whenChanged: device + '/' + slot.cells[field],
        then: function (value) { setting(field, value); }
      });
    });
    trackMqtt(slot.topic, function (message) {
      try {
        var payload = JSON.parse(message.value);
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return;
        if (payload.state !== 'ON' && payload.state !== 'OFF') return;
        var timestamp = Date.now();
        if (typeof payload.last_seen === 'number' && isFinite(payload.last_seen)) {
          timestamp = payload.last_seen < 1000000000000 ? payload.last_seen * 1000 : payload.last_seen;
        } else if (typeof payload.last_seen === 'string') {
          var parsed = Date.parse(payload.last_seen);
          if (isFinite(parsed)) timestamp = parsed;
        }
        if (timestamp > Date.now() + 120000) return;
        slot.actual = payload.state === 'ON';
        slot.observedAt = timestamp;
      } catch (err) { log('Socket schedule {}: invalid MQTT JSON: {}', slot.id, err); }
    });
  });
  trackMqtt('zigbee2mqtt/bridge/state', function (message) {
    try {
      var payload = JSON.parse(message.value);
      bridgeOnline = !!payload && payload.state === 'online';
    } catch (err) {
      bridgeOnline = message.value === 'online';
      if (!bridgeOnline) log('Socket schedules: MQTT bridge status unavailable');
    }
  });
  function tick() {
    var now = Date.now();
    var d = new Date(now + shiftMs);
    var clock = pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());
    slots.forEach(function (slot) {
      render(slot);
      if (!slot.enabled || (clock !== slot.on && clock !== slot.off)) return;
      var desired = clock === slot.on;
      var eventKey = Math.floor((now + shiftMs) / dayMs) + ':' + clock + ':' + desired;
      if (store[key(slot, 'last_event')] === eventKey) return;
      store[key(slot, 'last_event')] = eventKey;
      if (!bridgeOnline || slot.actual === null || now - slot.observedAt > maxAgeMs) {
        error(slot, 'Событие пропущено: нет связи Zigbee или свежего состояния розетки');
        return;
      }
      error(slot, '');
      if (slot.actual === desired) {
        log('Socket schedule {}: skipped, already {}', slot.id, desired ? 'ON' : 'OFF');
        return;
      }
      try {
        publish(slot.topic + '/set', JSON.stringify({state: desired ? 'ON' : 'OFF'}), 1, false);
        log('Socket schedule {}: published {}', slot.id, desired ? 'ON' : 'OFF');
      } catch (err) { error(slot, 'Не удалось отправить команду: ' + err); }
    });
  }
  defineRule('socket_schedules_tick', {when: cron('0 * * * * *'), then: tick});
  log('Socket schedules loaded: Moscow time, no startup actuation');
})();
