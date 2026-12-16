// Chat and the player list on a server (multiplayer step 2). The chat key (T) opens a one-line
// input: Enter sends, Escape closes. The last 8 lines show for 10 seconds; all kept lines show
// while the input is open. The player-list key (Tab), held, shows who is playing.
import { MAX_CHAT } from '../net/protocol.js';

const SHOWN = 8;          // lines shown while playing
const SHOW_FOR = 10;      // seconds a line stays
const FADE = 1;           // its last second fades
const KEEP = 100;         // lines kept for the open chat

export class Chat {
  /**
   * root: the chat element (holds .chat-lines and an <input>). send(text): to the server.
   * clock(): seconds.
   */
  constructor({ root, send, clock = () => performance.now() / 1000 }) {
    this.root = root;
    this.linesEl = root.querySelector('.chat-lines');
    this.input = root.querySelector('input');
    this.input.maxLength = MAX_CHAT;
    this.send = send;
    this.clock = clock;
    this.lines = []; // { el, at }
    this.isOpen = false;
    this.onClose = null; // (sent) => void
    this.input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        const text = this.input.value.trim();
        if (text) this.send(text);
        this.close(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.close(false);
      }
    });
  }

  /** A line: from a player (`from`, their name) or from the server (from null). */
  add(from, text) {
    const el = document.createElement('div');
    el.className = from ? 'chat-line' : 'chat-line server';
    if (from) {
      const who = document.createElement('b');
      who.textContent = `${from}: `;
      el.append(who);
    }
    el.append(document.createTextNode(String(text)));
    this.linesEl.append(el);
    this.lines.push({ el, at: this.clock() });
    while (this.lines.length > KEEP) this.lines.shift().el.remove();
    this.update();
    if (this.isOpen) this.linesEl.scrollTop = this.linesEl.scrollHeight;
  }

  open() {
    this.isOpen = true;
    this.root.classList.add('open');
    this.input.value = '';
    this.update();
    this.input.focus();
    this.linesEl.scrollTop = this.linesEl.scrollHeight;
  }

  close(sent = false) {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.root.classList.remove('open');
    this.input.blur();
    this.update();
    if (this.onClose) this.onClose(sent);
  }

  /** Which lines show, and how faded (every frame is fine). */
  update() {
    const now = this.clock(), n = this.lines.length;
    this.lines.forEach((l, i) => {
      const age = now - l.at;
      const shown = this.isOpen || (i >= n - SHOWN && age < SHOW_FOR);
      l.el.hidden = !shown;
      l.el.style.opacity = this.isOpen ? '1' : String(Math.max(0, Math.min(1, (SHOW_FOR - age) / FADE)));
    });
  }
}

/** Fill the player list: [{ name, admin }], the player's own first. */
export function renderPlayerList(el, players) {
  el.replaceChildren(...players.map((p) => {
    const row = document.createElement('div');
    row.className = 'player-row';
    const name = document.createElement('span');
    name.textContent = p.name;
    row.append(name);
    if (p.admin) {
      const tag = document.createElement('span');
      tag.className = 'admin';
      tag.textContent = 'admin';
      row.append(tag);
    }
    return row;
  }));
}
