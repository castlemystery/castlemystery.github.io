// Tam oyun durumundan gizli bilgileri çıkaran görünüm katmanı.
// Sunucu (Edge Function) bunu kullanarak herkese açık durumu üretir;
// istemci de kendi elini ve özel olaylarını bunun üzerine ekler.

/** Herkesin görebileceği durum: kartlar, zarf (oyun bitene kadar), rastgelelik ve gizli kart bilgisi yok. */
export function publicView(state) {
  return {
    ...state,
    rng: null,
    envelope: state.phase === 'over' ? state.envelope : null,
    players: state.players.map(p => ({ ...p, cards: [], cardCount: p.cards.length })),
    pending: state.pending ? {
      by: state.pending.by, s: state.pending.s, w: state.pending.w, r: state.pending.r,
      refuter: state.pending.refuter, options: [], shown: null,
    } : null,
    log: state.log.map(e => {
      if (!e.private) return e;
      const { card, ...rest } = e;
      return rest;
    }),
  };
}

/** Bir oyuncuya özel bilgiler: eli, gördüğü kartlar ve (sırası geldiyse) gösterebileceği kartlar. */
export function privateView(state, seat) {
  return {
    cards: state.players[seat].cards,
    shows: state.log.filter(e => e.t === 'show' && e.private && e.private.includes(seat))
      .map(e => ({ i: e.i, card: e.card })),
    refuteOptions: state.phase === 'refute' && state.pending.refuter === seat ? state.pending.options : null,
    shownToMe: state.pending && state.pending.by === seat ? state.pending.shown : null,
  };
}

/** İstemci tarafında: açık durum + özel bilgi → arayüzün kullandığı durum nesnesi. */
export function mergeView(pub, priv, seat) {
  const st = structuredClone(pub);
  st.players[seat].cards = priv.cards || [];
  for (const s of priv.shows || []) {
    const e = st.log[s.i];
    if (e) e.card = s.card;
  }
  if (st.pending) {
    if (priv.refuteOptions) st.pending.options = priv.refuteOptions;
    if (priv.shownToMe) st.pending.shown = priv.shownToMe;
  }
  return st;
}
