const selectEspDropdown = document.getElementById("item_esp_select");
let fetchedItems = []; // Define an array to store fetched items
let isEditingItem = false;
let isCopyingItem = false;
let editingItemId = null; // Track the ID of the item being edited
let editingItemIP = null; // Track the IP of the item being edited
let editingStorageLocation = ""; // Kept when editing: no longer edited in the form, but still used by search/API

// Current translation (set by translation.js); t() falls back to English text
window.i18n = window.i18n || {};
function t(key, fallback) {
    return (window.i18n && window.i18n[key]) || fallback;
}

// Tooltips stick after a tap on touch screens, so only use them with a mouse
function canHover() {
    return window.matchMedia('(hover: hover)').matches;
}

// "{name}"-style placeholders in translated texts
function tf(key, fallback, values) {
    return t(key, fallback).replace(/\{(\w+)\}/g, (match, name) => (name in values ? String(values[name]) : match));
}

// ---------------------------------------------------------------------------
// Feedback: short toasts and a confirmation dialog (instead of alert/confirm)
// ---------------------------------------------------------------------------
const TOAST_ICONS = { success: 'check-circle', danger: 'alert-triangle', info: 'info' };

function showToast(message, type = 'success', options = {}) {
    const area = document.getElementById('toast-area');
    // A newer message of the same kind replaces the older one (e.g. locate after locate)
    if (options.group) {
        area.querySelectorAll(`[data-toast-group="${options.group}"]`).forEach(old => old.remove());
    }
    const toast = document.createElement('div');
    if (options.group) toast.dataset.toastGroup = options.group;
    toast.className = `toast align-items-center border-0 text-bg-${type}`;
    toast.setAttribute('role', type === 'danger' ? 'alert' : 'status');
    const row = document.createElement('div');
    row.className = 'd-flex align-items-center';
    const body = document.createElement('div');
    body.className = 'toast-body d-flex align-items-center gap-2';
    const icon = document.createElement('i');
    icon.dataset.lucide = TOAST_ICONS[type] || 'info';
    if (options.color) {
        // Coloured dot = the colour the drawer lights up in
        icon.className = 'toast-color-dot';
        icon.removeAttribute('data-lucide');
        icon.style.backgroundColor = options.color;
    }
    const text = document.createElement('span');
    text.textContent = message;
    body.append(icon, text);
    const close = document.createElement('button');
    close.type = 'button';
    close.className = `btn-close ${type === 'warning' || type === 'info' ? '' : 'btn-close-white'} me-2 m-auto`;
    close.setAttribute('data-bs-dismiss', 'toast');
    close.setAttribute('aria-label', t('close_btn_label', 'Close'));
    row.append(body, close);
    toast.appendChild(row);
    area.appendChild(toast);
    if (window.lucide) lucide.createIcons({ nodes: [toast] });
    toast.addEventListener('hidden.bs.toast', () => toast.remove());
    // Keep at most three toasts on screen
    while (area.children.length > 3) area.firstElementChild.remove();
    bootstrap.Toast.getOrCreateInstance(toast, { delay: options.delay || (type === 'danger' ? 6000 : 2500) }).show();
}

// Resolves to true when the user confirms
function confirmDialog({ title, text, ok, okClass = 'btn-danger' }) {
    const element = document.getElementById('confirm-modal');
    document.getElementById('confirm-modal-title').textContent = title || t('confirm_title', 'Are you sure?');
    document.getElementById('confirm-modal-text').textContent = text || '';
    document.getElementById('confirm-modal-cancel').textContent = t('cancel_btn_label', 'Cancel');
    const okButton = document.getElementById('confirm-modal-ok');
    okButton.textContent = ok || 'OK';
    okButton.className = `btn ${okClass}`;
    const modal = bootstrap.Modal.getOrCreateInstance(element);
    return new Promise(resolve => {
        let confirmed = false;
        const onOk = () => { confirmed = true; modal.hide(); };
        okButton.addEventListener('click', onOk);
        element.addEventListener('shown.bs.modal', () => okButton.focus(), { once: true });
        element.addEventListener('hidden.bs.modal', () => {
            okButton.removeEventListener('click', onOk);
            resolve(confirmed);
        }, { once: true });
        modal.show();
    });
}

// ---------------------------------------------------------------------------
// Locate: light the drawer, and tell the user it happened (or why not)
// ---------------------------------------------------------------------------
// options.quiet: only report errors (the caller already shows which item is lit)
// Server errors for locate / Test LEDs, translated where the server sends a code
function locateErrorText(data) {
    if (data && data.code === 'wled_unreachable') {
        return tf('locate_unreachable', 'WLED box {box} is not reachable. Check that it is powered on and connected.',
            { box: data.box || '' });
    }
    if (data && data.code === 'busy') return t('locate_busy', 'Too many lights at once, try again in a moment.');
    return (data && data.error) || t('locate_failed', 'Could not light up this item.');
}

function locateItem(item, options = {}) {
    const card = document.querySelector(`#items-container-grid > [data-id="${item.id}"] .item-card`);
    return fetch(`/api/items/${item.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ action: "locate" }),
    })
        .then(response => response.json().catch(() => ({})).then(data => ({ ok: response.ok, data })))
        .then(({ ok, data }) => {
            if (!ok) {
                showToast(locateErrorText(data), 'danger', { group: 'locate' });
                return false;
            }
            if (!options.quiet) {
                showToast(tf('locate_success', 'Lighting up: {name}', { name: item.name }), 'success',
                    { color: itemLocateColor(item), group: 'locate' });
            }
            if (card) {
                card.style.setProperty('--locate-color', itemLocateColor(item));
                card.classList.remove('is-locating');
                void card.offsetWidth; // restart the animation
                card.classList.add('is-locating');
            }
            return true;
        })
        .catch(error => {
            console.error(error);
            showToast(t('server_unreachable', 'Could not reach the Spotlight Storage server.'), 'danger');
            return false;
        });
}

// ---------------------------------------------------------------------------
// Front / back placement and LED colour
// ---------------------------------------------------------------------------
function defaultLocateColor(placement) {
    const input = document.getElementById(placement === 'back' ? 'color-back' : 'color-front');
    return (input && input.value) || (placement === 'back' ? '#ff00ff' : '#00ffff');
}

function itemLocateColor(item) {
    return item.locate_color || defaultLocateColor(item.placement);
}

// Picker shows the colour the item will light up in; editable only with "Own LED colour" on
function syncItemColorPicker() {
    const custom = document.getElementById('item_custom_color').checked;
    const picker = document.getElementById('item_locate_color');
    picker.disabled = !custom;
    if (!custom) picker.value = defaultLocateColor(document.getElementById('item_placement').value);
}

// Card badges follow the settings colours unless the item has its own colour
function refreshPlacementDots() {
    document.querySelectorAll('.placement-dot[data-placement]').forEach(dot => {
        if (!dot.dataset.ownColor) dot.style.backgroundColor = defaultLocateColor(dot.dataset.placement);
    });
}

document.getElementById('item_placement').addEventListener('change', syncItemColorPicker);
document.getElementById('item_custom_color').addEventListener('change', syncItemColorPicker);

// Fill the item modal for editing / copying an item
function fillItemForm(item) {
    document.getElementById("item_name").value = item.name;
    document.getElementById("item_url").value = item.link || "";
    document.getElementById("item_image").value = item.image || "";
    document.getElementById("item_quantity").value = item.quantity ?? 0;
    document.getElementById("item_article_number").value = item.article_number || "";
    document.getElementById("item_placement").value = item.placement === 'back' ? 'back' : 'front';
    document.getElementById("item_custom_color").checked = !!item.locate_color;
    if (item.locate_color) document.getElementById("item_locate_color").value = item.locate_color;
    syncItemColorPicker();
    editingStorageLocation = item.storage_location || "";
}

// ---------------------------------------------------------------------------
// Form validation: required/invalid fields get a red outline and a message
// ---------------------------------------------------------------------------
function markInvalid(element, invalid) {
    element.classList.toggle('is-invalid', invalid);
    return invalid;
}

function showFormErrors(alertId, listId, firstInvalid) {
    const alert = document.getElementById(alertId);
    document.getElementById(listId).textContent = t('validation_fix_fields', 'Please fix the highlighted fields.');
    alert.classList.remove('d-none');
    if (firstInvalid) {
        firstInvalid.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (typeof firstInvalid.focus === 'function' && firstInvalid.tagName !== 'DIV') firstInvalid.focus({ preventScroll: true });
    }
}

function clearFormErrors(modal) {
    modal.querySelectorAll('.is-invalid').forEach(el => el.classList.remove('is-invalid'));
    modal.querySelectorAll('.alert-danger').forEach(el => el.classList.add('d-none'));
}

function validateItemForm() {
    const invalid = [];
    const check = (element, bad) => { if (markInvalid(element, bad)) invalid.push(element); };

    const name = document.getElementById('item_name');
    check(name, name.value.trim() === '');

    const url = document.getElementById('item_url');
    check(url, url.value.trim() !== '' && !/^https?:\/\/\S+$/i.test(url.value.trim()));

    const quantity = document.getElementById('item_quantity');
    if (quantity.value.trim() === '') quantity.value = '0';
    check(quantity, !/^\d+$/.test(quantity.value.trim()));

    const esp = document.getElementById('item_esp_select');
    check(esp, esp.disabled || esp.selectedIndex < 0 || !esp.options[esp.selectedIndex].dataset.espIp);

    check(document.getElementById('item-canvas-container'), clickedCells.length === 0);

    if (invalid.length) {
        showFormErrors('item-error-alert', 'item-error-list', invalid[0]);
        return false;
    }
    document.getElementById('item-error-alert').classList.add('d-none');
    return true;
}

// Fixing a field clears its red outline right away
['item-modal', 'esp-modal'].forEach(id => {
    const modal = document.getElementById(id);
    const clear = (event) => {
        if (event.target.classList && event.target.classList.contains('is-invalid')) event.target.classList.remove('is-invalid');
    };
    modal.addEventListener('input', clear);
    modal.addEventListener('change', clear);
    modal.addEventListener('hidden.bs.modal', () => clearFormErrors(modal));
});


// Async function to handle the addition or editing of an item
async function addItem(event) {
    event.preventDefault();

    // Validate before uploading anything
    submitLights();
    if (!validateItemForm()) return;

    const imageUrl = document.getElementById("item_image").value.trim();
    const imageFileInput = document.getElementById("item_image_upload");
    let editImageURL = "";

    if (isEditingItem) {
        editImageURL = localStorage.getItem('edit_image_path').replace(/"/g, '').trim();
    }

    if (imageFileInput.files.length > 0) {
        // If an image file is uploaded, upload the image and set its URL
        const localImage = await uploadImage();
        if (localImage) {
            document.getElementById("item_image").value = localImage;
        }
    } else if (imageUrl !== editImageURL && imageUrl) {
        // If an image URL is provided and it's different from the editing image URL, use it directly
        document.getElementById("item_image").value = imageUrl;
    }

    // Submit tags information
    SubmitTags();

    const selectedEspOption = selectEspDropdown.options[selectEspDropdown.selectedIndex];
    const customColor = document.getElementById("item_custom_color").checked;

    // Create the item object with gathered information
    const item = {
        name: document.getElementById("item_name").value.trim(),
        link: document.getElementById("item_url").value.trim(),
        image: document.getElementById("item_image").value.replace(window.location.href, ""),
        position: localStorage.getItem('led_positions'),
        quantity: parseInt(document.getElementById("item_quantity").value, 10) || 0,
        ip: selectedEspOption.dataset.espIp,
        tags: localStorage.getItem('item_tags'),
        article_number: document.getElementById("item_article_number").value.trim(),
        storage_location: isEditingItem || isCopyingItem ? editingStorageLocation : "",
        placement: document.getElementById("item_placement").value,
        locate_color: customColor ? document.getElementById("item_locate_color").value : "",
    };

    const editing = isEditingItem;
    const itemId = editingItemId;
    let response, data;
    try {
        response = await fetch(editing ? `/api/items/${itemId}` : "/api/items", {
            method: editing ? "PUT" : "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(item),
        });
        data = await response.json();
    } catch (error) {
        console.error(error);
        showAlert('item-error-alert', escapeHtml(String(error)), 'item');
        return;
    }
    if (!response.ok) {
        // Keep the modal open so nothing typed is lost
        showAlert('item-error-alert', escapeHtml(data.error || `Error ${response.status}`), 'item');
        return;
    }

    if (editing) {
        item.id = itemId;
        const index = fetchedItems.findIndex(i => i.id === itemId);
        if (index !== -1) fetchedItems[index] = { ...fetchedItems[index], ...item };
        else fetchedItems.push(item);
    } else {
        fetchedItems.push(data);
    }
    renderItems();
    fetchDataAndLoadTags();
    showToast(tf(editing ? 'item_saved' : 'item_added', editing ? 'Saved: {name}' : 'Added: {name}', { name: item.name }));

    // Reset editing flag, remove local storage, and reset the modal
    isEditingItem = false;
    isCopyingItem = false;
    removeLocalStorage();
    resetModal();
}



function removeLocalStorage(){
    localStorage.removeItem('led_positions');
    localStorage.removeItem('edit_led_positions');
    localStorage.removeItem('item_tags');
    localStorage.removeItem('edit_image_path');
}
function populateEspDropdown() {
    let index = 0;
    selectEspDropdown.innerHTML = "";
    // Fetch ESP devices
    fetch("/api/esp").then((response) => response.json()).then((data) => {
        document.getElementById('item-no-nodes').classList.toggle('d-none', data.length > 0);
        document.getElementById('item-no-nodes').classList.toggle('d-flex', data.length === 0);
        if (data.length > 0) {
            // Devices found: Populate dropdown and select the first one
            selectEspDropdown.disabled = false;
            data.forEach((esp) => {
                const option = document.createElement("option");
                option.value = esp.id;
                option.dataset.espRows = esp.rows;
                option.dataset.espColumns = esp.cols;
                option.dataset.espStartY = esp.start_top;
                option.dataset.espStartX = esp.start_left;
                option.dataset.espSerpentine = esp.serpentine_direction;
                option.dataset.espIp = esp.esp_ip;
                option.dataset.espName = esp.name;
                option.dataset.espLayout = esp.row_layout || "";
                option.textContent = esp.name + " (" + esp.esp_ip + ")";
                selectEspDropdown.appendChild(option);

            });

            if ((isEditingItem || isCopyingItem) && editingItemIP) {
                index = findIndexByIP(editingItemIP);
            }
            selectEspDropdown.selectedIndex = index;

        } else {
            // No devices found: Disable dropdown and display message
            selectEspDropdown.disabled = true;
            const messageOption = document.createElement("option");
            messageOption.textContent = t('item_no_nodes_option', 'No WLED nodes yet');
            messageOption.disabled = true;
            messageOption.selected = true;
            selectEspDropdown.appendChild(messageOption);
        }
        let rows = document.getElementById('item_esp_select').options[index].getAttribute("data-esp-rows");
        let columns = document.getElementById('item_esp_select').options[index].getAttribute("data-esp-columns");
        let startX = document.getElementById('item_esp_select').options[index].getAttribute("data-esp-start-x");
        let startY = document.getElementById('item_esp_select').options[index].getAttribute("data-esp-start-y");
        let serpentineDirection = document.getElementById('item_esp_select').options[index].getAttribute("data-esp-serpentine");
        drawGrid("item", rows, columns, startX, startY, serpentineDirection);
    }).catch((error) => console.error(error));
}

// Title and save button say what will happen: add a new item or save changes
function updateItemModalMode() {
    const title = document.getElementById('item-modal-label');
    const saveLabel = document.getElementById('item_add_btn_label');
    const saveIcon = document.querySelector('#save-item-button [data-lucide], #save-item-button svg');
    if (isEditingItem) {
        title.textContent = t('edit_item', 'Edit item');
        saveLabel.textContent = t('save_btn_label', 'Save');
    } else {
        title.textContent = isCopyingItem ? t('copy_item', 'Copy Item') : t('add_item', 'Add Item');
        saveLabel.textContent = t('add_btn_label', 'Add');
    }
    if (saveIcon) {
        const icon = document.createElement('i');
        icon.dataset.lucide = isEditingItem ? 'save' : 'plus';
        icon.className = 'me-2';
        saveIcon.replaceWith(icon);
        lucide.createIcons({ nodes: [icon.parentElement] });
    }
}

// Open the item modal to edit an item or to add a copy of it
function openItemModal(item, mode) {
    isEditingItem = mode === 'edit';
    isCopyingItem = mode === 'copy';
    removeLocalStorage();
    fillItemForm(item);
    localStorage.setItem('led_positions', JSON.stringify(item.position));
    clickedCells = JSON.parse(localStorage.getItem('led_positions'));
    localStorage.setItem('edit_led_positions', JSON.stringify(item.position));
    localStorage.setItem('edit_image_path', JSON.stringify(item.image));
    if (item.tags) {
        const cleanedTags = item.tags.replace(/[\[\]'"`\\]/g, '');
        const itemTagsArray = cleanedTags.split(',').filter(tag => tag.trim() !== '');
        localStorage.setItem('item_tags', JSON.stringify(itemTagsArray));
        tags = itemTagsArray;
        loadTagsIntoTagify();
    }
    editingItemId = isEditingItem ? item.id : null;
    // Copies start on the same box as the original
    editingItemIP = item.ip;
    bootstrap.Modal.getOrCreateInstance(document.getElementById('item-modal')).show();
}

document.getElementById('item-modal').addEventListener('show.bs.modal', updateItemModalMode);
// However the modal is closed (Esc, close button, Cancel), the next "Add item" starts empty
// and can never overwrite the item that was being edited
document.getElementById('item-modal').addEventListener('hidden.bs.modal', function () {
    if (isEditingItem || isCopyingItem || document.getElementById('item_name').value) resetModal();
});
document.getElementById('item-add-node-button').addEventListener('click', function () {
    bootstrap.Modal.getOrCreateInstance(document.getElementById('item-modal')).hide();
    bootstrap.Modal.getOrCreateInstance(document.getElementById('esp-modal')).show();
});

document.getElementById('item-modal').addEventListener('shown.bs.modal', function () {
    let inputField = document.getElementById('item_name');
    inputField.focus();
    inputField.select();
    populateEspDropdown();
});
document.getElementById('item_esp_select').addEventListener('change', function () {
    let selectEspDropdown = document.getElementById('item_esp_select');
    let rows = selectEspDropdown.options[selectEspDropdown.selectedIndex].getAttribute("data-esp-rows");
    let columns = selectEspDropdown.options[selectEspDropdown.selectedIndex].getAttribute("data-esp-columns");
    let startX = selectEspDropdown.options[selectEspDropdown.selectedIndex].getAttribute("data-esp-start-x");
    let startY = selectEspDropdown.options[selectEspDropdown.selectedIndex].getAttribute("data-esp-start-y");
    let serpentineDirection = selectEspDropdown.options[selectEspDropdown.selectedIndex].getAttribute("data-esp-serpentine");
    clearAll();
    drawGrid("item", rows, columns, startX, startY, serpentineDirection);
});

document.getElementById("save-item-button").addEventListener("click", addItem);
let itemsLoaded = false;
function loadItems() {
    fetch("/api/items")
        .then((response) => response.json())
        .then((data) => {
            // Store fetched items in the array
            fetchedItems = data;
            itemsLoaded = true;
            //generateItemsList();
            generateItemsGrid();
        })
        .catch((error) => {
            console.error(error);
            showToast(t('items_load_failed', 'Could not load the items. Reload the page to try again.'), 'danger');
        });

}

const ITEM_IMAGE_PLACEHOLDER = '<span class="item-img-placeholder"><i data-lucide="image-off"></i></span>';

// Function to create an HTML element representing an item
function createItem(item) {
    // Create a new column element with Bootstrap classes
    const col = document.createElement('div');
    // item-col (not Bootstrap's d-flex, which is !important) so filters can hide the card
    col.classList.add('col-6', 'col-sm-4', 'col-md-3', 'col-xl-2', 'item-col');
    // Set dataset attributes to store item information
    item.id = parseInt(item.id, 10);
    col.dataset.id = item.id;
    col.dataset.name = item.name;
    col.dataset.quantity = parseInt(item.quantity, 10);  // Store as numbers
    col.dataset.ip = item.ip;
    // Tolerate missing/odd values so one bad row cannot break the whole grid
    item.position = itemPositions(item);
    col.dataset.position = item.position;
    col.dataset.tags = item.tags || '[]';
    col.dataset.articleNumber = item.article_number || "";
    col.dataset.storageLocation = item.storage_location || "";
    const metaParts = [];
    if (item.article_number) metaParts.push(`<span title="${escapeHtml(t('item_article_number_label', 'Article number / barcode'))}"># ${escapeHtml(item.article_number)}</span>`);
    if (item.storage_location) metaParts.push(`<span title="${escapeHtml(t('item_storage_location_label', 'Storage location'))}">&#128205; ${escapeHtml(item.storage_location)}</span>`);
    const safeName = escapeHtml(item.name);
    const safeImage = escapeHtml(safeUrl(item.image));
    const safeLink = escapeHtml(safeUrl(item.link));
    const metaHtml = metaParts.length ? `<div class="small text-body-secondary mb-2 d-flex flex-wrap gap-2 item-meta">${metaParts.join('')}</div>` : '';
    const placement = item.placement === 'back' ? 'back' : 'front';
    const ownColor = /^#[0-9a-fA-F]{6}$/.test(item.locate_color || '') ? item.locate_color : '';
    const placementLabel = placement === 'back' ? t('placement_back', 'Back') : t('placement_front', 'Front');
    // With several boxes, say which box the item is in (not needed while grouped by box)
    const showBox = knownEsps().length > 1 && !groupBy.startsWith('box');
    const boxHtml = showBox
        ? `<span class="item-chip item-box-chip" title="${escapeHtml(t('sortBybox', 'Box'))}"><i data-lucide="archive"></i><span>${escapeHtml(boxName(item))}</span></span>`
        : '';
    const badgesHtml = `<div class="mb-2 d-flex flex-wrap gap-1"><span class="item-chip placement-badge" title="${escapeHtml(t('item_placement_label', 'Position in drawer'))}">
            <span class="placement-dot" data-placement="${placement}" ${ownColor ? 'data-own-color="1"' : ''}
                  style="background-color: ${ownColor || defaultLocateColor(placement)}"></span>
            <span>${escapeHtml(placementLabel)}</span>
        </span>${boxHtml}</div>`;

    // Only real links are links: an empty href would open the app again in a new tab
    const titleHtml = safeLink
        ? `<a href="${safeLink}" target="_blank" rel="noopener noreferrer" class="card-title-link">
               <h5 id="link-btn-${item.id}" class="card-title" data-bs-toggle="tooltip" title="${escapeHtml(t('link_btn_label', 'Shop for more'))}">${safeName}<i data-lucide="external-link" class="title-link-icon" aria-hidden="true"></i></h5>
           </a>`
        : `<h5 class="card-title">${safeName}</h5>`;

    const locateLabel = escapeHtml(t('locate_btn_label', 'Locate'));
    const editLabel = escapeHtml(t('edit_btn_label', 'Edit'));
    const minusLabel = escapeHtml(t('minus_btn_label', '-1 from stock'));
    const plusLabel = escapeHtml(t('plus_btn_label', '+1 to stock'));
    const moreLabel = escapeHtml(t('more_actions_label', 'More actions'));
    const quantity = parseInt(item.quantity, 10) || 0;

    // Set inner HTML for the created column
    col.innerHTML = `
    <div class="card overflow-hidden position-relative h-100 w-100 item-card${quantity === 0 ? ' is-out-of-stock' : ''}">
        <!-- Fixed-height image area (placeholder without image) keeps all cards aligned; tap = locate -->
        <div class="item-img-box" role="button" tabindex="0" title="${locateLabel}" aria-label="${locateLabel}: ${safeName}">
            ${safeImage ? `<img src="${safeImage}" class="item-img" alt="" loading="lazy">` : ITEM_IMAGE_PLACEHOLDER}
            <span class="badge text-bg-danger out-of-stock-badge">${escapeHtml(t('out_of_stock', 'Out of stock'))}</span>
        </div>

        <!-- Card body with item details and buttons -->
        <div class="card-body p-2 d-flex flex-column">
            ${titleHtml}
            ${metaHtml}
            ${badgesHtml}

            <!-- Locate (main action), edit and more (pinned to the card bottom) -->
            <div class="d-flex align-items-center gap-2 mb-2 mt-auto">
                <button class="btn btn-info flex-grow-1 locate-btn" id="locate-btn-${item.id}" data-bs-toggle="tooltip" title="${locateLabel}" aria-label="${locateLabel}: ${safeName}" data-item-id="${item.id}">
                    <span class="icon-n4px"><i data-lucide="lightbulb"></i></span>
                </button>
                <button class="btn btn-outline-primary edit-btn" id="edit-btn-${item.id}" data-bs-toggle="tooltip" title="${editLabel}" aria-label="${editLabel}: ${safeName}">
                    <span class="icon-n4px"><i data-lucide="file-edit"></i></span>
                </button>

                <!-- Dropdown menu trigger -->
                <div class="dropdown">
                    <button class="btn btn-outline-secondary" type="button" id="dropdownMenuButton-${item.id}" data-bs-toggle="dropdown" aria-expanded="false" aria-label="${moreLabel}">
                        <span class="icon-n4px"><i data-lucide="more-vertical"></i></span>
                    </button>
                    <ul class="dropdown-menu dropdown-menu-end" aria-labelledby="dropdownMenuButton-${item.id}">
                        <li><a id="copy_item_${item.id}" class="dropdown-item copy-btn" href="#"><i data-lucide="copy" class="me-2"></i>${escapeHtml(t('copy_item', 'Copy Item'))}</a></li>
                        ${safeImage ? `<li><a id="crop_image_${item.id}" class="dropdown-item image-edit-btn" href="#"><i data-lucide="crop" class="me-2"></i>${escapeHtml(t('crop_image', 'Crop Image'))}</a></li>` : ''}
                        <li><hr class="dropdown-divider"></li>
                        <li><a id="delete_item_${item.id}" class="dropdown-item text-danger delete-btn" href="#"><i data-lucide="trash-2" class="me-2"></i>${escapeHtml(t('delete_item', 'Delete'))}</a></li>
                    </ul>
                </div>
            </div>

            <!-- Quantity control buttons -->
            <div class="d-flex justify-content-center align-items-center">
                <button class="btn btn-outline-danger me-auto minus-btn" id="minus-btn-${item.id}" data-bs-toggle="tooltip" title="${minusLabel}" aria-label="${minusLabel}" data-item-id="${item.id}"${quantity === 0 ? ' disabled' : ''}>
                    <span class="icon-n4px"><i data-lucide="minus"></i></span>
                </button>
                <span id="quantity-${item.id}" class="item-qty" aria-live="polite" title="${escapeHtml(t('sortByquantity', 'Quantity'))}">${escapeHtml(quantity)}</span>
                <button class="btn btn-outline-success ms-auto plus-btn" id="plus-btn-${item.id}" data-bs-toggle="tooltip" title="${plusLabel}" aria-label="${plusLabel}" data-item-id="${item.id}">
                    <span class="icon-n4px"><i data-lucide="plus"></i></span>
                </button>
            </div>
        </div>
    </div>`;
    // Add event listeners for quantity change, locating, deleting, and editing
    col.querySelector('.minus-btn').addEventListener('click', () => {
        handleQuantityChange(item, -1); // Decrease quantity by 1
    });

    col.querySelector('.plus-btn').addEventListener('click', () => {
        handleQuantityChange(item, 1); // Increase quantity by 1
    });

    // Clicking the image locates the item; a broken image shows the placeholder
    const imageBox = col.querySelector('.item-img-box');
    imageBox.addEventListener('click', () => locateItem(item));
    imageBox.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            locateItem(item);
        }
    });
    const img = imageBox.querySelector('img');
    if (img) {
        img.addEventListener('error', () => {
            img.outerHTML = ITEM_IMAGE_PLACEHOLDER;
            lucide.createIcons({ nodes: [imageBox] });
        }, { once: true });
    }

    col.querySelector('.locate-btn').addEventListener('click', () => locateItem(item));

    col.querySelector('.delete-btn').addEventListener('click', (event) => {
        event.preventDefault();
        const id = item.id;
        confirmDialog({
            title: t('delete_item_title', 'Delete item?'),
            text: tf('delete_item_confirm', '"{name}" will be deleted. This cannot be undone.', { name: item.name }),
            ok: t('delete_item', 'Delete'),
        }).then(confirmed => {
            if (!confirmed) return;
            fetch(`/api/items/${id}`, { method: "DELETE" })
                .then(response => {
                    if (!response.ok) throw new Error(`HTTP ${response.status}`);
                    document.querySelectorAll('.tooltip').forEach(tip => tip.remove());
                    fetchedItems = fetchedItems.filter(i => i.id !== id);
                    renderItems();
                    fetchDataAndLoadTags();
                    showToast(tf('item_deleted', 'Deleted: {name}', { name: item.name }));
                })
                .catch((error) => {
                    console.error(error);
                    showToast(t('delete_failed', 'Could not delete the item.'), 'danger');
                });
        });
    });

    col.querySelector('.copy-btn').addEventListener('click', (event) => {
        event.preventDefault();
        openItemModal(item, 'copy');
    });
    const cropButton = col.querySelector('.image-edit-btn');
    if (cropButton) cropButton.addEventListener('click', (event) => {
        event.preventDefault();
        const imageElement = document.getElementById('imageToCrop');
        const image = item.image;
        const cropImageModal = document.getElementById('cropImageModal');
        const downloadButton = document.getElementById('download-image-btn'); // Get the download button

        // Set the dataset attributes
        cropImageModal.dataset.item = JSON.stringify(item);

        if (isValidUrl(image)) {
            // Fetch the image from the backend instead of setting the URL directly
            fetchWithTimeout(`/proxy-image?url=${encodeURIComponent(image)}`)
                .then(response => {
                    if (!response.ok) {
                        throw new Error(`HTTP error! Status: ${response.status}`);
                    }
                    return response.blob();
                })
                .then(blob => {
                    imageElement.src = URL.createObjectURL(blob);

                    // Set up the download button (onclick: reopening must not stack handlers)
                    downloadButton.style.display = 'block'; // Make the button visible
                    downloadButton.onclick = function () {
                        const url = window.URL.createObjectURL(blob);
                        const link = document.createElement('a');
                        link.href = url;
                        link.download = image.split('/').pop() || 'downloaded_image';
                        document.body.appendChild(link);
                        link.click();
                        document.body.removeChild(link);
                        window.URL.revokeObjectURL(url);
                    };

                    $(cropImageModal).modal("show");
                })
                .catch(error => {
                    console.error('Error fetching image:', error);
                    showToast(t('image_load_failed', 'Unable to load the image. Try a different image URL.'), 'danger');
                });
        } else {
            // Directly use the local image path
            imageElement.src = image;
            downloadButton.style.display = 'none'; // Hide the download button for local images
            $(cropImageModal).modal("show");
        }
    });

    col.querySelector('.edit-btn').addEventListener('click', () => openItemModal(item, 'edit'));

    // Return the created column element
    return col;
}

// Out-of-stock look and the disabled minus button follow the quantity
function updateQuantityDisplay(itemId, quantity) {
    const quantityElement = document.getElementById(`quantity-${itemId}`);
    if (!quantityElement) return;
    quantityElement.textContent = String(quantity);
    const col = quantityElement.closest('[data-id]');
    if (col) col.dataset.quantity = quantity;
    const card = quantityElement.closest('.item-card');
    if (card) card.classList.toggle('is-out-of-stock', quantity === 0);
    const minus = document.getElementById(`minus-btn-${itemId}`);
    if (minus) {
        minus.disabled = quantity === 0;
        if (quantity === 0) bootstrap.Tooltip.getInstance(minus)?.hide();
    }
}

function handleQuantityChange(item, changeValue) {
    const itemId = item.id;
    const previous = parseInt(item.quantity, 10) || 0;
    const currentQuantity = Math.max(0, previous + changeValue);
    if (currentQuantity === previous) return;
    item.quantity = currentQuantity;
    const stored = fetchedItems.find(i => i.id === itemId);
    if (stored && stored !== item) stored.quantity = currentQuantity;
    updateQuantityDisplay(itemId, currentQuantity);

    // Save right away; put the old number back if the server refuses
    fetch(`/api/items/${itemId}`, {
        method: 'PUT',
        headers: {
            'Content-Type': 'application/json',
            'Update-Quantity': 'true'  // Custom header to indicate quantity update
        },
        body: JSON.stringify({ quantity: currentQuantity }),
    })
        .then(response => response.json().catch(() => ({})).then(data => {
            if (!response.ok || data.error) throw new Error(data.error || `HTTP ${response.status}`);
        }))
        .catch(error => {
            console.error('Error updating quantity:', error);
            if (item.quantity === currentQuantity) {
                item.quantity = previous;
                if (stored) stored.quantity = previous;
                updateQuantityDisplay(itemId, previous);
                document.dispatchEvent(new CustomEvent('item-quantity-changed', { detail: item }));
            }
            showToast(t('quantity_save_failed', 'Could not save the new quantity.'), 'danger');
        });
    document.dispatchEvent(new CustomEvent('item-quantity-changed', { detail: item }));
}


function generateItemsGrid() {
    renderItems();
}

// ---------------------------------------------------------------------------
// Sorting, grouping and filtering. The grid is always rebuilt from
// fetchedItems, then search / box tab / tag filters are applied on top.
// ---------------------------------------------------------------------------
const SORT_KEYS = ['id', 'name', 'quantity', 'position', 'ip'];
const GROUP_KEYS = ['none', 'box', 'placement', 'box_placement'];
let sortState = { key: 'id', dir: 1 };
let groupBy = 'none';
try {
    const saved = JSON.parse(localStorage.getItem('item_view') || '{}');
    if (SORT_KEYS.includes(saved.key)) sortState = { key: saved.key, dir: saved.dir === -1 ? -1 : 1 };
    if (GROUP_KEYS.includes(saved.group)) groupBy = saved.group;
} catch (e) { /* storage blocked: use defaults */ }

function saveItemView() {
    try { localStorage.setItem('item_view', JSON.stringify({ ...sortState, group: groupBy })); } catch (e) { /* ignore */ }
}

const itemCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function knownEsps() {
    return typeof ESPs !== 'undefined' && Array.isArray(ESPs) ? ESPs : [];
}

// Items reference their box by IP or by name
function espForItem(item) {
    const ref = String(item.ip || '').toLowerCase();
    return knownEsps().find(e => String(e.esp_ip || '').toLowerCase() === ref || String(e.name || '').toLowerCase() === ref) || null;
}

function boxName(item) {
    const esp = espForItem(item);
    return esp ? esp.name : (item.ip || t('group_no_box', 'No box'));
}

function boxOrder(item) {
    const index = knownEsps().indexOf(espForItem(item));
    return index === -1 ? knownEsps().length : index;
}

function itemPositions(item) {
    if (Array.isArray(item.position)) return item.position;
    return String(item.position || '').replace(/[\[\]\s]/g, '').split(',').map(Number).filter(n => !isNaN(n) && n > 0);
}

function firstPosition(item) {
    const positions = itemPositions(item);
    return positions.length ? Math.min(...positions) : Number.MAX_SAFE_INTEGER;
}

function compareItems(a, b) {
    let result;
    switch (sortState.key) {
        case 'name': result = itemCollator.compare(a.name || '', b.name || ''); break;
        case 'quantity': result = (Number(a.quantity) || 0) - (Number(b.quantity) || 0); break;
        case 'position': result = firstPosition(a) - firstPosition(b) || boxOrder(a) - boxOrder(b); break;
        case 'ip': result = boxOrder(a) - boxOrder(b) || itemCollator.compare(boxName(a), boxName(b))
            || firstPosition(a) - firstPosition(b); break;
        default: result = Number(a.id) - Number(b.id);
    }
    return (result || Number(a.id) - Number(b.id)) * sortState.dir;
}

function groupOf(item) {
    const back = item.placement === 'back';
    const placementLabel = back ? t('placement_back', 'Back') : t('placement_front', 'Front');
    switch (groupBy) {
        case 'box':
            return { key: `box:${boxName(item)}`, order: [boxOrder(item)], label: boxName(item) };
        case 'placement':
            return { key: `placement:${back}`, order: [back ? 1 : 0], label: placementLabel };
        case 'box_placement':
            return { key: `box:${boxName(item)}:${back}`, order: [boxOrder(item), back ? 1 : 0],
                     label: `${boxName(item)} \u00b7 ${placementLabel}` };
        default:
            return null;
    }
}

function createGroupHeader(group) {
    const header = document.createElement('div');
    header.className = 'col-12 item-group-header';
    header.dataset.group = group.key;
    const title = document.createElement('h2');
    title.textContent = group.label;
    const count = document.createElement('span');
    count.className = 'badge rounded-pill text-bg-secondary group-count';
    count.textContent = group.items.length;
    header.append(title, count);
    return header;
}

function renderItems() {
    const grid = document.getElementById('items-container-grid');
    grid.replaceChildren();
    const items = [...fetchedItems].sort(compareItems);

    if (groupBy === 'none') {
        items.forEach(item => grid.appendChild(createItem(item)));
    } else {
        const groups = new Map();
        items.forEach(item => {
            const group = groupOf(item);
            if (!groups.has(group.key)) groups.set(group.key, { ...group, items: [] });
            groups.get(group.key).items.push(item);
        });
        const ordered = [...groups.values()].sort((a, b) => {
            for (let i = 0; i < Math.max(a.order.length, b.order.length); i++) {
                const diff = (a.order[i] || 0) - (b.order[i] || 0);
                if (diff) return diff;
            }
            return itemCollator.compare(a.label, b.label);
        });
        ordered.forEach(group => {
            grid.appendChild(createGroupHeader(group));
            group.items.forEach(item => grid.appendChild(createItem(item)));
        });
    }

    lucide.createIcons();
    initialiseTooltips();
    applyItemFilters();
    updateSortMenu();
}

// One place that decides which cards are visible: search text, box tabs and tags combined
function applyItemFilters() {
    const grid = document.getElementById('items-container-grid');
    const searchText = (document.getElementById('search').value || '').trim().toLowerCase();
    const espFilters = (typeof filterESP !== 'undefined' ? filterESP : []).map(f => String(f).toLowerCase());
    const tagFilters = (typeof filterTags !== 'undefined' ? filterTags : []).map(f => String(f).toLowerCase());

    // The box chip on cards is redundant while one box is shown or the grid is grouped by box
    grid.classList.toggle('hide-box-chips', espFilters.length > 0 || groupBy === 'box' || groupBy === 'box_placement');

    grid.querySelectorAll(':scope > [data-id]').forEach(card => {
        const haystack = [card.dataset.name, card.dataset.articleNumber, card.dataset.storageLocation]
            .map(v => v || '').join(' ').toLowerCase();
        const itemEsp = String(card.dataset.ip || '').toLowerCase();
        const itemTags = String(card.dataset.tags || '').replace(/[\[\]'"`]/g, '').toLowerCase().split(',');
        const visible = (!searchText || haystack.includes(searchText))
            && (espFilters.length === 0 || espFilters.some(f => itemEsp.includes(f)))
            && tagFilters.every(f => itemTags.some(tag => tag.includes(f)));
        card.style.display = visible ? '' : 'none';
    });

    // Group headings show the number of visible items and hide when empty
    let header = null, count = 0;
    const finish = () => {
        if (!header) return;
        header.style.display = count ? '' : 'none';
        header.querySelector('.group-count').textContent = count;
    };
    let visibleTotal = 0;
    Array.from(grid.children).forEach(el => {
        if (el.classList.contains('item-group-header')) {
            finish();
            header = el; count = 0;
        } else if (el.style.display !== 'none') {
            count++;
            visibleTotal++;
        }
    });
    finish();
    updateEmptyState(visibleTotal);
}

// Explain an empty page instead of showing nothing: first run, no items, or no matches
function updateEmptyState(visibleCount) {
    if (visibleCount === undefined) visibleCount = visibleItemCards().length;
    const espsLoaded = typeof espListLoaded !== 'undefined' && espListLoaded;
    let state = null;
    if (itemsLoaded && visibleCount === 0) {
        if (fetchedItems.length > 0) state = 'no-matches';
        else if (espsLoaded) state = knownEsps().length === 0 ? 'no-nodes' : 'no-items';
    }
    ['no-nodes', 'no-items', 'no-matches'].forEach(name => {
        document.getElementById(`empty-${name}`).classList.toggle('d-none', state !== name);
    });
}

function clearItemFilters() {
    document.getElementById('search').value = '';
    if (typeof filterTags !== 'undefined') filterTags.length = 0;
    if (typeof toggleSelectedTag === 'function') toggleSelectedTag();
    if (typeof sortItemsByESP === 'function') sortItemsByESP('');
    applyItemFilters();
}
document.getElementById('clear-filters-button').addEventListener('click', clearItemFilters);

function visibleItemCards() {
    return Array.from(document.querySelectorAll('#items-container-grid > [data-id]')).filter(c => c.style.display !== 'none');
}

function updateSortMenu() {
    document.querySelectorAll('#sort_method [data-sort]').forEach(link => {
        const active = link.dataset.sort === sortState.key;
        link.classList.toggle('active', active);
        link.classList.toggle('sort-desc', active && sortState.dir === -1);
        link.setAttribute('aria-current', active ? 'true' : 'false');
    });
    document.querySelectorAll('#sort_method [data-group]').forEach(link => {
        const active = link.dataset.group === groupBy;
        link.classList.toggle('active', active);
        link.setAttribute('aria-current', active ? 'true' : 'false');
    });
}

function setGroupBy(key) {
    if (!GROUP_KEYS.includes(key)) return;
    groupBy = key;
    saveItemView();
    renderItems();
}

document.querySelectorAll('#sort_method [data-group]').forEach(link => {
    link.addEventListener('click', event => {
        event.preventDefault();
        setGroupBy(link.dataset.group);
    });
});
function findIndexByIP(ip) {
    const options = Array.from(selectEspDropdown.options);
    for (let i = 0; i < options.length; i++) {
        const optionIp = options[i].dataset.espIp.trim().toLowerCase();
        const optionName = options[i].dataset.espName.trim().toLowerCase();
        if (optionIp === ip.trim().toLowerCase() || optionName === ip.trim().toLowerCase()) {
            return i; // Return the index when either the IP or the name matches the selected option value.
        }
    }
    return 0; // Return -1 if no match is found.
}



function initialiseTooltips() {
    if (!canHover()) return;
    document.querySelectorAll('[data-bs-toggle="tooltip"]').forEach(el => {
        const tooltip = bootstrap.Tooltip.getOrCreateInstance(el);
        // Pick up translated titles
        if (el.getAttribute('title')) tooltip.setContent({ '.tooltip-inner': el.getAttribute('title') });
    });
}

function resetModal() {
    document.getElementById("item_name").value = "";
    document.getElementById("item_url").value = "";
    document.getElementById("item_image").value = "";
    document.getElementById("item_quantity").value = "0";
    document.getElementById("item_article_number").value = "";
    document.getElementById("item_placement").value = "front";
    document.getElementById("item_custom_color").checked = false;
    syncItemColorPicker();
    editingStorageLocation = "";
    document.getElementById("item_image_upload").value = "";
    document.getElementById("item_tags").value = "";
    clearFormErrors(document.getElementById('item-modal'));
    removeLocalStorage();
    clearAll();
    const new_item_modal = document.querySelector('#item-modal');
    const modal = bootstrap.Modal.getInstance(new_item_modal);
    modal.hide();
    isEditingItem = false;
    isCopyingItem = false;

}

// Picking the active sort key again flips the direction
function sortItems(sortMethod) {
    if (!SORT_KEYS.includes(sortMethod)) return;
    if (sortState.key === sortMethod) {
        sortState.dir = -sortState.dir;
    } else {
        sortState = { key: sortMethod, dir: 1 };
    }
    saveItemView();
    renderItems();
}

// Search matches name, article number (barcode) and storage location
document.getElementById("search").addEventListener("input", applyItemFilters);

// Barcode scanners type the code and press Enter: locate the item right away
// when the code matches an article number exactly, or when only one item is left.
document.getElementById("search").addEventListener("keydown", function (e) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const searchText = e.target.value.trim().toLowerCase();
    if (!searchText) return;
    const items = Array.from(document.querySelectorAll('#items-container-grid > [data-id]'));
    const exact = items.filter(item => (item.dataset.articleNumber || "").toLowerCase() === searchText);
    const visible = visibleItemCards();
    const target = exact.length === 1 ? exact[0] : (visible.length === 1 ? visible[0] : null);
    // Phones: close the keyboard so the result (and the toast) can be seen
    if (!canHover()) e.target.blur();
    if (target) {
        const item = fetchedItems.find(i => String(i.id) === target.dataset.id);
        if (item) locateItem(item);
    } else if (visible.length > 1) {
        showToast(tf('search_pick_one', '{count} items match: tap the one you want.', { count: visible.length }), 'info', { group: 'locate' });
    }
});

function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[c]);
}


const showAlert = (alertId, message, formType) => {
    const alert = document.getElementById(alertId);
    alert.classList.remove('d-none');

    const errorListId = formType === 'item' ? 'item-error-list' : 'error-list';
    const errorList = document.getElementById(errorListId);
    errorList.innerHTML = message;

    // Scroll to the top of the modal or page
    alert.scrollIntoView({ behavior: 'smooth' });
};


// WLED node form. Returns false (and highlights the fields) when something is wrong.
function validateEspForm() {
    const invalid = [];
    const check = (element, bad) => { if (markInvalid(element, bad)) invalid.push(element); };

    const name = document.getElementById('esp_name');
    check(name, name.value.trim() === '');

    // IPv4 address or a host name such as wled-box.local (same rule as the server)
    const ip = document.getElementById('esp_ip');
    const value = ip.value.trim();
    const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(value) && value.split('.').every(o => parseInt(o, 10) <= 255);
    const host = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i.test(value) && !/^[\d.]+$/.test(value);
    check(ip, !(ipv4 || host));

    const layoutInput = document.getElementById('esp_row_layout');
    const layoutText = layoutInput.value.trim();
    check(layoutInput, layoutText !== '' && !parseRowLayout(layoutText));

    if (layoutText === '') {
        ['esp_rows', 'esp_columns'].forEach(id => {
            const input = document.getElementById(id);
            check(input, !/^\d+$/.test(input.value.trim()) || parseInt(input.value, 10) < 1);
        });
    }

    if (invalid.length) {
        showFormErrors('esp-error-alert', 'error-list', invalid[0]);
        return false;
    }
    document.getElementById('esp-error-alert').classList.add('d-none');
    return true;
}



loadItems();
window.addEventListener('resize', function() {
    lucide.createIcons(); // This ensures icons are re-rendered if needed
});


// Function to fetch with timeout
function fetchWithTimeout(url, timeout = 1000) {  // Increase the timeout value to 10 seconds
    return Promise.race([
        fetch(url),
        new Promise((_, reject) =>
            setTimeout(() => reject(new Error('Request timed out')), timeout)
        )
    ]);
}

// Adding event listener to the cropAndSaveBtn for saving the cropped image
document.getElementById("cropAndSaveBtn").addEventListener("click", onCropAndSave);

// Event listener for the modal hide event to reset dataset
document.getElementById('cropImageModal').addEventListener('hidden.bs.modal', function () {
    resetModalAndCropper(this);
});
// The sort / filter tooltips would cover their own open menus
document.querySelectorAll('#sortingMethods_text, #sortingBytags_text').forEach(el => {
    ['show.bs.dropdown', 'shown.bs.dropdown'].forEach(type => el.addEventListener(type, () => {
        const tooltip = bootstrap.Tooltip.getInstance(el);
        if (tooltip) tooltip.hide();
    }));
});
