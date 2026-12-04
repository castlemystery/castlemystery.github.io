// Malikâne masası: yukarıdan görünen masa, çevresinde altı sandalye ve yer kartları.
// Başlangıç ekranında karakter seçimi, lobide oyuncuların yerleşimi için kullanılır.
import { SUSPECTS, SUSPECT_COLOR } from './data.js';
import { name } from './i18n.js';

/**
 * seats: { [suspect]: { state: 'me'|'player'|'bot'|'empty', sub?: string, actions?: [{ id, label }] } }
 * center: masanın ortasına konacak HTML
 * onSeat(suspect, actionId): sandalyeye ('seat') ya da bir eylem düğmesine dokunulunca
 */
export function renderTable(el, { seats, center = '', onSeat }) {
  el.classList.add('table');
  el.innerHTML = `
    <div class="table-top"><div class="runner"></div><div class="table-center">${center}</div></div>
    ${SUSPECTS.map((s, i) => {
      const seat = seats[s] || { state: 'empty' };
      const actions = (seat.actions || []).map(a =>
        `<button type="button" class="seat-act" data-act="${a.id}">${a.label}</button>`).join('');
      return `
      <div class="seat seat-${i} ${seat.state}${actions ? ' has-acts' : ''}" data-s="${s}" style="--pc:${SUSPECT_COLOR[s]}"
           role="button" tabindex="0" aria-pressed="${seat.state === 'me'}">
        <div class="chair" aria-hidden="true"></div>
        <div class="place-card">
          <div class="frame"><img src="img/${s}.svg" alt=""></div>
          <div class="seat-name">${name(s)}</div>
          <div class="seat-sub">${seat.sub || ''}</div>
          ${actions ? `<div class="seat-acts">${actions}</div>` : ''}
        </div>
      </div>`;
    }).join('')}`;
  el.onclick = e => {
    const act = e.target.closest('[data-act]');
    const seatEl = e.target.closest('.seat');
    if (!seatEl || !onSeat) return;
    onSeat(seatEl.dataset.s, act ? act.dataset.act : 'seat');
  };
  el.onkeydown = e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('seat')) {
      e.preventDefault();
      onSeat && onSeat(e.target.dataset.s, 'seat');
    }
  };
}

/** Masanın ortası için mühürlü zarf */
export const envelopeHtml = label => `
  <div class="sealed-envelope" aria-hidden="true"><span class="seal">?</span></div>
  <p class="center-label">${label}</p>`;
