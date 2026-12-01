/* UI enhancement only: uses native validated inputs, never direct MQTT writes. */
(function () {
  var observer = null;
  var queued = false;
  var picker = null;
  var committing = false;
  function isTimeInput(input) {
    return input && input.tagName === 'INPUT' &&
      /^SocketSchedules\/(loggia_plant|window_plant|loggia_accent)_(on|off)_time_cmd$/.test(input.id);
  }
  function closePicker() {
    if (!picker) { return; }
    var current = picker;
    picker = null;
    current.input.setAttribute('aria-expanded', 'false');
    current.dialog.close();
    current.dialog.remove();
    document.body.classList.remove('wb-time-picker-open');
    if (current.input.isConnected) { current.input.focus({preventScroll: true}); }
  }
  function node(tag, className, text) {
    var element = document.createElement(tag);
    if (className) { element.className = className; }
    if (text) { element.textContent = text; }
    return element;
  }
  function numberSelect(label, count, value) {
    var wrapper = node('label', 'wb-time-picker-field');
    wrapper.appendChild(node('span', '', label));
    var select = node('select');
    select.setAttribute('aria-label', label);
    for (var i = 0; i < count; i++) {
      var option = node('option', '', (i < 10 ? '0' : '') + i);
      option.value = option.textContent;
      select.appendChild(option);
    }
    select.value = value;
    wrapper.appendChild(select);
    return {wrapper: wrapper, select: select};
  }
  function openPicker(input) {
    if (picker || input.disabled || !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(input.value)) { return; }
    var original = input.value;
    var dialog = node('dialog', 'wb-time-picker');
    var title = node('h2', '', input.id.indexOf('_on_time_cmd') !== -1 ? 'Время включения' : 'Время выключения');
    title.id = 'wb-time-picker-title';
    dialog.setAttribute('aria-labelledby', title.id);
    dialog.appendChild(title);
    var card = input.closest('article');
    var heading = card && card.querySelector('.card-title');
    dialog.appendChild(node('p', 'wb-time-picker-description', (heading ? heading.textContent.trim() + ' · ' : '') + 'Московское время'));
    var row = node('div', 'wb-time-picker-row');
    var hours = numberSelect('Часы', 24, original.substr(0, 2));
    var minutes = numberSelect('Минуты', 60, original.substr(3, 2));
    row.appendChild(hours.wrapper);
    row.appendChild(node('span', 'wb-time-picker-colon', ':'));
    row.appendChild(minutes.wrapper);
    dialog.appendChild(row);
    var error = node('p', 'wb-time-picker-error');
    error.setAttribute('role', 'alert');
    dialog.appendChild(error);
    var actions = node('div', 'wb-time-picker-actions');
    var cancel = node('button', 'wb-time-picker-cancel', 'Отмена');
    var save = node('button', 'wb-time-picker-save', 'Сохранить');
    cancel.type = save.type = 'button';
    cancel.addEventListener('click', closePicker);
    save.addEventListener('click', function () {
      if (!input.isConnected || input.value !== original) {
        error.textContent = 'Настройка уже изменилась. Откройте выбор времени заново.';
        return;
      }
      var value = hours.select.value + ':' + minutes.select.value;
      var otherRow = input.closest('.card-body');
      var otherId = input.id.replace(/_(on|off)_time_cmd$/, input.id.indexOf('_on_time_cmd') !== -1 ? '_off_time_cmd' : '_on_time_cmd');
      var other = otherRow && otherRow.querySelector('input[id="' + otherId + '"]');
      if (other && other.value === value) {
        error.textContent = 'Время включения и выключения должно различаться.';
        return;
      }
      if (value === original) { closePicker(); return; }
      // Let React process the native input event before its Enter handler saves.
      var setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, value);
      input.dispatchEvent(new Event('input', {bubbles: true}));
      window.setTimeout(function () {
        if (!input.isConnected) { closePicker(); return; }
        committing = true;
        try {
          input.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', code: 'Enter', bubbles: true}));
          input.dispatchEvent(new KeyboardEvent('keyup', {key: 'Enter', code: 'Enter', bubbles: true}));
        } finally {
          committing = false;
          closePicker();
        }
      }, 0);
    });
    actions.appendChild(cancel);
    actions.appendChild(save);
    dialog.appendChild(actions);
    dialog.addEventListener('cancel', function (event) { event.preventDefault(); closePicker(); });
    dialog.addEventListener('click', function (event) {
      if (event.target !== dialog) { return; }
      var rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) { closePicker(); }
    });
    picker = {dialog: dialog, input: input};
    document.body.appendChild(dialog);
    document.body.classList.add('wb-time-picker-open');
    input.setAttribute('aria-expanded', 'true');
    dialog.showModal();
    hours.select.focus();
  }
  function decorate() {
    queued = false;
    var active = window.location.hash.indexOf('dashboard_lighting') !== -1;
    var heading = document.querySelector('.page-title');
    if (!active && (!window.location.hash || window.location.hash === '#!/' || window.location.hash === '#!/home')) {
      active = !!document.getElementById('widget_light_overview') || (!!heading && heading.textContent.indexOf('Свет по комнатам') !== -1);
    }
    document.documentElement.classList.toggle('room-light-dashboard', active);
    if (!active) { return; }
    var cards = document.querySelectorAll('article[id^="widget_light_"]');
    for (var i = 0; i < cards.length; i++) {
      var state = cards[i].querySelector('.deviceCell-text');
      var text = state ? state.textContent : '';
      var status = text.indexOf('нет данных') !== -1 ? 'unknown' : text.indexOf('Включено') === 0 ? 'on' : 'off';
      cards[i].setAttribute('data-light-status', status);
    }
    var inputs = document.querySelectorAll('article input[id^="SocketSchedules/"]');
    for (var j = 0; j < inputs.length; j++) {
      if (!isTimeInput(inputs[j])) { continue; }
      inputs[j].readOnly = true;
      inputs[j].inputMode = 'none';
      inputs[j].setAttribute('aria-haspopup', 'dialog');
      inputs[j].classList.add('wb-schedule-time-input');
    }
  }
  function schedule() {
    if (queued) { return; }
    queued = true;
    window.requestAnimationFrame(decorate);
  }
  function start() {
    observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    window.addEventListener('hashchange', function () { closePicker(); schedule(); });
    document.addEventListener('click', function (event) {
      if (!document.documentElement.classList.contains('room-light-dashboard') || !isTimeInput(event.target)) { return; }
      event.preventDefault();
      openPicker(event.target);
    });
    document.addEventListener('keydown', function (event) {
      if (committing || !document.documentElement.classList.contains('room-light-dashboard') || !isTimeInput(event.target)) { return; }
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        event.stopPropagation();
        openPicker(event.target);
      }
    }, true);
    decorate();
  }
  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', start); }
  else { start(); }
})();
