        // Fetch available languages from the server
        function loadAvailableLanguages() {
            fetch('/api/translations')
                .then(response => response.json())
                .then(languages => {
                    const languageSelector = document.getElementById('language-selector');
                    languageSelector.innerHTML = ''; // Clear existing options

                    // A saved language that no longer exists falls back to English
                    if (!languages.includes(language)) language = languages.includes('en') ? 'en' : languages[0];

                    // Add languages as options, named in their own language
                    languages.forEach(lang => {
                        const option = document.createElement('option');
                        option.value = lang;
                        option.textContent = languageDisplayName(lang);
                        option.selected = lang === language;
                        languageSelector.appendChild(option);
                    });
                    loadTranslation(language);
                })
                .catch(error => {
                    console.error('Error loading languages:', error);
                });
        }

        // Country whose flag stands for a language (a region in the code wins, e.g. en-GB -> GB)
        const LANGUAGE_FLAGS = { en: 'US', de: 'DE', fi: 'FI', fr: 'FR', nl: 'NL', pl: 'PL', sv: 'SE', da: 'DK',
                                 nb: 'NO', es: 'ES', it: 'IT', pt: 'PT', cs: 'CZ', uk: 'UA', ja: 'JP', zh: 'CN' };
        // Clearer than the browser's "American/British English"
        const LANGUAGE_NAMES = { en: 'English (US)', 'en-US': 'English (US)', 'en-GB': 'English (UK)' };

        function flagEmoji(code) {
            const parts = code.split(/[-_]/);
            const region = (parts[1] && /^[A-Za-z]{2}$/.test(parts[1]) ? parts[1] : LANGUAGE_FLAGS[parts[0].toLowerCase()] || '').toUpperCase();
            if (!/^[A-Z]{2}$/.test(region)) return '';
            return String.fromCodePoint(...[...region].map(c => 0x1F1E6 + c.charCodeAt(0) - 65));
        }

        // "nl" -> "🇳🇱 Nederlands", "en-GB" -> "🇬🇧 English (UK)"; falls back to the code on old browsers
        function languageDisplayName(code) {
            let name = LANGUAGE_NAMES[code];
            if (!name) {
                try {
                    const native = new Intl.DisplayNames([code], { type: 'language' }).of(code);
                    if (native && native.toLowerCase() !== code.toLowerCase()) {
                        name = native.charAt(0).toLocaleUpperCase(code) + native.slice(1);
                    }
                } catch (e) { /* unknown code or no Intl.DisplayNames */ }
            }
            const flag = flagEmoji(code);
            return `${flag ? flag + ' ' : ''}${name || code.toUpperCase()}`;
        }

        // Load the translation for the selected language (merged over English by the server)
        function loadTranslation(lang) {
            fetch(`/api/translations/${encodeURIComponent(lang)}`)
                .then(response => response.json())
                .then(translation => {
                    window.i18n = translation; // used by t() for texts built in JavaScript
                    // Rebuild the grid first so group headings and badges use the new language
                    // (never let a grid problem stop the labels below from being translated)
                    try {
                        if (typeof renderItems === 'function' && fetchedItems.length) renderItems();
                    } catch (e) {
                        console.error('Re-rendering items failed:', e);
                    }
                    document.getElementById('add_item').textContent = translation.add_item;
                    document.getElementById('search').setAttribute('placeholder', translation.search);
                    
                    // Translate Tooltips
                    document.getElementById('sortingMethods_text').setAttribute('title', translation.sortingMethods_text);
                    document.getElementById('sortingBytags_text').setAttribute('title', translation.sortingBytags_text);
                    document.getElementById('plus-btn-inventur').setAttribute('title', translation.plus_btn_label);
                    document.getElementById('minus-btn-inventur').setAttribute('title', translation.minus_btn_label);
                    document.getElementById('edit-btn-inventur').setAttribute('title', translation.edit_btn_label);
                    document.getElementById('continue-btn-inventur').setAttribute('title', translation.continue_btn_label);

                    const itemsContainer = document.getElementById('items-container-grid');
                    const items = Array.from(itemsContainer.children);

                    items.forEach(item => {
                        const itemId = item.dataset.id;  // Get the item ID from the dataset

                        // Check if each dropdown item exists before setting text content
                        const copyItem = document.getElementById(`copy_item_${itemId}`);
                        const deleteItem = document.getElementById(`delete_item_${itemId}`);
                        const cropImage = document.getElementById(`crop_image_${itemId}`);
                        copyItem.textContent = translation.copy_item;
                        deleteItem.textContent = translation.delete_item;
                        cropImage.textContent = translation.crop_image;

                        // Set tooltip titles
                        document.getElementById(`plus-btn-${itemId}`)?.setAttribute('title', translation.plus_btn_label);
                        document.getElementById(`minus-btn-${itemId}`)?.setAttribute('title', translation.minus_btn_label);
                        document.getElementById(`locate-btn-${itemId}`)?.setAttribute('title', translation.locate_btn_label);
                        document.getElementById(`edit-btn-${itemId}`)?.setAttribute('title', translation.edit_btn_label);
                        document.getElementById(`link-btn-${itemId}`)?.setAttribute('title', translation.link_btn_label);
                    });


                    // Re-initialise tooltips with the translated titles (mouse devices only)
                    initialiseTooltips();

                //Settings Page
                    document.getElementById('offcanvasSettingsLabel').textContent = translation.offcanvasSettingsLabel;
                    document.getElementById('on_btn_label').textContent = translation.on_btn_label;
                    document.getElementById('off_btn_label').textContent = translation.off_btn_label;
                    document.getElementById('party_btn_label').textContent = translation.party_btn_label;
                    document.getElementById('brightness-title').textContent = translation.settings_brightness;
                    document.getElementById('timeout-title').textContent = translation.settings_timeout;
                    
                    document.getElementById('standby_led_color_label').textContent = translation.standby_led_color;
                    
                    document.getElementById('esp_devices_text').textContent = translation.esp_devices_text;
                    document.getElementById('add_esp_button').textContent = translation.add_esp_button;
                    
                    //Light&Dark Modes
                    document.getElementById('titile').textContent = translation.webinterface_label;
                    document.getElementById('light_mode_label').textContent = translation.light_mode_label;
                    document.getElementById('dark_mode_label').textContent = translation.dark_mode_label;
                    document.getElementById('auto_mode_label').textContent = translation.auto_mode_label;
                    
                    //Inventur Box
                    document.getElementById('inventur_btn_label').textContent = translation.inventur_btn_label;
                    document.getElementById('inventur_label').textContent = translation.inventur_btn_label;
                    document.getElementById('inventur_box_label').textContent = translation.inventur_btn_label;
                    document.getElementById('edit_inventur_btn_label').textContent = translation.edit_btn_label;
                    document.getElementById('continue_inventur_btn_label').textContent = translation.continue_btn_label;
                    document.getElementById('cancel_inventur_btn_label').textContent = translation.cancel_btn_label;
                    document.getElementById('save_inventur_btn_label').textContent = translation.save_btn_label;
                    //Language Selector
                    document.getElementById('language_selector_label').textContent = translation.language_label;
                    
                    //Add Item Box
                    document.getElementById('item_name_label').textContent = translation.item_name_label || 'Item name';
                    document.getElementById('item-modal-label').textContent = translation.add_item;
                    document.getElementById('item_url_label').textContent = translation.item_url_label; 
                    document.getElementById('item_quantity_label').textContent = translation.item_quantity_label;  
                    document.getElementById('item_imageUrl_label').textContent = translation.item_imageUrl_label;  
                    document.getElementById('item_imageUplad_label').textContent = translation.item_imageUplad_label;
                    document.getElementById('item_tag_label').textContent = translation.item_tag_label;
                    document.getElementById('item_esp_select_label').textContent = translation.item_select_esp_label;
                    document.getElementById('test_led_btn_label').textContent = translation.test_led_btn_label;
                    document.getElementById('clear_grid_btn_label').textContent = translation.clear_grid_btn_label;
                    document.getElementById('item_select_leds_label').textContent = translation.item_select_leds_label;
                    document.getElementById('item_cancel_btn_label').textContent = translation.cancel_btn_label;
                    document.getElementById('item_add_btn_label').textContent = translation.add_btn_label;

                    //Add ESP BOX
                    document.getElementById('left_label').textContent = translation.left_label;
                    document.getElementById('right_label').textContent = translation.right_label;
                    document.getElementById('start_left_label').textContent = translation.start_left_label;
                    document.getElementById('top_label').textContent = translation.top_label;
                    document.getElementById('bottom_label').textContent = translation.bottom_label;
                    document.getElementById('start_top_label').textContent = translation.start_top_label;
                    document.getElementById('horizontal_label').textContent = translation.horizontal_label;
                    document.getElementById('vertical_label').textContent = translation.vertical_label;
                    document.getElementById('serpentine_dir_label').textContent = translation.serpentine_dir_label;
                    document.getElementById('esp-modal-label').textContent = translation.add_esp_label;
                    document.getElementById('esp_name_text').textContent = translation.esp_name_text;
                    document.getElementById('esp_ip_text').textContent = translation.esp_ip_text;
                    document.getElementById('esp_rows_text').textContent = translation.esp_rows_text;
                    document.getElementById('esp_columns_text').textContent = translation.esp_columns_text;
                    document.getElementById('cancel_esp_btn_label').textContent = translation.cancel_btn_label;
                    document.getElementById('add_esp_button').textContent = translation.add_btn_label;
                    
                    
                    document.getElementById('cropAndSaveBtn').textContent = translation.cropAndSaveBtn;
                    document.getElementById('cropCancel').textContent = translation.cancel_btn_label;
                    document.getElementById('cropImageModalLabel').textContent = translation.cropImageModalLabel;
                    document.getElementById('espDeleteModalLabel').textContent = translation.espDeleteModalLabel;
                    document.getElementById('sortBybox').textContent = translation.sortBybox;
                    document.getElementById('sortByid').textContent = translation.sortByid;
                    document.getElementById('sortByname').textContent = translation.sortByname;
                    document.getElementById('sortByquantity').textContent = translation.sortByquantity;
                    document.getElementById('sortBylocation').textContent = translation.sortBylocation;

                    // Generic hook for newer labels: <el data-i18n="key">. Keeps the
                    // English default from the HTML when a language lacks the key.
                    document.querySelectorAll('[data-i18n]').forEach(el => {
                        const value = translation[el.dataset.i18n];
                        if (value) el.textContent = value;
                    });
                    document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
                        const value = translation[el.dataset.i18nPlaceholder];
                        if (value) el.setAttribute('placeholder', value);
                    });




                })
                .catch(error => {
                    console.error('Error loading translation:', error);
                });
        }

        // Event listener for language selection
        document.getElementById('language-selector').addEventListener('change', function() {
            language = this.value;
            loadTranslation(language);
            addSettings();
        });
