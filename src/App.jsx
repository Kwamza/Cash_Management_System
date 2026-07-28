import { useState } from 'react';

import { backupMessage, backupStatus } from './data/backupStatus.js';
import SettingsSheet from './features/settings/SettingsSheet.jsx';
import useAppData from './hooks/useAppData.js';
import useAppLock from './hooks/useAppLock.js';
import useAppUpdate from './hooks/useAppUpdate.js';
import useBackButton from './hooks/useBackButton.js';
import usePersistentStorage from './hooks/usePersistentStorage.js';
import { NAVIGATION } from './lib/backButton.js';
import { monthLabel } from './lib/dates.js';
import Credit from './screens/Credit.jsx';
import Home from './screens/Home.jsx';
import Ledger from './screens/Ledger.jsx';
import Summary from './screens/Summary.jsx';
import LockScreen from './ui/LockScreen.jsx';
import Notice from './ui/Notice.jsx';
import Toast, { useToast } from './ui/Toast.jsx';
import WelcomeScreen from './ui/WelcomeScreen.jsx';

/** ADR 006 D1 — Home replaces the "Sell" tab; the four-tab structure stands. */
const TABS = [
  { id: 'home', label: 'Home', icon: '🏠', title: 'Cash Management System' },
  { id: 'ledger', label: 'Ledger', icon: '📒', title: 'Ledger' },
  { id: 'credit', label: 'Credit', icon: '👥', title: 'Credit' },
  { id: 'summary', label: 'Summary', icon: '📊', title: 'Summary' },
];

export default function App() {
  const [tab, setTab] = useState('home');
  // The Ledger's month lives here so the header can name the month actually
  // being viewed. Null means "whatever month it is today".
  const [ledgerMonth, setLedgerMonth] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { data, error, reload } = useAppData();
  const storage = usePersistentStorage();
  const { updateReady, applyUpdate } = useAppUpdate();
  const toast = useToast();

  /*
   * The lock (ADR 010). Null until the settings row loads — "we do not know yet"
   * has to stay distinct from "no PIN set", or the gate opens on the first
   * render and the ledger is on screen before the answer arrives.
   *
   * `?? null` on the fields because a settings row written before ADR 010 has
   * no such columns; `dexieRepository`'s `settingsRow` returns stored rows
   * as-is rather than merging in newer defaults.
   */
  const pinHash = data?.settings.pin_hash ?? null;
  const pinSalt = data?.settings.pin_salt ?? null;

  /*
   * A failed load releases the gate rather than holding it. `data` never
   * arrives in that case, so the "still loading" state would be permanent — and
   * since the gate renders blank while it waits, the owner would get an empty
   * screen instead of the message saying what went wrong. There is no PIN to
   * enforce when there is no settings row to read it from.
   */
  const lockState = error ? false : data ? Boolean(pinHash) : null;
  const { locked, unlock } = useAppLock(lockState);

  const active = TABS.find((t) => t.id === tab);
  const viewedMonth = ledgerMonth ?? data?.month;

  /*
   * Back from any other tab returns to Home rather than leaving (ADR 010). Home
   * is the tab the app opens on and the one recording starts from, so it is the
   * root in the sense Android means it — and with no handler registered there,
   * back from Home exits, which is the behaviour every other app has.
   *
   * An open sheet outranks this; see lib/backButton.js.
   */
  useBackButton(tab !== 'home', NAVIGATION, () => setTab('home'));

  // Reasons the ledger is not safe to leave as it stands.
  const storageDenied = storage.checked && storage.supported && !storage.granted;
  const backup = data ? backupStatus(data.settings) : { due: false };
  const risks = [];
  if (backup.due) risks.push(backupMessage(backup).replace(/\.$/, ''));
  if (storageDenied) risks.push('this browser may delete them if it runs short of space');

  const onSaved = async (message) => {
    await reload();
    toast.show(message);
  };

  /*
   * Before anything else. Returning early rather than overlaying means the
   * header, the figures and the nav simply do not exist while locked — nothing
   * to glimpse behind a backdrop, and nothing for a screenshot in the recents
   * switcher to catch (ADR 010).
   */
  if (locked) {
    return pinHash ? (
      <LockScreen pinHash={pinHash} pinSalt={pinSalt} onUnlock={unlock} />
    ) : (
      // Settings still loading. Blank rather than "Loading…": this is a few
      // frames on a phone, and a message that flashes is worse than nothing.
      <div className="min-h-dvh" />
    );
  }

  /*
   * First run, after the lock rather than before it. The order only matters to
   * someone restoring onto a phone that already has a PIN but no name, and in
   * that case the lock is the one protecting something.
   *
   * `reload` rather than a local flag: the name lands in the settings row that
   * `useAppData` already owns, so re-reading it is what makes every screen agree
   * — the same path every other save takes.
   */
  if (data && !data.settings.owner_name) return <WelcomeScreen onDone={reload} />;

  return (
    <div className="mx-auto min-h-dvh max-w-[430px] px-4 pb-28">
      <header className="flex items-start justify-between pt-4 pb-1">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{active.title}</h1>
          <p className="mt-0.5 text-sm text-muted">{subtitle(tab, data, viewedMonth)}</p>
        </div>

        {/*
          Home only. The presets belong to the sale flow, which starts here, and
          a gear on the Ledger or Credit header would be a control with nothing
          to do with the screen under it.
        */}
        {tab === 'home' && data ? (
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Settings"
            className="-mr-1 shrink-0 rounded-xl px-2 py-1 text-xl text-muted active:brightness-95"
          >
            ⚙️
          </button>
        ) : null}
      </header>

      {/*
        Both risks say the same thing — the data is only here and not safe — so
        they are one banner rather than two stacked ones. Two cost 167px, which
        pushed the month figures and "Owed to you" off a 667px screen and quietly
        undid ADR 002 D8.

        It lives here rather than inside a screen, so no screen has to know. It
        is hidden on Summary, where the export button it points at is already on
        screen — a banner telling you to do the thing you are looking at reads as
        a bug.

        The dismiss key carries the reason, so dismissing "never backed up" does
        not also silence "you have not backed up in a week" when that becomes
        true later in the same session (ADR 005 D3 — gentle, but not toothless).
      */}
      {/*
        An update takes the slot when one is waiting. It is rare, transient and
        one tap to resolve, whereas the risk banner is persistent and returns on
        the next launch regardless — and dismissing this one reveals it
        underneath. Two banners is the thing that must not happen.
      */}
      {updateReady ? (
        <Notice
          dismissKey="update-ready"
          action={{ label: 'Reload', onClick: applyUpdate }}
        >
          <b>A new version is ready.</b> It will be used the next time you open the app, or reload
          now.
        </Notice>
      ) : risks.length > 0 && tab !== 'summary' ? (
        <Notice
          dismissKey={`data-at-risk:${backup.reason ?? 'storage'}`}
          // Only when a backup is actually due. The storage warning stands on
          // its own until the browser grants persistence, and offering "Back up
          // now" on it reads oddly right after a backup has just been taken.
          action={backup.due ? { label: 'Back up now', onClick: () => setTab('summary') } : null}
        >
          <b>Your records are at risk.</b> Entries are saved on this phone only —{' '}
          {risks.join(', and ')}.
        </Notice>
      ) : null}

      {error ? (
        <p className="mt-8 text-center text-money-out">Could not load: {error.message}</p>
      ) : !data ? (
        <p className="mt-8 text-center text-muted">Loading…</p>
      ) : (
        <main>
          {tab === 'home' ? <Home data={data} onNavigate={setTab} onSaved={onSaved} /> : null}

          {tab === 'ledger' ? (
            <Ledger
              data={data}
              month={viewedMonth}
              onMonthChange={setLedgerMonth}
              onSaved={onSaved}
            />
          ) : null}

          {tab === 'credit' ? <Credit data={data} onSaved={onSaved} /> : null}

          {tab === 'summary' ? <Summary data={data} onSaved={onSaved} /> : null}
        </main>
      )}

      {/*
        Keyed on the current values so the fields re-seed from storage on every
        open — the same trick the sale flow uses, rather than an effect that a
        close-and-reopen in one render can miss. The PIN's presence is in the key
        for the same reason: turning the lock on or off has to change what the
        App lock section offers next time it is opened.
      */}
      {data ? (
        <SettingsSheet
          key={`${data.settings.preset_cents.join('-')}:${data.settings.owner_name}:${
            pinHash ? 'locked' : 'open'
          }`}
          open={settingsOpen}
          presetCents={data.settings.preset_cents}
          ownerName={data.settings.owner_name}
          hasPin={Boolean(pinHash)}
          onCancel={() => setSettingsOpen(false)}
          onSaved={(message) => {
            setSettingsOpen(false);
            onSaved(message);
          }}
        />
      ) : null}

      <Toast message={toast.message} />

      <nav
        className="fixed bottom-0 left-1/2 flex w-full max-w-[430px] -translate-x-1/2 border-t border-line bg-card"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            aria-current={tab === item.id ? 'page' : undefined}
            className={`flex-1 py-2 pb-2.5 text-[11.5px] font-semibold ${
              tab === item.id ? 'text-accent' : 'text-muted'
            }`}
          >
            <span className="mb-0.5 block text-xl">{item.icon}</span>
            {item.label}
          </button>
        ))}
      </nav>
    </div>
  );
}

function subtitle(tab, data, viewedMonth) {
  if (tab === 'home') {
    // Named on first run and stored in settings. The nameless form covers the
    // frame before that row loads, not a missing name — Home cannot be reached
    // without one.
    const owner = data?.settings.owner_name;
    return owner ? `Welcome back, ${owner} 👋` : 'Welcome back 👋';
  }
  if (!data) return '';
  if (tab === 'credit') {
    const count = data.balances.length;
    return count === 0 ? 'Nobody owes you' : `${count} ${count === 1 ? 'customer' : 'customers'} owing`;
  }
  // The Ledger can be showing a month other than this one.
  return monthLabel(tab === 'ledger' ? viewedMonth : data.month);
}
