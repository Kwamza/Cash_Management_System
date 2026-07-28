/**
 * Android's back gesture (ADR 010).
 *
 * On the web this is inert. The app is one screen with tabs in state rather
 * than routes (see `start_url` in vite.config.js), so there is no history for
 * the browser's back button to walk and nothing sensible to intercept — a web
 * back means "leave the app", which is already what it does.
 *
 * On Android it is not optional. Registering any `backButton` listener
 * suppresses Capacitor's default, so once this file exists it owns the answer
 * to every press: without it, back from an open sale sheet quits the app and
 * loses whatever was half-entered.
 *
 * Handlers register a priority rather than relying on a stack, because React
 * runs child effects before parent ones — a plain stack would put App's
 * navigation handler *above* the open sheet's and back would switch tabs behind
 * the overlay.
 */

import { isNative } from './platform.js';

/** An open sheet. Beats navigation: it is the thing physically in front. */
export const SHEET = 2;

/** A tab other than Home. Beats leaving the app. */
export const NAVIGATION = 1;

const handlers = [];
let listening = false;

/**
 * Call `fn` on back while the caller is active. Returns the deregister.
 *
 * @param {number} priority `SHEET` or `NAVIGATION`
 * @param {() => void} fn
 * @returns {() => void}
 */
export function registerBackHandler(priority, fn) {
  const entry = { priority, fn };
  handlers.push(entry);
  // Fire and forget, but not unhandled: a plugin that fails to load would
  // otherwise surface as an unhandled rejection in the console of an app that
  // is working fine, since back simply keeps its default behaviour.
  listen().catch(() => {});

  return () => {
    const index = handlers.indexOf(entry);
    if (index >= 0) handlers.splice(index, 1);
  };
}

/** Highest priority wins; among equals the most recent, i.e. the innermost. */
function currentHandler() {
  let winner = null;
  for (const entry of handlers) {
    if (!winner || entry.priority >= winner.priority) winner = entry;
  }
  return winner;
}

/*
 * Attached on first use rather than at import, so the plugin is only reached
 * for once something actually wants back — and never on the web, where the
 * import would otherwise cost a chunk fetch for a listener that does nothing.
 */
async function listen() {
  if (listening || !isNative()) return;
  listening = true;

  const { App } = await import('@capacitor/app');

  await App.addListener('backButton', () => {
    const handler = currentHandler();
    if (handler) {
      handler.fn();
      return;
    }
    /*
     * Nothing open, already on Home: back leaves, which is what Android users
     * expect from the root of an app. `exitApp` rather than letting the WebView
     * navigate — there is nowhere to navigate to, and going "back" to a blank
     * page inside the shell would look like a crash.
     */
    App.exitApp();
  });
}
