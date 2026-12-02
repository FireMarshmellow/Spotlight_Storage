// Function to populate the ESP table with data fetched from the server
function populateEspTable() {
    const espTable = document.getElementById("esp_table");

    // Display loading state
    if (!espTable.querySelector('tbody')) {
        espTable.innerHTML = `<tr><td colspan="3" class="text-body-secondary">${escapeHtml(t('loading', 'Loading...'))}</td></tr>`;
    }

    // Fetch and populate the ESP data into the table
    fetch("/api/esp")
        .then((response) => response.json())
        .then((data) => {
            const tableBody = document.createElement("tbody");
            ESPs = data;
            espListLoaded = true;
            populateESPMenu(data);
            // Box names on cards, box sorting and grouping depend on the node list
            if (typeof renderItems === 'function' && fetchedItems.length) {
                renderItems();
            } else if (typeof updateEmptyState === 'function') {
                updateEmptyState();
            }
            if (data.length === 0) {
                const row = document.createElement("tr");
                const cell = document.createElement("td");
                cell.colSpan = 3;
                cell.className = "text-body-secondary";
                cell.textContent = t('no_nodes_yet', 'No WLED nodes yet.');
                row.appendChild(cell);
                tableBody.appendChild(row);
            }
            data.forEach((esp) => {
                const row = document.createElement("tr");

                const cellName = document.createElement("td");
                cellName.textContent = esp.name;
                cellName.classList.add("ps-2");

                const cellIp = document.createElement("td");
                const ipLink = document.createElement("a");
                ipLink.href = `http://${esp.esp_ip}`;
                ipLink.textContent = esp.esp_ip;
                ipLink.target = "_blank"; // Opens link in a new window/tab
                ipLink.rel = "noopener noreferrer";
                ipLink.setAttribute("title", t('open_wled_label', 'Open the WLED web interface'));
                cellIp.appendChild(ipLink);

                const cellActions = document.createElement("td");
                cellActions.classList.add("text-end");

                // Edit Button
                const editButton = document.createElement("button");
                editButton.type = "button";
                editButton.classList.add("btn", "btn-link", "me-1", "icon-n6px", "node-action-btn");
                editButton.setAttribute("aria-label", `${t('edit_btn_label', 'Edit')}: ${esp.name}`);
                editButton.title = t('edit_btn_label', 'Edit');
                editButton.dataset.bsTarget = "#esp-modal";
                editButton.dataset.bsMode = "edit";
                editButton.dataset.bsEspId = esp.id;
                editButton.dataset.bsEspIp = esp.esp_ip;
                editButton.dataset.bsEspName = esp.name;
                editButton.dataset.bsEspRows = esp.rows;
                editButton.dataset.bsEspColumns = esp.cols;
                editButton.dataset.bsEspStartY = esp.start_top;
                editButton.dataset.bsEspStartX = esp.start_left;
                editButton.dataset.bsEspSerpentinedirection = esp.serpentine_direction;
                editButton.dataset.bsEspLayout = esp.row_layout || "";
                editButton.dataset.bsToggle = "modal";
                editButton.innerHTML = '<i data-lucide="file-edit" class="text-primary"></i>';

                // Delete Button
                const deleteButton = document.createElement("button");
                deleteButton.type = "button";
                deleteButton.classList.add("btn", "btn-link", "icon-n6px", "node-action-btn");
                deleteButton.setAttribute("aria-label", `${t('delete_item', 'Delete')}: ${esp.name}`);
                deleteButton.title = t('delete_item', 'Delete');
                deleteButton.innerHTML = '<i data-lucide="trash" class="text-danger"></i>';
                deleteButton.addEventListener('click', () => deleteEsp(esp));

                cellActions.appendChild(editButton);
                cellActions.appendChild(deleteButton);

                row.appendChild(cellName);
                row.appendChild(cellIp);
                row.appendChild(cellActions);

                tableBody.appendChild(row);
            });

            // Clear the table and append the new data
            espTable.innerHTML = ""; // Clear the loading state
            espTable.appendChild(tableBody);
            lucide.createIcons();
        })
        .catch((error) => {
            console.error(error);
            // Display an error message or handle the error accordingly
            espTable.innerHTML = `<tr><td colspan="3" class="text-danger">${escapeHtml(t('nodes_load_failed', 'Could not load the WLED nodes.'))}</td></tr>`;
        });
}


document.getElementById("save-esp-button").addEventListener('click', () => {
    const saveButton = document.getElementById('save-esp-button');
    let espId = saveButton.getAttribute('data-bs-esp-id');
    const name = document.getElementById("esp_name").value.trim();
    const esp_ip = document.getElementById("esp_ip").value.trim();
    let rows = document.getElementById("esp_rows").value;
    let cols = document.getElementById("esp_columns").value;
    const rowLayoutInput = document.getElementById("esp_row_layout").value.trim();
    const rowLayout = parseRowLayout(rowLayoutInput);

    const startTop = document.querySelector("#esp_starty option:checked").getAttribute("data-starty");
    const startLeft = document.querySelector("#esp_startx option:checked").getAttribute("data-startx");
    const serpentineDirection = document.querySelector("#esp_serpentine option:checked").getAttribute("data-serpentine");

    if (!validateEspForm()) return;
    if (rowLayout) {
        // Keep rows/cols consistent with the custom layout (bounding grid)
        if (serpentineDirection.toLowerCase() === "vertical") {
            cols = rowLayout.length;
            rows = Math.max(...rowLayout);
        } else {
            rows = rowLayout.length;
            cols = Math.max(...rowLayout);
        }
    }

    const espItem = {
        name,
        esp_ip,
        rows,
        cols,
        startTop,
        startLeft,
        serpentineDirection,
        rowLayout: rowLayout ? rowLayout.join(",") : "",
    };

    const processESPItem = () => {
        fetch(espId !== null && espId !== '' ? `/api/esp/${espId}` : '/api/esp', {
            method: espId !== null && espId !== '' ? "PUT" : "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(espItem),
        }).then((response) => response.json().catch(() => ({})).then(data => ({ ok: response.ok, data })))
          .then(({ ok, data }) => {
            if (!ok) {
                // Keep the form so nothing typed is lost
                const espModal = bootstrap.Modal.getOrCreateInstance(document.getElementById('esp-modal'));
                if (!document.getElementById('esp-modal').classList.contains('show')) espModal.show();
                showAlert('esp-error-alert', escapeHtml(data.error || 'Error'), 'esp');
                return;
            }
            populateEspTable();
            const modal = bootstrap.Modal.getInstance(document.querySelector('#esp-modal'));
            if (modal) modal.hide();
            showToast(tf('node_saved', 'Saved: {name}', { name: espItem.name }));
        }).catch((error) => {
            console.error(error);
            showToast(t('server_unreachable', 'Could not reach the Spotlight Storage server.'), 'danger');
        });
    };

    const existingESP = ESPs.find(esp => esp.name === name || esp.esp_ip === esp_ip || esp.name === esp_ip);

    if (existingESP && (espId == null || espId === '')) {
        // Ask on top of the form: cancelling keeps everything that was typed
        confirmDialog({
            title: t('esp_override_title', 'WLED node already exists'),
            text: tf('esp_override_text', 'A WLED node with this name or IP address already exists: "{name}" ({ip}). Overwrite it with the new settings?',
                { name: existingESP.name, ip: existingESP.esp_ip }),
            ok: t('overwrite_btn_label', 'Overwrite'),
        }).then(confirmed => {
            if (!confirmed) return;
            espId = existingESP.id;
            processESPItem();
        });
    } else {
        processESPItem();
    }
});

function deleteEsp(esp) {
    const used = fetchedItems.filter(item => espForItem(item) === esp).length;
    let text = tf('esp_delete_confirm', 'Delete the WLED node "{name}" ({ip})?', { name: esp.name, ip: esp.esp_ip });
    if (used) text += ' ' + tf('esp_delete_items_hint', '{count} item(s) use this node and will not light up until you pick another node for them.', { count: used });
    confirmDialog({ title: t('esp_delete_title', 'Delete WLED node?'), text, ok: t('delete_item', 'Delete') }).then(confirmed => {
        if (!confirmed) return;
        fetch(`/api/esp/${esp.id}`, { method: "DELETE" })
            .then(response => {
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                populateEspTable();
                showToast(tf('node_deleted', 'Deleted: {name}', { name: esp.name }));
            })
            .catch(error => {
                console.error(error);
                showToast(t('delete_failed_node', 'Could not delete the WLED node.'), 'danger');
            });
    });
}

document.getElementById('esp-modal').addEventListener('show.bs.modal', function (event) {
    const button = event.relatedTarget;
    const mode = button ? button.getAttribute('data-bs-mode') : null;
    if (mode === "edit") {
        document.getElementById('esp-modal-label').textContent = t('edit_esp_label', 'Edit WLED node');
        setEspSaveButton(t('save_btn_label', 'Save'), 'save');
        const espName = button.getAttribute('data-bs-esp-name');
        const ipAddress = button.getAttribute('data-bs-esp-ip');
        const espRows = button.getAttribute('data-bs-esp-rows');
        const espColumns = button.getAttribute('data-bs-esp-columns');
        const espStartTop = button.getAttribute('data-bs-esp-start-y');
        const espStartLeft = button.getAttribute('data-bs-esp-start-x');
        const espSerpentineDirection = button.getAttribute('data-bs-esp-serpentinedirection');
        // Set device name and IP address in the modal
        document.getElementById('esp_name').value = espName;
        document.getElementById('esp_ip').value = ipAddress;
        document.getElementById('esp_rows').value = espRows;
        document.getElementById('esp_columns').value = espColumns;
        setSelectedIndexByValue('esp_starty', espStartTop, 'data-starty');
        setSelectedIndexByValue('esp_startx', espStartLeft, 'data-startx');
        setSelectedIndexByValue('esp_serpentine', espSerpentineDirection, 'data-serpentine');
        document.getElementById('esp_row_layout').value = button.getAttribute('data-bs-esp-layout') || "";
        updateRowColumnInputs();
        document.getElementById('save-esp-button').dataset.bsEspId = button.getAttribute('data-bs-esp-id');
    }
});

function setEspSaveButton(label, icon) {
    const button = document.getElementById('save-esp-button');
    button.innerHTML = `<span class="icon-n4px"><i data-lucide="${icon}" class="me-2"></i></span><span id="add_esp_btn_label"></span>`;
    document.getElementById('add_esp_btn_label').textContent = label;
    lucide.createIcons({ nodes: [button] });
}

function setBoldText(element, text) {
    const bold = document.createElement('b');
    bold.textContent = text ?? '';
    element.replaceChildren(bold);
}

// Function to set selectedIndex based on the attribute value
function setSelectedIndexByValue(selectId, value, attributeName) {
    const selectElement = document.getElementById(selectId);
    for (let i = 0; i < selectElement.options.length; i++) {
        if (selectElement.options[i].getAttribute(attributeName) === value) {
            selectElement.selectedIndex = i;
            break;
        }
    }
}
document.getElementById('esp-modal').addEventListener('shown.bs.modal', function () {
    let inputField = document.getElementById('esp_name');
    inputField.focus();
    inputField.select();
    drawGrid("esp");
});
document.getElementById('esp_rows').addEventListener('change', function () {
    drawGrid("esp");
});
document.getElementById('esp_columns').addEventListener('change', function () {
    drawGrid("esp");
});
document.getElementById('esp_startx').addEventListener('change', function () {
    drawGrid("esp");
});
document.getElementById('esp_starty').addEventListener('change', function () {
    drawGrid("esp");
});
document.getElementById('esp_serpentine').addEventListener('change', function () {
    drawGrid("esp");
});
document.getElementById('esp_row_layout').addEventListener('input', function () {
    updateRowColumnInputs();
    drawGrid("esp");
});

// Rows/columns are derived from the custom layout when one is given
function updateRowColumnInputs() {
    const hasLayout = parseRowLayout(document.getElementById('esp_row_layout').value) !== null;
    document.getElementById('esp_rows').disabled = hasLayout;
    document.getElementById('esp_columns').disabled = hasLayout;
}

document.getElementById('esp-modal').addEventListener('hidden.bs.modal', function () {

    document.getElementById('esp-modal-label').textContent = t('add_esp_label', 'Add WLED node'); // Back to "add"
    setEspSaveButton(t('add_btn_label', 'Add'), 'plus');

    // Clear input fields
    document.getElementById('esp_name').value = "";
    document.getElementById('esp_ip').value = "";
    document.getElementById('esp_rows').value = 4;
    document.getElementById('esp_columns').value = 4;
    document.getElementById('esp_starty').selectedIndex = 0; // same defaults as the HTML (Top, Left, Horizontal)
    document.getElementById('esp_startx').selectedIndex = 0;
    document.getElementById('esp_serpentine').selectedIndex = 0;
    document.getElementById('esp_row_layout').value = "";
    updateRowColumnInputs();

    // Clear any existing data attributes
    document.getElementById('save-esp-button').removeAttribute('data-bs-esp-id');
    document.getElementById('save-esp-button').removeAttribute('data-bs-esp-ip');
    document.getElementById('save-esp-button').removeAttribute('data-bs-esp-name');
    document.getElementById('save-esp-button').removeAttribute('data-bs-esp-rows');
    document.getElementById('save-esp-button').removeAttribute('data-bs-esp-columns');
    document.getElementById('save-esp-button').removeAttribute('data-bs-esp-start-y');
    document.getElementById('save-esp-button').removeAttribute('data-bs-esp-start-x');
    document.getElementById('save-esp-button').removeAttribute('data-bs-esp-serpentinedirection');
});


const espTabs = document.getElementById('espTabs');
let ESPs = [];
let espListLoaded = false;
let filterESP = [];

// Fetch ESP data from the server and populate the tabs


// Sort items based on the selected ESP filters
function sortItemsByESP(filter, filter2 = "") {
    filterESP = [];
    if (filter !== "") filterESP.push(filter);
    if (filter2 !== "") filterESP.push(filter2);
    toggleSelectedESP();
    applyItemFilters();
}



// Create a tab for each ESP
function createESPTab(name, onClickHandler, ip) {
    const listItem = document.createElement('li');
    listItem.classList.add('nav-item');
    const anchor = document.createElement('a');
    anchor.dataset.filter = name;
    anchor.classList.add('nav-link');
    anchor.href = '#';

    if (name === "All Boxes") {
        anchor.textContent = t('all_boxes', 'All Boxes');
        anchor.classList.add('active');
    } else {
        anchor.textContent = `${name} `;
        const ipSpan = document.createElement('span');
        ipSpan.className = 'esp_ip';
        ipSpan.style.color = '#888';
        anchor.appendChild(ipSpan);
    }

    anchor.onclick = onClickHandler;
    listItem.appendChild(anchor);

    return listItem;
}

// Populate the ESP tabs with fetched data
function populateESPMenu(espDataArray) {
    espTabs.innerHTML = '';

    if (espDataArray.length > 1) {
        espTabs.parentElement.style.display = 'block'; // Display the tab view container
        espTabs.appendChild(createESPTab("All Boxes", () => sortItemsByESP("")));

        espDataArray.forEach(({ name, esp_ip }) => {
            espTabs.appendChild(createESPTab(name, () => sortItemsByESP(name, esp_ip), esp_ip));
        });
    } else {
        espTabs.parentElement.style.display = 'none'; // Hide the tab view container
    }
}

// Toggle the active class on selected ESP tabs
function toggleSelectedESP() {
    const listItems = Array.from(espTabs.querySelectorAll('.nav-link'));

    listItems.forEach(anchor => {
        const anchorText = anchor.dataset.filter;
        anchor.classList.toggle('active', filterESP.length === 0 ? anchorText === "All Boxes" : filterESP.includes(anchorText));
    });
}







