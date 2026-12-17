// API base URL - change for dev/prod
const API_BASE = (() => {
    const host = location.hostname;
    if (host === 'danbotlab.com' || host.endsWith('.danbotlab.com')) return 'https://api.danbotlab.com';
    if (host === 'danielmarkjones.com' || host.endsWith('.danielmarkjones.com')) return 'https://api.danielmarkjones.com';
    return 'https://api.danbotlab';
})();

// Player IDs work like a password for a player's saved progress, so pages show
// them masked. setPlayerId() puts an ID in an element hidden; the Reveal/Hide
// button flips it. Copy buttons should copy the real ID, never the text shown.
const ID_MASK = '\u2022'.repeat(16);

function renderPlayerId(el) {
    const shown = el.dataset.revealed === 'true';
    el.textContent = shown ? el.dataset.playerId : ID_MASK;
    el.classList.toggle('id-masked', !shown);
    el.setAttribute('aria-label', shown ? 'Player ID' : 'Player ID (hidden)');
    const btn = el._revealBtn;
    if (btn) {
        btn.textContent = shown ? 'Hide' : 'Reveal';
        btn.setAttribute('aria-pressed', String(shown));
    }
}

// Show `id` in `el`, hidden again every time it is set.
function setPlayerId(el, id) {
    el.dataset.playerId = id;
    el.dataset.revealed = 'false';
    renderPlayerId(el);
}

// Wire a button that reveals/hides the ID shown in `el`.
function bindRevealButton(el, btn) {
    el._revealBtn = btn;
    btn.type = 'button';
    btn.addEventListener('click', () => {
        el.dataset.revealed = el.dataset.revealed === 'true' ? 'false' : 'true';
        renderPlayerId(el);
    });
    renderPlayerId(el);
}

// A sign-in link for a player ID. Opening it in another browser switches that
// browser to this ID: /link/ shows what changes, then makes the switch. The ID
// rides in the #fragment, so it never reaches a server, a log or a Referer.
function playerLinkUrl(id) {
    return location.origin + '/link/#' + id;
}

// Copy the sign-in link for `id`. Resolves true when it reached the clipboard.
async function copyPlayerLink(id) {
    try {
        await navigator.clipboard.writeText(playerLinkUrl(id));
        return true;
    } catch (e) {
        return false;
    }
}

export { API_BASE, setPlayerId, bindRevealButton, playerLinkUrl, copyPlayerLink }
