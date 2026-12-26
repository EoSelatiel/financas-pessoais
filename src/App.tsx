import { useLiveQuery } from 'dexie-react-hooks';
import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HelpProvider } from './components/HelpTooltip';
import { Navigation, type NavTab } from './components/Navigation';
import { Toast } from './components/Toast';
import { runAssetUnificationMigration } from './db/actions';
import { db, checkNeedsWelcome, DEFAULT_SETTINGS, ensureInitialData, INITIAL_EUR_CURRENCY } from './db/database';
import { isAssetInPortfolio, isAssetObserving } from './domain/assetUnification';
import { DEFAULT_CHARTS_LAYOUT } from './domain/chartWidgets';
import { computeCurrencySummary } from './domain/currencies';
import { computeNextMonthOverview } from './domain/dashboard';
import { getDebtRemainingCents } from './domain/debts';
import { computeEmergencyFundSummary, createDefaultEmergencyFund } from './domain/emergencyFund';
import { computePortfolioComparison, createEmptyStrategy } from './domain/investments';
import { getTodayIso } from './domain/money';
import { createDefaultStockAssistantConfig } from './domain/stocks';
import { DEFAULT_THEME } from './domain/theme';
import { ChartsPage } from './pages/ChartsPage';
import { DebtsPage } from './pages/DebtsPage';
import { HomePage } from './pages/HomePage';
import { InvestmentsPage, type InvestmentsSubTab } from './pages/InvestmentsPage';
import { MorePage } from './pages/MorePage';
import { TransactionsPage, type TransactionsSubTab } from './pages/TransactionsPage';
import { WelcomePage } from './pages/WelcomePage';
import { usePwaUpdate } from './services/pwaUpdate';
import { applyThemeToDocument } from './services/themeRuntime';

export function App() {
  const [ready, setReady] = useState(false);
  const [showWelcome, setShowWelcome] = useState(false);
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [txSubTab, setTxSubTab] = useState<TransactionsSubTab>('history');
  const [openNewTxSignal, setOpenNewTxSignal] = useState(0);
  const [invSubTab, setInvSubTab] = useState<InvestmentsSubTab>('strategy');
  const [focusContribSignal, setFocusContribSignal] = useState(0);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const pwa = usePwaUpdate();

  useEffect(() => {
    void checkNeedsWelcome().then(async (needsWelcome) => {
      if (needsWelcome) {
        setShowWelcome(true);
      } else {
        await ensureInitialData();
        await runAssetUnificationMigration(db);
        setShowWelcome(false);
      }
      setReady(true);
    });
  }, []);

  const notify = useCallback((message: string) => {
    setToastMsg(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 3400);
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

  const activeTheme = settings.theme ?? DEFAULT_THEME;

  useEffect(() => {
    applyThemeToDocument(activeTheme);
  }, [activeTheme]);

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

  const helpEmergencyFund = settings.emergencyFund ?? createDefaultEmergencyFund();
  const helpEmergencySummary = useMemo(
    () =>
      computeEmergencyFundSummary(
        helpEmergencyFund,
        currencies,
        overview.totalSpendingCents,
        overview.categorySpending,
        todayIso,
        { transactions, recurringRules },
      ),
    [
      helpEmergencyFund,
      currencies,
      overview.totalSpendingCents,
      overview.categorySpending,
      todayIso,
      transactions,
      recurringRules,
    ],
  );
  const helpPortfolioComparison = useMemo(() => {
    const travelBrlCents = settings.includeTravelInStrategy
      ? currencies.reduce(
          (sum, c) => sum + computeCurrencySummary(c, currencyPurchases).currentValueBrlCents,
          0,
        )
      : 0;
    return computePortfolioComparison(strategy, assets, {
      include: settings.includeTravelInStrategy,
      bucketKey: settings.travelStrategyBucket,
      valueCents: travelBrlCents,
    });
  }, [
    strategy,
    assets,
    currencies,
    currencyPurchases,
    settings.includeTravelInStrategy,
    settings.travelStrategyBucket,
  ]);

  const helpEurSummary = useMemo(() => {
    const eur = currencies.find((c) => c.code === 'EUR');
    return eur ? computeCurrencySummary(eur, currencyPurchases) : null;
  }, [currencies, currencyPurchases]);

  const helpLiveData = useMemo(() => {
    const stockCfg = settings.stockAssistant ?? createDefaultStockAssistantConfig();
    const debtsOpenCents = debts
      .filter((d) => d.status !== 'paid' && d.status !== 'uncollectible')
      .reduce((sum, d) => sum + getDebtRemainingCents(d), 0);
    return {
      emergencyFund: helpEmergencyFund,
      emergencySummary: helpEmergencySummary,
      overview,
      portfolioComparison: helpPortfolioComparison,
      stockDefaultMinYield: stockCfg.defaultMinYieldPercent,
      stockWeights: stockCfg.weights,
      hasBrapiToken: Boolean(settings.brapiToken?.trim()),
      portfolioAssetsCount: assets.filter(isAssetInPortfolio).length,
      watchingAssetsCount: assets.filter(isAssetObserving).length,
      debtsOpenCents,
      debtsCount: debts.length,
      eurSummary: helpEurSummary,
    };
  }, [
    helpEmergencyFund,
    helpEmergencySummary,
    overview,
    helpPortfolioComparison,
    settings.stockAssistant,
    settings.brapiToken,
    assets,
    debts,
    helpEurSummary,
  ]);

  const hasUserData =
    transactions.length > 0 ||
    recurringRules.length > 0 ||
    cards.length > 0 ||
    debts.length > 0 ||
    assets.length > 0 ||
    currencyPurchases.length > 0;

  function handleSelectTab(tab: NavTab) {
    setActiveTab(tab);
  }

  function handleHomeQuickAction(
    action: 'new_tx' | 'cards' | 'boxes' | 'simulate_aporte' | 'backup' | 'charts' | 'fixed',
  ) {
    if (action === 'charts') {
      setActiveTab('charts');
    } else if (action === 'fixed') {
      setActiveTab('transactions');
      setTxSubTab('recurring');
    } else if (action === 'new_tx') {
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

  async function handleManualCheckUpdate() {
    const found = await pwa.checkForUpdates();
    if (found || pwa.needRefresh) {
      notify('Nova versão disponível! Toque em "Atualizar agora" no topo.');
    } else {
      notify('Você já está na versão mais recente disponível neste aparelho.');
    }
  }

  if (!ready) {
    return (
      <div className="app-shell" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <span className="text-muted">Carregando seus dados locais...</span>
      </div>
    );
  }

  if (showWelcome) {
    return (
      <>
        <WelcomePage
          onEnterApp={(msg) => {
            setShowWelcome(false);
            setActiveTab('home');
            if (msg) notify(msg);
          }}
        />
        <Toast message={toastMsg} />
      </>
    );
  }

  return (
    <HelpProvider settings={settings.helpTooltips} liveData={helpLiveData}>
    <div className="app-shell">
      <Navigation activeTab={activeTab} onSelect={handleSelectTab} />

      <main className="app-main">
        {pwa.needRefresh && (
          <div className="update-banner" role="status" aria-live="polite">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <RefreshCw size={16} className="text-positive" />
              <span style={{ fontSize: 13 }}>
                <strong>Atualização disponível!</strong> Uma nova versão do app está pronta.
              </span>
            </div>
            <div className="row-wrap">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void pwa.applyUpdate()}
              >
                Atualizar agora
              </button>
              <button type="button" className="btn btn-sm" onClick={pwa.dismissUpdate}>
                Depois
              </button>
            </div>
          </div>
        )}

        {activeTab === 'home' && (
          <HomePage
            overview={overview}
            settings={settings}
            theme={activeTheme}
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
            onConsumeNewModalSignal={() => setOpenNewTxSignal(0)}
            onNotify={notify}
            onGoToCardsSetup={() => setActiveTab('more')}
          />
        )}

        {activeTab === 'charts' && (
          <ChartsPage
            accounts={accounts}
            cards={cards}
            cardStatements={cardStatements}
            transactions={transactions}
            recurringRules={recurringRules}
            assets={assets}
            strategy={strategy}
            dividends={dividends}
            layout={settings.chartsLayout ?? DEFAULT_CHARTS_LAYOUT}
            theme={activeTheme}
            onNotify={notify}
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
            monthlyExpenseBrlCents={overview.totalSpendingCents}
            categorySpending={overview.categorySpending}
            transactions={transactions}
            recurringRules={recurringRules}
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
            activeTheme={activeTheme}
            accounts={accounts}
            cards={cards}
            transactions={transactions}
            debts={debts}
            strategy={strategy}
            assets={assets}
            dividends={dividends}
            currencyPurchases={currencyPurchases}
            checkingUpdate={pwa.checking}
            onCheckUpdate={handleManualCheckUpdate}
            onAfterClearAll={() => setShowWelcome(true)}
            onNotify={notify}
          />
        )}
      </main>

      <Toast message={toastMsg} />
    </div>
    </HelpProvider>
  );
}
