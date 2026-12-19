// Feedback form, posted to the site's Discord channel by the backend.
//
//   <section data-feedback-form></section>    the form, right on the page
//   <button data-feedback>Send feedback</button>   opens the form in a dialog
//
// The message is sent with the page's path, so it needs no "which page?" field.
import { API_BASE } from '/utils.js';

const MAX_LENGTH = 1500; // keep in step with feedbackMaxLen in backend/feedback.go

const playerID = () => {
    try {
        return localStorage.getItem('dmj-player-id') || '';
    } catch {
        return '';
    }
};

// Resolves to an error message, or '' when the feedback was delivered.
async function sendFeedback(message) {
    let resp;
    try {
        resp = await fetch(`${API_BASE}/feedback`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message, path: location.pathname, player_id: playerID() }),
        });
    } catch {
        return "Couldn't reach the server. Check your connection and try again.";
    }
    if (resp.ok) return '';
    if (resp.status === 429) return "That's a lot of feedback at once. Please try again later.";
    return "Your feedback didn't go through. Please try again later.";
}

let forms = 0;

function buildForm() {
    const id = `fb-message-${++forms}`;
    const form = document.createElement('form');
    form.className = 'fb-form';
    form.innerHTML = `
        <label for="${id}">What did you like, what's broken, what should change?</label>
        <textarea id="${id}" rows="5" maxlength="${MAX_LENGTH}" required></textarea>
        <p class="fb-hint">This goes straight to Daniel. Leave an email address if you'd like a reply.</p>
        <div class="fb-row">
            <button type="submit" class="fb-send">Send feedback</button>
            <p class="fb-status" role="status"></p>
        </div>`;

    const text = form.querySelector('textarea');
    const button = form.querySelector('button');
    const status = form.querySelector('.fb-status');
    const say = (msg, isError) => {
        status.textContent = msg;
        status.classList.toggle('fb-error', !!isError);
    };

    text.addEventListener('input', () => say(''));
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const message = text.value.trim();
        if (!message) {
            say('Write something first.', true);
            return;
        }
        button.disabled = true;
        text.readOnly = true;
        say('Sending…');
        const error = await sendFeedback(message);
        button.disabled = false;
        text.readOnly = false;
        if (!error) text.value = ''; // on failure the text stays, ready to retry
        say(error || 'Sent. Thank you!', !!error);
    });
    return form;
}

let dialog = null;

function openDialog() {
    if (!dialog) {
        dialog = document.createElement('dialog');
        dialog.className = 'fb-dialog';
        dialog.setAttribute('aria-labelledby', 'fb-title');
        dialog.innerHTML = `
            <div class="fb-card">
                <div class="fb-head">
                    <h2 id="fb-title">Feedback</h2>
                    <button type="button" class="fb-close">Close</button>
                </div>
            </div>`;
        dialog.firstElementChild.append(buildForm());
        dialog.querySelector('.fb-close').addEventListener('click', () => dialog.close());
        // The card fills the dialog, so a press on the dialog itself is the backdrop.
        dialog.addEventListener('pointerdown', (e) => { if (e.target === dialog) dialog.close(); });
        // Games listen for keys on the document; typing here must not play them.
        dialog.addEventListener('keydown', (e) => e.stopPropagation());
        document.body.append(dialog);
    }
    dialog.querySelector('.fb-status').textContent = '';
    dialog.showModal();
    dialog.querySelector('textarea').focus();
}

for (const el of document.querySelectorAll('[data-feedback-form]')) el.append(buildForm());
for (const el of document.querySelectorAll('[data-feedback]')) el.addEventListener('click', openDialog);
