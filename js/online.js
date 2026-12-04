// Şato Gizemi – Supabase istemcisi: hesap, lobi, online oyun verisi ve Realtime abonelikleri.
import { SUPABASE_URL, SUPABASE_ANON_KEY, VAPID_PUBLIC_KEY, ONLINE_READY } from './config.js';

let sb = null;
export async function client() {
  if (sb) return sb;
  if (!ONLINE_READY()) throw new Error('offline');
  const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2.119.0');
  sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  return sb;
}
const check = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

// ---------- Hesap ----------
export async function currentUser() {
  const c = await client();
  const { data } = await c.auth.getSession();
  return data.session?.user || null;
}
export async function signUp(email, password, lang) {
  const c = await client();
  return check(await c.auth.signUp({ email, password, options: { data: { lang } } }));
}
/** Kayıttan sonra e-postaya gelen 6 haneli kod */
export async function verifyCode(email, token) {
  const c = await client();
  return check(await c.auth.verifyOtp({ email, token, type: 'signup' }));
}
export async function signIn(email, password) {
  const c = await client();
  return check(await c.auth.signInWithPassword({ email, password }));
}
/** Üye olmadan katılım: anonim (misafir) oturum + takma ad + oda kodu */
export async function joinAsGuest(code, nick, lang) {
  const c = await client();
  let user = await currentUser();
  if (!user) {
    const r = await c.auth.signInAnonymously({ options: { data: { lang } } });
    if (r.error) throw new Error(r.error.message);
    user = r.data.user;
  }
  await setNickname(nick);
  return joinGame(code, null);
}
export const isGuest = user => !!(user && user.is_anonymous);
export async function signOut() { const c = await client(); await c.auth.signOut(); }
export async function resetPassword(email) {
  const c = await client();
  return check(await c.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname }));
}

export async function myProfile() {
  const c = await client();
  const user = await currentUser();
  return check(await c.from('profiles').select('*').eq('id', user.id).single());
}
export async function setNickname(nick) { const c = await client(); check(await c.rpc('set_nickname', { p_nick: nick })); }
export async function setLang(lang) {
  const c = await client(); const user = await currentUser();
  if (user) await c.from('profiles').update({ lang }).eq('id', user.id);
}

// ---------- Lobi ----------
export async function createGame(mode, turnSeconds, suspect) {
  const c = await client();
  return check(await c.rpc('create_game', { p_mode: mode, p_turn_seconds: turnSeconds, p_suspect: suspect }));
}
export async function joinGame(code, suspect) {
  const c = await client();
  return check(await c.rpc('join_game', { p_code: code, p_suspect: suspect }));
}
export async function chooseSuspect(gameId, suspect) {
  const c = await client(); check(await c.rpc('choose_suspect', { p_game: gameId, p_suspect: suspect }));
}
export async function setBots(gameId, bots) {
  const c = await client(); check(await c.rpc('set_bots', { p_game: gameId, p_bots: bots }));
}
export async function leaveGame(gameId) { const c = await client(); check(await c.rpc('leave_game', { p_game: gameId })); }
export async function myGames() { const c = await client(); return check(await c.rpc('my_games')); }
export async function lobbyPlayers(gameId) { const c = await client(); return check(await c.rpc('lobby_players', { p_game: gameId })); }
export async function getGame(gameId) {
  const c = await client();
  return check(await c.from('games').select('*').eq('id', gameId).single());
}
export async function getPrivate(gameId) {
  const c = await client(); const user = await currentUser();
  const rows = check(await c.from('game_private').select('*').eq('game_id', gameId).eq('user_id', user.id));
  return rows[0] || null;
}

// ---------- Arkadaşlar ----------
export async function addFriend(code) { const c = await client(); check(await c.rpc('add_friend', { p_code: code })); }
export async function leaderboard() { const c = await client(); return check(await c.rpc('friend_leaderboard')); }

// ---------- Oyun eylemleri (Edge Function) ----------
export async function action(gameId, act, args = {}) {
  const c = await client();
  const { data, error } = await c.functions.invoke('game-action', { body: { gameId, action: act, args } });
  if (error) {
    let msg = error.message;
    try { msg = (await error.context.json()).error || msg; } catch {}
    throw new Error(msg);
  }
  return data;
}

// ---------- Defter (sunucuda saklanır) ----------
let noteTimer = null;
export function saveNotes(gameId, marks) {
  clearTimeout(noteTimer);
  noteTimer = setTimeout(async () => {
    try {
      const c = await client(); const user = await currentUser();
      await c.from('notebooks').upsert({ game_id: gameId, user_id: user.id, marks });
    } catch {}
  }, 800);
}
export async function loadNotes(gameId) {
  const c = await client(); const user = await currentUser();
  const { data } = await c.from('notebooks').select('marks').eq('game_id', gameId).eq('user_id', user.id);
  return data?.[0]?.marks || {};
}

// ---------- Realtime ----------
/** Oyun ve özel görünüm değişikliklerini dinler. Dönen fonksiyon aboneliği kapatır. */
export async function watchGame(gameId, { onGame, onPrivate, onPlayers }) {
  const c = await client();
  const ch = c.channel('game-' + gameId)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'games', filter: `id=eq.${gameId}` }, p => onGame && onGame(p.new))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'game_private', filter: `game_id=eq.${gameId}` }, p => onPrivate && onPrivate(p.new))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'game_players', filter: `game_id=eq.${gameId}` }, () => onPlayers && onPlayers())
    .subscribe();
  return () => c.removeChannel(ch);
}

// ---------- Push bildirimleri (yazışmalı mod) ----------
export async function enablePush() {
  if (!VAPID_PUBLIC_KEY || !('serviceWorker' in navigator) || !('PushManager' in window)) return false;
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return false;
  const reg = await navigator.serviceWorker.ready;
  const key = Uint8Array.from(atob(VAPID_PUBLIC_KEY.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - VAPID_PUBLIC_KEY.length % 4) % 4)), ch => ch.charCodeAt(0));
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const j = sub.toJSON();
  const c = await client(); const user = await currentUser();
  await c.from('push_subscriptions').upsert({ user_id: user.id, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth }, { onConflict: 'endpoint' });
  return true;
}
