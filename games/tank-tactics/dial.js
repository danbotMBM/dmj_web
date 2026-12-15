// A rolling word dial: scroll or swipe it, click a word, or type to jump.
//
// The dial itself is not a text field, so scrolling it on a phone never pops
// up the keyboard. On a computer, typing while it has focus jumps to the first
// matching word. On a touch screen a "Type" button appears once the dial has
// been touched, and opens a small search box (and so the keyboard).

const ITEM = 44; // px per row; matches .tt-dial-item in the CSS

export class Dial {
  constructor(root, words, { label = "Word", onChange = () => {} } = {}) {
    this.words = words;
    this.onChange = onChange;
    this.i = 0;
    root.classList.add("tt-dial-wrap");
    root.innerHTML = `
      <div class="tt-dial" tabindex="0" role="listbox" aria-label="${label}">
        <div class="tt-dial-list">${words.map((w, i) => `<div class="tt-dial-item" role="option" data-i="${i}">${w}</div>`).join("")}</div>
        <div class="tt-dial-lens" aria-hidden="true"></div>
      </div>
      <div class="tt-dial-search">
        <button type="button" class="tt-dial-type">Type</button>
        <input type="text" class="tt-dial-input" placeholder="Search…" autocomplete="off" autocapitalize="words" enterkeyhint="done" hidden>
      </div>`;
    this.root = root;
    this.el = root.querySelector(".tt-dial");
    this.list = root.querySelector(".tt-dial-list");
    this.input = root.querySelector(".tt-dial-input");
    const typeBtn = root.querySelector(".tt-dial-type");

    let settle;
    this.list.addEventListener("scroll", () => {
      clearTimeout(settle);
      settle = setTimeout(() => this.pick(Math.round(this.list.scrollTop / ITEM), false), 90);
      this.paint(this.list.scrollTop / ITEM);
    }, { passive: true });
    this.list.addEventListener("click", (e) => {
      const it = e.target.closest(".tt-dial-item");
      if (it) this.set(+it.dataset.i);
    });
    root.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "mouse") root.classList.add("tt-touched");
    });

    // Typing on a keyboard: arrows step, letters jump (type-ahead).
    let buf = "", bufT;
    this.el.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        this.set(this.i + (e.key === "ArrowDown" ? 1 : -1));
      } else if (e.key.length === 1 && /\S/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        clearTimeout(bufT);
        buf += e.key;
        bufT = setTimeout(() => (buf = ""), 900);
        this.find(buf);
      }
    });

    typeBtn.addEventListener("click", () => {
      typeBtn.hidden = true;
      this.input.hidden = false;
      this.input.value = "";
      this.input.focus();
    });
    this.input.addEventListener("input", () => this.find(this.input.value));
    const close = () => { this.input.hidden = true; typeBtn.hidden = false; };
    this.input.addEventListener("blur", close);
    this.input.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === "Escape") this.input.blur(); });

    requestAnimationFrame(() => this.set(0, false));
  }

  get value() { return this.words[this.i]; }

  find(text) {
    const t = text.trim().toLowerCase();
    if (!t) return;
    let i = this.words.findIndex((w) => w.toLowerCase().startsWith(t));
    if (i < 0) i = this.words.findIndex((w) => w.toLowerCase().includes(t));
    if (i >= 0) this.set(i);
  }

  set(i, smooth = true) {
    i = Math.max(0, Math.min(this.words.length - 1, i));
    this.list.scrollTo({ top: i * ITEM, behavior: smooth ? "smooth" : "instant" });
    this.pick(i, true);
  }

  setWord(w, smooth = false) {
    const i = this.words.indexOf(w);
    if (i >= 0) this.set(i, smooth);
  }

  spin() { this.set(Math.floor(Math.random() * this.words.length)); }

  pick(i, fromCode) {
    i = Math.max(0, Math.min(this.words.length - 1, i));
    const changed = i !== this.i;
    this.i = i;
    this.paint(i);
    this.el.setAttribute("aria-activedescendant", "");
    if (changed || fromCode) this.onChange(this.value);
  }

  // Words shrink and fade away from the centre, like a drum.
  paint(pos) {
    for (const it of this.list.children) {
      const d = Math.abs(+it.dataset.i - pos);
      it.style.opacity = String(Math.max(0.15, 1 - d * 0.32));
      it.style.transform = `scale(${Math.max(0.7, 1 - d * 0.1)})`;
      it.classList.toggle("tt-on", d < 0.5);
      it.setAttribute("aria-selected", d < 0.5 ? "true" : "false");
    }
  }
}
