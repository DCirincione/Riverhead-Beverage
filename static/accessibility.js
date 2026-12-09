(() => {
    const storageKey = 'riverhead-accessibility';
    const defaults = { textSize: '100', highContrast: false, highlightLinks: false, reduceMotion: false };
    const textSizes = ['100', '125', '150', '175', '200'];
    const root = document.documentElement;

    function readPreferences() {
        try {
            const saved = JSON.parse(localStorage.getItem(storageKey)) ?? {};
            return {
                textSize: textSizes.includes(saved.textSize) ? saved.textSize : defaults.textSize,
                highContrast: saved.highContrast === true,
                highlightLinks: saved.highlightLinks === true,
                reduceMotion: saved.reduceMotion === true,
            };
        } catch {
            return { ...defaults };
        }
    }

    function applyPreferences(settings) {
        root.dataset.textSize = settings.textSize;
        root.toggleAttribute('data-high-contrast', settings.highContrast);
        root.toggleAttribute('data-highlight-links', settings.highlightLinks);
        root.toggleAttribute('data-reduce-motion', settings.reduceMotion);
    }

    let settings = readPreferences();
    applyPreferences(settings);

    document.addEventListener('DOMContentLoaded', () => {
        const panel = document.querySelector('#accessibility-settings');
        const trigger = document.querySelector('.accessibility-trigger');

        const title = panel.querySelector('h2');
        const form = panel.querySelector('form');
        const controls = form.elements;
        const textSizeButtons = form.querySelectorAll('[data-text-step]');

        function nextTextSize(button) {
            return textSizes[textSizes.indexOf(settings.textSize) + Number(button.dataset.textStep)];
        }

        function syncControls() {
            controls.textSize.value = settings.textSize + '%';
            textSizeButtons.forEach(button => button.setAttribute('aria-disabled', !nextTextSize(button)));
            controls.highContrast.checked = settings.highContrast;
            controls.highlightLinks.checked = settings.highlightLinks;
            controls.reduceMotion.checked = settings.reduceMotion;
        }

        function saveSettings(nextSettings) {
            settings = nextSettings;
            applyPreferences(settings);
            try {
                localStorage.setItem(storageKey, JSON.stringify(settings));
            } catch {
                // The controls still work on this page when browser storage is unavailable.
            }
        }

        function closePanel() {
            const focusWasInPanel = panel.contains(document.activeElement);
            panel.hidden = true;
            trigger.setAttribute('aria-expanded', 'false');
            if (focusWasInPanel) trigger.focus({ preventScroll: true });
        }

        trigger.addEventListener('click', () => {
            if (!panel.hidden) {
                closePanel();
                return;
            }
            syncControls();
            panel.hidden = false;
            trigger.setAttribute('aria-expanded', 'true');
            title.focus({ preventScroll: true });
        });

        panel.querySelector('.accessibility-close').addEventListener('click', closePanel);
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && !event.defaultPrevented && !panel.hidden) closePanel();
        });
        trigger.hidden = false;

        form.addEventListener('submit', (event) => event.preventDefault());
        form.addEventListener('change', () => {
            saveSettings({
                ...settings,
                highContrast: controls.highContrast.checked,
                highlightLinks: controls.highlightLinks.checked,
                reduceMotion: controls.reduceMotion.checked,
            });
        });

        textSizeButtons.forEach(button => button.addEventListener('click', () => {
            const textSize = nextTextSize(button);
            if (!textSize) return;
            saveSettings({ ...settings, textSize });
            syncControls();
        }));

        form.querySelector('.accessibility-reset').addEventListener('click', () => {
            saveSettings({ ...defaults });
            syncControls();
        });

        window.addEventListener('pageshow', (event) => {
            if (event.persisted) {
                settings = readPreferences();
                applyPreferences(settings);
                syncControls();
            }
        });
    });
})();
