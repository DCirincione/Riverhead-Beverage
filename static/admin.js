import { createInbox } from './admin-inbox.js';

const page = document.querySelector('[data-admin]');
const words = JSON.parse(page.querySelector('[data-admin-labels]').textContent);
const editor = page.querySelector('[data-admin-editor]');
const inbox = page.querySelector('#contact-inbox');
const login = page.querySelector('[data-sign-in]');
const logout = page.querySelector('[data-sign-out]');
const navigation = page.querySelector('[data-admin-nav]');
const status = page.querySelector('[data-admin-status]');
const dirtySections = new Set();
let spanishTranslator;
const errorMessages = {
    setup: 'The dashboard is waiting for Supabase configuration.',
    credentials: 'Check your email and password.',
    sign_in: 'Sign in again to continue.',
    forbidden: 'This account or request is not authorized.',
    rate_limited: 'Too many sign-in attempts. Try again shortly.',
    database: 'The site content table is unavailable. Check the Supabase setup.',
    inbox_database: 'The contact inbox is unavailable. Check the Supabase setup.',
    message_missing: 'This message is no longer available.',
    conflict: 'This section has newer changes. Copy your edits before reloading.',
    invalid: 'Check the required fields and enter both English and Spanish for each translated field.',
    invalid_image: 'Choose a valid JPG, PNG, WebP, or AVIF image.',
    too_large: 'The file or request is too large.',
    storage: 'The photo could not be uploaded. Check the Supabase Storage setup.',
    unavailable: 'The dashboard is temporarily unavailable.',
};

function element(tag, properties = {}, children = []) {
    const node = Object.assign(document.createElement(tag), properties);
    node.append(...children);
    return node;
}

function button(label, action, className = 'outline-button') {
    const control = element('button', { type: 'button', className, textContent: words[label] });
    control.addEventListener('click', action);
    return control;
}

function field(label, input) {
    return element('label', {}, [element('span', { textContent: words[label] }), input]);
}

function message(output, label) {
    output.textContent = words[label] || '';
}

function showError(output, error) {
    message(output, errorMessages[error.message] || errorMessages.unavailable);
    if (error.message === 'sign_in') login.hidden = false;
}

async function api(path, options) {
    const response = await fetch(page.dataset.api + path, options);
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail);
    return data;
}

function jsonOptions(method, data) {
    return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) };
}

const loadInbox = createInbox(inbox, { api, jsonOptions, showError, words });

function group(label, children, className = 'admin-group') {
    return element('fieldset', { className }, [
        element('legend', { textContent: words[label] }),
        ...children,
    ]);
}

function stringField(label, model, key, options = {}) {
    const { multiline, ...attrs } = options;
    const input = element(multiline ? 'textarea' : 'input', { maxLength: 200, ...attrs, value: model[key] });
    input.addEventListener('input', () => { model[key] = input.value; });
    return field(label, input);
}

async function translateLocally(source, feedback) {
    const translator = window.Translator;
    const unsupported = 'Automatic translation is unavailable on this device. Try desktop Chrome or enter Spanish manually.';
    if (!translator) throw new Error(unsupported);

    if (!spanishTranslator) {
        const languages = { sourceLanguage: 'en', targetLanguage: 'es' };
        const availability = await translator.availability(languages);
        if (availability === 'unavailable') throw new Error(unsupported);
        if (availability === 'downloadable' || availability === 'downloading') {
            message(feedback, 'Preparing the Spanish language pack…');
        }
        spanishTranslator ??= translator.create(languages).catch((error) => {
            spanishTranslator = undefined;
            if (error.name === 'NotSupportedError') throw new Error(unsupported);
            throw error;
        });
    }
    const session = await spanishTranslator;
    message(feedback, 'Translating…');
    return (await session.translate(source)).trim();
}

function translated(label, model, options = {}) {
    const english = stringField('English', model, 'en', { ...options, lang: 'en', maxLength: 2000 });
    const spanish = stringField('Spanish', model, 'es', { ...options, lang: 'es', maxLength: 2000 });
    const englishInput = english.querySelector('input, textarea');
    const spanishInput = spanish.querySelector('input, textarea');
    const feedback = element('p', { className: 'admin-feedback' });
    feedback.setAttribute('role', 'status');

    const translate = button('Translate from English', async () => {
        const source = englishInput.value.trim();
        if (!source) {
            message(feedback, 'Enter English text first.');
            englishInput.focus();
            return;
        }
        const previous = spanishInput.value;
        translate.disabled = true;
        message(feedback, 'Translating…');
        try {
            const translation = await translateLocally(source, feedback);
            if (!spanishInput.isConnected) return;
            if (spanishInput.disabled || spanishInput.value !== previous || englishInput.value.trim() !== source) {
                message(feedback, 'The field changed while translating. Try again.');
                return;
            }
            if (!translation) throw new Error();
            if (translation.length > spanishInput.maxLength) {
                message(feedback, 'The translation is too long for this field. Shorten the English text or enter Spanish manually.');
                return;
            }
            spanishInput.value = translation;
            spanishInput.dispatchEvent(new Event('input', { bubbles: true }));
            message(feedback, 'Translation added. Review it before saving.');
        } catch (error) {
            if (spanishInput.isConnected) {
                message(feedback, words[error.message] ? error.message : 'Translation is temporarily unavailable. Please try again.');
            }
        } finally {
            translate.disabled = false;
        }
    });

    return group(label, [
        english,
        element('div', { className: 'admin-translation' }, [spanish, translate, feedback]),
    ], 'admin-pair');
}

function integerField(label, model, key, minimum) {
    const input = element('input', {
        type: 'number', min: minimum, max: 10000, required: minimum > 0, value: model[key] ?? '',
    });
    input.addEventListener('input', () => { model[key] = input.value === '' ? null : input.valueAsNumber; });
    return field(label, input);
}

function brandLines(label, model, key) {
    const input = element('textarea', { rows: 4, value: model[key].join('\n') });
    input.addEventListener('input', () => {
        model[key] = input.value.split(/\r?\n/).map((brand) => brand.trim()).filter(Boolean);
    });
    return field(label, input);
}

function sourceUrl(source) {
    if (source.startsWith('images/')) return page.dataset.static + source;
    return page.dataset.media + source;
}

function picture(model, decorative = false) {
    const preview = element('img', { className: 'admin-preview', loading: 'lazy', alt: '' });
    const empty = element('p', { textContent: words['No image selected.'] });
    const chooser = element('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/avif' });
    const description = decorative ? null : translated('Image description', model.alt, { multiline: true, rows: 2 });
    const feedback = element('p', { className: 'admin-feedback' });
    feedback.setAttribute('role', 'status');

    function updatePreview() {
        if (model.src) preview.src = sourceUrl(model.src);
        else preview.removeAttribute('src');
        preview.hidden = !model.src;
        empty.hidden = Boolean(model.src);
        remove.disabled = !model.src;
        description?.querySelectorAll('textarea').forEach((input) => { input.required = Boolean(model.src); });
    }

    const upload = button('Upload image', async () => {
        const picked = chooser.files[0];
        if (!picked) {
            message(feedback, 'Choose a valid JPG, PNG, WebP, or AVIF image.');
            return;
        }
        if (picked.size > 8 * 1024 * 1024) {
            message(feedback, 'Use an image of 8 MB or less.');
            return;
        }
        const form = upload.closest('form');
        const controls = [...form.querySelectorAll('button, input, textarea, select')].filter((node) => !node.disabled);
        controls.forEach((node) => { node.disabled = true; });
        message(feedback, 'Uploading image…');
        try {
            const { src } = await api('/photo', { method: 'POST', body: picked });
            model.src = src;
            chooser.value = '';
            upload.dispatchEvent(new Event('input', { bubbles: true }));
            message(feedback, 'Image uploaded. Save the section to publish it.');
        } catch (error) {
            showError(feedback, error);
        } finally {
            controls.forEach((node) => { node.disabled = false; });
            updatePreview();
        }
    });
    const remove = button('Remove image', () => {
        model.src = '';
        updatePreview();
        remove.dispatchEvent(new Event('input', { bubbles: true }));
    });
    updatePreview();
    return element('div', { className: 'admin-picture' }, [
        element('div', { className: 'admin-picture-frame' }, [preview, empty]),
        element('div', { className: 'admin-fields' }, [
            field('Choose an image', chooser),
            element('div', { className: 'admin-actions' }, [upload, remove]),
            feedback,
            ...(description ? [description] : []),
        ]),
    ]);
}

function list(label, items, renderItem, createItem, addLabel, maximum) {
    const rows = element('div', { className: 'admin-rows' });

    function rowAt(index, open = false) {
        const item = items[index];
        const title = element('span');
        const missing = item.photo && element('span', { className: 'admin-photo-needed', textContent: words['Photo needed'] });
        const summary = element('summary', {}, missing ? [title, missing] : [title]);
        const row = element('details', { className: 'admin-row', open }, [
            summary,
            element('div', { className: 'admin-fields' }, renderItem(item)),
            element('div', { className: 'admin-actions' }, [
                button('Move up', () => move(item, -1)),
                button('Move down', () => move(item, 1)),
                button('Remove entry', () => {
                    const index = items.indexOf(item);
                    items.splice(index, 1);
                    row.remove();
                    markChanged();
                    (rows.children[index]?.querySelector('summary') || add).focus();
                }),
            ]),
        ]);
        function updateSummary() {
            title.textContent = itemLabel(item);
            if (missing) missing.hidden = Boolean(item.photo.src);
        }
        row.addEventListener('input', updateSummary);
        updateSummary();
        return row;
    }

    function itemLabel(item) {
        const language = document.documentElement.lang;
        return item.name || item.title?.[language] || item.label?.[language] || item.days?.[language]
            || item.caption?.[language] || item.photo?.alt?.[language] || item.alt?.[language] || words['New entry'];
    }

    function markChanged() {
        add.disabled = items.length >= maximum;
        rows.dispatchEvent(new Event('input', { bubbles: true }));
    }

    function move(item, step) {
        const index = items.indexOf(item);
        const next = index + step;
        if (next < 0 || next >= items.length) return;
        [items[index], items[next]] = [items[next], items[index]];
        const row = rows.children[index];
        const sibling = rows.children[next];
        rows.insertBefore(row, step < 0 ? sibling : sibling.nextSibling);
        rows.children[next].querySelector('summary').focus();
        markChanged();
    }

    const add = button(addLabel, () => {
        items.push(createItem());
        const row = rowAt(items.length - 1, true);
        rows.append(row);
        row.querySelector('summary').focus();
        markChanged();
    });
    rows.append(...items.map((_, index) => rowAt(index)));
    add.disabled = items.length >= maximum;
    return group(label, [rows, add]);
}

const blankText = () => ({ en: '', es: '' });
const blankPhoto = () => ({ src: '', alt: blankText() });

function photoGroup(label, model, decorative) {
    return group(label, [picture(model, decorative)]);
}

function album(label, cover, children, { compact = false } = {}) {
    const image = element('img', { alt: '', loading: 'lazy' });
    const frame = element('span', { className: 'admin-album-cover' }, [image]);
    const card = element('details', { className: 'admin-row admin-album' }, [
        element('summary', {}, [frame, element('span', { className: 'admin-album-title', textContent: words[label] })]),
        element('div', { className: 'admin-fields' }, children),
    ]);
    card.classList.toggle('admin-album-compact', compact);
    function updateCover() {
        const photo = cover();
        frame.hidden = !photo;
        if (photo) image.src = sourceUrl(photo.src);
        else image.removeAttribute('src');
    }
    card.addEventListener('toggle', updateCover);
    updateCover();
    return card;
}

function photos(model) {
    const albums = element('div', { className: 'admin-albums', id: 'page-photo-albums' }, [
        album('Logo', () => [model.logo, model.favicon].find((photo) => photo.src), [
            photoGroup('Header logo', model.logo, true), photoGroup('Browser icon', model.favicon, true),
        ], { compact: true }),
        album('Home page', () => [model.hero, model.storefront].find((photo) => photo.src), [
            photoGroup('Welcome photo', model.hero), photoGroup('Kegs & Special Orders', model.home_kegs),
            photoGroup('Business Delivery', model.home_delivery), photoGroup('Storefront', model.storefront),
        ]),
        album('Wholesale', () => [...model.wholesale_deliveries, model.stock_before, model.stock_after].find((photo) => photo.src), [
            list('Deliveries in action', model.wholesale_deliveries, (item) => [picture(item)], blankPhoto, 'Add picture', 24),
            group('Stock organization', [photoGroup('Before delivery', model.stock_before), photoGroup('After delivery', model.stock_after)]),
        ]),
        album('Redemption Center', () => [model.redemption_donation, model.cans_poster].find((photo) => photo.src), [
            photoGroup('Donation logo', model.redemption_donation),
        ]),
    ]);
    const posters = [
        ['Plastic sorting poster', model.plastic_poster],
        ['Can sorting poster', model.cans_poster],
        ['Glass sorting poster', model.glass_poster],
    ];
    return [albums, element('section', { className: 'admin-sorting-posters' }, [
        element('h3', { textContent: words['Sorting posters'] }),
        element('div', { className: 'admin-albums' }, posters.map(([label, photo]) => (
            album(label, () => photo.src ? photo : null, [picture(photo)])
        ))),
    ])];
}

function seasonal(model) {
    return [
        translated('Title', model.title, { required: true }),
        translated('Description', model.description, { multiline: true }),
        list('Seasonal slides', model.slides, (slide) => [
            picture(slide.photo),
            translated('Caption', slide.caption, { multiline: true }),
        ], () => ({ photo: blankPhoto(), caption: blankText() }), 'Add slide', 24),
    ];
}

function catalog(model) {
    return [
        translated('Title', model.title, { required: true }),
        list('Selection cards', model.cards, (card) => [
            translated('Title', card.title, { required: true }),
            translated('Description', card.description, { multiline: true }),
            picture(card.photo),
        ], () => ({ title: blankText(), description: blankText(), photo: blankPhoto() }), 'Add selection card', 30),
    ];
}

function sortingGuide(model) {
    const modes = { size: 'Bag together by size', brand: 'Bag each brand separately', box: 'Box together' };
    const select = element('select', {}, Object.entries(modes).map(([value, label]) => (
        element('option', { value, textContent: words[label] })
    )));
    select.value = model.plan;
    select.addEventListener('change', () => { model.plan = select.value; });
    return [
        translated('Material name', model.label, { required: true }),
        translated('Packing rule', model.rule, { multiline: true }),
        field('Sorting plan instructions', select),
        list('Container sizes and quantities', model.limits, (limit) => [
            translated('Container name', limit.label, { required: true }),
            integerField('Quantity per bag or box', limit, 'count', 1),
            integerField('Refund per container in cents (optional)', limit, 'cents', 0),
        ], () => ({ label: blankText(), count: 1, cents: null }), 'Add container size', 40),
        brandLines('Separate brands, one per line', model, 'separate'),
    ];
}

function redemption(model) {
    const materials = [
        ['Plastic bottles', model.plastic], ['Cans', model.cans], ['Glass bottles', model.glass],
    ];
    return [
        list('Shared sorting groups', model.groups, (entry) => [
            stringField('Group name', entry, 'name', { required: true }),
            brandLines('Brands, one per line', entry, 'brands'),
        ], () => ({ name: '', brands: [] }), 'Add sorting group', 120),
        group('Material details', materials.map(([name, guide]) => (
            element('details', { className: 'admin-row' }, [
                element('summary', { textContent: words[name] }),
                element('div', { className: 'admin-fields' }, sortingGuide(guide)),
            ])
        ))),
    ];
}

function hours(label, model) {
    return list(label, model, (row) => [
        translated('Days', row.days, { required: true }),
        translated('Hours', row.time, { required: true }),
    ], () => ({ days: blankText(), time: blankText() }), 'Add hours', 14);
}

function business(model) {
    return [
        stringField('Street address', model, 'street', { required: true }),
        stringField('City, state, and ZIP', model, 'locality', { required: true }),
        stringField('Phone', model, 'phone', { type: 'tel', required: true }),
        stringField('Email', model, 'email', { type: 'email', required: true }),
        hours('Store Hours', model.hours),
        hours('Redemption Hours', model.redemption_hours),
        list('Social media', model.social_links, (social) => [
            stringField('Platform name', social, 'name', { required: true }),
            stringField('Link URL', social, 'url', { type: 'url', maxLength: 1000, required: true }),
        ], () => ({ name: '', url: '' }), 'Add social link', 15),
    ];
}

function section(title, key, content, revisions, render, id = '') {
    const feedback = element('p', { className: 'admin-feedback' });
    feedback.setAttribute('role', 'status');
    const save = element('button', { className: 'button', type: 'submit', textContent: words['Save changes'], disabled: true });
    const form = element('form', { className: 'admin-section' }, [
        element('h2', { textContent: words[title] }),
        ...render(content[key]),
        element('div', { className: 'admin-save' }, [save, feedback]),
    ]);
    if (id) form.id = id;
    form.addEventListener('input', (event) => {
        if (event.target.type === 'file') return;
        dirtySections.add(key);
        save.disabled = false;
        message(feedback);
    });
    form.addEventListener('invalid', (event) => {
        const collapsed = event.target.closest('details:not([open])');
        if (!collapsed) return;
        for (let node = collapsed; node; node = node.parentElement?.closest('details:not([open])')) {
            node.open = true;
        }
    }, true);
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const controls = [...form.querySelectorAll('input, button, select, textarea')].filter((node) => !node.disabled);
        controls.forEach((node) => { node.disabled = true; });
        message(feedback, 'Saving…');
        let saved = false;
        try {
            const result = await api('/content/' + key, jsonOptions('PUT', {
                content: content[key], revision: revisions[key],
            }));
            revisions[key] = result.revision;
            dirtySections.delete(key);
            message(feedback, 'Changes published.');
            saved = true;
        } catch (error) {
            showError(feedback, error);
        } finally {
            controls.forEach((node) => { node.disabled = false; });
            save.disabled = saved;
        }
    });
    return form;
}

function photoLibrary(title, id, entries, form) {
    const missing = element('span', { className: 'admin-photo-needed' });
    const library = element('details', { id, className: 'admin-row admin-photo-library' }, [
        element('summary', {}, [element('span', { textContent: words[title] }), missing]),
        form,
    ]);

    function updateCount() {
        const count = entries.filter(({ photo }) => !photo.src).length;
        missing.hidden = count === 0;
        missing.textContent = words['Photos needed (%(count)s)'].replace('%(count)s', count);
    }
    form.addEventListener('input', updateCount);
    updateCount();
    return library;
}

function displayDashboard(content, revisions) {
    editor.replaceChildren(
        photoLibrary('Seasonal Picks', 'seasonal-settings', content.seasonal.slides,
            section('Seasonal Picks', 'seasonal', content, revisions, seasonal)),
        photoLibrary('What We Carry', 'catalog-settings', content.catalog.cards,
            section('What We Carry', 'catalog', content, revisions, catalog)),
        section('Redemption sorting', 'redemption', content, revisions, redemption, 'redemption-settings'),
        section('Page images', 'photos', content, revisions, photos, 'pictures'),
        section('Store details', 'business', content, revisions, business, 'business-settings'),
    );
}

function showSection() {
    const panels = new Map([...editor.children, inbox].map((panel) => ['#' + panel.id, panel]));
    const active = panels.has(window.location.hash) ? window.location.hash
        : panels.has('#pictures') ? '#pictures' : '#contact-inbox';
    for (const [hash, panel] of panels) {
        const library = panel.classList.contains('admin-photo-library');
        const postersOnly = hash === '#pictures' && active === '#redemption-settings';
        panel.hidden = hash !== active && !(library && active === '#pictures') && !postersOnly;
        if (hash === '#pictures') panel.toggleAttribute('data-posters-only', postersOnly);
        if (library) {
            panel.toggleAttribute('data-standalone', hash === active);
            if (hash === active) panel.open = true;
        }
    }
    for (const link of navigation.querySelectorAll('a')) {
        const hash = link.hash;
        link.hidden = !panels.has(hash);
        if (hash === active) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
    }
    navigation.hidden = false;
    if (active === '#contact-inbox') loadInbox();
}

navigation.addEventListener('click', (event) => {
    const link = event.target.closest('a');
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (link.hash !== window.location.hash) history.pushState(null, '', link.hash);
    showSection();
});

window.addEventListener('hashchange', () => {
    if (!navigation.hidden) showSection();
});

async function loadDashboard() {
    message(status, 'Loading dashboard…');
    try {
        const { content, revisions } = await api('/content');
        if (!dirtySections.size) displayDashboard(content, revisions);
        login.hidden = true;
        logout.hidden = false;
        message(status);
        showSection();
    } catch (error) {
        login.hidden = error.message === 'database';
        if (error.message === 'database') {
            logout.hidden = false;
            showSection();
        }
        if (error.message === 'sign_in') message(status);
        else showError(status, error);
    }
}

login.addEventListener('submit', async (event) => {
    event.preventDefault();
    const credentials = Object.fromEntries(new FormData(login));
    const submit = login.querySelector('button');
    submit.disabled = true;
    try {
        await api('/session', jsonOptions('POST', credentials));
        login.reset();
        await loadDashboard();
    } catch (error) {
        showError(status, error);
    } finally {
        submit.disabled = false;
    }
});

logout.addEventListener('click', async () => {
    logout.disabled = true;
    try {
        await api('/session', { method: 'DELETE' });
        window.location.reload();
    } catch (error) {
        showError(status, error);
    } finally {
        logout.disabled = false;
    }
});

window.addEventListener('beforeunload', (event) => {
    if (dirtySections.size) event.preventDefault();
});
loadDashboard();
