var myOffcanvas = document.getElementById('offcanvasSettings')
const timeoutRange = document.getElementById('settings_timeout');
const brightnessRange = document.getElementById('settings_brightness');
const scrollToTop = document.querySelectorAll('.scroll-to-top');
var language = "en";


// Function to update brightness output
function updateBrightnessOutput() {
    const brightnessSlider = document.getElementById("settings_brightness");
    document.getElementById('brightness-display').textContent = brightnessSlider.value + "%";
    addSettings(event);
}

// 0 = LEDs stay on until the next locate / Off
function updateTimeoutLabel() {
    const value = parseInt(document.getElementById("settings_timeout").value, 10) || 0;
    document.getElementById('timeout-display').textContent = value < 1
        ? t('timeout_none', 'No timeout (stay on)')
        : Math.floor(value / 60) + "m " + (value % 60) + "s";
}

function updateTimeoutOutput() {
    updateTimeoutLabel();
    addSettings(event);
}

function addSettings(event) {
    //event.preventDefault();
    const brightness = document.getElementById("settings_brightness").value;
    const timeout = document.getElementById("settings_timeout").value;
    // [standby, front, back]
    const colors = [
        document.getElementById("color-standby").value,
        document.getElementById("color-front").value,
        document.getElementById("color-back").value
    ];
    let lightMode;
    if (lightMode === undefined) {
        lightMode = "light"
    }
    if (language === undefined){
        language = "en"
    }
    const pulse_empty = document.getElementById("pulse-empty").checked;
    const pulse_color = document.getElementById("color-pulse").value;
    const settings = {brightness, timeout, lightMode, colors, language, pulse_empty, pulse_color};
    // Save the settings in the database using fetch
    fetch("/api/settings", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify(settings),
    })
        .then((response) => response.json())
        .catch((error) => console.error(error));
}



function loadSettings() {
    // Fetch the settings from the server
    fetch("/api/settings", {
        method: "GET",
        headers: {"Content-Type": "application/json"},
    })
        .then((response) => response.json())
        .then((settings) => {
            // Update input fields with the retrieved settings
            document.getElementById("settings_brightness").value = settings.brightness;
            document.getElementById("settings_timeout").value = settings.timeout;
            // Ensure colors is an array and update the color inputs

            const colors = Array.isArray(settings.colors) ? settings.colors : JSON.parse(settings.colors);
            if (colors[0]) document.getElementById("color-standby").value = colors[0];
            if (colors[1]) document.getElementById("color-front").value = colors[1];
            if (colors[2]) document.getElementById("color-back").value = colors[2];
            document.getElementById("pulse-empty").checked = settings.pulse_empty !== false;
            if (settings.pulse_color) document.getElementById("color-pulse").value = settings.pulse_color;
            syncPulseColor();
            refreshPlacementDots();
            syncItemColorPicker();
            lightMode = settings.lightMode;
            language = settings.language;
            loadAvailableLanguages();
        })
        .catch((error) => console.error(error));
}

window.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-bs-theme-value]')
        .forEach(toggle => {
            toggle.addEventListener('click', () => {
                let theme;
                theme = toggle.getAttribute('data-bs-theme-value');
                lightMode = theme;
                addSettings(event);
            })
        })
})

// Function to send a POST request based on the button pressed
function sendLedRequest(state) {
    const url = `/led/${state}`;
    fetch(url, { method: 'POST' })
        .then((response) => {
            if (!response.ok) showToast(t('led_request_failed', 'The WLED nodes did not accept the request.'), 'danger');
        })
        .catch((error) => {
            console.error("Error:", error);
            showToast(t('server_unreachable', 'Could not reach the Spotlight Storage server.'), 'danger');
        });
}


scrollToTop.forEach(function (scrollToTop) {
    scrollToTop.addEventListener('click', function (e) {
        e.preventDefault();
        window.scroll({
            top: 0,
            left: 0,
            behavior: 'smooth'
        });
    });
});

// Out-of-stock pulse: the colour only matters while pulsing is on
function syncPulseColor() {
    document.getElementById("color-pulse").disabled = !document.getElementById("pulse-empty").checked;
}
document.getElementById("pulse-empty").addEventListener('change', () => {
    syncPulseColor();
    addSettings();
});
document.getElementById("color-pulse").addEventListener('change', () => addSettings());

// Colour pickers: save, and update the card badges / item modal preview
['color-standby', 'color-front', 'color-back'].forEach(id => {
    document.getElementById(id).addEventListener('change', () => {
        addSettings();
        refreshPlacementDots();
        syncItemColorPicker();
    });
});



document.getElementById("on-button").addEventListener('click', () => {
    sendLedRequest('on')
});
document.getElementById("off-button").addEventListener('click', () => {
    sendLedRequest('off')
});
document.getElementById("party-button").addEventListener('click', () => {
    sendLedRequest('party')
});

brightnessRange.addEventListener('input', function () {
    document.getElementById('brightness-display').textContent = this.value + "%";
});
brightnessRange.addEventListener('change', function () {
    updateBrightnessOutput();
});


timeoutRange.addEventListener('input', updateTimeoutLabel);
timeoutRange.addEventListener('change', function () {
    updateTimeoutOutput();
});

myOffcanvas.addEventListener('show.bs.offcanvas', function () {
    document.getElementById('brightness-display').textContent = brightnessRange.value + "%";
    updateTimeoutLabel();
    populateEspTable();
})

// ---------------------------------------------------------------------------
// Stocktaking: walk through the items one by one (lighting each drawer) and
// correct the quantities. Follows the current sort order, search and filters,
// so a single box can be counted by selecting its tab first.
// ---------------------------------------------------------------------------
const inventur = { items: [], index: 0 };
const inventurModalElement = document.getElementById('inventur-modal');

function showInventurItem() {
    const item = inventur.items[inventur.index];
    if (!item) return;
    document.getElementById('inventur-progress').textContent =
        tf('inventur_progress', 'Item {current} of {total}', { current: inventur.index + 1, total: inventur.items.length });
    document.getElementById('current-item-text').textContent = item.name;
    document.getElementById('current-item-amount').textContent = item.quantity;
    document.getElementById('minus-btn-inventur').disabled = (parseInt(item.quantity, 10) || 0) === 0;
    const img = document.getElementById('current-item-img');
    const noImg = document.getElementById('current-item-noimg');
    const src = safeUrl(item.image);
    img.classList.toggle('d-none', !src);
    noImg.classList.toggle('d-none', !!src);
    if (src) img.src = src; else img.removeAttribute('src');
    document.getElementById('prev-btn-inventur').disabled = inventur.index === 0;
    document.getElementById('continue-btn-inventur').classList.toggle('d-none', inventur.index === inventur.items.length - 1);
    locateItem(item, { quiet: true });
}

document.getElementById('current-item-img').addEventListener('error', function () {
    this.classList.add('d-none');
    document.getElementById('current-item-noimg').classList.remove('d-none');
});

document.getElementById("inventur").addEventListener("click", function () {
    const visibleIds = visibleItemCards().map(card => card.dataset.id);
    inventur.items = visibleIds.length
        ? visibleIds.map(id => fetchedItems.find(i => String(i.id) === id)).filter(Boolean)
        : [...fetchedItems].sort(compareItems);
    if (inventur.items.length === 0) {
        showToast(t('inventur_no_items', 'There are no items to count yet.'), 'info');
        return;
    }
    inventur.index = 0;
    const offcanvas = bootstrap.Offcanvas.getInstance(myOffcanvas);
    if (offcanvas) offcanvas.hide();
    bootstrap.Modal.getOrCreateInstance(inventurModalElement).show();
    showInventurItem();
});

document.getElementById('minus-btn-inventur').addEventListener('click', function () {
    handleQuantityChange(inventur.items[inventur.index], -1);
});
document.getElementById('plus-btn-inventur').addEventListener('click', function () {
    handleQuantityChange(inventur.items[inventur.index], 1);
});
// Keep the dialog in sync with saved (or reverted) quantities
document.addEventListener('item-quantity-changed', function (event) {
    const item = inventur.items[inventur.index];
    if (!item || event.detail.id !== item.id) return;
    document.getElementById('current-item-amount').textContent = item.quantity;
    document.getElementById('minus-btn-inventur').disabled = (parseInt(item.quantity, 10) || 0) === 0;
});
document.getElementById('prev-btn-inventur').addEventListener('click', function () {
    if (inventur.index > 0) {
        inventur.index--;
        showInventurItem();
    }
});
document.getElementById('continue-btn-inventur').addEventListener('click', function () {
    if (inventur.index < inventur.items.length - 1) {
        inventur.index++;
        showInventurItem();
    }
});
document.getElementById('edit-btn-inventur').addEventListener('click', function () {
    const item = inventur.items[inventur.index];
    bootstrap.Modal.getOrCreateInstance(inventurModalElement).hide();
    openItemModal(item, 'edit');
});



document.addEventListener('DOMContentLoaded', function() {
    loadSettings();
    populateEspTable();
});

// Backup import: upload a JSON file exported via /api/export
document.getElementById('import-button').addEventListener('click', function () {
    document.getElementById('import-file').click();
});

document.getElementById('import-file').addEventListener('change', function () {
    const file = this.files[0];
    if (!file) return;
    const replace = document.getElementById('import-replace').checked;
    const input = this;
    if (!replace) {
        importBackup(file, false, input);
        return;
    }
    confirmDialog({
        title: t('import_replace_title', 'Replace all data?'),
        text: t('import_replace_confirm', 'Replace mode deletes your current WLED nodes and items before importing. This cannot be undone.'),
        ok: t('import_btn_label', 'Import'),
    }).then(confirmed => {
        if (confirmed) importBackup(file, true, input);
        else input.value = "";
    });
});

function importBackup(file, replace, input) {
    const formData = new FormData();
    formData.append('file', file);
    const query = replace ? 'mode=replace&confirm=replace' : 'mode=merge';
    fetch(`/api/import?${query}`, { method: 'POST', body: formData })
        .then(response => response.json().then(data => ({ ok: response.ok, data })))
        .then(({ ok, data }) => {
            if (!ok) {
                showToast(tf('import_failed', 'Import failed: {error}', { error: data.error }), 'danger');
                return;
            }
            alert(`${t('import_complete', 'Import complete.')}\n` +
                  tf('import_summary_nodes', 'WLED nodes: {added} added, {updated} updated', { added: data.esps_added, updated: data.esps_updated }) + '\n' +
                  tf('import_summary_items', 'Items: {added} added, {updated} updated', { added: data.items_added, updated: data.items_updated }));
            // Reload so settings, nodes and items all reflect the imported data
            window.location.reload();
        })
        .catch(error => showToast(tf('import_failed', 'Import failed: {error}', { error }), 'danger'))
        .finally(() => { input.value = ""; });
}
