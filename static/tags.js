const input = document.getElementById('item_tags');
const maxSelectedTags  = 10
const sortTagsDropdown = document.getElementById('sort_tags');
let tags = [];
let filterTags = []
let lastTagData = [];
const tagify = new Tagify(input, {
    whitelist: [],
    dropdown: {
        enabled: 0
    },
    duplicates: true, // Allow duplicate tags
    maxTags: maxSelectedTags // Set a maximum limit for tags (adjust as needed)
});

tagify.on('add', SubmitTags);

function SubmitTags() {
    const tagsArray = tagify.value.map(tagData => tagData.value);
    localStorage.removeItem('item_tags');
    // Save the tags to localStorage
    localStorage.setItem('item_tags', JSON.stringify(tagsArray));
}

function fetchDataAndLoadTags() {
    // Fetch the settings from the server
    fetch("/api/tags")
        .then((response) => response.json())
        .then((TagData) => {
            // Check if the tags have changed
            if (!areTagsEqual(TagData)) {
                // Reset tags and local storage
                removeAllTags();
                localStorage.removeItem('item_tags');
                // Create and display new tags
                TagData.forEach(({ tag }) => {
                    tags.push(tag);

                });
                populateSortTagsMenu(TagData);
                tagify.settings.whitelist = tags.map(tag => ({ value: tag }));
                tagify.dropdown.show.call(tagify, input);
            }
        })
        .catch((error) => console.error(error));
}

function loadTagsIntoTagify() {
    const tagObjects = tags.map(tag => ({ value: tag }));
    tagify.loadOriginalValues(tagObjects);
}



// Function to check if the tags are equal
function areTagsEqual(newTags) {
    // Check if lengths are different
    if (tags.length !== newTags.length) {
        return false;
    }

    // Check if each tag is the same
    for (let i = 0; i < tags.length; i++) {
        if (tags[i] !== newTags[i].tag) {
            return false;
        }
    }

    // Tags are equal
    return true;
}

function removeAllTags(){
    tags = [];
}

function sortItemsByTag(filter) {
    if(filter === ""){
        filterTags = [];
    }else{
        if (!filterTags.includes(filter)){
            filterTags.push(filter);
        }
        else{
            filterTags.splice(filterTags.indexOf(filter), 1);
        }
    }
    toggleSelectedTag();
    applyItemFilters();
}
function createSortMenuItem(text, onClickHandler, count) {
    const listItem = document.createElement('li');
    const anchor = document.createElement('a');
    const div = document.createElement('div');
    anchor.dataset.filter = text;
    anchor.classList.add('dropdown-item');
    anchor.href = '#';
    if (text === "Clear Tags") {
        anchor.innerHTML = '<span class="icon-n4px"><i data-lucide="x" class="me-2"></i></span>';
        const label = document.createElement('span');
        label.textContent = t('clear_tags', 'Clear tags');
        anchor.appendChild(label);
        anchor.classList.toggle('disabled', filterTags.length === 0);
    } else {
        anchor.textContent = `${text} `;
        const countSpan = document.createElement('span');
        countSpan.className = 'tag-count';
        countSpan.className = 'tag-count text-body-secondary';
        countSpan.textContent = `(${count})`;
        anchor.appendChild(countSpan);
    }
    div.classList.add('dropdown-divider');
    anchor.onclick = (event) => {
        event.preventDefault();
        onClickHandler();
    };
    if (text !== "Clear Tags") anchor.classList.toggle('active', filterTags.includes(text));
    listItem.appendChild(anchor);
    if( text === "Clear Tags") {
        listItem.appendChild(div);
    }
    return listItem;
}

// Rebuild the menu with the current language (called after a language change)
function refreshTagMenu() {
    populateSortTagsMenu(lastTagData);
    toggleSelectedTag();
}

function populateSortTagsMenu(tagDataArray) {
    lastTagData = tagDataArray;
    const sortTagsMenu = document.getElementById('sort_tags');

    // Clear existing menu items
    sortTagsMenu.innerHTML = '';
    // Add "Clear Tags" menu item
    sortTagsMenu.appendChild(createSortMenuItem("Clear Tags", () => sortItemsByTag("")));

    // Create and append menu items for each tag
    tagDataArray.forEach(({ tag, count }) => {
        sortTagsMenu.appendChild(createSortMenuItem(tag, () => sortItemsByTag(tag), count));
    });
    if (tagDataArray.length === 0) {
        const empty = document.createElement('li');
        empty.className = 'dropdown-item-text text-body-secondary small';
        empty.textContent = t('no_tags_yet', 'No tags yet. Add tags to items to filter by them.');
        sortTagsMenu.appendChild(empty);
    }
    lucide.createIcons({ nodes: [sortTagsMenu] });
}



// Function to toggle a class on selected options
function toggleSelectedTag() {

    // Number of active tag filters on the filter button
    const badge = document.getElementById('tag-filter-count');
    badge.textContent = filterTags.length;
    badge.classList.toggle('d-none', filterTags.length === 0);
    document.getElementById('tag-filter-button').classList.toggle('filter-active', filterTags.length > 0);

    // Get all list items under sortTagsDropdown
    const listItems = Array.from(sortTagsDropdown.querySelectorAll('li')).filter(li => li.querySelector('a'));

    // Remove the "active" class from all options
    listItems.forEach(li => {
        const anchor = li.querySelector('a');
        anchor.classList.remove('active');
    });

    // Find the tags whose text is in the filterTags array and add the "active" class
    listItems.forEach(li => {
        const anchor = li.querySelector('a');
        const anchorText = anchor.getAttribute('data-filter');

        if (filterTags.includes(anchorText) && anchorText !== "Clear Tags") {
            anchor.classList.add('active');
        }
        if (anchorText === "Clear Tags") {
            const shouldDisable = filterTags.length === 0;
            anchor.classList.toggle('disabled', shouldDisable);
        }
    });

}


populateSortTagsMenu([]);
fetchDataAndLoadTags();





