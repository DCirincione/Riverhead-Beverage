function searchKey(text) {
    return text.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

document.querySelectorAll('.redemption-sorting-trigger').forEach((button) => {
    const dialog = document.getElementById(button.getAttribute('aria-controls'));
    const search = dialog.querySelector('.redemption-brand-search input');
    const body = dialog.querySelector('.redemption-sorting-dialog-body');
    const workspace = dialog.querySelector('.redemption-sorting-workspace');
    const browse = dialog.querySelector('.redemption-sorting-browse');
    const results = dialog.querySelector('.redemption-search-results');
    const list = results.querySelector('ul');
    const status = results.querySelector('.redemption-search-status');
    const announcement = dialog.querySelector('.redemption-search-announcement');
    const plan = dialog.querySelector('.redemption-sorting-plan');
    const planGroups = plan.querySelector('.redemption-plan-groups');
    const clearButton = plan.querySelector('.redemption-plan-clear');
    const jumpButton = dialog.querySelector('.redemption-plan-jump');
    const jumpCount = jumpButton.querySelector('.redemption-plan-jump-count');
    const planHeading = plan.querySelector('h5');
    const selected = new Set();
    const resultButtons = new Map();

    const brands = Array.from(dialog.querySelectorAll('.redemption-browse-brand'), (browseButton, index) => {
        const name = browseButton.textContent.trim();
        const group = browseButton.closest('.redemption-group');
        const destination = group
            ? results.dataset.groupLabel.replace('%(group)s', group.querySelector('summary').textContent.trim())
            : results.dataset.bagSeparately;
        return { name, key: searchKey(name), destination, group, index, browseButton };
    });

    function setSelected(brand, checked) {
        if (checked) selected.add(brand);
        else selected.delete(brand);

        brand.browseButton.setAttribute('aria-pressed', String(checked));
        const option = resultButtons.get(brand);
        if (option) updateResultButton(option, checked);
        updatePlan();
    }

    function updateResultButton(option, checked) {
        option.setAttribute('aria-pressed', String(checked));
        option.textContent = checked ? results.dataset.added : results.dataset.add;
    }

    function planGroup(entries) {
        const group = document.createElement('div');
        group.className = 'redemption-plan-group';

        if (entries[0].group) {
            const heading = document.createElement('h6');
            heading.textContent = entries[0].destination;
            group.append(heading);
        }

        const instruction = document.createElement('p');
        instruction.className = 'redemption-plan-instruction';
        instruction.textContent = entries.length === 1
            ? plan.dataset.separate
            : plan.dataset.eachBrand || plan.dataset.together;

        const items = document.createElement('ul');
        entries.forEach((brand) => {
            const item = document.createElement('li');
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.textContent = `${brand.name} ×`;
            remove.setAttribute('aria-label', plan.dataset.remove.replace('%(brand)s', brand.name));
            remove.addEventListener('click', () => {
                const index = Array.from(planGroups.querySelectorAll('button')).indexOf(remove);
                setSelected(brand, false);
                const next = planGroups.querySelectorAll('button');
                const focusTarget = next.length ? next[Math.min(index, next.length - 1)] : search;
                focusTarget.focus();
            });
            item.append(remove);
            items.append(item);
        });

        group.append(instruction, items);
        return group;
    }

    function updatePlan() {
        const groups = new Map();
        selected.forEach((brand) => {
            const key = brand.group ?? brand;
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(brand);
        });

        const orderedGroups = Array.from(groups.values()).sort((first, second) => first[0].index - second[0].index);
        planGroups.replaceChildren(...orderedGroups.map(planGroup));
        const empty = selected.size === 0;
        plan.toggleAttribute('data-empty', empty);
        plan.querySelector('.redemption-plan-rule').hidden = empty;
        plan.querySelector('.redemption-plan-empty').hidden = !empty;
        clearButton.hidden = empty;
        jumpButton.hidden = empty;
        jumpButton.setAttribute('aria-label', jumpButton.dataset.label.replace('%(count)s', selected.size));
        jumpCount.textContent = selected.size;
        announcement.textContent = plan.dataset.selectedCount.replace('%(count)s', selected.size);
    }

    function updateResults() {
        const query = searchKey(search.value);
        browse.hidden = Boolean(query);
        results.hidden = !query;
        body.scrollTop = 0;
        workspace.scrollTop = 0;

        const matches = query ? brands.filter((brand) => brand.key.includes(query)) : [];
        matches.sort((first, second) => Number(second.key === query) - Number(first.key === query));

        resultButtons.clear();
        list.replaceChildren(...matches.map((brand) => {
            const row = document.createElement('li');
            const option = document.createElement('button');
            const description = document.createElement('span');
            const label = document.createElement('strong');
            const group = document.createElement('span');

            option.type = 'button';
            option.className = 'redemption-brand-add';
            option.setAttribute('aria-label', results.dataset.select
                .replace('%(brand)s', brand.name).replace('%(destination)s', brand.destination));
            updateResultButton(option, selected.has(brand));
            option.addEventListener('click', () => setSelected(brand, !selected.has(brand)));
            resultButtons.set(brand, option);
            description.className = 'redemption-brand-description';
            label.textContent = brand.name;
            group.textContent = brand.destination;
            description.append(label, group);
            row.append(description, option);
            return row;
        }));

        const message = matches.length
            ? results.dataset.matchCount.replace('%(count)s', matches.length)
            : results.dataset.noMatches;
        status.textContent = query ? message : '';
        announcement.textContent = status.textContent;
    }

    brands.forEach((brand) => {
        brand.browseButton.addEventListener('click', () => setSelected(brand, !selected.has(brand)));
    });
    search.addEventListener('input', updateResults);
    clearButton.addEventListener('click', () => {
        selected.forEach(({ browseButton }) => browseButton.setAttribute('aria-pressed', 'false'));
        selected.clear();
        resultButtons.forEach((option) => updateResultButton(option, false));
        updatePlan();
        search.focus();
    });
    jumpButton.addEventListener('click', () => {
        const reduceMotion = document.documentElement.hasAttribute('data-reduce-motion')
            || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        planHeading.focus({ preventScroll: true });
        body.scrollTo({
            top: body.scrollTop + planHeading.getBoundingClientRect().top - body.getBoundingClientRect().top - 5,
            behavior: reduceMotion ? 'auto' : 'smooth',
        });
    });
    search.closest('label').hidden = false;
    button.addEventListener('click', () => {
        search.value = '';
        updateResults();
        dialog.showModal();
        body.scrollTop = 0;
    });
});

const guideViewer = document.getElementById('redemption-guide-viewer');
const guideImageArea = guideViewer.querySelector('.redemption-guide-image');

guideViewer.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
        event.preventDefault();
        guideViewer.close();
    }
});

document.querySelectorAll('.redemption-sorting-poster').forEach((link) => {
    link.addEventListener('click', (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

        event.preventDefault();
        const image = new Image(1280, Number(link.dataset.imageHeight));
        image.alt = link.dataset.imageAlt;
        image.src = link.href;
        guideImageArea.replaceChildren(image);
        link.focus({ preventScroll: true });
        guideViewer.showModal();
        guideImageArea.scrollTop = 0;
    });
});
