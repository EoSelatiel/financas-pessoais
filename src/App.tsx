import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigation, type NavTab } from './components/Navigation';
import { Toast } from './components/Toast';
import { db, DEFAULT_SETTINGS, ensureInitialData, INITIAL_EUR_CURRENCY } from './db/database';
import { computeNextMonthOverview } from './domain/dashboard';
import { createEmptyStrategy } from './domain/investments';
import { getTodayIso } from './domain/money';
import { DebtsPage } from './pages/DebtsPage';
import { HomePage } from './pages/HomePage';
import { InvestmentsPage, type InvestmentsSubTab } from './pages/InvestmentsPage';
import { MorePage } from './pages/MorePage';
import { TransactionsPage, type TransactionsSubTab } from './pages/TransactionsPage';

export function App() {
  const [ready, setReady] = useState(false);
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [txSubTab, setTxSubTab] = useState<TransactionsSubTab>('history');
  const [openNewTxSignal, setOpenNewTxSignal] = useState(0);
  const [invSubTab, setInvSubTab] = useState<InvestmentsSubTab>('strategy');
  const [focusContribSignal, setFocusContribSignal] = useState(0);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    void ensureInitialData().then(() => setReady(true));
  }, []);

  const notify = useCallback((message: string) => {
    setToastMsg(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 3200);
  }, []);

  const settings = useLiveQuery(() => db.settings.get('app'), []) ?? DEFAULT_SETTINGS;
  const accounts = useLiveQuery(() => db.accounts.toArray(), []) ?? [];
  const cards = useLiveQuery(() => db.cards.toArray(), []) ?? [];
  const cardStatements = useLiveQuery(() => db.cardStatements.toArray(), []) ?? [];
  const transactions = useLiveQuery(() => db.transactions.toArray(), []) ?? [];
  const recurringRules = useLiveQuery(() => db.recurringRules.toArray(), []) ?? [];
  const debts = useLiveQuery(() => db.debts.toArray(), []) ?? [];
  const strategy =
    useLiveQuery(() => db.investmentStrategy.get('strategy'), []) ?? createEmptyStrategy();
  const assets = useLiveQuery(() => db.investmentAssets.toArray(), []) ?? [];
  const dividends = useLiveQuery(() => db.dividends.toArray(), []) ?? [];
  const currencies = useLiveQuery(() => db.currencies.toArray(), []) ?? [INITIAL_EUR_CURRENCY];
  const currencyPurchases = useLiveQuery(() => db.currencyPurchases.toArray(), []) ?? [];
  const travelGoals = useLiveQuery(() => db.travelGoals.toArray(), []) ?? [];
  const snapshots =
    useLiveQuery(() => db.backupSnapshots.orderBy('createdAt').reverse().toArray(), []) ?? [];

  const todayIso = getTodayIso();

  const overview = useMemo(
    () =>
      computeNextMonthOverview({
        accounts,
        cards,
        cardStatements,
        transactions,
        recurringRules,
        debts,
        todayIso,
      }),
    [accounts, cards, cardStatements, transactions, recurringRules, debts, todayIso],
  );

  const hasUserData =
    transactions.length > 0 ||
    recurringRules.length > 0 ||
    cards.length > 0 ||
    debts.length > 0 ||
    assets.length > 0 ||
    currencyPurchases.length > 0;

  function handleHomeQuickAction(
    action: 'new_tx' | 'cards' | 'boxes' | 'simulate_aporte' | 'backup',
  ) {
    if (action === 'new_tx') {
      setActiveTab('transactions');
      setTxSubTab('history');
      setOpenNewTxSignal((n) => n + 1);
    } else if (action === 'cards') {
      setActiveTab('transactions');
      setTxSubTab('cards');
    } else if (action === 'boxes' || action === 'backup') {
      setActiveTab('more');
    } else if (action === 'simulate_aporte') {
      setActiveTab('investments');
      setInvSubTab('strategy');
      setFocusContribSignal((n) => n + 1);
    }
  }

  if (!ready) {
    return (
      <div className="app-shell" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <span className="text-muted">Carregando seus dados locais...</span>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <Navigation activeTab={activeTab} onSelect={setActiveTab} />

      <main className="app-main">
        {activeTab === 'home' && (
          <HomePage
            overview={overview}
            settings={settings}
            hasUserData={hasUserData}
            onQuickAction={handleHomeQuickAction}
          />
        )}

        {activeTab === 'transactions' && (
          <TransactionsPage
            accounts={accounts}
            cards={cards}
            cardStatements={cardStatements}
            transactions={transactions}
            recurringRules={recurringRules}
            initialSubTab={txSubTab}
            openNewModalSignal={openNewTxSignal}
            onNotify={notify}
            onGoToCardsSetup={() => setActiveTab('more')}
          />
        )}

        {activeTab === 'investments' && (
          <InvestmentsPage
            settings={settings}
            strategy={strategy}
            assets={assets}
            dividends={dividends}
            currencies={currencies}
            currencyPurchases={currencyPurchases}
            travelGoals={travelGoals}
            initialSubTab={invSubTab}
            focusContributionSignal={focusContribSignal}
            onNotify={notify}
          />
        )}

        {activeTab === 'debts' && (
          <DebtsPage debts={debts} accounts={accounts} onNotify={notify} />
        )}

        {activeTab === 'more' && (
          <MorePage
            settings={settings}
            accounts={accounts}
            cards={cards}
            transactions={transactions}
            debts={debts}
            strategy={strategy}
            assets={assets}
            currencyPurchases={currencyPurchases}
            snapshots={snapshots}
            onNotify={notify}
          />
        )}
      </main>

      <Toast message={toastMsg} />
    </div>
  );
}
