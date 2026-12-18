export function createInbox(inbox, { api, jsonOptions, showError, words }) {
    const topic = inbox.querySelector('[data-inbox-topic]');
    const status = inbox.querySelector('[data-inbox-status]');
    const feedback = inbox.querySelector('[data-inbox-feedback]');
    const messages = inbox.querySelector('[data-inbox-messages]');
    const rowTemplate = inbox.querySelector('[data-inbox-row]');
    const previous = inbox.querySelector('[data-inbox-previous]');
    const next = inbox.querySelector('[data-inbox-next]');
    const refresh = inbox.querySelector('[data-inbox-refresh]');
    const pagination = inbox.querySelector('[data-inbox-pagination]');
    const topicLabels = new Map([...topic.options].map((option) => [option.value, option.textContent]));
    const dates = new Intl.DateTimeFormat(document.documentElement.lang, {
        dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/New_York',
    });
    let page = 0;
    let requestNumber = 0;

    function render(message) {
        const row = rowTemplate.content.firstElementChild.cloneNode(true);
        const mark = row.querySelector('[data-mark]');
        const state = row.querySelector('[data-state]');
        const time = row.querySelector('[data-time]');
        const phone = row.querySelector('[data-phone]');
        const body = row.querySelector('[data-body]');

        row.querySelector('[data-sender]').textContent = [message.first_name, message.last_name].join(' ');
        row.querySelector('[data-topic]').textContent = topicLabels.get(message.topic ?? 'none');
        row.querySelector('[data-email]').textContent = message.email;
        phone.textContent = message.phone;
        phone.hidden = !message.phone;
        row.querySelector('[data-phone-label]').hidden = !message.phone;
        body.textContent = message.message;
        body.lang = message.language;
        time.dateTime = message.created_at;
        time.textContent = dates.format(new Date(message.created_at));

        function updateState() {
            row.toggleAttribute('data-unread', !message.is_read);
            state.textContent = words[message.is_read ? 'Read' : 'Unread'];
            mark.textContent = words[message.is_read ? 'Mark as unread' : 'Mark as read'];
        }

        async function markMessage(isRead) {
            if (mark.disabled) return;
            mark.disabled = true;
            feedback.textContent = '';
            try {
                const result = await api('/messages/' + message.id, jsonOptions('PATCH', { is_read: isRead }));
                message.is_read = result.is_read;
                updateState();
            } catch (error) {
                if (row.isConnected) showError(feedback, error);
            } finally {
                mark.disabled = false;
            }
        }

        row.addEventListener('toggle', () => {
            if (!row.isConnected) return;
            if (row.open && !message.is_read) markMessage(true);
            if (!row.open && status.value !== 'all' && message.is_read !== (status.value === 'read')) {
                load();
                refresh.focus();
            }
        });
        mark.addEventListener('click', () => markMessage(!message.is_read));
        updateState();
        return row;
    }

    async function load() {
        const current = ++requestNumber;
        const filters = new URLSearchParams({ topic: topic.value, status: status.value, page });
        previous.disabled = true;
        next.disabled = true;
        messages.replaceChildren();
        feedback.removeAttribute('data-empty');
        feedback.textContent = words['Loading messages…'];
        try {
            const result = await api('/messages?' + filters);
            if (current !== requestNumber) return;
            if (!result.messages.length && page > 0) {
                page -= 1;
                return load();
            }
            messages.replaceChildren(...result.messages.map(render));
            feedback.textContent = result.messages.length ? '' : words['No messages match these filters.'];
            feedback.toggleAttribute('data-empty', !result.messages.length);
            previous.hidden = page === 0;
            next.hidden = !result.has_next;
            pagination.hidden = previous.hidden && next.hidden;
        } catch (error) {
            if (current !== requestNumber) return;
            previous.hidden = true;
            next.hidden = true;
            pagination.hidden = true;
            showError(feedback, error);
        } finally {
            if (current === requestNumber) {
                previous.disabled = false;
                next.disabled = false;
            }
        }
    }

    for (const filter of [topic, status]) {
        filter.addEventListener('change', () => {
            page = 0;
            load();
        });
    }
    previous.addEventListener('click', () => {
        page -= 1;
        load();
    });
    next.addEventListener('click', () => {
        page += 1;
        load();
    });
    refresh.addEventListener('click', () => {
        page = 0;
        load();
    });

    return load;
}
