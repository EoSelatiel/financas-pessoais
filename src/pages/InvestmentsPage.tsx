import {
  AlertTriangle,
  CheckCircle2,
  Coins,
  Compass,
  Info,
  Plane,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { CapsuleBarChart } from '../components/CapsuleBarChart';
import { GradientProgressBar } from '../components/GradientProgressBar';
import { Modal } from '../components/Modal';
import { SwitchRow } from '../components/Toast';
import {
  deleteCurrencyPurchase,
  deleteDividend,
  deleteInvestmentAsset,
  deleteTravelGoal,
  saveCurrencyConfig,
  saveCurrencyPurchase,
  saveDividend,
  saveInvestmentAsset,
  saveInvestmentStrategy,
  saveInvestorProfileResult,
  saveStrategyMetadataOnly,
  saveTravelGoal,
  updateCurrencyRate,
  updateSettings,
} from '../db/actions';
import { computeCurrencySummary, computeTravelGoalProgress } from '../domain/currencies';
import {
  BUCKET_COLORS,
  BUCKET_ORDER,
  computeMonthlyDividends,
  computePortfolioComparison,
  evaluateInvestorProfile,
  INVESTOR_PROFILE_QUESTIONS,
  simulateContributionWithoutSelling,
  validateStrategyTargets,
} from '../domain/investments';
import {
  formatBRL,
  formatCentsForInput,
  formatCurrency,
  formatDateBR,
  formatMonthShort,
  formatPercent,
  formatRate,
  formatRateForInput,
  getTodayIso,
  parseMoneyInputToCents,
  parseRateInputToMicros,
} from '../domain/money';
import { fetchExchangeRateToBRL } from '../services/exchangeRate';
import {
  DEFAULT_ASSET_TYPES,
  type AppSettings,
  type BucketKey,
  type CurrencyConfig,
  type CurrencyPurchase,
  type DividendRecord,
  type InvestmentAsset,
  type InvestmentStrategy,
  type StrategyBucket,
  type TravelGoal,
} from '../domain/types';

export type InvestmentsSubTab = 'strategy' | 'dividends' | 'currencies' | 'profile';

interface InvestmentsPageProps {
  settings: AppSettings;
  strategy: InvestmentStrategy;
  assets: InvestmentAsset[];
  dividends: DividendRecord[];
  currencies: CurrencyConfig[];
  currencyPurchases: CurrencyPurchase[];
  travelGoals: TravelGoal[];
  initialSubTab?: InvestmentsSubTab;
  focusContributionSignal?: number;
  onNotify: (msg: string) => void;
}

function parsePercentField(raw: string): number | null {
  const trimmed = raw.trim().replace('%', '').replace(',', '.');
  if (trimmed === '') return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return null;
  return num;
}

function formatPercentField(val: number | null): string {
  if (val === null || Number.isNaN(val)) return '';
  return Number.isInteger(val) ? String(val) : String(val).replace('.', ',');
}

export function InvestmentsPage({
  settings,
  strategy,
  assets,
  dividends,
  currencies,
  currencyPurchases,
  travelGoals,
  initialSubTab = 'strategy',
  focusContributionSignal = 0,
  onNotify,
}: InvestmentsPageProps) {
  const [subTab, setSubTab] = useState<InvestmentsSubTab>(initialSubTab);

  // Rascunho editável das 3 faixas (sem modelos prontos e começando vazias)
  const [draftBuckets, setDraftBuckets] = useState<StrategyBucket[]>(strategy.buckets);
  const [draftPercentInputs, setDraftPercentInputs] = useState<Record<BucketKey, string>>(() => ({
    conservative: formatPercentField(
      strategy.buckets.find((b) => b.key === 'conservative')?.targetPercent ?? null,
    ),
    moderate: formatPercentField(
      strategy.buckets.find((b) => b.key === 'moderate')?.targetPercent ?? null,
    ),
    risk: formatPercentField(strategy.buckets.find((b) => b.key === 'risk')?.targetPercent ?? null),
  }));

  useEffect(() => {
    setDraftBuckets(strategy.buckets);
    setDraftPercentInputs({
      conservative: formatPercentField(
        strategy.buckets.find((b) => b.key === 'conservative')?.targetPercent ?? null,
      ),
      moderate: formatPercentField(
        strategy.buckets.find((b) => b.key === 'moderate')?.targetPercent ?? null,
      ),
      risk: formatPercentField(strategy.buckets.find((b) => b.key === 'risk')?.targetPercent ?? null),
    });
  }, [strategy]);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (focusContributionSignal > 0) {
      setSubTab('strategy');
      setTimeout(() => {
        document.getElementById('simulador-aporte')?.scrollIntoView({ behavior: 'smooth' });
      }, 100);
    }
  }, [focusContributionSignal]);

  // Simulador de aporte
  const [contributionInput, setContributionInput] = useState('');

  // Modal de ativo manual
  const [assetModalOpen, setAssetModalOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<InvestmentAsset | null>(null);
  const [assetBucket, setAssetBucket] = useState<BucketKey>('conservative');
  const [assetName, setAssetName] = useState('');
  const [assetType, setAssetType] = useState<string>(DEFAULT_ASSET_TYPES[0]);
  const [assetValue, setAssetValue] = useState('');
  const [assetNotes, setAssetNotes] = useState('');

  // Dividendos
  const [divModalOpen, setDivModalOpen] = useState(false);
  const [divAssetName, setDivAssetName] = useState('');
  const [divDate, setDivDate] = useState(getTodayIso());
  const [divAmount, setDivAmount] = useState('');
  const [divNotes, setDivNotes] = useState('');

  // Moedas e viagem
  const [selectedCode, setSelectedCode] = useState('EUR');
  const [fetchingRate, setFetchingRate] = useState(false);
  const [rateModalOpen, setRateModalOpen] = useState(false);
  const [manualRateInput, setManualRateInput] = useState('');
  const [manualRateDate, setManualRateDate] = useState(getTodayIso());

  const [addCurrencyOpen, setAddCurrencyOpen] = useState(false);
  const [newCurrCode, setNewCurrCode] = useState('');
  const [newCurrName, setNewCurrName] = useState('');
  const [newCurrSymbol, setNewCurrSymbol] = useState('$');

  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [purchDate, setPurchDate] = useState(getTodayIso());
  const [purchForeign, setPurchForeign] = useState('');
  const [purchRate, setPurchRate] = useState('');
  const [purchIof, setPurchIof] = useState('');
  const [purchSpread, setPurchSpread] = useState('');
  const [purchLocation, setPurchLocation] = useState('');
  const [purchNotes, setPurchNotes] = useState('');

  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [goalName, setGoalName] = useState('');
  const [goalAmount, setGoalAmount] = useState('');
  const [goalDate, setGoalDate] = useState('');

  // Questionário orientativo
  const [answers, setAnswers] = useState<Record<string, number>>({});

  // Resumo total das moedas (para inclusão opcional na estratégia)
  const allCurrencySummaries = useMemo(
    () => currencies.map((c) => computeCurrencySummary(c, currencyPurchases)),
    [currencies, currencyPurchases],
  );
  const totalTravelValueBrlCents = useMemo(
    () => allCurrencySummaries.reduce((sum, s) => sum + s.currentValueBrlCents, 0),
    [allCurrencySummaries],
  );

  // Estratégia ao vivo (recalcula a cada alteração do usuário)
  const liveStrategy: InvestmentStrategy = useMemo(
    () => ({
      id: 'strategy',
      buckets: draftBuckets,
      updatedAt: strategy.updatedAt,
    }),
    [draftBuckets, strategy.updatedAt],
  );

  const strategyValidation = useMemo(
    () => validateStrategyTargets(draftBuckets),
    [draftBuckets],
  );

  const portfolioComparison = useMemo(
    () =>
      computePortfolioComparison(liveStrategy, assets, {
        include: settings.includeTravelInStrategy,
        bucketKey: settings.travelStrategyBucket,
        valueCents: totalTravelValueBrlCents,
      }),
    [liveStrategy, assets, settings.includeTravelInStrategy, settings.travelStrategyBucket, totalTravelValueBrlCents],
  );

  const contributionSimulation = useMemo(
    () =>
      simulateContributionWithoutSelling(
        portfolioComparison,
        parseMoneyInputToCents(contributionInput),
      ),
    [portfolioComparison, contributionInput],
  );

  const monthlyDividends = useMemo(() => computeMonthlyDividends(dividends), [dividends]);
  const maxDividendMonth = Math.max(1, ...monthlyDividends.map((m) => m.totalCents));

  const selectedCurrency =
    currencies.find((c) => c.code === selectedCode) ?? currencies[0] ?? null;
  const selectedCurrencySummary = useMemo(
    () =>
      selectedCurrency ? computeCurrencySummary(selectedCurrency, currencyPurchases) : null,
    [selectedCurrency, currencyPurchases],
  );
  const selectedCurrencyGoals = useMemo(
    () =>
      selectedCurrency
        ? travelGoals.filter((g) => g.currencyCode === selectedCurrency.code)
        : [],
    [travelGoals, selectedCurrency],
  );
  const selectedCurrencyPurchases = useMemo(
    () =>
      selectedCurrency
        ? currencyPurchases
            .filter((p) => p.currencyCode === selectedCurrency.code)
            .sort((a, b) => b.date.localeCompare(a.date))
        : [],
    [currencyPurchases, selectedCurrency],
  );

  function updateBucketField(key: BucketKey, field: 'name' | 'description', value: string) {
    setDraftBuckets((prev) =>
      prev.map((b) => (b.key === key ? { ...b, [field]: value } : b)),
    );
  }

  function updateBucketPercent(key: BucketKey, raw: string) {
    setDraftPercentInputs((prev) => ({ ...prev, [key]: raw }));
    const parsed = parsePercentField(raw);
    setDraftBuckets((prev) =>
      prev.map((b) => (b.key === key ? { ...b, targetPercent: parsed } : b)),
    );
  }

  async function handleSaveStrategy() {
    if (!strategyValidation.isValid) {
      onNotify(strategyValidation.statusText);
      return;
    }
    await saveInvestmentStrategy(liveStrategy);
    onNotify('Estratégia salva com sucesso.');
  }

  async function handleSaveBucketMetaBlur() {
    if (strategyValidation.isValid) return;
    // Persiste nomes/descrições mesmo enquanto os percentuais ainda estão em branco
    await saveStrategyMetadataOnly(draftBuckets);
  }

  function openCreateAsset(bucketKey: BucketKey) {
    setEditingAsset(null);
    setAssetBucket(bucketKey);
    setAssetName('');
    setAssetType(DEFAULT_ASSET_TYPES[0]);
    setAssetValue('');
    setAssetNotes('');
    setAssetModalOpen(true);
  }

  function openEditAsset(asset: InvestmentAsset) {
    setEditingAsset(asset);
    setAssetBucket(asset.bucketKey);
    setAssetName(asset.name);
    setAssetType(asset.assetType);
    setAssetValue(formatCentsForInput(asset.valueCents));
    setAssetNotes(asset.notes ?? '');
    setAssetModalOpen(true);
  }

  async function handleSaveAsset(e: React.FormEvent) {
    e.preventDefault();
    if (!assetName.trim()) return;
    await saveInvestmentAsset({
      id: editingAsset?.id,
      bucketKey: assetBucket,
      name: assetName,
      assetType,
      valueCents: parseMoneyInputToCents(assetValue),
      notes: assetNotes,
    });
    setAssetModalOpen(false);
    onNotify(editingAsset ? 'Ativo atualizado.' : 'Ativo adicionado à carteira.');
  }

  async function handleSaveDividend(e: React.FormEvent) {
    e.preventDefault();
    const amountCents = parseMoneyInputToCents(divAmount);
    if (!divAssetName.trim() || amountCents <= 0) {
      onNotify('Informe o ativo e o valor recebido.');
      return;
    }
    await saveDividend({
      assetName: divAssetName,
      date: divDate,
      amountCents,
      notes: divNotes,
    });
    setDivModalOpen(false);
    setDivAssetName('');
    setDivAmount('');
    setDivNotes('');
    onNotify('Dividendo registrado.');
  }

  async function handleFetchOnlineRate() {
    if (!selectedCurrency) return;
    setFetchingRate(true);
    try {
      const live = await fetchExchangeRateToBRL(selectedCurrency.code);
      await updateCurrencyRate(selectedCurrency.code, live.rateMicros, live.rateDate, 'api');
      onNotify(`Cotação atualizada (${live.provider}): ${formatRate(live.rateMicros)}`);
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : 'Offline — mantendo a última cotação salva.',
      );
    } finally {
      setFetchingRate(false);
    }
  }

  async function handleSaveManualRate(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCurrency) return;
    const micros = parseRateInputToMicros(manualRateInput);
    if (micros <= 0) {
      onNotify('Informe uma cotação válida (ex.: 6,15).');
      return;
    }
    await updateCurrencyRate(selectedCurrency.code, micros, manualRateDate, 'manual');
    setRateModalOpen(false);
    onNotify('Cotação manual salva.');
  }

  async function handleAddCurrency(e: React.FormEvent) {
    e.preventDefault();
    const code = newCurrCode.trim().toUpperCase();
    if (code.length < 3 || !newCurrName.trim()) {
      onNotify('Informe código (ex.: USD) e nome da moeda.');
      return;
    }
    await saveCurrencyConfig({
      code,
      name: newCurrName,
      symbol: newCurrSymbol.trim() || code,
      currentRateMicros: 0,
      rateDate: null,
      rateSource: 'manual',
    });
    setSelectedCode(code);
    setAddCurrencyOpen(false);
    setNewCurrCode('');
    setNewCurrName('');
    onNotify(`Moeda ${code} adicionada.`);
  }

  async function handleSavePurchase(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCurrency) return;
    const foreignCents = parseMoneyInputToCents(purchForeign);
    const rateMicros = parseRateInputToMicros(purchRate);
    if (foreignCents <= 0 || rateMicros <= 0) {
      onNotify('Informe a quantidade e a cotação paga.');
      return;
    }
    await saveCurrencyPurchase({
      currencyCode: selectedCurrency.code,
      date: purchDate,
      foreignCents,
      rateMicros,
      iofCents: parseMoneyInputToCents(purchIof),
      spreadCents: parseMoneyInputToCents(purchSpread),
      storageLocation: purchLocation || 'Não informado',
      notes: purchNotes,
    });
    setPurchaseModalOpen(false);
    setPurchForeign('');
    setPurchRate('');
    setPurchIof('');
    setPurchSpread('');
    setPurchNotes('');
    onNotify('Compra de moeda registrada.');
  }

  async function handleSaveGoal(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCurrency) return;
    const targetForeignCents = parseMoneyInputToCents(goalAmount);
    if (!goalName.trim() || targetForeignCents <= 0 || !goalDate) {
      onNotify('Preencha nome, valor e data desejada da meta.');
      return;
    }
    await saveTravelGoal({
      currencyCode: selectedCurrency.code,
      name: goalName,
      targetForeignCents,
      targetDate: goalDate,
    });
    setGoalModalOpen(false);
    setGoalName('');
    setGoalAmount('');
    setGoalDate('');
    onNotify('Meta de viagem salva.');
  }

  async function handleSubmitProfile(e: React.FormEvent) {
    e.preventDefault();
    const scoreList = INVESTOR_PROFILE_QUESTIONS.map((q) => answers[q.id]);
    if (scoreList.some((v) => v === undefined)) {
      onNotify('Responda todas as 5 perguntas.');
      return;
    }
    const result = evaluateInvestorProfile(scoreList);
    await saveInvestorProfileResult(result);
    onNotify('Perfil orientativo salvo.');
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <header className="page-header">
        <div>
          <span className="card-label">Estratégia pessoal, dividendos e moedas</span>
          <h1>Investimentos</h1>
        </div>
        <div style={{ textAlign: 'right' }}>
          <span className="card-label">
            Total na carteira {settings.includeTravelInStrategy ? '(c/ moedas)' : '(s/ moedas)'}
          </span>
          <div className="metric-value font-mono-num">{formatBRL(portfolioComparison.totalCents)}</div>
        </div>
      </header>

      <div className="subtabs" role="tablist">
        <button
          type="button"
          className={`subtab-btn ${subTab === 'strategy' ? 'active' : ''}`}
          onClick={() => setSubTab('strategy')}
        >
          Carteira & Estratégia
        </button>
        <button
          type="button"
          className={`subtab-btn ${subTab === 'dividends' ? 'active' : ''}`}
          onClick={() => setSubTab('dividends')}
        >
          Dividendos
        </button>
        <button
          type="button"
          className={`subtab-btn ${subTab === 'currencies' ? 'active' : ''}`}
          onClick={() => setSubTab('currencies')}
        >
          Moedas
        </button>
        <button
          type="button"
          className={`subtab-btn ${subTab === 'profile' ? 'active' : ''}`}
          onClick={() => setSubTab('profile')}
        >
          Perfil
        </button>
      </div>

      {/* ================= CARTEIRA & ESTRATÉGIA ================= */}
      {subTab === 'strategy' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Definição das 3 faixas 100% pelo usuário (sem presets) */}
          <section className="card">
            <div className="card-header" style={{ flexWrap: 'wrap' }}>
              <div>
                <h2 className="card-title">Sua estratégia em 3 faixas</h2>
                <span className="card-label">
                  Defina você mesmo os percentuais de 0% a 100% (a soma precisa fechar 100%).
                </span>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!strategyValidation.isValid}
                onClick={handleSaveStrategy}
              >
                <CheckCircle2 size={15} />
                <span>Salvar estratégia</span>
              </button>
            </div>

            <div className="grid-3">
              {BUCKET_ORDER.map((key) => {
                const bucket = draftBuckets.find((b) => b.key === key)!;
                const color = BUCKET_COLORS[key];
                return (
                  <div
                    key={key}
                    className="card card-compact"
                    style={{
                      background: 'var(--surface-2)',
                      boxShadow: 'none',
                      borderTop: `3px solid ${color}`,
                    }}
                  >
                    <div className="form-stack" style={{ gap: 8 }}>
                      <div className="field">
                        <label>Nome da faixa</label>
                        <input
                          className="input"
                          value={bucket.name}
                          onChange={(e) => updateBucketField(key, 'name', e.target.value)}
                          onBlur={handleSaveBucketMetaBlur}
                        />
                      </div>
                      <div className="field">
                        <label>Alvo (%)</label>
                        <input
                          className="input input-money"
                          inputMode="decimal"
                          placeholder="0 a 100"
                          value={draftPercentInputs[key]}
                          onChange={(e) => updateBucketPercent(key, e.target.value)}
                          aria-label={`Percentual alvo ${bucket.name}`}
                        />
                      </div>
                      <div className="field">
                        <label>Descrição (opcional)</label>
                        <input
                          className="input"
                          placeholder="Ex.: liquidez, longo prazo..."
                          value={bucket.description}
                          onChange={(e) => updateBucketField(key, 'description', e.target.value)}
                          onBlur={handleSaveBucketMetaBlur}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div
              className={`alert mt-2 ${
                strategyValidation.isValid
                  ? 'alert-success'
                  : strategyValidation.hasOutOfRange || strategyValidation.remainingTo100 < 0
                    ? 'alert-danger'
                    : 'alert-warning'
              }`}
              role="status"
            >
              {strategyValidation.isValid ? <CheckCircle2 size={17} /> : <Info size={17} />}
              <span>
                <strong>Soma atual: {formatPercent(strategyValidation.sum, strategyValidation.sum % 1 === 0 ? 0 : 1)}</strong>{' '}
                — {strategyValidation.statusText}
              </span>
            </div>
          </section>

          {/* Gráfico Estratégia vs. Carteira Real */}
          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Estratégia vs. Carteira Real</h2>
                <span className="card-label">
                  Recalculado automaticamente a cada alteração • linha branca indica o % alvo
                </span>
              </div>
              {settings.includeTravelInStrategy && (
                <span className="badge badge-lilac">
                  Inclui moedas ({formatBRL(totalTravelValueBrlCents)})
                </span>
              )}
            </div>

            {!portfolioComparison.isStrategyValid ? (
              <div className="alert alert-warning">
                <Info size={16} />
                <span>
                  Preencha as 3 faixas acima somando 100% para comparar o real com a sua estratégia.
                </span>
              </div>
            ) : (
              <div className="form-stack">
                {portfolioComparison.rows.map((row) => (
                  <div
                    key={row.key}
                    className="card card-compact"
                    style={{ background: 'var(--surface-2)', boxShadow: 'none' }}
                  >
                    <div className="row-between">
                      <div>
                        <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span className="legend-dot" style={{ backgroundColor: row.color }} />
                          {row.name}
                        </strong>
                        {row.description && (
                          <div className="text-xs text-muted">{row.description}</div>
                        )}
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <strong className="font-mono-num">{formatBRL(row.currentCents)}</strong>
                        <div className="text-xs text-muted font-mono-num">
                          Atual: <strong>{formatPercent(row.currentPercent)}</strong> • Alvo:{' '}
                          <strong>{formatPercent(row.targetPercent, 0)}</strong>
                        </div>
                      </div>
                    </div>

                    <div className="compare-track mt-2">
                      <div
                        className="compare-fill"
                        style={{
                          width: `${Math.min(100, row.currentPercent)}%`,
                          backgroundColor: row.color,
                        }}
                      />
                      <div
                        className="compare-target-pin"
                        style={{ left: `${Math.min(100, Math.max(0, row.targetPercent))}%` }}
                        title={`Alvo: ${row.targetPercent}%`}
                      />
                    </div>

                    <div className="row-between text-xs mt-1">
                      <span className="text-muted">
                        Meta em R$: {formatBRL(row.targetCents)}
                      </span>
                      <span
                        className={`font-mono-num ${
                          row.diffCents > 0
                            ? 'text-warning'
                            : row.diffCents < 0
                              ? 'text-positive'
                              : 'text-muted'
                        }`}
                      >
                        {row.diffCents === 0
                          ? 'Alinhada'
                          : row.diffCents > 0
                            ? `Acima em +${formatBRL(row.diffCents)}`
                            : `Faltam ${formatBRL(Math.abs(row.diffCents))}`}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Simulador de Aporte sem Vender */}
          <section className="card" id="simulador-aporte">
            <div className="card-header">
              <div>
                <h2 className="card-title">Simulador de Aporte sem Vender</h2>
                <span className="card-label">
                  Distribui o valor apenas nas faixas abaixo do alvo (nunca sugere valores negativos).
                </span>
              </div>
            </div>

            {!contributionSimulation.canSimulate ? (
              <div className="empty-state">
                Defina uma estratégia válida (soma = 100%) para simular aportes.
              </div>
            ) : (
              <div className="form-stack">
                <div className="field" style={{ maxWidth: 280 }}>
                  <label>Quanto você vai aportar agora? (R$)</label>
                  <input
                    className="input input-money"
                    inputMode="decimal"
                    placeholder="Ex.: 1000,00"
                    value={contributionInput}
                    onChange={(e) => setContributionInput(e.target.value)}
                  />
                </div>

                {contributionSimulation.zeroTargetNotices.map((notice) => (
                  <div key={notice.key} className="alert alert-warning">
                    <AlertTriangle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>{notice.message}</span>
                  </div>
                ))}

                {contributionSimulation.alignmentMessage && (
                  <div
                    className={`alert ${
                      contributionSimulation.insufficientToAlign ? 'alert-lilac' : 'alert-success'
                    }`}
                  >
                    <Info size={17} style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>
                      {contributionSimulation.alignmentMessage}
                      {contributionSimulation.insufficientToAlign &&
                      contributionSimulation.minContributionToAlignCents !== null &&
                      contributionSimulation.contributionCents > 0 ? (
                        <>
                          {' '}
                          Para alinhar tudo sem vender, o aporte aproximado seria de{' '}
                          <strong className="font-mono-num">
                            {formatBRL(contributionSimulation.minContributionToAlignCents)}
                          </strong>
                          .
                        </>
                      ) : null}
                    </span>
                  </div>
                )}

                <div className="list-stack">
                  {contributionSimulation.rows.map((row) => (
                    <div key={row.key} className="list-item">
                      <div className="list-item-main">
                        <div className="list-item-title">
                          <span className="legend-dot" style={{ backgroundColor: row.color }} />
                          <span>{row.name}</span>
                          <span className="badge">Alvo {formatPercent(row.targetPercent, 0)}</span>
                        </div>
                        <div className="list-item-meta font-mono-num">
                          Antes: {formatPercent(row.currentPercent)} ({formatBRL(row.currentCents)}) → Depois:{' '}
                          <strong>{formatPercent(row.afterPercent)}</strong> ({formatBRL(row.afterCents)})
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <span className="card-label">Aportar</span>
                        <strong
                          className={`metric-value-sm font-mono-num ${
                            row.suggestedCents > 0 ? 'text-positive' : 'text-muted'
                          }`}
                        >
                          {formatBRL(row.suggestedCents)}
                        </strong>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Cadastro manual de ativos por faixa */}
          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Ativos da carteira (valores manuais)</h2>
                <span className="card-label">CDB, Tesouro, FIIs, Ações, ETFs, Bitcoin etc.</span>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => openCreateAsset('conservative')}
              >
                <Plus size={15} /> Novo ativo
              </button>
            </div>

            <div className="grid-3">
              {BUCKET_ORDER.map((key) => {
                const bucket = draftBuckets.find((b) => b.key === key)!;
                const bucketAssets = assets.filter((a) => a.bucketKey === key);
                const bucketSum = bucketAssets.reduce((s, a) => s + a.valueCents, 0);
                return (
                  <div
                    key={key}
                    className="card card-compact"
                    style={{ background: 'var(--surface-2)', boxShadow: 'none' }}
                  >
                    <div className="row-between mb-2">
                      <div>
                        <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span className="legend-dot" style={{ backgroundColor: BUCKET_COLORS[key] }} />
                          {bucket.name}
                        </strong>
                        <span className="text-xs text-muted font-mono-num">
                          {formatBRL(bucketSum)}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 28, height: 28 }}
                        onClick={() => openCreateAsset(key)}
                        aria-label={`Adicionar ativo em ${bucket.name}`}
                      >
                        <Plus size={14} />
                      </button>
                    </div>
                    {bucketAssets.length === 0 ? (
                      <div className="text-xs text-muted">Nenhum ativo nesta faixa.</div>
                    ) : (
                      <div className="list-stack" style={{ gap: 6 }}>
                        {bucketAssets.map((a) => (
                          <div
                            key={a.id}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 8,
                              padding: '8px 10px',
                              borderRadius: 12,
                              background: 'var(--bg-elevated)',
                            }}
                          >
                            <div
                              style={{ minWidth: 0, cursor: 'pointer' }}
                              onClick={() => openEditAsset(a)}
                            >
                              <div style={{ fontSize: 13, fontWeight: 600 }}>{a.name}</div>
                              <div className="text-xs text-muted">{a.assetType}</div>
                            </div>
                            <div className="row-wrap" style={{ gap: 6, flexWrap: 'nowrap' }}>
                              <strong className="text-xs font-mono-num">
                                {formatBRL(a.valueCents)}
                              </strong>
                              <button
                                type="button"
                                className="icon-btn"
                                style={{ width: 24, height: 24 }}
                                onClick={async () => {
                                  if (window.confirm(`Remover "${a.name}"?`)) {
                                    await deleteInvestmentAsset(a.id);
                                    onNotify('Ativo removido.');
                                  }
                                }}
                                aria-label="Remover ativo"
                              >
                                <Trash2 size={12} className="text-danger" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* ================= DIVIDENDOS ================= */}
      {subTab === 'dividends' && (
        <div className="grid-split">
          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Dividendos por mês</h2>
                <span className="card-label">Total histórico recebido</span>
              </div>
              <span className="badge badge-green font-mono-num">
                {formatBRL(dividends.reduce((s, d) => s + d.amountCents, 0))}
              </span>
            </div>
            <CapsuleBarChart
              items={monthlyDividends.slice(-6).map((m) => ({
                label: formatMonthShort(m.month),
                valueLabel: formatBRL(m.totalCents),
                percent: Math.round((m.totalCents / maxDividendMonth) * 100),
                color: '#D5EBC8',
              }))}
              showLegend={false}
              emptyText="Registre seus dividendos para acompanhar a evolução mensal."
            />
          </section>

          <section className="card">
            <div className="card-header">
              <h2 className="card-title">Registros de proventos</h2>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setDivModalOpen(true)}
              >
                <Plus size={15} /> Registrar
              </button>
            </div>
            {dividends.length === 0 ? (
              <div className="empty-state">Nenhum dividendo registrado ainda.</div>
            ) : (
              <div className="list-stack">
                {[...dividends]
                  .sort((a, b) => b.date.localeCompare(a.date))
                  .map((div) => (
                    <div key={div.id} className="list-item">
                      <div className="list-item-main">
                        <div className="list-item-title">{div.assetName}</div>
                        <div className="list-item-meta">
                          {formatDateBR(div.date)}
                          {div.notes ? ` • ${div.notes}` : ''}
                        </div>
                      </div>
                      <div className="list-item-end">
                        <strong className="font-mono-num text-positive">
                          {formatBRL(div.amountCents)}
                        </strong>
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 28, height: 28 }}
                          onClick={async () => {
                            await deleteDividend(div.id);
                            onNotify('Dividendo excluído.');
                          }}
                        >
                          <Trash2 size={13} className="text-danger" />
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ================= MOEDAS E VIAGEM ================= */}
      {subTab === 'currencies' && selectedCurrency && selectedCurrencySummary && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section className="card">
            <div className="row-between">
              <div className="row-wrap">
                {currencies.map((c) => (
                  <button
                    key={c.code}
                    type="button"
                    className={`btn btn-sm ${selectedCurrency.code === c.code ? 'btn-primary' : ''}`}
                    onClick={() => setSelectedCode(c.code)}
                  >
                    <Coins size={14} />
                    <span>
                      {c.code} ({c.symbol})
                    </span>
                  </button>
                ))}
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setAddCurrencyOpen(true)}
                >
                  <Plus size={14} /> Adicionar moeda
                </button>
              </div>
              <div className="row-wrap">
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={fetchingRate}
                  onClick={handleFetchOnlineRate}
                >
                  <RefreshCw size={14} />
                  <span>{fetchingRate ? 'Buscando...' : 'Atualizar cotação'}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setManualRateInput(formatRateForInput(selectedCurrency.currentRateMicros));
                    setManualRateDate(selectedCurrency.rateDate ?? getTodayIso());
                    setRateModalOpen(true);
                  }}
                >
                  Editar manual
                </button>
              </div>
            </div>

            <div className="text-xs text-muted mt-2">
              Cotação atual ({selectedCurrency.code}):{' '}
              <strong style={{ color: 'var(--text)' }}>
                {formatRate(selectedCurrency.currentRateMicros)}
              </strong>{' '}
              {selectedCurrency.rateDate
                ? `• data: ${formatDateBR(selectedCurrency.rateDate)} (${
                    selectedCurrency.rateSource === 'api' ? 'online' : 'manual'
                  })`
                : '• nenhuma cotação salva ainda (clique em Atualizar ou Editar manual)'}
            </div>

            <div className="grid-4 mt-3">
              <div className="card card-compact" style={{ background: 'var(--surface-2)', boxShadow: 'none' }}>
                <span className="card-label">Total em {selectedCurrency.code}</span>
                <div className="metric-value font-mono-num" style={{ marginTop: 4 }}>
                  {formatCurrency(selectedCurrencySummary.totalForeignCents, selectedCurrency.symbol)}
                </div>
              </div>
              <div className="card card-compact" style={{ background: 'var(--surface-2)', boxShadow: 'none' }}>
                <span className="card-label">Custo total (c/ IOF e spread)</span>
                <div className="metric-value font-mono-num" style={{ marginTop: 4 }}>
                  {formatBRL(selectedCurrencySummary.totalCostBrlCents)}
                </div>
              </div>
              <div className="card card-compact" style={{ background: 'var(--surface-2)', boxShadow: 'none' }}>
                <span className="card-label">Preço médio efetivo</span>
                <div className="metric-value font-mono-num" style={{ marginTop: 4 }}>
                  {formatRate(selectedCurrencySummary.averageRateMicros)}
                </div>
              </div>
              <div className="card card-compact" style={{ background: 'var(--surface-2)', boxShadow: 'none' }}>
                <span className="card-label">Valor atual em R$</span>
                <div className="metric-value font-mono-num" style={{ marginTop: 4 }}>
                  {formatBRL(selectedCurrencySummary.currentValueBrlCents)}
                </div>
                {selectedCurrencySummary.totalCostBrlCents > 0 && (
                  <div
                    className={`text-xs font-mono-num ${
                      selectedCurrencySummary.gainLossCents >= 0 ? 'text-positive' : 'text-danger'
                    }`}
                  >
                    {selectedCurrencySummary.gainLossCents >= 0 ? '+' : ''}
                    {formatBRL(selectedCurrencySummary.gainLossCents)} (
                    {formatPercent(selectedCurrencySummary.gainLossPercent)})
                  </div>
                )}
              </div>
            </div>

            <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
              <SwitchRow
                label="Incluir moedas / viagem na estratégia de investimentos"
                description="Por padrão fica fora do cálculo das 3 faixas."
                checked={settings.includeTravelInStrategy}
                onChange={async (checked) => {
                  await updateSettings({ includeTravelInStrategy: checked });
                  onNotify(
                    checked
                      ? 'Moedas incluídas no cálculo da estratégia.'
                      : 'Moedas mantidas fora da estratégia.',
                  );
                }}
                extra={
                  <div className="field mt-1" style={{ maxWidth: 240 }}>
                    <label>Somar em qual faixa?</label>
                    <select
                      className="select"
                      value={settings.travelStrategyBucket}
                      onChange={async (e) => {
                        await updateSettings({
                          travelStrategyBucket: e.target.value as BucketKey,
                        });
                      }}
                    >
                      {draftBuckets.map((b) => (
                        <option key={b.key} value={b.key}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                }
              />
            </div>
          </section>

          <div className="grid-split">
            {/* Meta de viagem */}
            <section className="card">
              <div className="card-header">
                <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Plane size={17} style={{ color: 'var(--accent-yellow)' }} />
                  Meta de viagem ({selectedCurrency.code})
                </h2>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setGoalModalOpen(true)}
                >
                  <Plus size={14} /> Meta
                </button>
              </div>
              {selectedCurrencyGoals.length === 0 ? (
                <div className="empty-state">
                  Cadastre uma meta em {selectedCurrency.code} para ver o progresso e quanto juntar por mês.
                </div>
              ) : (
                <div className="list-stack">
                  {selectedCurrencyGoals.map((goal) => {
                    const prog = computeTravelGoalProgress(
                      goal,
                      selectedCurrencySummary.totalForeignCents,
                      selectedCurrency.currentRateMicros,
                    );
                    return (
                      <div
                        key={goal.id}
                        className="card card-compact"
                        style={{ background: 'var(--surface-2)', boxShadow: 'none' }}
                      >
                        <div className="row-between mb-2">
                          <div>
                            <strong>{goal.name}</strong>
                            <div className="text-xs text-muted">
                              Data desejada: {formatDateBR(goal.targetDate)} ({prog.monthsRemaining} mês(es))
                            </div>
                          </div>
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ width: 28, height: 28 }}
                            onClick={async () => {
                              await deleteTravelGoal(goal.id);
                              onNotify('Meta removida.');
                            }}
                          >
                            <Trash2 size={13} className="text-danger" />
                          </button>
                        </div>

                        <GradientProgressBar
                          percent={prog.progressPercent}
                          metaLeftLabel="Meta"
                          metaLeftValue={formatCurrency(goal.targetForeignCents, selectedCurrency.symbol)}
                          metaCenterLabel="Guardado"
                          metaCenterValue={formatCurrency(prog.currentForeignCents, selectedCurrency.symbol)}
                          metaRightLabel="Falta"
                          metaRightValue={formatCurrency(prog.remainingForeignCents, selectedCurrency.symbol)}
                        />

                        {!prog.isReached ? (
                          <div className="alert alert-lilac mt-2" style={{ fontSize: 12 }}>
                            <span>
                              Juntar por mês:{' '}
                              <strong className="font-mono-num">
                                {formatCurrency(prog.monthlyNeededForeignCents, selectedCurrency.symbol)}
                              </strong>
                              {prog.monthlyNeededBrlCents > 0 && (
                                <>
                                  {' '}
                                  (aprox.{' '}
                                  <strong className="font-mono-num">
                                    {formatBRL(prog.monthlyNeededBrlCents)}
                                  </strong>
                                  )
                                </>
                              )}
                            </span>
                          </div>
                        ) : (
                          <div className="alert alert-success mt-2" style={{ fontSize: 12 }}>
                            Meta alcançada!
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Compras de moeda */}
            <section className="card">
              <div className="card-header">
                <h2 className="card-title">Compras de {selectedCurrency.code}</h2>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setPurchRate(formatRateForInput(selectedCurrency.currentRateMicros));
                    setPurchaseModalOpen(true);
                  }}
                >
                  <Plus size={14} /> Compra
                </button>
              </div>
              {selectedCurrencySummary.byLocation.length > 0 && (
                <div className="row-wrap mb-2">
                  {selectedCurrencySummary.byLocation.map((loc) => (
                    <span key={loc.location} className="badge badge-yellow">
                      {loc.location}: {formatCurrency(loc.foreignCents, selectedCurrency.symbol)}
                    </span>
                  ))}
                </div>
              )}
              {selectedCurrencyPurchases.length === 0 ? (
                <div className="empty-state">Nenhuma compra registrada em {selectedCurrency.code}.</div>
              ) : (
                <div className="list-stack">
                  {selectedCurrencyPurchases.map((p) => (
                    <div key={p.id} className="list-item">
                      <div className="list-item-main">
                        <div className="list-item-title">
                          <span className="font-mono-num">
                            {formatCurrency(p.foreignCents, selectedCurrency.symbol)}
                          </span>
                          <span className="badge">{p.storageLocation}</span>
                        </div>
                        <div className="list-item-meta">
                          {formatDateBR(p.date)} • cot. {formatRate(p.rateMicros)} • IOF{' '}
                          {formatBRL(p.iofCents)} • spread {formatBRL(p.spreadCents)}
                        </div>
                      </div>
                      <div className="list-item-end">
                        <strong className="font-mono-num">{formatBRL(p.totalCostBrlCents)}</strong>
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 28, height: 28 }}
                          onClick={async () => {
                            await deleteCurrencyPurchase(p.id);
                            onNotify('Compra removida.');
                          }}
                        >
                          <Trash2 size={13} className="text-danger" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* ================= PERFIL ORIENTATIVO ================= */}
      {subTab === 'profile' && (
        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Compass size={17} style={{ color: 'var(--accent-lilac)' }} />
                Questionário de perfil (orientativo)
              </h2>
              <span className="card-label">
                Apenas orientativo — não define nem altera sua estratégia automaticamente.
              </span>
            </div>
          </div>

          <div className="alert alert-lilac mb-2">
            <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              Este questionário serve somente como reflexão pessoal. Ele <strong>não é recomendação financeira</strong> e você continua definindo livremente as porcentagens na aba <em>Carteira & Estratégia</em>.
            </span>
          </div>

          {settings.investorProfileResult && (
            <div className="card-gradient-soft mb-2">
              <span className="card-label">Último resultado ({formatDateBR(settings.investorProfileResult.answeredAt)})</span>
              <div className="metric-value" style={{ marginTop: 4 }}>
                {settings.investorProfileResult.label}
              </div>
              <p className="text-xs text-muted mt-1" style={{ marginBottom: 0 }}>
                {settings.investorProfileResult.summary} ({settings.investorProfileResult.score}/
                {settings.investorProfileResult.maxScore} pts)
              </p>
            </div>
          )}

          <form className="form-stack" onSubmit={handleSubmitProfile}>
            {INVESTOR_PROFILE_QUESTIONS.map((q, idx) => (
              <div
                key={q.id}
                className="card card-compact"
                style={{ background: 'var(--surface-2)', boxShadow: 'none' }}
              >
                <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 8 }}>
                  {idx + 1}. {q.question}
                </div>
                <div className="form-stack" style={{ gap: 6 }}>
                  {q.options.map((opt) => (
                    <label
                      key={opt.label}
                      style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}
                    >
                      <input
                        type="radio"
                        name={q.id}
                        checked={answers[q.id] === opt.score}
                        onChange={() => setAnswers((prev) => ({ ...prev, [q.id]: opt.score }))}
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
            <button type="submit" className="btn btn-primary" style={{ alignSelf: 'flex-start' }}>
              Ver resultado orientativo
            </button>
          </form>
        </section>
      )}

      {/* ================= MODAIS ================= */}
      <Modal
        open={assetModalOpen}
        title={editingAsset ? 'Editar ativo' : 'Novo ativo manual'}
        onClose={() => setAssetModalOpen(false)}
      >
        <form className="form-stack" onSubmit={handleSaveAsset}>
          <div className="field">
            <label>Faixa</label>
            <select
              className="select"
              value={assetBucket}
              onChange={(e) => setAssetBucket(e.target.value as BucketKey)}
            >
              {draftBuckets.map((b) => (
                <option key={b.key} value={b.key}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Nome do ativo</label>
            <input
              className="input"
              placeholder="Ex.: Tesouro Selic 2029"
              value={assetName}
              onChange={(e) => setAssetName(e.target.value)}
              required
            />
          </div>
          <div className="field-row">
            <div className="field">
              <label>Tipo</label>
              <select
                className="select"
                value={assetType}
                onChange={(e) => setAssetType(e.target.value)}
              >
                {DEFAULT_ASSET_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Valor atual (R$)</label>
              <input
                className="input input-money"
                inputMode="decimal"
                value={assetValue}
                onChange={(e) => setAssetValue(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="field">
            <label>Observações (opcional)</label>
            <input className="input" value={assetNotes} onChange={(e) => setAssetNotes(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-primary mt-1">
            Salvar ativo
          </button>
        </form>
      </Modal>

      <Modal open={divModalOpen} title="Registrar dividendo" onClose={() => setDivModalOpen(false)}>
        <form className="form-stack" onSubmit={handleSaveDividend}>
          <div className="field">
            <label>Ativo</label>
            <input
              className="input"
              placeholder="Ex.: FII / Ação"
              value={divAssetName}
              onChange={(e) => setDivAssetName(e.target.value)}
              required
            />
          </div>
          <div className="field-row">
            <div className="field">
              <label>Data</label>
              <input
                className="input"
                type="date"
                value={divDate}
                onChange={(e) => setDivDate(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Valor recebido (R$)</label>
              <input
                className="input input-money"
                inputMode="decimal"
                value={divAmount}
                onChange={(e) => setDivAmount(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="field">
            <label>Observação (opcional)</label>
            <input className="input" value={divNotes} onChange={(e) => setDivNotes(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-primary mt-1">
            Salvar dividendo
          </button>
        </form>
      </Modal>

      <Modal
        open={rateModalOpen}
        title={`Cotação manual (${selectedCurrency?.code ?? ''})`}
        onClose={() => setRateModalOpen(false)}
      >
        <form className="form-stack" onSubmit={handleSaveManualRate}>
          <div className="field-row">
            <div className="field">
              <label>1 {selectedCurrency?.code} em R$</label>
              <input
                className="input input-money"
                inputMode="decimal"
                placeholder="Ex.: 6,1542"
                value={manualRateInput}
                onChange={(e) => setManualRateInput(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Data da cotação</label>
              <input
                className="input"
                type="date"
                value={manualRateDate}
                onChange={(e) => setManualRateDate(e.target.value)}
                required
              />
            </div>
          </div>
          <button type="submit" className="btn btn-primary mt-1">
            Salvar cotação
          </button>
        </form>
      </Modal>

      <Modal open={addCurrencyOpen} title="Adicionar moeda" onClose={() => setAddCurrencyOpen(false)}>
        <form className="form-stack" onSubmit={handleAddCurrency}>
          <div className="field-row">
            <div className="field">
              <label>Código ISO</label>
              <input
                className="input"
                placeholder="USD, GBP, CHF..."
                maxLength={5}
                value={newCurrCode}
                onChange={(e) => setNewCurrCode(e.target.value.toUpperCase())}
                required
              />
            </div>
            <div className="field">
              <label>Símbolo</label>
              <input
                className="input"
                placeholder="$, £..."
                maxLength={4}
                value={newCurrSymbol}
                onChange={(e) => setNewCurrSymbol(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="field">
            <label>Nome</label>
            <input
              className="input"
              placeholder="Ex.: Dólar Americano"
              value={newCurrName}
              onChange={(e) => setNewCurrName(e.target.value)}
              required
            />
          </div>
          <button type="submit" className="btn btn-primary mt-1">
            Adicionar moeda
          </button>
        </form>
      </Modal>

      <Modal
        open={purchaseModalOpen}
        title={`Registrar compra (${selectedCurrency?.code ?? ''})`}
        onClose={() => setPurchaseModalOpen(false)}
      >
        <form className="form-stack" onSubmit={handleSavePurchase}>
          <div className="field-row">
            <div className="field">
              <label>Data</label>
              <input
                className="input"
                type="date"
                value={purchDate}
                onChange={(e) => setPurchDate(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Quantidade ({selectedCurrency?.symbol})</label>
              <input
                className="input input-money"
                inputMode="decimal"
                placeholder="Ex.: 200,00"
                value={purchForeign}
                onChange={(e) => setPurchForeign(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label>Cotação paga (R$)</label>
              <input
                className="input input-money"
                inputMode="decimal"
                placeholder="Ex.: 6,15"
                value={purchRate}
                onChange={(e) => setPurchRate(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Onde está guardado</label>
              <input
                className="input"
                placeholder="Ex.: Wise, Nomad, Espécie"
                value={purchLocation}
                onChange={(e) => setPurchLocation(e.target.value)}
              />
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label>IOF (R$)</label>
              <input
                className="input input-money"
                inputMode="decimal"
                placeholder="0,00"
                value={purchIof}
                onChange={(e) => setPurchIof(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Spread / taxas (R$)</label>
              <input
                className="input input-money"
                inputMode="decimal"
                placeholder="0,00"
                value={purchSpread}
                onChange={(e) => setPurchSpread(e.target.value)}
              />
            </div>
          </div>
          <div className="field">
            <label>Observações (opcional)</label>
            <input className="input" value={purchNotes} onChange={(e) => setPurchNotes(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-primary mt-1">
            Salvar compra
          </button>
        </form>
      </Modal>

      <Modal
        open={goalModalOpen}
        title={`Nova meta de viagem (${selectedCurrency?.code ?? ''})`}
        onClose={() => setGoalModalOpen(false)}
      >
        <form className="form-stack" onSubmit={handleSaveGoal}>
          <div className="field">
            <label>Nome da viagem</label>
            <input
              className="input"
              placeholder="Ex.: Viagem Europa"
              value={goalName}
              onChange={(e) => setGoalName(e.target.value)}
              required
            />
          </div>
          <div className="field-row">
            <div className="field">
              <label>Valor alvo ({selectedCurrency?.symbol})</label>
              <input
                className="input input-money"
                inputMode="decimal"
                placeholder="Ex.: 2500,00"
                value={goalAmount}
                onChange={(e) => setGoalAmount(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Data desejada</label>
              <input
                className="input"
                type="date"
                value={goalDate}
                onChange={(e) => setGoalDate(e.target.value)}
                required
              />
            </div>
          </div>
          <button type="submit" className="btn btn-primary mt-1">
            Salvar meta
          </button>
        </form>
      </Modal>
    </div>
  );
}
