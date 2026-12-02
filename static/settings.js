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

function updateTimeoutOutput() {
    const timeoutSlider = document.getElementById("settings_timeout");
    if (timeoutSlider.value < 1) {
        document.getElementById('timeout-display').textContent = "Toggle";
    } else {
        const minutes = Math.floor(timeoutSlider.value / 60);
        const seconds = timeoutSlider.value % 60;

        document.getElementById('timeout-display').textContent = minutes + "m " + seconds + "s";
    }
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
        })
        .catch((error) => {
            console.error("Error:", error);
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


timeoutRange.addEventListener('input', function () {
    if (this.value < 1) {
        document.getElementById('timeout-display').textContent = "Off";
    } else {
        var minutes = Math.floor(this.value / 60);
        var seconds = this.value % 60;

        var timeString = minutes + "m " + seconds + "s";
        document.getElementById('timeout-display').textContent = timeString;
    }
});
timeoutRange.addEventListener('change', function () {
    updateTimeoutOutput();
});

myOffcanvas.addEventListener('show.bs.offcanvas', function () {
    updateBrightnessOutput();
    updateTimeoutOutput();
    populateEspTable();
})

let currentnventurItemIndex = 0; // Keep track of the current item index
document.getElementById('cancel-inventur-button').addEventListener('click', function(){
    currentnventurItemIndex = 0;
})
document.getElementById("inventur").addEventListener("click", function () {
    const edit_btn = document.getElementById('edit-btn-inventur');
    const continue_btn = document.getElementById('continue-btn-inventur');
    const text = document.getElementById('current-item-text');
    const img = document.getElementById('current-item-img');
    const amount = document.getElementById('current-item-amount');
    const minus_btn = document.getElementById('minus-btn-inventur');
    const plus_btn = document.getElementById('plus-btn-inventur');
    // Create an array of objects containing ids and names
    const itemsData = fetchedItems
    // Function to display current item
    const confirmationModal = new bootstrap.Modal(document.getElementById('inventur-modal'));
    confirmationModal.show();
    function displayItem(index) {
        const currentItem = itemsData[index];
        text.textContent = currentItem.name;
        amount.textContent = currentItem.quantity;
        img.src = currentItem.image;
        fetch(`/api/items/${currentItem.id}`, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ action: "locate" }),
        }).catch((error) => console.error(error));
    }

    // Display the first item
    displayItem(currentnventurItemIndex);
    minus_btn.onclick = function() {
        const currentItem = itemsData[currentnventurItemIndex];
        handleQuantityChange(currentItem, -1);
        amount.textContent = currentItem.quantity;
    };

    plus_btn.onclick = function() {
        const currentItem = itemsData[currentnventurItemIndex];
        handleQuantityChange(currentItem, + 1);
        amount.textContent = currentItem.quantity;
    };


    edit_btn.addEventListener("click", function () {
        const currentItem = itemsData[currentnventurItemIndex];
        isEditingItem = true;
        console.log("editing item")
        removeLocalStorage();


        $("#item-modal").modal("show");
        confirmationModal.hide();
        fillItemForm(currentItem);

        // Set LED positions for editing
        localStorage.setItem('led_positions', JSON.stringify(currentItem.position))
        clickedCells = JSON.parse(localStorage.getItem('led_positions'));
        localStorage.setItem('edit_led_positions', JSON.stringify(currentItem.position))
        localStorage.setItem('edit_image_path', JSON.stringify(currentItem.image))

        // Set item tags for editing
        if (currentItem.tags) {
            const cleanedTags = currentItem.tags.replace(/[\[\]'"`\\]/g, '');
            const itemTagsArray = cleanedTags.split(',');
            localStorage.setItem('item_tags', JSON.stringify(itemTagsArray))
            tags = itemTagsArray;
            loadTagsIntoTagify()
        }

        // Set editing item ID and IP
        editingItemId = currentItem.id;
        editingItemIP = currentItem.ip;
        // Check if not already editing an item
    });


    // Handle the "continue" button click
    continue_btn.addEventListener("click", function () {
        console.log("Continue clicked for item with ID: " + itemsData[currentnventurItemIndex].id);
        currentnventurItemIndex++; // Move to the next item
        if (currentnventurItemIndex < itemsData.length) {
            // Display the next item if there's any left
            displayItem(currentnventurItemIndex);
        } else {
            console.log("End of items reached.");
            currentnventurItemIndex = 0; // Reset to the beginning
            displayItem(currentnventurItemIndex); // Display the first item again
        }
    });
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
    if (replace && !confirm("Replace mode deletes your current WLED nodes and items before importing. Continue?")) {
        this.value = "";
        return;
    }
    const formData = new FormData();
    formData.append('file', file);
    const query = replace ? 'mode=replace&confirm=replace' : 'mode=merge';
    fetch(`/api/import?${query}`, { method: 'POST', body: formData })
        .then(response => response.json().then(data => ({ ok: response.ok, data })))
        .then(({ ok, data }) => {
            if (!ok) {
                alert(`Import failed: ${data.error}`);
                return;
            }
            alert(`Import complete.\nWLED nodes: ${data.esps_added} added, ${data.esps_updated} updated\n` +
                  `Items: ${data.items_added} added, ${data.items_updated} updated`);
            // Reload so settings, nodes and items all reflect the imported data
            window.location.reload();
        })
        .catch(error => alert(`Import failed: ${error}`))
        .finally(() => { this.value = ""; });
});
