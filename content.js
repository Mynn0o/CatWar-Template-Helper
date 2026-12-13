(() => {
  'use strict';
  if (window.__catwarTemplateHelperLoaded) return;
  window.__catwarTemplateHelperLoaded = true;

  const CATEGORIES = ['Приветствия', 'Прощания', 'Правила', 'Задания', 'Квесты', 'Информация', 'Отчёты', 'Другое'];
  const DEFAULTS = { templates: [], mode: 'popup', favoritesOnly: false };
  let state = { ...DEFAULTS };
  let activeCategory = 'Все шаблоны';
  let targetField = null;
  let root, host, panel;
  const uid = () => 'tpl-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  function storageGet() {
    return new Promise(resolve => {
      try { chrome.storage.local.get(DEFAULTS, data => resolve({ ...DEFAULTS, ...data })); }
      catch (_) { resolve({ ...DEFAULTS }); }
    });
  }
  function storageSet(patch) {
    state = { ...state, ...patch };
    try { chrome.storage.local.set(patch); } catch (_) {}
  }

  function findRecipientField() {
    return document.querySelector('#write_form input[name="login"], form#write_form input[name="login"], input[name="login"]');
  }
  function findMessageField() {
    const exact = document.querySelector('#write_form textarea[name="text"], #write_form textarea#text, form#write_form textarea');
    if (exact && !(host && host.contains(exact))) return exact;
    const candidates = [...document.querySelectorAll('textarea, [contenteditable="true"]')];
    return candidates.find(el => {
      if (host && host.contains(el)) return false;
      const r = el.getBoundingClientRect();
      return r.width > 100 && r.height > 40 && !el.disabled && !el.readOnly;
    }) || null;
  }
  function pageTheme() {
    const recipient = findRecipientField();
    const form = document.querySelector('#write_form') || recipient?.parentElement || document.body;
    const inputStyle = recipient ? getComputedStyle(recipient) : getComputedStyle(form);
    const formStyle = getComputedStyle(form);
    const bodyStyle = getComputedStyle(document.body);
    const button = document.querySelector('#write_form button, #write_form input[type="submit"], #write_form .btn');
    const buttonStyle = button ? getComputedStyle(button) : null;
    const bg = inputStyle.backgroundColor && inputStyle.backgroundColor !== 'rgba(0, 0, 0, 0)' ? inputStyle.backgroundColor : formStyle.backgroundColor;
    const fg = inputStyle.color || bodyStyle.color;
    const border = inputStyle.borderColor || formStyle.borderColor;
    const accent = buttonStyle?.backgroundColor && buttonStyle.backgroundColor !== 'rgba(0, 0, 0, 0)' ? buttonStyle.backgroundColor : '#7655b5';
    host.style.setProperty('--cath-bg', bg || '#f4f1fa');
    host.style.setProperty('--cath-fg', fg || '#282331');
    host.style.setProperty('--cath-border', border || '#b9b1c8');
    host.style.setProperty('--cath-accent', accent);
    host.style.setProperty('--cath-muted', formStyle.color || bodyStyle.color || fg);
  }
  function mountDock() {
    const recipient = findRecipientField();
    if (!host || !recipient || !recipient.parentElement) return;
    if (host.parentElement !== recipient.parentElement || host.nextElementSibling !== recipient) {
      recipient.parentElement.insertBefore(host, recipient);
    }
    host.classList.add('cath-inline-mounted');
    renderDock();
    pageTheme();
  }
  function renderDock() {
    if (!root) return;
    const dock = root.querySelector('.inline-dock');
    if (!dock) return;
    const templates = state.templates || [];
    const shown = templates.slice(0, 12);
    dock.innerHTML = `
      <div class="dock-head">
        <b>Шаблоны</b>
        <span class="dock-caption">${templates.length ? `${templates.length} сохранено` : 'пока пусто'}</span>
        <button type="button" class="dock-open">Все шаблоны ⚙</button>
      </div>
      <div class="dock-chips">
        ${shown.map(t => `<button type="button" class="dock-chip" data-id="${escapeHtml(t.id)}" title="${escapeHtml(t.body)}">${escapeHtml(t.title)}</button>`).join('')}
        ${templates.length > 12 ? `<span class="dock-more">+${templates.length - 12}</span>` : ''}
        ${!templates.length ? `<button type="button" class="dock-create">＋ Создать первый шаблон</button>` : ''}
      </div>`;
    dock.querySelector('.dock-open')?.addEventListener('click', () => {
      targetField = findMessageField();
      panel.classList.remove('hidden');
      showMain();
      applyMode();
    });
    dock.querySelector('.dock-create')?.addEventListener('click', () => {
      panel.classList.remove('hidden'); showMain(); openEditor();
    });
    dock.querySelectorAll('.dock-chip').forEach(btn => btn.addEventListener('click', () => insertTemplate(btn.dataset.id)));
  }

  function makeHost() {
    host = document.createElement('div');
    host.id = 'cath-template-helper-host';
    document.documentElement.appendChild(host);
    root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <link rel="stylesheet" href="${chrome.runtime.getURL('style.css')}">
      <div class="inline-dock"></div>
      <div class="launcher-wrap"><button class="launcher" title="Открыть шаблоны">Шаблоны</button></div>
      <section class="panel hidden" aria-label="CatWar Template Helper">
        <header class="topbar">
          <div class="brand"><span class="brand-mark">C</span><div><b>CatWar Template Helper</b><small>Менеджер шаблонов</small></div></div>
          <div class="head-actions"><button class="icon-btn settings" title="Настройки">⚙</button><button class="icon-btn close" title="Закрыть">×</button></div>
        </header>
        <div class="settings-view hidden">
          <div class="view-title">Настройки</div>
          <label class="setting-label">Вид интерфейса
            <select class="mode-select"><option value="popup">Всплывающее окно рядом с полем</option><option value="sidebar">Боковая панель</option></select>
          </label>
          <p class="hint">Оба режима используют одну общую базу шаблонов.</p>
          <div class="settings-buttons"><button class="export-btn secondary">Экспорт JSON</button><button class="import-btn secondary">Импорт JSON</button><input class="file-input" type="file" accept=".json,application/json" hidden></div>
          <button class="back-btn secondary">← К шаблонам</button>
        </div>
        <div class="main-view">
          <div class="toolbar"><input class="search" type="search" placeholder="Поиск шаблонов..."><button class="fav-filter" title="Показать избранное">☆</button></div>
          <nav class="categories"></nav>
          <div class="list-heading"><b class="category-title">Все шаблоны</b><span class="count"></span></div>
          <div class="template-list"></div>
          <button class="add-btn">＋ Создать шаблон</button>
          <div class="editor hidden">
            <div class="view-title editor-title">Новый шаблон</div>
            <label>Название<input class="title-input" maxlength="100" placeholder="Например: Приветствие новичка"></label>
            <label>Категория<select class="category-input"></select></label>
            <label>Текст шаблона
              <div class="variable-toolbar">
                <button type="button" class="variable-btn" data-variable="{имя}">＋ Имя</button>
                <button type="button" class="variable-btn" data-variable="{время}">＋ Время</button>
                <button type="button" class="variable-btn" data-variable="{дата}">＋ Дата</button>
              </div>
              <textarea class="body-input" rows="7" placeholder="Напишите текст шаблона..."></textarea>
            </label>
            <p class="hint">Нажмите кнопку, чтобы вставить переменную в место курсора. При использовании шаблона она автоматически заменится на соответствующее значение.</p>
            <div class="editor-actions"><button class="save-btn">Сохранить</button><button class="cancel-btn secondary">Отмена</button></div>
          </div>
          <footer>Шаблоны хранятся в этом браузере на этом устройстве.</footer>
        </div>
      </section>
      <div class="toast" role="status"></div>
    `;
    panel = root.querySelector('.panel');
    root.querySelector('.launcher').addEventListener('click', togglePanel);
    root.querySelector('.close').addEventListener('click', closePanel);
    root.querySelector('.settings').addEventListener('click', showSettings);
    root.querySelector('.back-btn').addEventListener('click', showMain);
    root.querySelector('.mode-select').addEventListener('change', e => {
      storageSet({ mode: e.target.value }); applyMode(); showToast('Режим интерфейса изменён');
    });
    root.querySelector('.search').addEventListener('input', renderTemplates);
    root.querySelector('.fav-filter').addEventListener('click', () => {
      storageSet({ favoritesOnly: !state.favoritesOnly });
      root.querySelector('.fav-filter').classList.toggle('selected', state.favoritesOnly);
      renderTemplates();
    });
    root.querySelector('.add-btn').addEventListener('click', () => openEditor());
    root.querySelector('.save-btn').addEventListener('click', saveEditor);
    root.querySelector('.cancel-btn').addEventListener('click', closeEditor);
    root.querySelectorAll('.variable-btn').forEach(btn => btn.addEventListener('click', () => {
      const area = root.querySelector('.body-input');
      const variable = btn.dataset.variable;
      const start = area.selectionStart ?? area.value.length;
      const end = area.selectionEnd ?? start;
      area.value = area.value.slice(0, start) + variable + area.value.slice(end);
      const cursor = start + variable.length;
      area.focus();
      area.setSelectionRange(cursor, cursor);
    }));
    root.querySelector('.export-btn').addEventListener('click', exportData);
    root.querySelector('.import-btn').addEventListener('click', () => root.querySelector('.file-input').click());
    root.querySelector('.file-input').addEventListener('change', importData);
    root.querySelector('.category-input').innerHTML = CATEGORIES.map(c => `<option>${escapeHtml(c)}</option>`).join('');
    renderCategories();
  }

  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }
  function applyMode() {
    panel.classList.toggle('sidebar', state.mode === 'sidebar');
    root.querySelector('.launcher').textContent = state.mode === 'sidebar' ? '☰ Шаблоны' : 'Шаблоны';
    root.querySelector('.mode-select').value = state.mode;
    positionLauncher();
  }
  function positionLauncher() {
    const field = findMessageField();
    if (field) {
      targetField = field;
      const rect = field.getBoundingClientRect();
      const wrap = root.querySelector('.launcher-wrap');
      wrap.style.position = 'fixed';
      wrap.style.left = Math.max(8, Math.min(window.innerWidth - 120, rect.right - 100)) + 'px';
      wrap.style.top = Math.max(8, Math.min(window.innerHeight - 44, rect.top - 42)) + 'px';
      wrap.style.display = 'block';
    } else {
      root.querySelector('.launcher-wrap').style.display = 'none';
    }
  }
  function togglePanel() {
    if (panel.classList.contains('hidden')) {
      targetField = findMessageField() || targetField;
      panel.classList.remove('hidden');
      showMain();
      applyMode();
    } else closePanel();
  }
  function closePanel() { panel.classList.add('hidden'); }
  function showSettings() {
    root.querySelector('.main-view').classList.add('hidden');
    root.querySelector('.settings-view').classList.remove('hidden');
    root.querySelector('.mode-select').value = state.mode;
  }
  function showMain() {
    root.querySelector('.settings-view').classList.add('hidden');
    root.querySelector('.main-view').classList.remove('hidden');
  }
  function renderCategories() {
    const nav = root.querySelector('.categories');
    const names = ['Все шаблоны', ...CATEGORIES, 'Избранное'];
    nav.innerHTML = names.map(name => `<button class="category-chip ${activeCategory === name ? 'active' : ''}" data-category="${escapeHtml(name)}">${escapeHtml(name)}</button>`).join('');
    nav.querySelectorAll('button').forEach(btn => btn.addEventListener('click', () => {
      activeCategory = btn.dataset.category;
      renderCategories(); renderTemplates();
    }));
    renderTemplates();
  }
  function renderTemplates() {
    renderDock();
    const query = root.querySelector('.search').value.trim().toLowerCase();
    const filtered = state.templates.filter(t => {
      const catOk = activeCategory === 'Все шаблоны' || (activeCategory === 'Избранное' ? t.favorite : t.category === activeCategory);
      const favOk = !state.favoritesOnly || t.favorite;
      return catOk && favOk && (!query || (t.title + ' ' + t.body).toLowerCase().includes(query));
    });
    root.querySelector('.category-title').textContent = activeCategory;
    root.querySelector('.count').textContent = filtered.length;
    const list = root.querySelector('.template-list');
    if (!filtered.length) {
      list.innerHTML = `<div class="empty">${query ? 'Ничего не найдено.' : 'Здесь пока нет шаблонов. Создайте первый!'}</div>`;
      return;
    }
    list.innerHTML = filtered.map(t => `
      <article class="template-card" data-id="${escapeHtml(t.id)}">
        <div class="card-title"><b>${escapeHtml(t.title)}</b><button class="star-btn ${t.favorite ? 'on' : ''}" title="Избранное">${t.favorite ? '★' : '☆'}</button></div>
        <div class="card-body">${escapeHtml(t.body).slice(0, 240)}${t.body.length > 240 ? '…' : ''}</div>
        <div class="card-actions"><button class="insert-btn">Вставить</button><button class="edit-btn" title="Редактировать">✎</button><button class="delete-btn" title="Удалить">⌫</button></div>
      </article>`).join('');
    list.querySelectorAll('.template-card').forEach(card => {
      const id = card.dataset.id;
      card.querySelector('.insert-btn').addEventListener('click', () => insertTemplate(id));
      card.querySelector('.star-btn').addEventListener('click', () => {
        const t = state.templates.find(x => x.id === id); if (t) t.favorite = !t.favorite;
        storageSet({ templates: state.templates }); renderTemplates();
      });
      card.querySelector('.edit-btn').addEventListener('click', () => openEditor(id));
      card.querySelector('.delete-btn').addEventListener('click', () => {
        const t = state.templates.find(x => x.id === id);
        if (t && confirm(`Удалить шаблон «${t.title}»?`)) {
          storageSet({ templates: state.templates.filter(x => x.id !== id) }); renderTemplates(); showToast('Шаблон удалён');
        }
      });
    });
  }
  function openEditor(id) {
    const t = state.templates.find(x => x.id === id);
    const editor = root.querySelector('.editor');
    editor.classList.remove('hidden');
    root.querySelector('.template-list').classList.add('hidden');
    root.querySelector('.add-btn').classList.add('hidden');
    root.querySelector('.editor-title').textContent = t ? 'Редактирование шаблона' : 'Новый шаблон';
    root.querySelector('.title-input').value = t?.title || '';
    root.querySelector('.category-input').value = t?.category || (CATEGORIES.includes(activeCategory) ? activeCategory : CATEGORIES[0]);
    root.querySelector('.body-input').value = t?.body || '';
    editor.dataset.editId = id || '';
  }
  function closeEditor() {
    root.querySelector('.editor').classList.add('hidden');
    root.querySelector('.template-list').classList.remove('hidden');
    root.querySelector('.add-btn').classList.remove('hidden');
  }
  function saveEditor() {
    const title = root.querySelector('.title-input').value.trim();
    const body = root.querySelector('.body-input').value.trim();
    const category = root.querySelector('.category-input').value;
    if (!title || !body) { showToast('Заполните название и текст шаблона'); return; }
    const id = root.querySelector('.editor').dataset.editId;
    if (id) {
      const t = state.templates.find(x => x.id === id);
      if (t) Object.assign(t, { title, body, category });
    } else state.templates.unshift({ id: uid(), title, body, category, favorite: false, createdAt: Date.now() });
    storageSet({ templates: state.templates });
    renderDock();
    closeEditor(); activeCategory = category; renderCategories(); showToast('Шаблон сохранён');
  }
  function insertTemplate(id) {
    const t = state.templates.find(x => x.id === id);
    if (!t) return;
    const recipient = findRecipientField();
    const name = recipient?.value?.trim() || '';
    const now = new Date();
    const text = t.body.replaceAll('{имя}', name).replaceAll('{дата}', now.toLocaleDateString('ru-RU')).replaceAll('{время}', now.toLocaleTimeString('ru-RU', {hour:'2-digit', minute:'2-digit'}));
    let field = targetField && document.contains(targetField) ? targetField : findMessageField();
    if (!field) { showToast('Не найдено поле ввода сообщения'); return; }
    targetField = field;
    field.focus();
    if (field.isContentEditable) {
      document.execCommand('insertText', false, text);
    } else {
      const proto = field.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(field, (field.value || '') + text);
      else field.value = (field.value || '') + text;
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new Event('change', { bubbles: true }));
    }
    closePanel(); showToast('Текст вставлен в поле сообщения');
  }
  function showToast(message) {
    const toast = root.querySelector('.toast'); toast.textContent = message; toast.classList.add('show');
    clearTimeout(showToast.timer); showToast.timer = setTimeout(() => toast.classList.remove('show'), 2200);
  }
  function exportData() {
    const blob = new Blob([JSON.stringify({ version: 1, templates: state.templates }, null, 2)], {type:'application/json'});
    const url = URL.createObjectURL(blob); const a = document.createElement('a');
    a.href = url; a.download = 'catwar-templates.json'; a.click(); URL.revokeObjectURL(url);
    showToast('Экспорт подготовлен');
  }
  function importData(e) {
    const file = e.target.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (!Array.isArray(data.templates)) throw new Error('bad format');
        const imported = data.templates.filter(t => t && typeof t.title === 'string' && typeof t.body === 'string')
          .map(t => ({ id: uid(), title: t.title, body: t.body, category: CATEGORIES.includes(t.category) ? t.category : 'Другое', favorite: !!t.favorite, createdAt: Date.now() }));
        if (!confirm(`Импортировать ${imported.length} шаблонов? Существующие шаблоны сохранятся.`)) return;
        storageSet({ templates: [...imported, ...state.templates] }); renderDock(); renderTemplates(); showToast('Импорт завершён');
      } catch (_) { showToast('Не удалось прочитать файл JSON'); }
      e.target.value = '';
    };
    reader.readAsText(file);
  }

  (async () => {
    state = await storageGet();
    if (!Array.isArray(state.templates)) state.templates = [];
    makeHost(); applyMode();
    mountDock();
    const observer = new MutationObserver(records => {
      const pageChanged = records.some(record => !host.contains(record.target));
      if (pageChanged) { mountDock(); positionLauncher(); pageTheme(); }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
    window.addEventListener('resize', () => { positionLauncher(); pageTheme(); });
    window.addEventListener('scroll', positionLauncher, true);
    positionLauncher();
    setTimeout(() => { mountDock(); pageTheme(); positionLauncher(); }, 900);
  })();
})();
