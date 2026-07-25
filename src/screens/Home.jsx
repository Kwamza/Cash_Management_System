import { useState } from 'react';

import ExpenseSheet from '../features/expense/ExpenseSheet.jsx';
import RepaymentSheet from '../features/repayment/RepaymentSheet.jsx';
import SaleFlow from '../features/sale/SaleFlow.jsx';
import { formatRand } from '../lib/money.js';

/**
 * Home (ADR 006).
 *
 * Reads top to bottom: Add transaction → This month → Owed to you. The action
 * block leads because recording is why the app is opened at the counter; the
 * figures sit below it rather than above (ADR 006 D2, superseding ADR 002 D2).
 */
export default function Home({ data, onNavigate, onSaved }) {
  const [flow, setFlow] = useState(null);
  // Bumped on every open, and used as the sale flow's key so it remounts at
  // step one. See the note in SaleFlow.
  const [openCount, setOpenCount] = useState(0);
  const { summary, owedCents, customers, settings, balances } = data;

  const open = (name) => {
    setFlow(name);
    setOpenCount((count) => count + 1);
  };
  const close = () => setFlow(null);
  const saved = (message) => {
    close();
    onSaved(message);
  };

  return (
    <>
      <SectionLabel>Add transaction</SectionLabel>
      <div className="flex flex-col gap-2.5">
        <ActionCard icon="🛒" title="Sale" hint="Preset amounts, or type another" onClick={() => open('sale')} />
        <ActionCard icon="🧾" title="Expense" hint="Stock, airtime, transport…" onClick={() => open('expense')} />
        <ActionCard icon="🤝" title="Repayment" hint="Customer pays back credit" onClick={() => open('repayment')} />
      </div>

      <SectionLabel>This month</SectionLabel>
      <div className="rounded-2xl border border-line bg-card px-4 py-3">
        <Figure label="Income" cents={summary.incomeCents} />
        <Figure label="Expenses" cents={summary.expenseCents} />
        <Figure
          label="Profit"
          cents={summary.profitCents}
          tone={summary.profitCents >= 0 ? 'in' : 'out'}
          divided
        />
      </div>

      <button
        type="button"
        onClick={() => onNavigate('credit')}
        className="mt-3 flex w-full items-center justify-between rounded-2xl border border-line bg-card px-4 py-3.5 text-left"
      >
        <span>Owed to you</span>
        <span>
          <span className="tabular text-lg font-bold text-money-out">{formatRand(owedCents)}</span>
          <span className="ml-2 text-muted">›</span>
        </span>
      </button>

      <SaleFlow
        key={openCount}
        active={flow === 'sale'}
        onCancel={close}
        presetCents={settings.preset_cents}
        customers={customers}
        onSaved={saved}
      />

      <ExpenseSheet
        key={`expense-${openCount}`}
        open={flow === 'expense'}
        onCancel={close}
        onSaved={saved}
      />

      <RepaymentSheet
        key={`repayment-${openCount}`}
        open={flow === 'repayment'}
        balances={balances}
        onCancel={close}
        onSaved={saved}
      />
    </>
  );
}

function SectionLabel({ children }) {
  return (
    <h2 className="mt-5 mb-2 px-1 text-xs font-bold uppercase tracking-wide text-muted first:mt-1">
      {children}
    </h2>
  );
}

function ActionCard({ icon, title, hint, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-3.5 rounded-2xl border border-line bg-card px-4 py-3.5 text-left active:brightness-95"
    >
      <span className="text-2xl">{icon}</span>
      <span>
        <span className="block text-base font-semibold">{title}</span>
        <span className="block text-[13px] text-muted">{hint}</span>
      </span>
    </button>
  );
}

function Figure({ label, cents, tone, divided }) {
  const toneClass = tone === 'in' ? 'text-money-in' : tone === 'out' ? 'text-money-out' : '';
  return (
    <div
      className={`flex items-center justify-between py-1 ${
        divided ? 'mt-1.5 border-t border-line pt-2.5' : ''
      }`}
    >
      <span className="text-muted">{label}</span>
      <b className={`tabular ${toneClass}`}>{formatRand(cents)}</b>
    </div>
  );
}
