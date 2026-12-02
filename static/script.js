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
        if (data.length > 0) {
            // Devices found: Populate dropdown and select the first one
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

            if (isEditingItem) {
                index = findIndexByIP(editingItemIP);
            }
            selectEspDropdown.selectedIndex = index;

        } else {
            // No devices found: Disable dropdown and display message
            selectEspDropdown.disabled = true;
            const messageOption = document.createElement("option");
            messageOption.textContent = "Please add an ESP device first...";
            messageOption.disabled = true;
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
function loadItems() {
    fetch("/api/items")
        .then((response) => response.json())
        .then((data) => {
            // Store fetched items in the array
            fetchedItems = data;
            //generateItemsList();
            generateItemsGrid();
        })
        .catch((error) => console.error(error));

}

const ITEM_IMAGE_PLACEHOLDER = '<span class="item-img-placeholder"><i data-lucide="image-off"></i></span>';

// Function to create an HTML element representing an item
function createItem(item) {
    // Create a new column element with Bootstrap classes
    const col = document.createElement('div');
    col.classList.add('col-6', 'col-sm-4', 'col-md-3', 'col-xl-2', 'd-flex');
    // Set dataset attributes to store item information
    item.id = parseInt(item.id, 10);
    col.dataset.id = item.id;
    col.dataset.name = item.name;
    col.dataset.quantity = parseInt(item.quantity, 10);  // Store as numbers
    col.dataset.ip = item.ip;
    if (!Array.isArray(item.position)) {
        item.position = item.position.replace('[', '').replace(']', '');
        item.position = item.position.split(',').map(Number).filter(num => !isNaN(num));
    }
    col.dataset.position = item.position;
    col.dataset.tags = item.tags;
    col.dataset.articleNumber = item.article_number || "";
    col.dataset.storageLocation = item.storage_location || "";
    const metaParts = [];
    if (item.article_number) metaParts.push(`<span title="Article number"># ${escapeHtml(item.article_number)}</span>`);
    if (item.storage_location) metaParts.push(`<span title="Storage location">&#128205; ${escapeHtml(item.storage_location)}</span>`);
    const safeName = escapeHtml(item.name);
    const safeImage = escapeHtml(safeUrl(item.image));
    const safeLink = escapeHtml(safeUrl(item.link));
    const metaHtml = metaParts.length ? `<div class="small text-muted mb-2 d-flex flex-wrap gap-2 item-meta">${metaParts.join('')}</div>` : '';
    const placement = item.placement === 'back' ? 'back' : 'front';
    const ownColor = /^#[0-9a-fA-F]{6}$/.test(item.locate_color || '') ? item.locate_color : '';
    const placementLabel = placement === 'back' ? t('placement_back', 'Back') : t('placement_front', 'Front');
    const placementHtml = `<div class="mb-2"><span class="placement-badge" title="${escapeHtml(t('item_placement_label', 'Position in drawer'))}">
            <span class="placement-dot" data-placement="${placement}" ${ownColor ? 'data-own-color="1"' : ''}
                  style="background-color: ${ownColor || defaultLocateColor(placement)}"></span>
            <span data-i18n="placement_${placement}">${escapeHtml(placementLabel)}</span>
        </span></div>`;

    // Set inner HTML for the created column
    col.innerHTML = `
    <div class="card overflow-hidden position-relative h-100 w-100 item-card">
        <!-- Fixed-height image area (placeholder without image) keeps all cards aligned -->
        <div class="item-img-box" role="button" tabindex="0" title="${escapeHtml(t('locate_btn_label', 'Locate'))}">
            ${safeImage ? `<img src="${safeImage}" class="item-img" alt="${safeName}" loading="lazy">` : ITEM_IMAGE_PLACEHOLDER}
        </div>

        <!-- Card body with item details and buttons -->
        <div class="card-body p-2 d-flex flex-column">
            <!-- Link to the item -->
            <a href="${safeLink}" target="_blank" rel="noopener noreferrer" class="card-title-link">
                <h5 id="link-btn-${item.id}" class="card-title" data-bs-toggle="tooltip" title="Shop for more">${safeName}</h5>
            </a>
            ${metaHtml}
            ${placementHtml}

            <!-- Buttons for locating, editing, and dropdown menu (pinned to the card bottom) -->
            <div class="d-flex justify-content-between align-items-center mb-2 mt-auto">
                <button class="btn btn-outline-info locate-btn" id="locate-btn-${item.id}" data-bs-toggle="tooltip" title="Locate" data-item-id="${item.id}">
                    <span class="icon-n4px"><i data-lucide="lightbulb"></i></span>
                </button>
                <button class="btn btn-outline-primary edit-btn" id="edit-btn-${item.id}" data-bs-toggle="tooltip" title="Edit">
                    <span class="icon-n4px"><i data-lucide="file-edit"></i></span>
                </button>

                <!-- Dropdown menu trigger -->
                <div class="dropdown">
                    <button class="btn btn-outline-secondary" type="button" id="dropdownMenuButton-${item.id}" data-bs-toggle="dropdown" aria-expanded="false">
                        <span class="icon-n4px"><i data-lucide="more-vertical"></i></span>
                    </button>
                    <ul class="dropdown-menu" aria-labelledby="dropdownMenuButton-${item.id}">
                        <li><a id="copy_item_${item.id}" class="dropdown-item copy-btn" href="#">Copy Item</a></li>
                        <li><a id="delete_item_${item.id}" class="dropdown-item delete-btn" href="#">Delete</a></li>
                        <li><a id="crop_image_${item.id}" class="dropdown-item image-edit-btn" href="#">Crop Image</a></li>
                    </ul>
                </div>
            </div>

            <!-- Quantity control buttons -->
            <div class="d-flex justify-content-center align-items-center">
                <button class="btn btn-outline-danger me-auto minus-btn" id="minus-btn-${item.id}" data-bs-toggle="tooltip" title="-1 from stock" data-item-id="${item.id}">
                    <span class="icon-n4px"><i data-lucide="minus"></i></span>
                </button>
                <span id="quantity-${item.id}">${escapeHtml(item.quantity)}</span>
                <button class="btn btn-outline-success ms-auto plus-btn" id="plus-btn-${item.id}" data-bs-toggle="tooltip" title="+1 to stock" data-item-id="${item.id}">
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
    const locateFromImage = () => fetch(`/api/items/${item.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ action: "locate" }),
    }).catch((error) => console.error(error));
    imageBox.addEventListener('click', locateFromImage);
    imageBox.addEventListener('keydown', (e) => { if (e.key === 'Enter') locateFromImage(); });
    const img = imageBox.querySelector('img');
    if (img) {
        img.addEventListener('error', () => {
            imageBox.innerHTML = ITEM_IMAGE_PLACEHOLDER;
            lucide.createIcons({ nodes: [imageBox] });
        }, { once: true });
    }

    col.querySelector('.locate-btn').addEventListener('click', () => {
        fetch(`/api/items/${item.id}`, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ action: "locate" }),
        }).catch((error) => console.error(error));
    });

    col.querySelector('.delete-btn').addEventListener('click', () => {
        const response = confirm(`Are you sure you want to delete ${String(item.name)}?`);
        const id = item.id;
        if (response) {
            // Delete item from database
            fetch(`/api/items/${id}`, { method: "DELETE" })
                .then(() => {
                    document.querySelectorAll('.tooltip').forEach(tip => tip.remove());
                    fetchedItems = fetchedItems.filter(i => i.id !== id);
                    renderItems();
                    fetchDataAndLoadTags();
                })
                .catch((error) => console.error(error));
        }
    });

    col.querySelector('.copy-btn').addEventListener('click', () => {
        isCopyingItem = true;
        removeLocalStorage();
        $("#item-modal").modal("show");
        fillItemForm(item);
        // Set LED positions for editing
        localStorage.setItem('led_positions', JSON.stringify(item.position))
        clickedCells = JSON.parse(localStorage.getItem('led_positions'));
        localStorage.setItem('edit_led_positions', JSON.stringify(item.position))
        localStorage.setItem('edit_image_path', JSON.stringify(item.image))
        // Set item tags for editing
        if (item.tags) {
            const cleanedTags = item.tags.replace(/[\[\]'"`\\]/g, '');
            const itemTagsArray = cleanedTags.split(',');
            localStorage.setItem('item_tags', JSON.stringify(itemTagsArray))
            tags = itemTagsArray;
            loadTagsIntoTagify()
        }
    });
    col.querySelector('.image-edit-btn').addEventListener('click', () => {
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

                    // Set up the download button
                    downloadButton.style.display = 'block'; // Make the button visible

                    // Add click event listener for downloading the image
                    downloadButton.addEventListener('click', function() {
                        const url = window.URL.createObjectURL(blob);
                        // Create a temporary link element
                        const link = document.createElement('a');
                        link.href = url;
                        // Extract the filename from the image URL or set a default name
                        link.download = image.split('/').pop() || 'downloaded_image';
                        // Append the link to the document body
                        document.body.appendChild(link);
                        // Programmatically trigger the download
                        link.click();
                        // Clean up by revoking the Blob URL and removing the link element
                        document.body.removeChild(link);
                        window.URL.revokeObjectURL(url);
                    });

                    $(cropImageModal).modal("show");
                })
                .catch(error => {
                    console.error('Error fetching image:', error);
                    alert('Unable to load image. Please try a different Image URL.');
                });
        } else {
            // Directly use the local image path
            imageElement.src = image;
            downloadButton.style.display = 'none'; // Hide the download button for local images
            $(cropImageModal).modal("show");
        }
    });




    col.querySelector('.edit-btn').addEventListener('click', () => {
        // Set flag for editing, remove local storage, and show the item modal
        isEditingItem = true;
        removeLocalStorage();
        $("#item-modal").modal("show");
        fillItemForm(item);

        // Set LED positions for editing
        localStorage.setItem('led_positions', JSON.stringify(item.position))
        clickedCells = JSON.parse(localStorage.getItem('led_positions'));
        localStorage.setItem('edit_led_positions', JSON.stringify(item.position))
        localStorage.setItem('edit_image_path', JSON.stringify(item.image))

        // Set item tags for editing
        if (item.tags) {
            const cleanedTags = item.tags.replace(/[\[\]'"`\\]/g, '');
            const itemTagsArray = cleanedTags.split(',');
            localStorage.setItem('item_tags', JSON.stringify(itemTagsArray))
            tags = itemTagsArray;
            loadTagsIntoTagify()
        }

        // Set editing item ID and IP
        editingItemId = item.id;
        editingItemIP = item.ip;
    });

    // Return the created column element
    return col;
}


function handleQuantityChange(item, changeValue) {
    const itemId = item.id;
    const quantityElement = document.getElementById(`quantity-${itemId}`);
    if (quantityElement) {
        let currentQuantity = parseInt(quantityElement.textContent, 10);
        if (!isNaN(currentQuantity)) {
            currentQuantity += changeValue; // Increment or decrement quantity
            if (currentQuantity < 0) {
                currentQuantity = 0; // Ensure quantity doesn't go below 0
            }
            quantityElement.textContent = currentQuantity.toString(); // Update the displayed quantity
            item.quantity = currentQuantity;

            // Create the updated item object
            const updatedItem = { quantity: currentQuantity };

            // Make a fetch request to update the quantity in the database
            fetch(`/api/items/${itemId}`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'Update-Quantity': 'true'  // Custom header to indicate quantity update
                },
                body: JSON.stringify(updatedItem),
            })
                .then(response => response.json())
                .then(data => {
                    if (data.error) {
                        console.error('Error updating quantity:', data.error);
                    }
                })
                .catch(error => {
                    console.error('Error updating quantity:', error);
                });
        }
    }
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
    Array.from(grid.children).forEach(el => {
        if (el.classList.contains('item-group-header')) {
            finish();
            header = el; count = 0;
        } else if (el.style.display !== 'none') {
            count++;
        }
    });
    finish();
}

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
    if (target) {
        fetch(`/api/items/${target.dataset.id}`, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ action: "locate" }),
        }).catch((error) => console.error(error));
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