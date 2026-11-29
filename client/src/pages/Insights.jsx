import React, { useState, useEffect, useMemo } from 'react';
import { useApp } from '../context/AppContext';
import client from '../api/client';
import EChartWrapper from '../components/EChartWrapper';
import {
  BrainCircuit,
  Sparkles,
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  Lightbulb,
  ShieldAlert,
  ShieldCheck,
  ArrowRight,
  BarChart2,
  BarChart3,
  PieChart,
  Users,
  CheckCircle2,
  Target,
  Copy,
  Check,
  Search,
  Download,
  RefreshCw,
  FileText,
  Activity,
  Layers,
  Calendar,
  Award,
  Zap,
  Filter,
  ArrowUpRight,
  Info,
  ChevronDown,
  X
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

const MONTHS = ['April','May','June','July','August','September','October','November','December','January','February','March'];

const Insights = () => {
  const { selectedFY, setSelectedFY, financialYears, selectedModule, setSelectedModule, modules } = useApp();
  
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [insightsData, setInsightsData] = useState(null);
  const [rankingsData, setRankingsData] = useState([]);
  
  // Interactive UI Filters & Tabs
  const [activeCategoryFilter, setActiveCategoryFilter] = useState('all'); // 'all' | 'risk' | 'growth' | 'tactical'
  const [activeDirectoryTab, setActiveDirectoryTab] = useState('zero'); // 'zero' | 'smaller' | 'stars' | 'atrisk'
  const [zeroSearch, setZeroSearch] = useState('');
  const [smallerSearch, setSmallerSearch] = useState('');
  
  // Executive Brief Modal State
  const [showBriefModal, setShowBriefModal] = useState(false);
  const [copiedBrief, setCopiedBrief] = useState(false);

  // Fetch AI Insights from Backend
  const fetchData = async (isManualRefresh = false) => {
    if (!selectedFY?._id) return;
    if (isManualRefresh) setRefreshing(true);
    else setLoading(true);

    try {
      const modParam = selectedModule && selectedModule.code !== 'all' ? `&module=${selectedModule._id}` : '';
      const [insightsRes, rankingsRes] = await Promise.all([
        client.get(`/api/analytics/insights?financialYear=${selectedFY._id}${modParam}`),
        client.get(`/api/analytics/rankings?financialYear=${selectedFY._id}${modParam}`)
      ]);

      if (insightsRes.data.success) {
        setInsightsData(insightsRes.data.data);
      }
      if (rankingsRes.data.success) {
        setRankingsData(rankingsRes.data.data.rankings || []);
      }
    } catch (err) {
      console.error('Failed to load AI insights', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [selectedFY, selectedModule]);

  // Derived metrics and data fallbacks
  const totalCollection = insightsData?.total || 0;
  const growthYoY = insightsData?.growthYoY || 0;
  const health = insightsData?.health || { score: 85, grade: 'OPTIMAL' };
  const concentration = insightsData?.concentrationRisk || { level: 'LOW', description: '', top5: { share: 0 } };
  const proMetrics = insightsData?.proMetrics || { totalPros: 0, activeProsCount: 0, contributingCount: 0, zeroProsCount: 0, participationRate: 0, avgCollectionPerPro: 0 };
  const seasonality = insightsData?.seasonality || { activeMonthsCount: 0, monthlyAvg: 0, projectedYearEnd: 0, bestMonth: null, lowestMonth: null };
  const actionCards = insightsData?.actionCards || [];
  const detailedZeroPros = insightsData?.detailedZeroPros || [];
  const rankedPros = insightsData?.rankedPros || [];
  const quadrants = insightsData?.quadrants || { stars: [], pillars: [], risingStars: [], atRiskPros: [] };

  // Filtered Action Cards
  const filteredActionCards = useMemo(() => {
    if (activeCategoryFilter === 'all') return actionCards;
    return actionCards.filter(c => c.category === activeCategoryFilter);
  }, [actionCards, activeCategoryFilter]);

  // Filtered Zero Contributors
  const filteredZeroPros = useMemo(() => {
    if (!zeroSearch.trim()) return detailedZeroPros;
    const q = zeroSearch.toLowerCase();
    return detailedZeroPros.filter(p => 
      p.name?.toLowerCase().includes(q) || 
      p.area?.toLowerCase().includes(q) || 
      p.designation?.toLowerCase().includes(q)
    );
  }, [detailedZeroPros, zeroSearch]);

  // Smaller Contributors (Below Average)
  const avgCollection = proMetrics.avgCollectionPerPro || (rankedPros.length > 0 ? totalCollection / rankedPros.length : 0);
  const smallerContributors = useMemo(() => {
    const list = rankedPros.filter(p => p.total < avgCollection && p.total > 0);
    if (!smallerSearch.trim()) return list;
    const q = smallerSearch.toLowerCase();
    return list.filter(p => p.name?.toLowerCase().includes(q) || p.area?.toLowerCase().includes(q));
  }, [rankedPros, avgCollection, smallerSearch]);

  // ── Chart 1: Concentration Risk Donut / Pareto Distribution ──
  const concentrationChartOption = useMemo(() => {
    if (!insightsData) return {};
    const top1 = concentration.top1?.amount || 0;
    const top23 = Math.max(0, (concentration.top3?.amount || 0) - top1);
    const top45 = Math.max(0, (concentration.top5?.amount || 0) - (concentration.top3?.amount || 0));
    const others = concentration.others?.amount || 0;

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'item',
        backgroundColor: 'rgba(13, 27, 42, 0.95)',
        borderColor: 'rgba(245, 197, 24, 0.4)',
        borderWidth: 1,
        textStyle: { color: '#fff' },
        formatter: (params) => {
          return `<div class="font-bold text-white mb-1 pb-1 border-b border-white/10 flex items-center gap-1.5">
                    <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${params.color};"></span>
                    <span>${params.name}</span>
                  </div>
                  <div class="flex justify-between gap-4 py-0.5 text-xs"><span class="text-gray-400">Total:</span><span class="font-bold text-gold">₹${Number(params.value).toLocaleString('en-IN')}</span></div>
                  <div class="flex justify-between gap-4 py-0.5 text-xs"><span class="text-gray-400">Portfolio Share:</span><span class="font-semibold text-sky-400">${params.percent}%</span></div>`;
        }
      },
      legend: {
        bottom: '0%',
        left: 'center',
        itemWidth: 10,
        itemHeight: 10,
        textStyle: { color: '#9ca3af', fontSize: 11 }
      },
      series: [
        {
          name: 'Portfolio Concentration',
          type: 'pie',
          radius: ['52%', '78%'],
          center: ['50%', '46%'],
          avoidLabelOverlap: false,
          padAngle: 3,
          itemStyle: {
            borderRadius: 6,
            borderColor: '#070b16',
            borderWidth: 2
          },
          label: {
            show: true,
            position: 'center',
            formatter: () => `{val|${concentration.top5?.share || 0}%}\n{sub|Top 5 Dependency}`,
            rich: {
              val: {
                color: concentration.level === 'HIGH' ? '#f43f5e' : concentration.level === 'MODERATE' ? '#f59e0b' : '#10b981',
                fontSize: 22,
                fontWeight: 'bold',
                lineHeight: 26
              },
              sub: {
                color: '#9ca3af',
                fontSize: 10,
                lineHeight: 14
              }
            }
          },
          data: [
            { value: top1, name: `Top 1: ${concentration.top1?.name || 'Top PRO'}`, itemStyle: { color: '#f5c518' } },
            { value: top23, name: 'Rank 2 & 3 Contributors', itemStyle: { color: '#f97316' } },
            { value: top45, name: 'Rank 4 & 5 Contributors', itemStyle: { color: '#38bdf8' } },
            { value: others, name: `Remaining Contributors (${Math.max(0, rankedPros.length - 5)})`, itemStyle: { color: '#10b981' } }
          ]
        }
      ]
    };
  }, [insightsData, concentration, rankedPros]);

  // ── Chart 2: Monthly Seasonality & Run-Rate Volatility ──
  const seasonalityChartOption = useMemo(() => {
    if (!insightsData?.seasonality?.monthlyTotals) return {};
    const list = insightsData.seasonality.monthlyTotals;
    const avg = seasonality.monthlyAvg || 0;

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: 'rgba(13, 27, 42, 0.95)',
        borderColor: 'rgba(56, 189, 248, 0.4)',
        borderWidth: 1,
        textStyle: { color: '#fff' },
        formatter: (params) => {
          if (!params || !params[0]) return '';
          const m = list[params[0].dataIndex];
          const val = Number(params[0].value) || 0;
          const pct = totalCollection > 0 ? ((val / totalCollection) * 100).toFixed(1) : '0';
          const diff = avg > 0 ? (((val - avg) / avg) * 100).toFixed(1) : '0';
          const isAbove = val >= avg;

          return `<div class="font-bold text-white mb-1.5 pb-1 border-b border-white/10 flex items-center justify-between">
                    <span>${params[0].name}</span>
                    <span class="text-[10px] px-1.5 py-0.5 rounded ${isAbove ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'}">${isAbove ? `+${diff}% vs avg` : `${diff}% vs avg`}</span>
                  </div>
                  <div class="flex justify-between gap-4 py-0.5 text-xs"><span class="text-gray-400">Total Collection:</span><span class="font-bold text-gold">₹${val.toLocaleString('en-IN')}</span></div>
                  <div class="flex justify-between gap-4 py-0.5 text-xs"><span class="text-gray-400">Share of Year:</span><span class="font-semibold text-white">${pct}%</span></div>
                  <div class="flex justify-between gap-4 py-0.5 text-xs"><span class="text-gray-400">Active Entries:</span><span class="text-gray-300">${m?.count || 0} entries</span></div>`;
        }
      },
      grid: { left: '3%', right: '3%', bottom: '8%', top: '15%', containLabel: true },
      xAxis: {
        type: 'category',
        data: list.map(m => m.month.substring(0, 3)),
        axisLine: { lineStyle: { color: 'rgba(255,255,255,0.1)' } },
        axisLabel: { color: '#9ca3af', fontSize: 11, fontWeight: 'bold' }
      },
      yAxis: {
        type: 'value',
        axisLine: { lineStyle: { color: 'rgba(255,255,255,0.1)' } },
        splitLine: { lineStyle: { color: 'rgba(255,255,255,0.05)' } },
        axisLabel: {
          color: '#9ca3af',
          fontSize: 10,
          formatter: (v) => v >= 10000000 ? `₹${(v/10000000).toFixed(1)}Cr` : v >= 100000 ? `₹${(v/100000).toFixed(0)}L` : `₹${v}`
        }
      },
      series: [
        {
          name: 'Monthly Total',
          type: 'bar',
          barMaxWidth: 26,
          itemStyle: {
            borderRadius: [4, 4, 0, 0],
            color: (params) => {
              const val = Number(params.value);
              if (val === 0) return 'rgba(255,255,255,0.05)';
              return {
                type: 'linear',
                x: 0, y: 0, x2: 0, y2: 1,
                colorStops: [
                  { offset: 0, color: val >= avg ? '#f5c518' : '#38bdf8' },
                  { offset: 1, color: val >= avg ? '#d97706' : '#0284c7' }
                ]
              };
            }
          },
          markLine: avg > 0 ? {
            silent: true,
            symbol: 'none',
            lineStyle: { type: 'dashed', color: '#10b981', width: 1.5 },
            label: {
              show: true,
              position: 'insideEndTop',
              formatter: () => `Avg: ₹${avg >= 100000 ? (avg/100000).toFixed(1) + 'L' : avg.toLocaleString('en-IN')}`,
              color: '#10b981',
              fontSize: 10,
              fontWeight: 'bold',
              backgroundColor: 'rgba(7, 11, 22, 0.85)',
              padding: [2, 5],
              borderRadius: 4
            },
            data: [{ yAxis: avg, name: 'Monthly Average' }]
          } : undefined,
          data: list.map(m => m.total)
        }
      ]
    };
  }, [insightsData, seasonality, totalCollection]);

  // ── Chart 3: Smaller Contributors Headroom / Benchmark ──
  const smallerContributorsChartOption = useMemo(() => {
    if (!smallerContributors.length) return {};
    const topItems = smallerContributors.slice(0, 15);

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: 'rgba(13, 27, 42, 0.95)',
        borderColor: 'rgba(56, 189, 248, 0.4)',
        borderWidth: 1,
        textStyle: { color: '#fff' },
        formatter: (params) => {
          if (!params || !params[0]) return '';
          const p = topItems.find(item => item.name === params[0].name);
          const gap = avgCollection - (p?.total || 0);
          return `<div class="font-bold text-white mb-1.5 pb-1 border-b border-white/10 flex items-center justify-between">
                    <span>${params[0].name}</span>
                    <span class="text-[10px] text-gray-400">${p?.area || 'Field Officer'}</span>
                  </div>
                  <div class="flex justify-between gap-4 py-0.5 text-xs"><span class="text-gray-400">Recorded Total:</span><span class="font-bold text-sky-400">₹${Number(params[0].value).toLocaleString('en-IN')}</span></div>
                  <div class="flex justify-between gap-4 py-0.5 text-xs"><span class="text-gray-400">Gap to Team Avg:</span><span class="font-semibold text-amber-400">₹${Math.round(gap).toLocaleString('en-IN')}</span></div>
                  ${p?.growth ? `<div class="flex justify-between gap-4 py-0.5 text-xs"><span class="text-gray-400">YoY Momentum:</span><span class="${p.growth >= 0 ? 'text-emerald-400' : 'text-rose-400'} font-bold">${p.growth > 0 ? '+' : ''}${p.growth}%</span></div>` : ''}`;
        }
      },
      grid: { left: '3%', right: '4%', bottom: '3%', top: '8%', containLabel: true },
      xAxis: {
        type: 'value',
        axisLine: { lineStyle: { color: 'rgba(255,255,255,0.1)' } },
        splitLine: { lineStyle: { color: 'rgba(255,255,255,0.05)' } },
        axisLabel: {
          color: '#9ca3af',
          fontSize: 10,
          formatter: (v) => v >= 100000 ? `₹${(v/100000).toFixed(1)}L` : `₹${v.toLocaleString('en-IN')}`
        }
      },
      yAxis: {
        type: 'category',
        data: topItems.map(p => p.name.length > 14 ? p.name.substring(0, 13) + '..' : p.name),
        axisLine: { lineStyle: { color: 'rgba(255,255,255,0.1)' } },
        axisLabel: { color: '#e2e8f0', fontSize: 11, fontWeight: '500' }
      },
      series: [
        {
          name: 'Collection Total',
          type: 'bar',
          barMaxWidth: 14,
          itemStyle: {
            borderRadius: [0, 5, 5, 0],
            color: {
              type: 'linear',
              x: 0, y: 0, x2: 1, y2: 0,
              colorStops: [
                { offset: 0, color: 'rgba(56, 189, 248, 0.4)' },
                { offset: 1, color: '#38bdf8' }
              ]
            }
          },
          label: {
            show: true,
            position: 'right',
            color: '#38bdf8',
            fontSize: 10,
            fontWeight: 'bold',
            formatter: (params) => {
              const val = Number(params.value) || 0;
              return val >= 100000 ? `₹${(val / 100000).toFixed(1)}L` : `₹${val.toLocaleString('en-IN')}`;
            }
          },
          data: topItems.map(p => p.total)
        }
      ]
    };
  }, [smallerContributors, avgCollection]);

  // Generate Formatted Markdown Executive Brief
  const executiveBriefMarkdown = useMemo(() => {
    if (!insightsData) return '';
    const fyLabel = selectedFY?.label || '2026-27';
    return `# AI Executive Insights & Risk Analysis — ${fyLabel}
Generated on: ${new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}

## 1. Portfolio Health & Summary
- Total Recorded Collections: ₹${totalCollection.toLocaleString('en-IN')} (${growthYoY >= 0 ? `+${growthYoY}% YoY Growth` : `${growthYoY}% YoY`})
- Portfolio Health Score: ${health.score}/100 (${health.grade})
- Active Contributing Officers: ${proMetrics.contributingCount} of ${proMetrics.activeProsCount} (${proMetrics.participationRate}%)
- Zero-Collection Officers: ${detailedZeroPros.length} Active Officers
- Annualized Projected Pace: ₹${seasonality.projectedYearEnd.toLocaleString('en-IN')}

## 2. Risk & Concentration Analysis
- Concentration Risk Level: ${concentration.level}
- Top 1 Contributor (${concentration.top1?.name}): ₹${(concentration.top1?.amount || 0).toLocaleString('en-IN')} (${concentration.top1?.share}%)
- Top 3 Contributors Share: ${concentration.top3?.share}%
- Top 5 Contributors Share: ${concentration.top5?.share}%
- Assessment: ${concentration.description}

## 3. Prioritized Strategic Action Plan
${actionCards.map((card, i) => `${i + 1}. [${card.priority}] ${card.title}
   - Observation: ${card.description}
   - Action: ${card.action}
   - Projected Impact: ${card.impact}`).join('\n\n')}

## 4. Key Performance Pillars
- Top Performer: ${rankedPros[0]?.name || 'N/A'} (₹${(rankedPros[0]?.total || 0).toLocaleString('en-IN')})
- Peak Month: ${seasonality.bestMonth?.month || 'N/A'} (₹${(seasonality.bestMonth?.total || 0).toLocaleString('en-IN')})
- Average Monthly Run-Rate: ₹${(seasonality.monthlyAvg || 0).toLocaleString('en-IN')}/mo`;
  }, [insightsData, selectedFY, totalCollection, growthYoY, health, proMetrics, detailedZeroPros, concentration, actionCards, rankedPros, seasonality]);

  const handleCopyBrief = () => {
    navigator.clipboard.writeText(executiveBriefMarkdown);
    setCopiedBrief(true);
    setTimeout(() => setCopiedBrief(false), 2500);
  };

  if (loading) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center min-h-[500px] space-y-4">
        <div className="relative">
          <div className="w-16 h-16 rounded-full border-t-2 border-b-2 border-gold animate-spin" />
          <BrainCircuit className="w-8 h-8 text-gold absolute inset-0 m-auto animate-pulse" />
        </div>
        <p className="text-gray-400 text-sm font-medium animate-pulse">
          Synthesizing AI Insights from 2026-27 records...
        </p>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1700px] mx-auto">
      {/* ========================================================= */}
      {/* HEADER & EXECUTIVE INTELLIGENCE BANNER                    */}
      {/* ========================================================= */}
      <div className="glass-card rounded-2xl p-5 sm:p-6 border border-white/10 relative overflow-hidden">
        {/* Subtle Background Glow */}
        <div className="absolute top-0 right-0 w-96 h-96 bg-gold/5 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20" />
        <div className="absolute bottom-0 left-1/3 w-80 h-80 bg-sky-500/5 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5">
            <div className="p-3 bg-gradient-to-br from-gold/20 via-gold/10 to-amber-500/20 border border-gold/40 rounded-2xl shadow-lg shadow-gold/10 shrink-0">
              <BrainCircuit className="w-7 h-7 text-gold animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight flex items-center gap-2">
                  <span>AI</span>
                  <span className="gold-gradient-text">Insights</span>
                </h1>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-gold/15 text-gold border border-gold/30 uppercase tracking-wider">
                  Automated Intelligence
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                  Live DB Synced
                </span>
              </div>
              <p className="text-gray-400 text-xs sm:text-sm mt-1 max-w-2xl">
                Automated recommendations and risk analysis based entirely on current database records — <span className="text-white font-semibold">{selectedFY?.label || '2026-27'}</span>
              </p>
            </div>
          </div>

          {/* Quick Filter & Executive Action Controls */}
          <div className="flex items-center gap-2.5 flex-wrap">
            {/* Financial Year Selector */}
            <div className="flex items-center gap-1.5 bg-[#070b16] border border-white/10 px-2.5 py-1.5 rounded-xl text-xs">
              <Calendar className="w-3.5 h-3.5 text-gold" />
              <select
                value={selectedFY?._id || 'all'}
                onChange={(e) => {
                  const fy = financialYears.find(f => f._id === e.target.value);
                  if (fy) setSelectedFY(fy);
                }}
                className="bg-transparent text-white font-semibold outline-none cursor-pointer text-xs"
              >
                {financialYears.map(fy => (
                  <option key={fy._id} value={fy._id} className="bg-[#0c1224] text-white">
                    FY {fy.year || fy.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Module Filter */}
            <div className="flex items-center gap-1.5 bg-[#070b16] border border-white/10 px-2.5 py-1.5 rounded-xl text-xs">
              <Layers className="w-3.5 h-3.5 text-sky-400" />
              <select
                value={selectedModule?._id || 'all'}
                onChange={(e) => {
                  const mod = modules.find(m => m._id === e.target.value);
                  if (mod) setSelectedModule(mod);
                }}
                className="bg-transparent text-white font-semibold outline-none cursor-pointer text-xs"
              >
                {modules.map(mod => (
                  <option key={mod._id} value={mod._id} className="bg-[#0c1224] text-white">
                    {mod.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Refresh Button */}
            <button
              type="button"
              onClick={() => fetchData(true)}
              disabled={refreshing}
              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white border border-white/10 transition-colors cursor-pointer"
              title="Refresh AI Database Analysis"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-gold' : ''}`} />
            </button>

            {/* Executive Brief Button */}
            <button
              type="button"
              onClick={() => setShowBriefModal(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-gold to-amber-500 hover:from-amber-400 hover:to-gold text-dark-bg font-bold text-xs shadow-md shadow-gold/20 transition-all cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Executive Brief</span>
            </button>
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* EXECUTIVE STRATEGIC KPI SUMMARY RIBBON (5 KEY METRICS)    */}
      {/* ========================================================= */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5 sm:gap-4">
        {/* KPI 1: AI Health Score */}
        <div className="glass-card rounded-2xl p-4 border border-white/10 relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-gray-400 uppercase tracking-wider">Portfolio Health</span>
            <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
              health.score >= 80 ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' :
              health.score >= 60 ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30' :
              'bg-rose-500/20 text-rose-400 border border-rose-500/30'
            }`}>
              {health.grade}
            </span>
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl sm:text-3xl font-extrabold text-white">
              {health.score}
            </span>
            <span className="text-xs text-gray-400">/ 100</span>
          </div>
          <div className="mt-2 w-full bg-white/10 h-1.5 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-700 ${
                health.score >= 80 ? 'bg-emerald-400' : health.score >= 60 ? 'bg-amber-400' : 'bg-rose-500'
              }`}
              style={{ width: `${health.score}%` }}
            />
          </div>
          <span className="text-[10px] text-gray-400 mt-1.5 block">
            Composite index of growth & active PROs
          </span>
        </div>

        {/* KPI 2: Total FY Collection & YoY Growth */}
        <div className="glass-card rounded-2xl p-4 border border-white/10 relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-gray-400 uppercase tracking-wider">Total Collection</span>
            <span className="text-gold">
              <Sparkles className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2.5">
            <span className="text-xl sm:text-2xl font-extrabold text-gold block truncate">
              ₹{totalCollection.toLocaleString('en-IN')}
            </span>
          </div>
          <div className="mt-2 flex items-center gap-1.5 text-[11px]">
            <span className={`flex items-center font-bold ${growthYoY >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {growthYoY >= 0 ? <TrendingUp className="w-3.5 h-3.5 mr-0.5 inline" /> : <TrendingDown className="w-3.5 h-3.5 mr-0.5 inline" />}
              {growthYoY > 0 ? `+${growthYoY}%` : `${growthYoY}%`}
            </span>
            <span className="text-gray-400">vs prior period</span>
          </div>
        </div>

        {/* KPI 3: Concentration Risk Assessment */}
        <div className="glass-card rounded-2xl p-4 border border-white/10 relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-gray-400 uppercase tracking-wider">Concentration Risk</span>
            <span className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded ${
              concentration.level === 'HIGH' ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30' :
              concentration.level === 'MODERATE' ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30' :
              'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
            }`}>
              {concentration.level}
            </span>
          </div>
          <div className="mt-2.5 flex items-baseline gap-1.5">
            <span className="text-2xl sm:text-3xl font-extrabold text-white">
              {concentration.top5?.share || 0}%
            </span>
            <span className="text-xs text-gray-400">in Top 5</span>
          </div>
          <p className="text-[10px] text-gray-400 mt-2 line-clamp-1" title={concentration.description}>
            {concentration.description || 'Top 5 PRO share of funds'}
          </p>
        </div>

        {/* KPI 4: Active PRO Participation Rate */}
        <div className="glass-card rounded-2xl p-4 border border-white/10 relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-gray-400 uppercase tracking-wider">Engagement Rate</span>
            <Users className="w-3.5 h-3.5 text-sky-400" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-1.5">
            <span className="text-2xl sm:text-3xl font-extrabold text-sky-400">
              {proMetrics.participationRate}%
            </span>
            <span className="text-xs text-gray-400 font-semibold">
              ({proMetrics.contributingCount}/{proMetrics.activeProsCount})
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between text-[10px]">
            <span className="text-gray-400">Zero Contributors:</span>
            <span className={`font-bold ${detailedZeroPros.length > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
              {detailedZeroPros.length} Officers
            </span>
          </div>
        </div>

        {/* KPI 5: Projected Annual Pace */}
        <div className="glass-card rounded-2xl p-4 border border-white/10 relative overflow-hidden flex flex-col justify-between col-span-2 sm:col-span-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-gray-400 uppercase tracking-wider">Annualized Pace</span>
            <Target className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="mt-2.5">
            <span className="text-xl sm:text-2xl font-extrabold text-emerald-400 block truncate">
              ₹{seasonality.projectedYearEnd ? (seasonality.projectedYearEnd >= 10000000 ? (seasonality.projectedYearEnd / 10000000).toFixed(2) + ' Cr' : (seasonality.projectedYearEnd / 100000).toFixed(1) + ' Lakh') : '—'}
            </span>
          </div>
          <div className="mt-2 text-[10px] text-gray-400 flex items-center justify-between">
            <span>Avg/Month:</span>
            <span className="text-white font-semibold">₹{(seasonality.monthlyAvg || 0).toLocaleString('en-IN')}/mo</span>
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* PRIORITIZED ACTIONABLE AI RECOMMENDATIONS FEED            */}
      {/* ========================================================= */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Zap className="w-5 h-5 text-gold" />
              <span>Prioritized Recommendations & Strategic Interventions</span>
            </h2>
            <p className="text-xs text-gray-400 mt-0.5">
              Automated intelligence cards categorized by operational severity and revenue impact
            </p>
          </div>

          {/* Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 custom-scrollbar text-xs">
            <button
              type="button"
              onClick={() => setActiveCategoryFilter('all')}
              className={`px-3 py-1 rounded-xl font-bold transition-all cursor-pointer ${
                activeCategoryFilter === 'all'
                  ? 'bg-gold text-dark-bg shadow-sm shadow-gold/20'
                  : 'bg-white/5 text-gray-400 hover:text-white border border-white/5'
              }`}
            >
              All ({actionCards.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveCategoryFilter('risk')}
              className={`px-3 py-1 rounded-xl font-bold transition-all cursor-pointer flex items-center gap-1 ${
                activeCategoryFilter === 'risk'
                  ? 'bg-rose-500 text-white shadow-sm shadow-rose-500/20'
                  : 'bg-white/5 text-gray-400 hover:text-white border border-white/5'
              }`}
            >
              <ShieldAlert className="w-3 h-3 text-rose-400" />
              <span>Risks</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveCategoryFilter('growth')}
              className={`px-3 py-1 rounded-xl font-bold transition-all cursor-pointer flex items-center gap-1 ${
                activeCategoryFilter === 'growth'
                  ? 'bg-emerald-500 text-white shadow-sm shadow-emerald-500/20'
                  : 'bg-white/5 text-gray-400 hover:text-white border border-white/5'
              }`}
            >
              <TrendingUp className="w-3 h-3 text-emerald-400" />
              <span>Growth</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveCategoryFilter('tactical')}
              className={`px-3 py-1 rounded-xl font-bold transition-all cursor-pointer flex items-center gap-1 ${
                activeCategoryFilter === 'tactical'
                  ? 'bg-sky-500 text-white shadow-sm shadow-sky-500/20'
                  : 'bg-white/5 text-gray-400 hover:text-white border border-white/5'
              }`}
            >
              <Compass className="w-3 h-3 text-sky-400" />
              <span>Tactics</span>
            </button>
          </div>
        </div>

        {/* Action Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <AnimatePresence>
            {filteredActionCards.map((card) => {
              const isP0 = card.priority === 'P0';
              const isP1 = card.priority === 'P1';

              return (
                <motion.div
                  key={card.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  className={`glass-card rounded-2xl p-5 border flex flex-col justify-between space-y-4 transition-all hover:border-white/20 ${
                    isP0 ? 'border-rose-500/40 bg-rose-950/10' :
                    isP1 ? 'border-amber-500/40 bg-amber-950/10' :
                    'border-white/10 bg-[#070b16]/60'
                  }`}
                >
                  <div className="space-y-3">
                    {/* Header Chips */}
                    <div className="flex items-center justify-between gap-2">
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider ${
                        isP0 ? 'bg-rose-500/20 text-rose-400 border border-rose-500/40' :
                        isP1 ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40' :
                        'bg-sky-500/20 text-sky-400 border border-sky-500/40'
                      }`}>
                        {card.priority} Priority
                      </span>
                      <span className="text-[11px] font-semibold text-gray-400 flex items-center gap-1">
                        <TagIcon className="w-3 h-3 text-gold" />
                        <span className="capitalize">{card.category}</span>
                      </span>
                    </div>

                    {/* Title */}
                    <h3 className="text-sm font-bold text-white line-clamp-2">
                      {card.title}
                    </h3>

                    {/* Observation */}
                    <p className="text-xs text-gray-300 leading-relaxed">
                      {card.description}
                    </p>
                  </div>

                  {/* Recommendation Action & Impact Footer */}
                  <div className="pt-3 border-t border-white/5 space-y-2.5">
                    <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/5 text-xs text-gray-300 flex items-start gap-2">
                      <ArrowRight className="w-4 h-4 text-gold shrink-0 mt-0.5" />
                      <div>
                        <span className="font-semibold text-white block mb-0.5">Recommended Action:</span>
                        <span>{card.action}</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-gray-400">Projected Impact:</span>
                      <span className="font-bold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                        {card.impact}
                      </span>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      </div>

      {/* ========================================================= */}
      {/* RISK ANALYSIS & SEASONALITY VISUALIZATIONS                */}
      {/* ========================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Chart: Concentration & Pareto Analysis */}
        <div className="lg:col-span-5 glass-card rounded-2xl p-5 border border-white/10 flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center justify-between">
              <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                <PieChart className="w-4 h-4 text-gold shrink-0" />
                <span>Revenue Concentration & Pareto Share</span>
              </h3>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                concentration.level === 'HIGH' ? 'bg-rose-500/20 text-rose-400' : 'bg-emerald-500/20 text-emerald-400'
              }`}>
                {concentration.level} Risk
              </span>
            </div>
            <p className="text-xs text-gray-400 mt-1">
              Distribution of total collections among top officers vs rest of team
            </p>
          </div>

          <div className="h-64 sm:h-72">
            <EChartWrapper option={concentrationChartOption} />
          </div>

          {/* Strategic Analysis Callout */}
          <div className="p-3 bg-white/[0.02] border border-white/5 rounded-xl text-xs space-y-1.5 text-gray-300">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-gray-400">Top 3 PROs Share:</span>
              <span className="font-bold text-gold">{concentration.top3?.share || 0}% of total</span>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-gray-400">Top 5 PROs Share:</span>
              <span className="font-bold text-sky-400">{concentration.top5?.share || 0}% of total</span>
            </div>
            <p className="text-[11px] text-gray-400 pt-1 border-t border-white/5">
              {concentration.description}
            </p>
          </div>
        </div>

        {/* Right Chart: Monthly Seasonality & Volatility */}
        <div className="lg:col-span-7 glass-card rounded-2xl p-5 border border-white/10 flex flex-col justify-between space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-sky-400 shrink-0" />
                <span>Monthly Seasonality & Run-Rate Volatility</span>
              </h3>
              <p className="text-xs text-gray-400 mt-1">
                Monthly collection trajectory benchmarked against active average (dashed)
              </p>
            </div>

            {seasonality.bestMonth && (
              <div className="flex items-center gap-2 text-xs">
                <span className="px-2 py-0.5 rounded bg-gold/15 text-gold border border-gold/30 font-semibold">
                  Peak: {seasonality.bestMonth.month} (₹{seasonality.bestMonth.total.toLocaleString('en-IN')})
                </span>
              </div>
            )}
          </div>

          <div className="h-64 sm:h-72">
            <EChartWrapper option={seasonalityChartOption} />
          </div>

          {/* Legend and Benchmark Stats */}
          <div className="pt-2 border-t border-white/5 flex flex-wrap items-center justify-between gap-3 text-xs text-gray-400">
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-2 rounded bg-gold" />
                <span>Above Average Month</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-2 rounded bg-sky-400" />
                <span>Below Average Month</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3 border-t border-dashed border-emerald-400" />
                <span>Benchmark Avg</span>
              </div>
            </div>

            <div className="text-[11px] font-medium text-gray-400">
              Active Months: <span className="text-white font-bold">{seasonality.activeMonthsCount}</span> of 12
            </div>
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* 4-QUADRANT PERFORMANCE TRAJECTORY MATRIX                  */}
      {/* ========================================================= */}
      <div className="space-y-4">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Target className="w-5 h-5 text-gold" />
            <span>Contributor Performance & Trajectory Quadrants</span>
          </h2>
          <p className="text-xs text-gray-400 mt-0.5">
            Algorithmic segmentation of PROs by collection scale and year-over-year momentum
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Quadrant 1: Star Performers */}
          <div className="glass-card rounded-2xl p-4 border border-gold/30 bg-gold/[0.02] flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-gold uppercase tracking-wider flex items-center gap-1.5">
                  <Award className="w-3.5 h-3.5" />
                  <span>Star Performers</span>
                </span>
                <span className="text-xs font-extrabold text-white px-2 py-0.5 rounded-full bg-gold/20">
                  {quadrants.stars.length} PROs
                </span>
              </div>
              <p className="text-[11px] text-gray-400 mb-3">
                High collection volume and positive growth momentum
              </p>
              <div className="space-y-2">
                {quadrants.stars.slice(0, 4).map(p => (
                  <div key={p.proId} className="flex items-center justify-between text-xs py-1 border-b border-white/5">
                    <span className="font-semibold text-white truncate max-w-[120px]">{p.name}</span>
                    <span className="font-bold text-gold">₹{p.total.toLocaleString('en-IN')}</span>
                  </div>
                ))}
              </div>
            </div>
            <span className="text-[10px] text-emerald-400 block mt-3 pt-2 border-t border-white/5 font-medium">
              Core engines driving {quadrants.stars.reduce((s, p) => s + (p.share || 0), 0).toFixed(1)}% of total funds
            </span>
          </div>

          {/* Quadrant 2: Steady Pillars */}
          <div className="glass-card rounded-2xl p-4 border border-sky-500/30 bg-sky-500/[0.02] flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-sky-400 uppercase tracking-wider flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Steady Pillars</span>
                </span>
                <span className="text-xs font-extrabold text-white px-2 py-0.5 rounded-full bg-sky-500/20">
                  {quadrants.pillars.length} PROs
                </span>
              </div>
              <p className="text-[11px] text-gray-400 mb-3">
                Substantial collection scale with stable baseline receipts
              </p>
              <div className="space-y-2">
                {quadrants.pillars.slice(0, 4).map(p => (
                  <div key={p.proId} className="flex items-center justify-between text-xs py-1 border-b border-white/5">
                    <span className="font-semibold text-white truncate max-w-[120px]">{p.name}</span>
                    <span className="font-bold text-sky-400">₹{p.total.toLocaleString('en-IN')}</span>
                  </div>
                ))}
              </div>
            </div>
            <span className="text-[10px] text-sky-300 block mt-3 pt-2 border-t border-white/5 font-medium">
              Stable bedrock providing predictable monthly cashflow
            </span>
          </div>

          {/* Quadrant 3: Rising Stars */}
          <div className="glass-card rounded-2xl p-4 border border-emerald-500/30 bg-emerald-500/[0.02] flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5" />
                  <span>Rising Stars</span>
                </span>
                <span className="text-xs font-extrabold text-white px-2 py-0.5 rounded-full bg-emerald-500/20">
                  {quadrants.risingStars.length} PROs
                </span>
              </div>
              <p className="text-[11px] text-gray-400 mb-3">
                High acceleration with &gt;10% YoY growth trajectory
              </p>
              <div className="space-y-2">
                {quadrants.risingStars.slice(0, 4).map(p => (
                  <div key={p.proId} className="flex items-center justify-between text-xs py-1 border-b border-white/5">
                    <span className="font-semibold text-white truncate max-w-[120px]">{p.name}</span>
                    <span className="font-bold text-emerald-400">+{p.growth}%</span>
                  </div>
                ))}
              </div>
            </div>
            <span className="text-[10px] text-emerald-400 block mt-3 pt-2 border-t border-white/5 font-medium">
              High-upside cohort ready for donor lead expansion
            </span>
          </div>

          {/* Quadrant 4: At-Risk / High Attention */}
          <div className="glass-card rounded-2xl p-4 border border-rose-500/30 bg-rose-500/[0.02] flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-rose-400 uppercase tracking-wider flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>At-Risk / Attention</span>
                </span>
                <span className="text-xs font-extrabold text-white px-2 py-0.5 rounded-full bg-rose-500/20">
                  {quadrants.atRiskPros.length} PROs
                </span>
              </div>
              <p className="text-[11px] text-gray-400 mb-3">
                Declining volume (&gt;20% drop) or zero receipts
              </p>
              <div className="space-y-2">
                {quadrants.atRiskPros.slice(0, 4).map(p => (
                  <div key={p.proId} className="flex items-center justify-between text-xs py-1 border-b border-white/5">
                    <span className="font-semibold text-white truncate max-w-[120px]">{p.name}</span>
                    <span className="font-bold text-rose-400">{p.growth ? `${p.growth}%` : 'Zero'}</span>
                  </div>
                ))}
              </div>
            </div>
            <span className="text-[10px] text-rose-400 block mt-3 pt-2 border-t border-white/5 font-medium">
              Requires immediate supervision and field review
            </span>
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* INTERACTIVE CONTRIBUTOR DIRECTORIES & REMEDIATION TABS   */}
      {/* ========================================================= */}
      <div className="glass-card rounded-2xl p-5 sm:p-6 border border-white/10 space-y-4">
        {/* Navigation Tabs */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/5 pb-3">
          <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0 custom-scrollbar text-xs">
            <button
              type="button"
              onClick={() => setActiveDirectoryTab('zero')}
              className={`px-3.5 py-1.5 rounded-xl font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeDirectoryTab === 'zero'
                  ? 'bg-rose-500 text-white shadow-sm shadow-rose-500/20'
                  : 'bg-white/5 text-gray-400 hover:text-white'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>Zero Contributors ({detailedZeroPros.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveDirectoryTab('smaller')}
              className={`px-3.5 py-1.5 rounded-xl font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeDirectoryTab === 'smaller'
                  ? 'bg-sky-500 text-white shadow-sm shadow-sky-500/20'
                  : 'bg-white/5 text-gray-400 hover:text-white'
              }`}
            >
              <BarChart2 className="w-3.5 h-3.5" />
              <span>Mid-Tier & Smaller Contributors ({smallerContributors.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveDirectoryTab('stars')}
              className={`px-3.5 py-1.5 rounded-xl font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeDirectoryTab === 'stars'
                  ? 'bg-gold text-dark-bg shadow-sm shadow-gold/20'
                  : 'bg-white/5 text-gray-400 hover:text-white'
              }`}
            >
              <Award className="w-3.5 h-3.5" />
              <span>Top Ranked Officers ({rankedPros.length})</span>
            </button>
          </div>
        </div>

        {/* Tab 1: Zero Contributors Directory */}
        {activeDirectoryTab === 'zero' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-rose-400 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4" />
                  <span>Active Designated PROs with Zero Collections for {selectedFY?.label || '2026-27'}</span>
                </h3>
                <p className="text-xs text-gray-400 mt-0.5">
                  Officers marked active in the database but having recorded no receipts in this fiscal year
                </p>
              </div>

              {/* Search */}
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Search zero contributors..."
                  value={zeroSearch}
                  onChange={(e) => setZeroSearch(e.target.value)}
                  className="w-full bg-[#070b16] border border-white/10 rounded-xl pl-8 pr-3 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-rose-500/50"
                />
              </div>
            </div>

            {filteredZeroPros.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {filteredZeroPros.map((pro) => (
                  <div
                    key={pro.proId}
                    className="p-4 rounded-xl bg-slate-950/60 border border-rose-500/20 flex flex-col justify-between space-y-3 hover:border-rose-500/40 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="font-bold text-white text-sm">{pro.name}</h4>
                        <div className="flex items-center gap-2 mt-1 text-[11px] text-gray-400">
                          <span>{pro.designation || 'PRO Officer'}</span>
                          <span>•</span>
                          <span className="text-gray-300">{pro.area || 'Field Area N/A'}</span>
                        </div>
                      </div>

                      <span className="px-2 py-0.5 rounded text-[10px] font-extrabold uppercase bg-rose-500/15 text-rose-400 border border-rose-500/30 shrink-0">
                        Zero Entry
                      </span>
                    </div>

                    <div className="pt-2 border-t border-white/5 flex items-center justify-between text-xs">
                      <div>
                        <span className="text-[10px] text-gray-400 block">Prior Year:</span>
                        <span className="font-semibold text-gray-300">
                          {pro.prevYearTotal > 0 ? `₹${pro.prevYearTotal.toLocaleString('en-IN')}` : '₹0.00'}
                        </span>
                      </div>

                      <div className="text-right">
                        <span className="text-[10px] text-amber-400 block font-semibold">Recommended:</span>
                        <span className="text-[11px] text-white">1-on-1 Field Audit</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-8 text-center bg-[#070b16]/40 rounded-xl border border-white/5">
                <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto mb-2" />
                <h4 className="text-sm font-bold text-white">Zero Inactive Contributors</h4>
                <p className="text-xs text-gray-400 mt-1">
                  All active field officers have successfully contributed receipts in this period.
                </p>
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Smaller & Mid-Tier Contributors Comparison */}
        {activeDirectoryTab === 'smaller' && (
          <div className="space-y-4">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <BarChart2 className="w-4 h-4 text-sky-400" />
                <span>Headroom Analysis for Contributors Below Team Average (₹{Math.round(avgCollection).toLocaleString('en-IN')})</span>
              </h3>
              <p className="text-xs text-gray-400 mt-0.5">
                Relative scale and potential uplift if lower-tier officers reach the benchmark average
              </p>
            </div>

            <div className="h-80 sm:h-96">
              {smallerContributors.length > 0 ? (
                <EChartWrapper option={smallerContributorsChartOption} />
              ) : (
                <div className="h-full flex items-center justify-center text-sm text-gray-400">
                  No smaller contributors found matching the criteria.
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 3: Top Ranked Officers */}
        {activeDirectoryTab === 'stars' && (
          <div className="space-y-4">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Award className="w-4 h-4 text-gold" />
                <span>Ranked Performance Directory for {selectedFY?.label || '2026-27'}</span>
              </h3>
              <p className="text-xs text-gray-400 mt-0.5">
                Total collection volume, percentage share of total, and monthly run-rate per contributor
              </p>
            </div>

            <div className="max-h-[380px] overflow-y-auto overflow-x-auto rounded-xl border border-white/10 bg-[#070b16] custom-scrollbar">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="sticky top-0 bg-[#0e1830] z-10">
                  <tr className="border-b border-white/10 text-gray-400 uppercase text-[10px] tracking-wider font-semibold">
                    <th className="py-2.5 px-3">#</th>
                    <th className="py-2.5 px-3">PRO Officer</th>
                    <th className="py-2.5 px-3">Area</th>
                    <th className="py-2.5 px-3 text-right">Total Collection</th>
                    <th className="py-2.5 px-3 text-center">Share (%)</th>
                    <th className="py-2.5 px-3 text-right">Monthly Run-rate</th>
                    <th className="py-2.5 px-3 text-center">YoY Growth</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {rankedPros.map((p, idx) => (
                    <tr key={p.proId} className="hover:bg-white/[0.03] transition-colors">
                      <td className="py-2.5 px-3 text-gray-400 font-mono text-[11px]">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-3 font-bold text-white">
                        {p.name}
                      </td>
                      <td className="py-2.5 px-3 text-gray-400">
                        {p.area || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-extrabold text-gold">
                        ₹{(p.total || 0).toLocaleString('en-IN')}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span className="font-semibold text-gray-200 text-[11px]">{p.share}%</span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold text-sky-400">
                        ₹{(p.avgMonthly || 0).toLocaleString('en-IN')}<span className="text-[10px] text-gray-400 font-normal">/mo</span>
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                          p.growth >= 0
                            ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                            : 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                        }`}>
                          {p.growth > 0 ? `+${p.growth}%` : `${p.growth}%`}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* ========================================================= */}
      {/* EXECUTIVE AI BRIEF MODAL                                  */}
      {/* ========================================================= */}
      {showBriefModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="glass-card rounded-2xl w-full max-w-3xl border border-white/10 p-6 space-y-4 max-h-[85vh] flex flex-col justify-between">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <BrainCircuit className="w-5 h-5 text-gold" />
                <h3 className="text-base font-bold text-white">
                  Executive Intelligence Brief — {selectedFY?.label || '2026-27'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowBriefModal(false)}
                className="text-gray-400 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Brief Content Preview */}
            <div className="flex-1 overflow-y-auto custom-scrollbar p-4 bg-[#070b16] rounded-xl border border-white/5 font-mono text-xs text-gray-300 whitespace-pre-wrap leading-relaxed select-all">
              {executiveBriefMarkdown}
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-between pt-2 border-t border-white/5">
              <span className="text-xs text-gray-400">
                Ready to copy for presentation decks, emails, or committee reviews.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowBriefModal(false)}
                  className="px-3.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 font-semibold text-xs transition-colors cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={handleCopyBrief}
                  className="flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-gold hover:bg-amber-400 text-dark-bg font-bold text-xs shadow-md shadow-gold/20 transition-all cursor-pointer"
                >
                  {copiedBrief ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedBrief ? 'Copied to Clipboard!' : 'Copy Executive Brief'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// Simple Tag Icon Component for clean card tags
const TagIcon = ({ className }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z" />
    <path d="M7 7h.01" />
  </svg>
);

const Compass = ({ className }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10" />
    <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
  </svg>
);

export default Insights;
