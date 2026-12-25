import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import client from '../api/client';
import EChartWrapper from '../components/EChartWrapper';
import {
  Layers, Plus, Trash2, Check, X,
  AlertTriangle, CheckCircle, Sliders, Settings, DollarSign,
  BarChart3, TrendingUp, Calendar, ArrowUpDown, ArrowUp, ArrowDown,
  ChevronDown, ChevronUp, Download, Eye, Edit3, PieChart, Calculator,
  RefreshCw, Search, Award, FileText, Info, ShieldCheck, FileSpreadsheet, List, Table
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import * as XLSX from 'xlsx';

const MONTHS = ['April','May','June','July','August','September','October','November','December','January','February','March'];

// Available Reporting Duration Presets
const DURATION_PRESETS = [
  { id: 'thisMonth', label: 'This Month', desc: 'Current active month' },
  { id: 'prevMonth', label: 'Previous Month', desc: 'Most recently closed month' },
  { id: 'last3Months', label: 'Last 3 Months', desc: '3 completed months (excl. current)' },
  { id: 'last6Months', label: 'Last 6 Months', desc: '6 completed months (excl. current)' },
  { id: 'last12Months', label: 'Last 12 Months', desc: '12 completed months (excl. current)' },
  { id: 'financialYear', label: 'Financial Year', desc: 'April to March fiscal cycle' },
  { id: 'custom', label: 'Custom Month Range', desc: 'Specific start & end months' }
];

const CHART_COLORS = [
  '#f5c518', '#3b82f6', '#10b981', '#f97316', '#a855f7',
  '#06b6d4', '#ec4899', '#eab308', '#6366f1', '#14b8a6',
  '#f43f5e', '#8b5cf6', '#84cc16', '#d946ef'
];

const EXTENDED_CHART_COLORS = [
  '#f5c518', '#3b82f6', '#10b981', '#f97316', '#a855f7',
  '#06b6d4', '#ec4899', '#eab308', '#6366f1', '#14b8a6',
  '#f43f5e', '#8b5cf6', '#84cc16', '#d946ef', '#0ea5e9',
  '#22c55e', '#e11d48', '#f59e0b', '#38bdf8', '#c084fc',
  '#4ade80', '#fb7185', '#fbbf24', '#2dd4bf'
];

const DistributionEntry = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { financialYears, selectedFY } = useApp();
  
  // Tab state: 'allocations' | 'report' | 'heads'
  const initialTab = searchParams.get('tab') || 'allocations';
  const [activeTab, setActiveTab] = useState(initialTab);

  // Synchronize URL with active tab
  const handleTabChange = (tab) => {
    setActiveTab(tab);
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.set('tab', tab);
      return next;
    });
  };

  // ==========================================
  // TAB 1: ALLOCATIONS STATE
  // ==========================================
  const [selectedMonth, setSelectedMonth] = useState('April');
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [totalCollection, setTotalCollection] = useState(0); // Takaful Collection
  const [grandTotalCollection, setGrandTotalCollection] = useState(0); // All Collections (Takaful + Additional)
  const [heads, setHeads] = useState([]);
  const [allocations, setAllocations] = useState({}); // { headName: amountString }
  
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // ==========================================
  // TAB 2: REPORT & ANALYTICS STATE
  // ==========================================
  // Default month range for custom picker
  const now = new Date();
  const initEndMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const pastDate = new Date(now.getFullYear(), now.getMonth() - 5, 1);
  const initStartMonth = `${pastDate.getFullYear()}-${String(pastDate.getMonth() + 1).padStart(2, '0')}`;

  // ── Reporting Duration State ──
  const [periodType, setPeriodType] = useState('financialYear');
  const [customRange, setCustomRange] = useState({
    startMonth: initStartMonth,
    endMonth: initEndMonth
  });
  const [appliedCustomRange, setAppliedCustomRange] = useState({
    startMonth: initStartMonth,
    endMonth: initEndMonth
  });
  const [reportingPeriodLabel, setReportingPeriodLabel] = useState('');

  const [reportFY, setReportFY] = useState('all');
  const [reportSortDir, setReportSortDir] = useState('desc'); // 'desc' = Newest first, 'asc' = Oldest first
  const [showAveragesModal, setShowAveragesModal] = useState(false);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState('');
  const [reportData, setReportData] = useState({
    summary: {
      totalDistributed: 0,
      totalTakafulCollection: 0,
      totalGrandCollection: 0,
      totalRemainingBalance: 0,
      distributionCount: 0,
      monthlyAverageDistributed: 0,
      monthlyAverageTakafulCollection: 0,
      monthlyAverageGrandCollection: 0,
      averageDistributionRate: 0,
      highestMonth: null,
      lowestMonth: null
    },
    monthlyTrend: [],
    headBreakdown: [],
    headBreakdownWithBalance: [],
    records: []
  });
  const [reportSearchQuery, setReportSearchQuery] = useState('');
  const [expandedRowId, setExpandedRowId] = useState(null);

  // Distribution Share Chart custom controls
  const [shareChartType, setShareChartType] = useState('donut'); // 'donut' | 'rose' | 'bars'
  const [shareGroupMode, setShareGroupMode] = useState('all'); // 'all' | 'top'
  const [hoveredHead, setHoveredHead] = useState(null);

  // Project Allocation & Average Comparison controls
  const [headChartMetric, setHeadChartMetric] = useState('both'); // 'both' | 'total' | 'average' | 'table'
  const [headDisplayCount, setHeadDisplayCount] = useState('top8'); // 'top8' | 'all'
  const [headSortOrder, setHeadSortOrder] = useState('desc'); // 'desc' | 'asc' | 'alpha'
  const [headIncludeTakaful, setHeadIncludeTakaful] = useState(false); // Toggle to include Takaful Retained Fund Balance

  // ==========================================
  // TAB 3: CRUD DISTRIBUTION HEADS STATE
  // ==========================================
  const [allHeads, setAllHeads] = useState([]);
  const [newHeadName, setNewHeadName] = useState('');
  const [editingHead, setEditingHead] = useState(null);
  const [editingName, setEditingName] = useState('');
  const [headError, setHeadError] = useState('');
  const [headSuccess, setHeadSuccess] = useState('');

  // Fetch active/all heads
  const fetchHeads = async () => {
    try {
      const res = await client.get('/api/distribution-heads');
      if (res.data.success) {
        setAllHeads(res.data.data);
        setHeads(res.data.data.filter(h => h.isActive));
      }
    } catch (err) {
      console.error('Failed to fetch distribution heads', err);
    }
  };

  // Sync Year with Financial Year in Allocations tab
  useEffect(() => {
    const activeFY = selectedFY || financialYears.find(fy => fy.isActive) || financialYears[0];
    if (activeFY && activeFY.startYear) {
      const startYear = activeFY.startYear;
      const monthIdx = MONTHS.indexOf(selectedMonth);
      const yearVal = monthIdx >= 9 ? startYear + 1 : startYear;
      setSelectedYear(yearVal);
    }
  }, [selectedMonth, selectedFY, financialYears]);

  // Sync reportFY with selectedFY initially
  useEffect(() => {
    if (selectedFY) {
      if (selectedFY.startYear) {
        setReportFY(selectedFY.startYear.toString());
      } else if (selectedFY._id && selectedFY._id !== 'all') {
        setReportFY(selectedFY._id);
      } else {
        setReportFY('all');
      }
    }
  }, [selectedFY]);

  // Handle ESC key to close Averages modal
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && showAveragesModal) {
        setShowAveragesModal(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showAveragesModal]);

  // Load Data for selected Month/Year in Allocations tab
  const loadPeriodData = async () => {
    if (!selectedMonth || !selectedYear) return;
    setLoading(true);
    setError('');
    setSuccessMsg('');
    try {
      // 1. Fetch collections in this period
      const collectionsRes = await client.get(`/api/collections?month=${selectedMonth}&year=${selectedYear}&limit=5000`);
      let TakafulTotal = 0;
      let GrandTotal = 0;
      if (collectionsRes.data.success) {
        const list = collectionsRes.data.data || [];
        // Takaful Collection strictly sums `amount`
        TakafulTotal = list.reduce((sum, c) => sum + (c.amount || 0), 0);
        // Grand Total sums all collections (Takaful + Additional)
        GrandTotal = list.reduce((sum, c) => sum + (c.totalAmount || (c.amount || 0) + (c.additionalAmount || 0)), 0);
        
        setTotalCollection(TakafulTotal);
        setGrandTotalCollection(GrandTotal);
      }

      // 2. Fetch existing distribution document
      const distRes = await client.get(`/api/distributions?month=${selectedMonth}&year=${selectedYear}`);
      const initialAllocations = {};
      
      // Default all active heads to "0"
      heads.forEach(h => {
        initialAllocations[h.name] = '0';
      });

      if (distRes.data.success && distRes.data.data) {
        const savedDist = distRes.data.data.distributions || [];
        savedDist.forEach(d => {
          initialAllocations[d.head] = d.amount.toString();
        });
      }

      setAllocations(initialAllocations);
    } catch (err) {
      console.error('Failed to load period data', err);
      setError('Failed to fetch collections or allocations data');
    } finally {
      setLoading(false);
    }
  };

  // ==========================================
  // FETCH REPORT DATA
  // ==========================================
  const fetchReportData = async () => {
    setReportLoading(true);
    setReportError('');
    try {
      const params = new URLSearchParams();
      params.set('sort', reportSortDir);
      params.set('periodType', periodType);

      if (periodType === 'financialYear') {
        params.set('financialYear', reportFY);
      } else if (periodType === 'custom') {
        if (appliedCustomRange.startMonth) params.set('startMonth', appliedCustomRange.startMonth);
        if (appliedCustomRange.endMonth) params.set('endMonth', appliedCustomRange.endMonth);
      }

      const res = await client.get(`/api/distributions/report?${params.toString()}`);
      if (res.data.success) {
        setReportData(res.data.data);
        if (res.data.data.periodLabel) {
          setReportingPeriodLabel(res.data.data.periodLabel);
        }
      } else {
        setReportError('Could not load report data');
      }
    } catch (err) {
      console.error('Failed to fetch distribution report', err);
      setReportError(err.response?.data?.message || 'Failed to load distribution report');
    } finally {
      setReportLoading(false);
    }
  };

  const handleApplyCustomRange = () => {
    if (!customRange.startMonth || !customRange.endMonth) {
      alert('Please select both Start Month and End Month.');
      return;
    }
    if (customRange.startMonth > customRange.endMonth) {
      alert('Start Month cannot be later than End Month.');
      return;
    }
    setAppliedCustomRange({
      startMonth: customRange.startMonth,
      endMonth: customRange.endMonth
    });
  };

  useEffect(() => {
    fetchHeads();
  }, []);

  useEffect(() => {
    if (heads.length > 0) {
      loadPeriodData();
    }
  }, [selectedMonth, selectedYear, heads]);

  // Fetch report whenever activeTab is report, or when FY/Sort/PeriodType changes
  useEffect(() => {
    if (activeTab === 'report') {
      fetchReportData();
    }
  }, [activeTab, reportFY, reportSortDir, periodType, appliedCustomRange]);

  // Calculate live values for Allocations Tab
  const totalAllocated = Object.values(allocations).reduce((sum, val) => sum + (Number(val) || 0), 0);
  const remainingBalance = totalCollection - totalAllocated;

  const handleInputChange = (headName, value) => {
    setAllocations(prev => ({
      ...prev,
      [headName]: value
    }));
  };

  const handleSaveAllocations = async (e) => {
    e.preventDefault();
    if (remainingBalance < 0) {
      setError('Distributed amount cannot exceed the Total Takaful Collection.');
      return;
    }
    setSaving(true);
    setError('');
    setSuccessMsg('');
    try {
      const payload = Object.entries(allocations).map(([head, amount]) => ({
        head,
        amount: Number(amount) || 0
      }));

      const res = await client.post('/api/distributions', {
        month: selectedMonth,
        year: selectedYear,
        distributions: payload
      });

      if (res.data.success) {
        setSuccessMsg('Distributions saved successfully!');
        loadPeriodData();
        if (activeTab === 'report') {
          fetchReportData();
        }
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to save allocations');
    } finally {
      setSaving(false);
    }
  };

  // Switch to allocations tab and preload selected month & year
  const handleEditRecord = (recordMonth, recordYear) => {
    setSelectedMonth(recordMonth);
    setSelectedYear(recordYear);
    handleTabChange('allocations');
  };

  // Toggle sort direction by date ("short by date")
  const handleToggleSortDate = () => {
    setReportSortDir(prev => (prev === 'desc' ? 'asc' : 'desc'));
  };

  // Export report to CSV
  const handleExportCSV = () => {
    if (!reportData.records || reportData.records.length === 0) return;
    
    const headNames = allHeads.map(h => h.name);
    const headers = [
      'Month', 'Year', 'Date',
      'Total Collection (Grand)', 'Total Takaful Collection',
      'Total Distributed to Projects', 'Remaining Takaful (Balance)',
      'Distribution Rate (%)',
      ...headNames
    ];

    const rows = reportData.records.map(r => {
      const distMap = {};
      (r.distributions || []).forEach(d => {
        distMap[d.head] = d.amount;
      });

      const formattedDate = new Date(r.date).toISOString().split('T')[0];
      return [
        r.month,
        r.year,
        formattedDate,
        r.grandTotalCollection || 0,
        r.takafulCollection || 0,
        r.totalDistributed || 0,
        r.remainingBalance || 0,
        `${r.distributionRate || 0}%`,
        ...headNames.map(name => distMap[name] || 0)
      ];
    });

    const csvContent = [headers.join(','), ...rows.map(row => row.map(cell => `"${cell}"`).join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const cleanLabel = (reportingPeriodLabel || reportFY || 'All').replace(/[^a-zA-Z0-9_-]/g, '_');
    link.setAttribute('download', `distribution_report_${cleanLabel}_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Export report to Excel
  const handleExportExcel = () => {
    if (!reportData.records || reportData.records.length === 0) {
      alert('No distribution records to export.');
      return;
    }

    const headNames = allHeads.map(h => h.name);
    const sheetData = reportData.records.map((r, idx) => {
      const distMap = {};
      (r.distributions || []).forEach(d => {
        distMap[d.head] = d.amount;
      });

      const rowObj = {
        'Sl No': idx + 1,
        'Month': r.month,
        'Year': r.year,
        'Total Collection (Grand)': r.grandTotalCollection || 0,
        'Total Takaful Collection': r.takafulCollection || 0,
        'Total Distributed to Projects': r.totalDistributed || 0,
        'Remaining Takaful (Balance)': r.remainingBalance || 0,
        'Distribution Rate (%)': `${r.distributionRate || 0}%`
      };

      headNames.forEach(name => {
        rowObj[name] = distMap[name] || 0;
      });

      return rowObj;
    });

    // Summary Totals Row
    const totalsRow = {
      'Sl No': 'TOTAL',
      'Month': 'All Periods',
      'Year': '',
      'Total Collection (Grand)': reportData.summary?.totalGrandCollection || 0,
      'Total Takaful Collection': reportData.summary?.totalTakafulCollection || 0,
      'Total Distributed to Projects': reportData.summary?.totalDistributed || 0,
      'Remaining Takaful (Balance)': reportData.summary?.totalRemainingBalance || 0,
      'Distribution Rate (%)': `${reportData.summary?.averageDistributionRate || 0}%`
    };
    headNames.forEach(name => {
      const headSum = reportData.records.reduce((sum, r) => {
        const d = (r.distributions || []).find(item => item.head === name);
        return sum + (Number(d?.amount) || 0);
      }, 0);
      totalsRow[name] = headSum;
    });
    sheetData.push(totalsRow);

    const worksheet = XLSX.utils.json_to_sheet(sheetData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Distributions');

    const cleanLabel = (reportingPeriodLabel || reportFY || 'All').replace(/[^a-zA-Z0-9_-]/g, '_');
    XLSX.writeFile(workbook, `Distribution_Report_${cleanLabel}_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  // Filtered records in Report Table based on search query
  const filteredRecords = useMemo(() => {
    if (!reportData.records) return [];
    if (!reportSearchQuery.trim()) return reportData.records;
    const q = reportSearchQuery.toLowerCase();
    return reportData.records.filter(r => {
      const matchMonth = (r.month || '').toLowerCase().includes(q);
      const matchYear = String(r.year || '').includes(q);
      const matchHead = (r.distributions || []).some(d => d.head.toLowerCase().includes(q));
      return matchMonth || matchYear || matchHead;
    });
  }, [reportData.records, reportSearchQuery]);

  // Computed average remaining Takaful balance per month
  const avgRemainingBalance = useMemo(() => {
    const count = reportData.summary?.distributionCount || 0;
    return count > 0 ? Math.round((reportData.summary?.totalRemainingBalance || 0) / count) : 0;
  }, [reportData.summary]);

  // ==========================================
  // ECHARTS OPTIONS
  // ==========================================
  
  // 1. Monthly Distribution Trend Chart with Average MarkLine & Collections
  const monthlyTrendOption = useMemo(() => {
    const trendList = reportData.monthlyTrend || [];
    const avgVal = reportData.summary?.monthlyAverageDistributed || 0;

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        backgroundColor: 'rgba(13, 27, 42, 0.95)',
        borderColor: 'rgba(245, 197, 24, 0.4)',
        borderWidth: 1,
        textStyle: { color: '#fff', fontSize: 12 },
        formatter: (params) => {
          if (!params || params.length === 0) return '';
          const idx = params[0].dataIndex;
          const item = trendList[idx];
          if (!item) return '';

          let content = `<div class="font-bold text-gold pb-1 mb-1 border-b border-white/10 text-sm">${item.month} ${item.year}</div>`;
          content += `<div class="flex justify-between gap-4 py-0.5"><span class="text-gray-400">Total Collection (All):</span><span class="font-semibold text-white">₹${Number(item.grandTotalCollection || 0).toLocaleString('en-IN')}</span></div>`;
          content += `<div class="flex justify-between gap-4 py-0.5"><span class="text-sky-400">Total Takaful Collection:</span><span class="font-semibold text-sky-400">₹${Number(item.takafulCollection || 0).toLocaleString('en-IN')}</span></div>`;
          content += `<div class="flex justify-between gap-4 py-0.5"><span class="text-gold">Distributed to Projects:</span><span class="font-bold text-gold">₹${Number(item.totalDistributed || 0).toLocaleString('en-IN')}</span></div>`;
          content += `<div class="flex justify-between gap-4 py-0.5"><span class="text-emerald-400">Remaining Takaful (Balance):</span><span class="font-semibold text-emerald-400">₹${Number(item.remainingBalance || 0).toLocaleString('en-IN')}</span></div>`;
          content += `<div class="flex justify-between gap-4 py-0.5 border-t border-white/5 pt-1 mt-1"><span class="text-gray-400">Monthly Average Distributed:</span><span class="font-semibold text-amber-300">₹${Number(avgVal).toLocaleString('en-IN')}</span></div>`;
          return content;
        }
      },
      legend: {
        data: ['Distributed to Projects', 'Remaining Takaful (Balance)', 'Total Takaful Collection', 'Total Collection (Grand)'],
        top: '2%',
        textStyle: { color: '#9ca3af', fontSize: 11 },
        itemGap: 14
      },
      grid: {
        left: '3%',
        right: '4%',
        bottom: '8%',
        top: '18%',
        containLabel: true
      },
      xAxis: {
        type: 'category',
        data: trendList.map(t => `${t.month.substring(0, 3)} '${String(t.year).slice(-2)}`),
        axisLine: { lineStyle: { color: 'rgba(255,255,255,0.1)' } },
        axisLabel: { color: '#9ca3af', fontSize: 11 }
      },
      yAxis: {
        type: 'value',
        axisLine: { lineStyle: { color: 'rgba(255,255,255,0.1)' } },
        splitLine: { lineStyle: { color: 'rgba(255,255,255,0.05)' } },
        axisLabel: {
          color: '#9ca3af',
          formatter: (val) => val >= 100000 ? `${(val / 100000).toFixed(1)}L` : val
        }
      },
      series: [
        {
          name: 'Distributed to Projects',
          type: 'bar',
          barMaxWidth: 34,
          itemStyle: {
            borderRadius: [6, 6, 0, 0],
            color: {
              type: 'linear',
              x: 0, y: 0, x2: 0, y2: 1,
              colorStops: [
                { offset: 0, color: '#f5c518' },
                { offset: 1, color: '#d4af37' }
              ]
            }
          },
          data: trendList.map(t => t.totalDistributed),
          markLine: avgVal > 0 ? {
            symbol: 'none',
            data: [
              {
                yAxis: avgVal,
                name: 'Monthly Average',
                lineStyle: {
                  color: '#38bdf8',
                  type: 'dashed',
                  width: 2
                },
                label: {
                  show: true,
                  position: 'insideEndTop',
                  formatter: () => `Avg: ₹${avgVal.toLocaleString('en-IN')}`,
                  color: '#38bdf8',
                  fontSize: 11,
                  fontWeight: 'bold',
                  backgroundColor: 'rgba(12, 18, 36, 0.85)',
                  padding: [3, 6],
                  borderRadius: 4
                }
              }
            ]
          } : undefined
        },
        {
          name: 'Remaining Takaful (Balance)',
          type: 'line',
          smooth: true,
          showSymbol: true,
          symbolSize: 6,
          itemStyle: { color: '#10b981' },
          lineStyle: { width: 2.5, type: 'solid' },
          data: trendList.map(t => t.remainingBalance)
        },
        {
          name: 'Total Takaful Collection',
          type: 'line',
          smooth: true,
          showSymbol: true,
          symbolSize: 6,
          itemStyle: { color: '#38bdf8' },
          lineStyle: { width: 2.5, type: 'solid' },
          data: trendList.map(t => t.takafulCollection)
        },
        {
          name: 'Total Collection (Grand)',
          type: 'line',
          smooth: true,
          showSymbol: false,
          lineStyle: { width: 1.5, type: 'dashed', color: 'rgba(255,255,255,0.4)' },
          itemStyle: { color: 'rgba(255,255,255,0.4)' },
          data: trendList.map(t => t.grandTotalCollection)
        }
      ]
    };
  }, [reportData.monthlyTrend, reportData.summary]);

  // ── Processed Data for Project Distribution Share ──
  const processedShareData = useMemo(() => {
    const list = reportData.headBreakdown || [];
    if (!list.length) return [];

    if (shareGroupMode === 'top' && list.length > 7) {
      const top6 = list.slice(0, 6);
      const others = list.slice(6);
      const othersTotal = others.reduce((sum, h) => sum + (h.totalAmount || 0), 0);
      const totalDistributed = reportData.summary?.totalDistributed || 0;
      const othersPct = totalDistributed > 0 ? Number(((othersTotal / totalDistributed) * 100).toFixed(1)) : 0;
      const othersAvg = others.length > 0 ? Math.round(others.reduce((s, h) => s + (h.monthlyAverage || 0), 0) / others.length) : 0;

      return [
        ...top6.map((h, idx) => ({
          ...h,
          color: EXTENDED_CHART_COLORS[idx % EXTENDED_CHART_COLORS.length]
        })),
        {
          head: `Other Projects (${others.length})`,
          totalAmount: othersTotal,
          percentage: othersPct,
          monthlyAverage: othersAvg,
          color: '#64748b',
          isGrouped: true
        }
      ];
    }

    return list.map((h, idx) => ({
      ...h,
      color: EXTENDED_CHART_COLORS[idx % EXTENDED_CHART_COLORS.length]
    }));
  }, [reportData.headBreakdown, reportData.summary, shareGroupMode]);

  // 2. Project Distribution Share Donut/Rose Chart (STRICTLY Project Heads - AVOIDS Takaful)
  const projectShareOption = useMemo(() => {
    const list = processedShareData;
    const totalDist = reportData.summary?.totalDistributed || 0;
    const activeHovered = list.find(h => h.head === hoveredHead);

    const formattedTotal = totalDist >= 10000000
      ? `₹${(totalDist / 10000000).toFixed(2)} Cr`
      : totalDist >= 100000
        ? `₹${(totalDist / 100000).toFixed(1)} L`
        : `₹${totalDist.toLocaleString('en-IN')}`;

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'item',
        backgroundColor: 'rgba(13, 27, 42, 0.95)',
        borderColor: 'rgba(245, 197, 24, 0.4)',
        borderWidth: 1,
        textStyle: { color: '#fff' },
        formatter: (params) => {
          const item = list.find(h => h.head === params.name);
          return `<div class="font-bold text-white mb-1.5 pb-1 border-b border-white/10 flex items-center gap-2">
                    <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${params.color};"></span>
                    <span>${params.name}</span>
                  </div>
                  <div class="flex justify-between gap-4 py-0.5 text-xs"><span class="text-gray-400">Allocated:</span><span class="font-bold text-gold">₹${Number(params.value).toLocaleString('en-IN')}</span></div>
                  ${item?.monthlyAverage ? `<div class="flex justify-between gap-4 py-0.5 text-xs"><span class="text-gray-400">Monthly Avg:</span><span class="font-semibold text-emerald-400">₹${Number(item.monthlyAverage).toLocaleString('en-IN')}/mo</span></div>` : ''}
                  <div class="flex justify-between gap-4 py-0.5 text-xs"><span class="text-gray-400">Share of Projects:</span><span class="font-semibold text-white">${params.percent}%</span></div>`;
        }
      },
      legend: {
        show: false // Rendered cleanly via our responsive interactive project list
      },
      series: [
        {
          name: 'Project Share',
          type: 'pie',
          roseType: shareChartType === 'rose' ? 'radius' : false,
          radius: shareChartType === 'rose' ? ['20%', '82%'] : ['48%', '76%'],
          center: ['50%', '48%'],
          avoidLabelOverlap: false,
          padAngle: shareChartType === 'rose' ? 2 : 3,
          itemStyle: {
            borderRadius: 7,
            borderColor: '#070b16',
            borderWidth: 2
          },
          label: {
            show: shareChartType !== 'rose',
            position: 'center',
            formatter: () => {
              if (activeHovered) {
                const hName = activeHovered.head.length > 14 ? activeHovered.head.substring(0, 12) + '..' : activeHovered.head;
                const hVal = activeHovered.totalAmount >= 100000
                  ? `₹${(activeHovered.totalAmount / 100000).toFixed(1)}L`
                  : `₹${activeHovered.totalAmount.toLocaleString('en-IN')}`;
                return `{name|${hName}}\n{val|${hVal}}\n{pct|${activeHovered.percentage}% share}`;
              }
              return `{val|${formattedTotal}}\n{sub|Total Distributed}\n{cnt|${(reportData.headBreakdown || []).length} Projects}`;
            },
            rich: {
              val: { color: '#f5c518', fontSize: 16, fontWeight: 'bold', lineHeight: 22 },
              sub: { color: '#9ca3af', fontSize: 9, lineHeight: 14 },
              cnt: { color: '#10b981', fontSize: 9, fontWeight: '600', lineHeight: 14 },
              name: { color: '#ffffff', fontSize: 13, fontWeight: 'bold', lineHeight: 18 },
              pct: { color: '#38bdf8', fontSize: 11, fontWeight: '600', lineHeight: 16 }
            }
          },
          emphasis: {
            scale: true,
            scaleSize: 7,
            itemStyle: {
              shadowBlur: 10,
              shadowOffsetX: 0,
              shadowColor: 'rgba(245, 197, 24, 0.4)'
            }
          },
          data: list.map(h => ({
            value: h.totalAmount,
            name: h.head,
            itemStyle: {
              color: h.color,
              opacity: hoveredHead && hoveredHead !== h.head ? 0.35 : 1
            }
          }))
        }
      ]
    };
  }, [processedShareData, reportData.summary, shareChartType, hoveredHead]);

  // 3. SEPARATE GRAPH FOR TAKAFUL (Dedicated Takaful Fund & Balance Breakdown)
  const takafulFundOption = useMemo(() => {
    const totalTakaful = reportData.summary?.totalTakafulCollection || 0;
    const totalRemaining = reportData.summary?.totalRemainingBalance || 0;
    const totalDist = reportData.summary?.totalDistributed || 0;

    const remainingPct = totalTakaful > 0 ? ((totalRemaining / totalTakaful) * 100).toFixed(1) : '0';

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'item',
        backgroundColor: 'rgba(13, 27, 42, 0.95)',
        borderColor: 'rgba(16, 185, 129, 0.4)',
        textStyle: { color: '#fff' },
        formatter: (params) => {
          return `<div class="font-bold text-white mb-1">${params.name}</div>
                  <div class="font-bold ${params.dataIndex === 0 ? 'text-emerald-400' : 'text-gold'}">₹${Number(params.value).toLocaleString('en-IN')}</div>
                  <div class="text-xs text-gray-400 mt-0.5">Share of Total Takaful: ${params.percent}%</div>`;
        }
      },
      legend: {
        bottom: '2%',
        left: 'center',
        itemWidth: 10,
        itemHeight: 10,
        textStyle: { color: '#d1d5db', fontSize: 10 }
      },
      series: [
        {
          name: 'Takaful Fund Allocation',
          type: 'pie',
          radius: ['52%', '76%'],
          center: ['50%', '44%'],
          avoidLabelOverlap: false,
          padAngle: 4,
          itemStyle: { borderRadius: 8 },
          label: {
            show: true,
            position: 'center',
            formatter: () => `{val|${remainingPct}%}\n{sub|Retained Balance}`,
            rich: {
              val: {
                color: '#10b981',
                fontSize: 20,
                fontWeight: 'bold',
                lineHeight: 24
              },
              sub: {
                color: '#9ca3af',
                fontSize: 10,
                lineHeight: 14
              }
            }
          },
          emphasis: {
            label: {
              show: true,
              fontSize: 14,
              fontWeight: 'bold',
              color: '#fff',
              formatter: '{b}\n{d}%'
            }
          },
          data: [
            {
              value: Math.max(totalRemaining, 0),
              name: 'Takaful Retained Balance',
              itemStyle: { color: '#10b981' }
            },
            {
              value: totalDist,
              name: 'Allocated to Projects',
              itemStyle: { color: '#f5c518' }
            }
          ]
        }
      ]
    };
  }, [reportData.summary]);

  // ── Processed Data for Head Allocation & Monthly Average ──
  const processedHeadData = useMemo(() => {
    let sourceList = [];
    if (headIncludeTakaful) {
      if (reportData.headBreakdownWithBalance && reportData.headBreakdownWithBalance.length > 0) {
        sourceList = reportData.headBreakdownWithBalance.map(item => ({
          ...item,
          head: item.isBalance || item.head === 'Takaful' ? 'Takaful (Balance)' : item.head
        }));
      } else {
        const remaining = reportData.summary?.totalRemainingBalance || 0;
        const count = reportData.summary?.distributionCount || 1;
        const totalTakaful = reportData.summary?.totalTakafulCollection || 1;
        const takafulPct = totalTakaful > 0 ? Number(((remaining / totalTakaful) * 100).toFixed(1)) : 0;
        sourceList = [
          {
            head: 'Takaful (Balance)',
            totalAmount: remaining,
            monthlyAverage: count > 0 ? Math.round(remaining / count) : 0,
            percentage: takafulPct,
            isBalance: true
          },
          ...(reportData.headBreakdown || [])
        ];
      }
    } else {
      sourceList = reportData.headBreakdown || [];
    }

    let list = [...sourceList];
    if (!list.length) return [];

    if (headSortOrder === 'asc') {
      if (headChartMetric === 'average') {
        list.sort((a, b) => (a.monthlyAverage || 0) - (b.monthlyAverage || 0));
      } else {
        list.sort((a, b) => (a.totalAmount || 0) - (b.totalAmount || 0));
      }
    } else if (headSortOrder === 'alpha') {
      list.sort((a, b) => a.head.localeCompare(b.head));
    } else {
      // 'desc' default
      if (headChartMetric === 'average') {
        list.sort((a, b) => (b.monthlyAverage || 0) - (a.monthlyAverage || 0));
      } else {
        list.sort((a, b) => (b.totalAmount || 0) - (a.totalAmount || 0));
      }
    }

    if (headDisplayCount === 'top8' && list.length > 8) {
      list = list.slice(0, 8);
    }

    return list;
  }, [reportData.headBreakdown, reportData.headBreakdownWithBalance, reportData.summary, headIncludeTakaful, headChartMetric, headDisplayCount, headSortOrder]);

  // Key stats summary for Project Allocation card
  const headStats = useMemo(() => {
    const list = processedHeadData || [];
    if (!list.length) return null;

    const highestTotal = [...list].sort((a, b) => (b.totalAmount || 0) - (a.totalAmount || 0))[0];
    const sortedByAvg = [...list].sort((a, b) => (b.monthlyAverage || 0) - (a.monthlyAverage || 0));
    const highestAvg = sortedByAvg[0];
    const totalFunds = headIncludeTakaful
      ? (reportData.summary?.totalTakafulCollection || 0)
      : (reportData.summary?.totalDistributed || 0);
    const avgPerScheme = Math.round(totalFunds / list.length);

    return {
      highestTotal,
      highestAvg,
      avgPerScheme,
      count: list.length,
      hasTakaful: headIncludeTakaful
    };
  }, [processedHeadData, reportData.summary, headIncludeTakaful]);

  // 4. Project Allocation & Average Comparison (Horizontal Bar Chart)
  const headAverageOption = useMemo(() => {
    const list = processedHeadData;
    if (!list.length) return {};

    const series = [];

    if (headChartMetric === 'both' || headChartMetric === 'total') {
      series.push({
        name: 'Total Allocated',
        type: 'bar',
        barMaxWidth: 16,
        barGap: '20%',
        itemStyle: {
          borderRadius: [0, 6, 6, 0],
          color: (params) => {
            const item = list[params.dataIndex];
            if (item?.isBalance || item?.head?.includes('Takaful')) {
              return {
                type: 'linear',
                x: 0, y: 0, x2: 1, y2: 0,
                colorStops: [
                  { offset: 0, color: '#10b981' },
                  { offset: 1, color: '#059669' }
                ]
              };
            }
            return {
              type: 'linear',
              x: 0, y: 0, x2: 1, y2: 0,
              colorStops: [
                { offset: 0, color: '#f5c518' },
                { offset: 1, color: '#f97316' }
              ]
            };
          }
        },
        label: {
          show: true,
          position: 'right',
          color: (params) => {
            const item = list[params.dataIndex];
            return item?.isBalance || item?.head?.includes('Takaful') ? '#34d399' : '#fbbf24';
          },
          fontSize: 10,
          fontWeight: 'bold',
          formatter: (params) => {
            const val = Number(params.value) || 0;
            const item = list.find(h => h.head === params.name);
            const valStr = val >= 10000000 ? `₹${(val / 10000000).toFixed(2)}Cr` : val >= 100000 ? `₹${(val / 100000).toFixed(1)}L` : `₹${val.toLocaleString('en-IN')}`;
            if (item?.isBalance || item?.head?.includes('Takaful')) {
              return `${valStr} (Fund Balance)`;
            }
            return headChartMetric === 'total' && item ? `${valStr} (${item.percentage}%)` : valStr;
          }
        },
        markLine: {
          silent: true,
          symbol: 'none',
          lineStyle: { type: 'dashed', color: '#f5c518aa', width: 1.5 },
          label: {
            formatter: (params) => {
              const v = Math.round(params.value);
              return `Avg: ₹${v >= 100000 ? (v / 100000).toFixed(1) + 'L' : v.toLocaleString('en-IN')}`;
            },
            position: 'end',
            color: '#f5c518',
            fontSize: 9
          },
          data: [{ type: 'average', name: 'Avg Allocation' }]
        },
        data: list.map(h => ({
          value: h.totalAmount,
          name: h.head
        }))
      });
    }

    if (headChartMetric === 'both' || headChartMetric === 'average') {
      series.push({
        name: 'Monthly Average',
        type: 'bar',
        barMaxWidth: 16,
        barGap: '20%',
        itemStyle: {
          borderRadius: [0, 6, 6, 0],
          color: (params) => {
            const item = list[params.dataIndex];
            if (item?.isBalance || item?.head?.includes('Takaful')) {
              return {
                type: 'linear',
                x: 0, y: 0, x2: 1, y2: 0,
                colorStops: [
                  { offset: 0, color: '#14b8a6' },
                  { offset: 1, color: '#0d9488' }
                ]
              };
            }
            return {
              type: 'linear',
              x: 0, y: 0, x2: 1, y2: 0,
              colorStops: [
                { offset: 0, color: '#38bdf8' },
                { offset: 1, color: '#0ea5e9' }
              ]
            };
          }
        },
        label: {
          show: true,
          position: 'right',
          color: (params) => {
            const item = list[params.dataIndex];
            return item?.isBalance || item?.head?.includes('Takaful') ? '#2dd4bf' : '#38bdf8';
          },
          fontSize: 10,
          fontWeight: 'bold',
          formatter: (params) => {
            const val = Number(params.value) || 0;
            return val >= 100000 ? `₹${(val / 100000).toFixed(1)}L/mo` : val >= 1000 ? `₹${(val / 1000).toFixed(1)}k/mo` : `₹${val}/mo`;
          }
        },
        markLine: {
          silent: true,
          symbol: 'none',
          lineStyle: { type: 'dashed', color: '#38bdf8aa', width: 1.5 },
          label: {
            formatter: (params) => {
              const v = Math.round(params.value);
              return `Avg Run-rate: ₹${v >= 100000 ? (v / 100000).toFixed(1) + 'L' : v.toLocaleString('en-IN')}/mo`;
            },
            position: 'end',
            color: '#38bdf8',
            fontSize: 9
          },
          data: [{ type: 'average', name: 'Avg Run-Rate' }]
        },
        data: list.map(h => ({
          value: h.monthlyAverage,
          name: h.head
        }))
      });
    }

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: 'rgba(13, 27, 42, 0.95)',
        borderColor: 'rgba(245, 197, 24, 0.4)',
        borderWidth: 1,
        textStyle: { color: '#fff' },
        formatter: (params) => {
          if (!params || params.length === 0) return '';
          const name = params[0].name;
          const item = list.find(h => h.head === name) || reportData.headBreakdown?.find(h => h.head === name);
          if (!item) return '';

          const isTakaful = item.isBalance || item.head?.includes('Takaful');
          const rankIdx = list.findIndex(h => h.head === item.head) + 1;

          return `<div class="font-bold text-white mb-1.5 pb-1 border-b border-white/10 flex items-center justify-between">
                    <div class="flex items-center gap-1.5">
                      <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${isTakaful ? '#10b981' : '#f5c518'};"></span>
                      <span>${item.head}</span>
                    </div>
                    <span class="text-[10px] text-gray-400 font-normal">Rank #${rankIdx} of ${list.length}</span>
                  </div>
                  <div class="flex justify-between gap-4 py-0.5 text-xs">
                    <span class="text-gray-400">${isTakaful ? 'Retained Fund Balance:' : 'Total Allocated:'}</span>
                    <span class="font-bold ${isTakaful ? 'text-emerald-400' : 'text-gold'}">₹${item.totalAmount.toLocaleString('en-IN')}</span>
                  </div>
                  <div class="flex justify-between gap-4 py-0.5 text-xs">
                    <span class="text-gray-400">${isTakaful ? 'Monthly Avg Balance:' : 'Monthly Run-Rate:'}</span>
                    <span class="font-semibold text-sky-400">₹${item.monthlyAverage.toLocaleString('en-IN')}/mo</span>
                  </div>
                  <div class="flex justify-between gap-4 py-0.5 text-xs">
                    <span class="text-gray-400">${isTakaful ? 'Share of Takaful Pool:' : 'Share of Projects:'}</span>
                    <span class="font-semibold text-white">${item.percentage}%</span>
                  </div>
                  ${isTakaful ? '<div class="text-[10px] text-emerald-400 mt-1 pt-1 border-t border-white/5">Retained in core Takaful Fund Pool</div>' : ''}`;
        }
      },
      legend: {
        show: headChartMetric === 'both',
        data: ['Total Allocated', 'Monthly Average'],
        top: '1%',
        right: '2%',
        textStyle: { color: '#9ca3af', fontSize: 11 }
      },
      grid: {
        left: '2%',
        right: '18%',
        bottom: '4%',
        top: headChartMetric === 'both' ? '12%' : '8%',
        containLabel: true
      },
      xAxis: {
        type: 'value',
        axisLine: { lineStyle: { color: 'rgba(255,255,255,0.1)' } },
        splitLine: { lineStyle: { color: 'rgba(255,255,255,0.05)' } },
        axisLabel: {
          color: '#9ca3af',
          formatter: (val) => val >= 10000000 ? `${(val / 10000000).toFixed(1)}Cr` : val >= 100000 ? `${(val / 100000).toFixed(1)}L` : val >= 1000 ? `${(val / 1000).toFixed(0)}k` : val
        }
      },
      yAxis: {
        type: 'category',
        inverse: true, // Rank #1 at top!
        data: list.map(h => h.head),
        axisLine: { lineStyle: { color: 'rgba(255,255,255,0.1)' } },
        axisLabel: {
          color: '#d1d5db',
          fontSize: 11,
          formatter: (val) => val.length > 18 ? val.substring(0, 16) + '..' : val
        }
      },
      series
    };
  }, [processedHeadData, headChartMetric, reportData.headBreakdown]);

  // CRUD Distribution Heads Handlers
  const handleAddHead = async (e) => {
    e.preventDefault();
    if (!newHeadName.trim()) return;
    setHeadError('');
    setHeadSuccess('');
    try {
      const res = await client.post('/api/distribution-heads', { name: newHeadName });
      if (res.data.success) {
        setHeadSuccess('Distribution head added!');
        setNewHeadName('');
        fetchHeads();
      }
    } catch (err) {
      setHeadError(err.response?.data?.message || 'Failed to add head');
    }
  };

  const handleToggleActive = async (id) => {
    try {
      const res = await client.patch(`/api/distribution-heads/${id}/toggle`);
      if (res.data.success) {
        fetchHeads();
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to toggle status');
    }
  };

  const handleStartEdit = (head) => {
    setEditingHead(head);
    setEditingName(head.name);
  };

  const handleSaveEdit = async () => {
    if (!editingName.trim()) return;
    setHeadError('');
    setHeadSuccess('');
    try {
      const res = await client.put(`/api/distribution-heads/${editingHead._id}`, { name: editingName });
      if (res.data.success) {
        setHeadSuccess('Distribution head renamed!');
        setEditingHead(null);
        fetchHeads();
      }
    } catch (err) {
      setHeadError(err.response?.data?.message || 'Failed to rename head');
    }
  };

  const handleDeleteHead = async (id) => {
    if (!window.confirm('Are you sure you want to delete this distribution head? This will fail if it has non-zero records.')) return;
    setHeadError('');
    setHeadSuccess('');
    try {
      const res = await client.delete(`/api/distribution-heads/${id}`);
      if (res.data.success) {
        setHeadSuccess('Distribution head deleted!');
        fetchHeads();
      }
    } catch (err) {
      setHeadError(err.response?.data?.message || 'Failed to delete head');
    }
  };

  return (
    <div className="p-3 sm:p-5 md:p-6 space-y-4 sm:space-y-6 max-w-full overflow-x-hidden">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-white">
            Distribution <span className="gold-gradient-text">Management</span>
          </h1>
          <p className="text-gray-400 text-xs sm:text-sm mt-1">
            Allocate and report monthly Takaful Collections into schemes and projects with comprehensive analytics
          </p>
        </div>

        {/* Quick Report Navigation Pill */}
        <div className="flex items-center gap-2 self-start sm:self-auto">
          {activeTab === 'report' && (
            <>
              <button
                onClick={handleExportExcel}
                disabled={reportLoading || !reportData.records?.length}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold text-dark-bg bg-gradient-to-r from-gold to-gold-accent hover:shadow-lg shadow-gold/20 transition-all cursor-pointer disabled:opacity-40"
              >
                <Download className="w-3.5 h-3.5" /> Export Excel
              </button>
              <button
                onClick={handleExportCSV}
                disabled={reportLoading || !reportData.records?.length}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-gray-300 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 transition-all cursor-pointer disabled:opacity-40"
              >
                <FileText className="w-3.5 h-3.5" /> CSV
              </button>
            </>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex space-x-1.5 sm:space-x-2 border-b border-white/5 pb-2 overflow-x-auto scrollbar-none">
        <button
          onClick={() => handleTabChange('allocations')}
          className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all duration-200 cursor-pointer whitespace-nowrap shrink-0 ${
            activeTab === 'allocations' ? 'text-dark-bg bg-gold shadow-lg shadow-gold/20' : 'text-gray-400 hover:text-white hover:bg-white/5'
          }`}
        >
          <DollarSign className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> Monthly Distribution
        </button>
        <button
          onClick={() => handleTabChange('report')}
          className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all duration-200 cursor-pointer whitespace-nowrap shrink-0 ${
            activeTab === 'report' ? 'text-dark-bg bg-gold shadow-lg shadow-gold/20' : 'text-gray-400 hover:text-white hover:bg-white/5'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> Distribution Report & Graphs
        </button>
        <button
          onClick={() => handleTabChange('heads')}
          className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all duration-200 cursor-pointer whitespace-nowrap shrink-0 ${
            activeTab === 'heads' ? 'text-dark-bg bg-gold shadow-lg shadow-gold/20' : 'text-gray-400 hover:text-white hover:bg-white/5'
          }`}
        >
          <Settings className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> Manage Projects/Heads
        </button>
      </div>

      {/* ========================================== */}
      {/* VIEW 1: MONTHLY ALLOCATIONS                */}
      {/* ========================================== */}
      {activeTab === 'allocations' && (
        <div className="space-y-4 sm:space-y-6">
          {/* Filtering Controls */}
          <div className="glass-card p-4 sm:p-5 rounded-2xl border border-white/10 flex flex-wrap items-center gap-3 sm:gap-4">
            <div className="w-full sm:w-auto">
              <label className="text-xs font-bold text-gray-500 uppercase block mb-1.5">Distribution Month</label>
              <select
                value={selectedMonth}
                onChange={e => setSelectedMonth(e.target.value)}
                className="w-full sm:w-[160px] bg-[#0c1224] border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-gold/50 cursor-pointer h-10"
              >
                {MONTHS.map(m => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
            <div className="w-full sm:w-auto">
              <label className="text-xs font-bold text-gray-500 uppercase block mb-1.5">Year</label>
              <input
                type="number"
                value={selectedYear}
                disabled
                className="w-full sm:w-[120px] bg-[#0c1224]/50 border border-white/5 rounded-xl px-3 py-2 text-sm text-gray-400 focus:outline-none h-10 text-center"
              />
            </div>
            <div className="w-full sm:flex-1 text-left sm:text-right text-xs text-gray-500 font-medium">
              * Period linked with selected financial year.
            </div>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-20">
              <div className="animate-spin rounded-full h-10 w-10 border-t-2 border-b-2 border-gold" />
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Left Column: Form inputs */}
              <div className="lg:col-span-2 space-y-4">
                <form onSubmit={handleSaveAllocations} className="glass-card rounded-2xl p-4 sm:p-6 border border-white/10 space-y-4">
                  <h3 className="font-bold text-white text-base border-b border-white/5 pb-2.5 flex items-center gap-2">
                    <Sliders className="w-4 h-4 text-gold" /> Allocation Matrix
                  </h3>

                  {heads.length === 0 ? (
                    <div className="py-8 text-center text-sm text-gray-500 italic">
                      No active distribution heads configured. Go to "Manage Projects/Heads" tab to create them.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                      {heads.map(h => (
                        <div key={h._id} className="flex flex-col space-y-1">
                          <label className="text-xs text-gray-300 font-medium truncate" title={h.name}>{h.name}</label>
                          <div className="relative">
                            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500 text-xs font-bold">₹</span>
                            <input
                              type="number"
                              min="0"
                              value={allocations[h.name] || '0'}
                              onChange={e => handleInputChange(h.name, e.target.value)}
                              className="w-full bg-[#0c1224] border border-white/10 rounded-xl pl-8 pr-4 py-2 text-sm text-white focus:outline-none focus:border-gold/50"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {error && (
                    <div className="p-3.5 bg-rose-500/10 border border-rose-500/20 rounded-xl text-rose-400 text-xs flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" /> {error}
                    </div>
                  )}
                  {successMsg && (
                    <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-emerald-400 text-xs flex items-center gap-2">
                      <CheckCircle className="w-4 h-4 shrink-0" /> {successMsg}
                    </div>
                  )}

                  <div className="pt-3.5 border-t border-white/5 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => handleTabChange('report')}
                      className="text-xs text-gold hover:underline flex items-center gap-1 cursor-pointer self-start sm:self-auto"
                    >
                      <BarChart3 className="w-3.5 h-3.5" /> View Distribution Report & Average
                    </button>
                    <button
                      type="submit"
                      disabled={saving || heads.length === 0}
                      className="w-full sm:w-auto px-5 py-2.5 rounded-xl text-sm font-bold text-dark-bg bg-gold hover:bg-gold-accent disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer glow-btn text-center"
                    >
                      {saving ? 'Saving allocations...' : 'Save Distribution'}
                    </button>
                  </div>
                </form>
              </div>

              {/* Right Column: Calculations Summary Panel */}
              <div className="space-y-4">
                <div className="glass-card rounded-2xl p-4 sm:p-6 border border-white/10 space-y-4 sm:space-y-5">
                  <h3 className="font-bold text-white text-base border-b border-white/5 pb-2.5">
                    Distribution Summary
                  </h3>

                  <div className="space-y-3.5">
                    {/* Total Grand Collection */}
                    <div className="flex justify-between items-center text-sm border-b border-white/5 pb-2">
                      <span className="text-gray-400 font-medium">Total Collection (All):</span>
                      <span className="font-bold text-gray-300">₹{grandTotalCollection.toLocaleString('en-IN')}</span>
                    </div>

                    {/* Total Takaful Collection (Strictly eligible for distributions) */}
                    <div className="flex justify-between items-center text-sm border-b border-white/5 pb-2">
                      <span className="text-sky-400 font-medium">Total Takaful Collection:</span>
                      <span className="font-extrabold text-white">₹{totalCollection.toLocaleString('en-IN')}</span>
                    </div>

                    {/* Total Distributed to Projects */}
                    <div className="flex justify-between items-center text-sm border-b border-white/5 pb-2">
                      <span className="text-gray-400 font-medium">Distributed to Projects:</span>
                      <span className="font-extrabold text-gold">₹{totalAllocated.toLocaleString('en-IN')}</span>
                    </div>

                    {/* Remaining Takaful Balance (Retained in Takaful Fund) */}
                    <div className="flex justify-between items-center text-sm pt-1">
                      <span className="text-emerald-400 font-semibold">Remaining Takaful (Balance):</span>
                      <span className={`text-base font-black ${remainingBalance >= 0 ? 'text-gold' : 'text-rose-400'}`}>
                        ₹{remainingBalance.toLocaleString('en-IN')}
                      </span>
                    </div>
                  </div>

                  {remainingBalance < 0 && (
                    <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-rose-400 text-xs flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>Warning: Total allocated amount exceeds the month's Takaful collections.</span>
                    </div>
                  )}

                  {remainingBalance >= 0 && (
                    <div className="p-3 bg-emerald-500/5 border border-emerald-500/10 rounded-xl text-emerald-400 text-[11px] flex items-start gap-2">
                      <CheckCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        Budget balanced. The unallocated ₹{remainingBalance.toLocaleString('en-IN')} remains in the core <strong>Takaful Balance</strong> itself.
                      </span>
                    </div>
                  )}
                </div>

                <div className="glass-card rounded-2xl p-5 border border-white/5 text-xs text-gray-500 space-y-2">
                  <p className="font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5 text-gold" /> Accounting Rules:
                  </p>
                  <p>1. <strong>Total Collection</strong> includes all inflows (Takaful + Additional Collections).</p>
                  <p>2. <strong>Total Takaful Collection</strong> is the specific fund distributed into projects and schemes.</p>
                  <p>3. <strong>Remaining Balance</strong> is the unallocated portion of Takaful Collection, retained as the Takaful Fund itself.</p>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================== */}
      {/* VIEW 2: DISTRIBUTION REPORT & ANALYTICS    */}
      {/* ========================================== */}
      {activeTab === 'report' && (
        <div className="space-y-6">
          {/* ── Select Reporting Duration Toolbar ── */}
          <div className="glass-card p-4 sm:p-5 rounded-2xl border border-white/10 space-y-4">
            {/* Header / Active Duration Label */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <label className="text-xs font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-gold" />
                Select Reporting Duration
              </label>
              <div className="flex items-center gap-2">
                {reportingPeriodLabel && (
                  <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-gold/15 text-gold border border-gold/30">
                    Active Period: {reportingPeriodLabel}
                  </span>
                )}
                <span className="text-[11px] text-emerald-400 font-medium hidden md:inline">
                  Recalculates summaries, graphs & project allocations dynamically
                </span>
              </div>
            </div>

            {/* Row 1: Duration Presets */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
              {DURATION_PRESETS.map(preset => {
                const isActive = periodType === preset.id;
                return (
                  <button
                    key={preset.id}
                    onClick={() => setPeriodType(preset.id)}
                    className={`flex flex-col items-center justify-center p-2.5 sm:p-3 rounded-xl border text-center transition cursor-pointer ${
                      isActive
                        ? 'bg-gold/15 border-gold text-gold shadow-lg shadow-gold/10'
                        : 'bg-white/[0.02] border-white/5 text-gray-300 hover:border-white/20 hover:bg-white/5'
                    }`}
                  >
                    <span className="text-xs font-extrabold">{preset.label}</span>
                    <span className="text-[10px] text-gray-400 mt-0.5 line-clamp-1">{preset.desc}</span>
                  </button>
                );
              })}
            </div>

            {/* Row 2: Secondary Controls (FY Selector, Custom Month Range, Sort, Search, Export) */}
            <div className="pt-3 border-t border-white/5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 flex-1">
                {/* Conditional: Financial Year Selector */}
                {periodType === 'financialYear' && (
                  <div className="w-full sm:w-auto">
                    <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                      Financial Year
                    </label>
                    <select
                      value={reportFY}
                      onChange={e => setReportFY(e.target.value)}
                      className="w-full sm:w-[170px] bg-[#0c1224] border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-gold/50 cursor-pointer h-9"
                    >
                      <option value="all">All Financial Years</option>
                      {financialYears.filter(fy => fy._id !== 'all').map(fy => (
                        <option key={fy._id} value={fy.startYear ? fy.startYear.toString() : (fy.year || fy._id)}>
                          {fy.label || fy.year}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Conditional: Custom Month Range Pickers */}
                {periodType === 'custom' && (
                  <div className="flex flex-wrap sm:flex-nowrap items-end gap-2">
                    <div>
                      <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                        Start Month
                      </label>
                      <input
                        type="month"
                        value={customRange.startMonth || ''}
                        onChange={e => {
                          const val = e.target.value;
                          if (!val) return;
                          setCustomRange(prev => ({ ...prev, startMonth: val }));
                        }}
                        className="bg-[#0c1224] border border-white/10 rounded-xl px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-gold/50 cursor-pointer h-9 [color-scheme:dark]"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                        End Month
                      </label>
                      <input
                        type="month"
                        value={customRange.endMonth || ''}
                        onChange={e => {
                          const val = e.target.value;
                          if (!val) return;
                          setCustomRange(prev => ({ ...prev, endMonth: val }));
                        }}
                        className="bg-[#0c1224] border border-white/10 rounded-xl px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-gold/50 cursor-pointer h-9 [color-scheme:dark]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleApplyCustomRange}
                      className="h-9 px-3.5 bg-gradient-to-r from-gold to-gold-accent text-dark-bg font-extrabold rounded-xl text-xs flex items-center gap-1.5 cursor-pointer hover:shadow-lg shadow-gold/20 transition-all shrink-0"
                    >
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                      <span>Apply</span>
                    </button>
                  </div>
                )}

                {/* Sort by Date Control */}
                <div className="w-full sm:w-auto">
                  <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                    Order by Date
                  </label>
                  <button
                    type="button"
                    onClick={handleToggleSortDate}
                    className="w-full sm:w-auto flex items-center justify-center gap-1.5 bg-[#0c1224] hover:bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs font-semibold text-white transition-all cursor-pointer h-9"
                    title="Click to toggle sorting direction by date"
                  >
                    {reportSortDir === 'desc' ? (
                      <>
                        <ArrowDown className="w-3.5 h-3.5 text-gold" />
                        <span>Date (Newest First)</span>
                      </>
                    ) : (
                      <>
                        <ArrowUp className="w-3.5 h-3.5 text-gold" />
                        <span>Date (Oldest First)</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Refresh Button */}
                <div className="self-end">
                  <button
                    onClick={fetchReportData}
                    disabled={reportLoading}
                    className="p-2 rounded-xl bg-[#0c1224] hover:bg-white/5 border border-white/10 text-gray-400 hover:text-white transition-all cursor-pointer h-9 flex items-center justify-center"
                    title="Refresh Report Data"
                  >
                    <RefreshCw className={`w-4 h-4 ${reportLoading ? 'animate-spin text-gold' : ''}`} />
                  </button>
                </div>
              </div>

              {/* Right Side: Search and Excel/CSV Export */}
              <div className="flex flex-wrap sm:flex-nowrap items-end gap-2.5">
                {/* Search filter for table */}
                <div className="w-full sm:w-56">
                  <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                    Search Records
                  </label>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                    <input
                      type="text"
                      placeholder="Filter month, year, or head..."
                      value={reportSearchQuery}
                      onChange={e => setReportSearchQuery(e.target.value)}
                      className="w-full bg-[#0c1224] border border-white/10 rounded-xl pl-9 pr-3 py-1.5 text-xs text-white focus:outline-none focus:border-gold/50 h-9"
                    />
                  </div>
                </div>

                {/* Export Excel Button */}
                <div className="self-end">
                  <button
                    onClick={handleExportExcel}
                    disabled={reportLoading || !reportData.records?.length}
                    className="flex items-center gap-1.5 px-3 py-2 bg-gradient-to-r from-gold to-gold-accent text-dark-bg font-extrabold rounded-xl text-xs transition-all cursor-pointer hover:shadow-lg shadow-gold/20 h-9 shrink-0 disabled:opacity-40"
                    title="Export Distribution Report to Excel"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export Excel</span>
                  </button>
                </div>

                {/* Export CSV Button */}
                <div className="self-end">
                  <button
                    onClick={handleExportCSV}
                    disabled={reportLoading || !reportData.records?.length}
                    className="flex items-center gap-1.5 px-3 py-2 bg-[#0c1224] hover:bg-white/5 border border-white/10 text-gray-300 hover:text-white font-semibold rounded-xl text-xs transition-all cursor-pointer h-9 shrink-0 disabled:opacity-40"
                    title="Export Distribution Report to CSV"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>CSV</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {reportLoading ? (
            <div className="flex items-center justify-center py-24">
              <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-gold" />
            </div>
          ) : reportError ? (
            <div className="p-4 bg-rose-500/10 border border-rose-500/20 rounded-2xl text-rose-400 text-sm flex items-center gap-3">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <span>{reportError}</span>
            </div>
          ) : (
            <>
              {/* ========================================== */}
              {/* SUMMARY & AVERAGE CARDS                   */}
              {/* ========================================== */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                {/* 1. Total Collection & Total Takaful Collection */}
                <div className="glass-card rounded-2xl p-4 sm:p-5 border border-white/10 relative overflow-hidden">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="text-xs font-bold text-sky-400 uppercase tracking-wider">Total Takaful Collection</p>
                      <h3 className="text-xl sm:text-2xl font-black text-white mt-1.5 font-sans">
                        ₹{(reportData.summary?.totalTakafulCollection || 0).toLocaleString('en-IN')}
                      </h3>
                    </div>
                    <div className="p-2 sm:p-2.5 bg-sky-500/10 border border-sky-500/20 rounded-xl text-sky-400">
                      <DollarSign className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                  </div>
                  <div className="mt-3 pt-3 border-t border-white/5 flex items-center justify-between text-xs text-gray-400">
                    <span>Total Collection (All):</span>
                    <span className="font-bold text-gray-300">
                      ₹{(reportData.summary?.totalGrandCollection || 0).toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>

                {/* 2. Monthly Average Distribution (PROMINENT AVERAGE - CLICKABLE MODAL) */}
                <div
                  onClick={() => setShowAveragesModal(true)}
                  className="glass-card rounded-2xl p-4 sm:p-5 border border-white/10 relative overflow-hidden bg-gradient-to-br from-white/[0.03] to-gold/[0.05] cursor-pointer hover:border-gold/40 hover:bg-gold/[0.03] transition-all group"
                  title="Click to view all monthly averages breakdown"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-bold text-gold uppercase tracking-wider">Monthly Average Distributed</p>
                        <span className="text-[10px] bg-gold/20 text-gold px-1.5 py-0.2 rounded font-bold">AVG</span>
                      </div>
                      <h3 className="text-xl sm:text-2xl font-black text-gold mt-1.5 font-sans group-hover:scale-[1.02] transition-transform">
                        ₹{(reportData.summary?.monthlyAverageDistributed || 0).toLocaleString('en-IN')}
                        <span className="text-xs text-gray-400 font-normal ml-1">/mo</span>
                      </h3>
                    </div>
                    <div className="p-2 sm:p-2.5 bg-gold/20 border border-gold/30 rounded-xl text-gold group-hover:bg-gold/30 transition-colors">
                      <Calculator className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                  </div>
                  <div className="mt-3 pt-3 border-t border-white/5 flex items-center justify-between text-xs text-gray-400">
                    <span>Avg Takaful Collection:</span>
                    <div className="flex items-center gap-1">
                      <span className="font-semibold text-gray-300">
                        ₹{(reportData.summary?.monthlyAverageTakafulCollection || 0).toLocaleString('en-IN')}/mo
                      </span>
                      <span className="text-[10px] text-gold font-bold underline ml-1 group-hover:text-amber-300">
                        View All &rarr;
                      </span>
                    </div>
                  </div>
                </div>

                {/* 3. Distributed vs Remaining Takaful Balance */}
                <div className="glass-card rounded-2xl p-4 sm:p-5 border border-white/10 relative overflow-hidden">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="text-xs font-bold text-emerald-400 uppercase tracking-wider">Remaining Takaful (Balance)</p>
                      <h3 className="text-xl sm:text-2xl font-black text-emerald-400 mt-1.5 font-sans">
                        ₹{(reportData.summary?.totalRemainingBalance || 0).toLocaleString('en-IN')}
                      </h3>
                    </div>
                    <div className="p-2 sm:p-2.5 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-emerald-400">
                      <TrendingUp className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                  </div>
                  <div className="mt-3 pt-3 border-t border-white/5 flex items-center justify-between text-xs text-gray-400">
                    <span>Total Distributed:</span>
                    <span className="font-bold text-gold">
                      ₹{(reportData.summary?.totalDistributed || 0).toLocaleString('en-IN')} ({reportData.summary?.averageDistributionRate || 0}%)
                    </span>
                  </div>
                </div>

                {/* 4. Peak / Highest Month */}
                <div className="glass-card rounded-2xl p-4 sm:p-5 border border-white/10 relative overflow-hidden">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">Highest Distributed Month</p>
                      <h3 className="text-lg sm:text-xl font-bold text-white mt-1.5 truncate">
                        {reportData.summary?.highestMonth ? (
                          `${reportData.summary.highestMonth.month} '${String(reportData.summary.highestMonth.year).slice(-2)}`
                        ) : (
                          'N/A'
                        )}
                      </h3>
                    </div>
                    <div className="p-2 sm:p-2.5 bg-purple-500/10 border border-purple-500/20 rounded-xl text-purple-400">
                      <Award className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                  </div>
                  <div className="mt-3 pt-3 border-t border-white/5 flex items-center justify-between text-xs text-gray-400">
                    <span>Allocated:</span>
                    <span className="font-bold text-purple-300">
                      {reportData.summary?.highestMonth ? (
                        `₹${(reportData.summary.highestMonth.amount || 0).toLocaleString('en-IN')}`
                      ) : (
                        '₹0'
                      )}
                    </span>
                  </div>
                </div>
              </div>

              {/* Informational Accounting Pill */}
              <div className="p-3 sm:p-3.5 bg-white/[0.02] border border-white/10 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 text-xs text-gray-400">
                <div className="flex items-center gap-2">
                  <Info className="w-4 h-4 text-gold shrink-0" />
                  <span>
                    <strong>Accounting Structure:</strong> Total Collection includes all funds. In distributions, only <strong>Total Takaful Collection</strong> is allocated to projects; whatever is not distributed is logged as the <strong>Takaful Balance</strong> itself.
                  </span>
                </div>
                <div className="font-semibold text-white shrink-0">
                  Projects (₹{(reportData.summary?.totalDistributed || 0).toLocaleString('en-IN')}) + Takaful Balance (₹{(reportData.summary?.totalRemainingBalance || 0).toLocaleString('en-IN')}) = ₹{(reportData.summary?.totalTakafulCollection || 0).toLocaleString('en-IN')} (100%)
                </div>
              </div>

              {/* ========================================== */}
              {/* INTERACTIVE GRAPHS SECTION                 */}
              {/* ========================================== */}
              <div className="space-y-6">
                {/* Row 1: Monthly Trend vs Dedicated Takaful Fund Graph */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
                  {/* Graph 1: Monthly Distribution Trend with Average MarkLine */}
                  <div className="lg:col-span-2 glass-card rounded-2xl p-4 sm:p-6 border border-white/10 flex flex-col justify-between">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between mb-4 gap-2.5">
                      <div>
                        <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                          <TrendingUp className="w-4 h-4 text-gold shrink-0" />
                          <span>Monthly Distribution Trend & Average</span>
                        </h3>
                        <p className="text-xs text-gray-400 mt-0.5">
                          Track month-by-month allocations, remaining Takaful balance, monthly average (dotted line), and collections
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowAveragesModal(true)}
                        className="text-xs font-semibold px-3 py-1.5 rounded-full bg-gold/10 hover:bg-gold/20 border border-gold/30 hover:border-gold/50 text-gold transition-all flex items-center gap-1.5 cursor-pointer shadow-sm group self-start sm:self-auto shrink-0"
                        title="Click to view all monthly averages and project breakdown"
                      >
                        <Calculator className="w-3.5 h-3.5 group-hover:scale-110 transition-transform" />
                        <span>Avg: ₹{(reportData.summary?.monthlyAverageDistributed || 0).toLocaleString('en-IN')}/mo</span>
                        <span className="text-[10px] bg-gold/25 group-hover:bg-gold/40 px-1.5 py-0.2 rounded text-gold font-bold transition-colors">
                          View All
                        </span>
                      </button>
                    </div>
                    <div className="h-72 sm:h-80 w-full">
                      <EChartWrapper option={monthlyTrendOption} />
                    </div>
                  </div>

                  {/* Graph 2: Dedicated Separate Graph for Takaful */}
                  <div className="glass-card rounded-2xl p-4 sm:p-6 border border-white/10 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm sm:text-base font-bold text-emerald-400 flex items-center gap-2">
                          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                          <span>Takaful Fund Allocation</span>
                        </h3>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0">
                          Fund Pool
                        </span>
                      </div>
                      <p className="text-xs text-gray-400 mt-0.5">
                        Takaful Collection split: Retained Balance vs Distributed to Projects
                      </p>
                    </div>
                    <div className="h-64 sm:h-72 my-1 w-full">
                      <EChartWrapper option={takafulFundOption} />
                    </div>
                    <div className="pt-3 border-t border-white/5 flex items-center justify-between text-xs">
                      <span className="text-gray-400">Total Takaful Pool:</span>
                      <span className="font-bold text-white">
                        ₹{(reportData.summary?.totalTakafulCollection || 0).toLocaleString('en-IN')}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Row 2: Project Distribution Share (AVOIDS TAKAFUL) vs Head Averages */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
                  {/* Graph 3: Project Distribution Share (STRICTLY Project Heads - NO Takaful) */}
                  <div className="lg:col-span-5 glass-card rounded-2xl p-4 sm:p-5 border border-white/10 flex flex-col justify-between space-y-3.5">
                    {/* Card Header & Controls */}
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                            <PieChart className="w-4 h-4 text-gold shrink-0" />
                            <span>Distribution Share</span>
                          </h3>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-gold/10 text-gold border border-gold/20 shrink-0">
                            Projects Only
                          </span>
                        </div>

                        {/* View Switchers: Donut / Rose / Ranked Bars */}
                        <div className="flex items-center gap-1 bg-[#0c1224] p-1 rounded-xl border border-white/10 text-[11px]">
                          <button
                            type="button"
                            onClick={() => setShareChartType('donut')}
                            className={`px-2 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                              shareChartType === 'donut'
                                ? 'bg-gold text-dark-bg shadow-sm'
                                : 'text-gray-400 hover:text-white'
                            }`}
                            title="Donut Chart View"
                          >
                            Donut
                          </button>
                          <button
                            type="button"
                            onClick={() => setShareChartType('rose')}
                            className={`px-2 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                              shareChartType === 'rose'
                                ? 'bg-gold text-dark-bg shadow-sm'
                                : 'text-gray-400 hover:text-white'
                            }`}
                            title="Nightingale Rose Area View"
                          >
                            Rose
                          </button>
                          <button
                            type="button"
                            onClick={() => setShareChartType('bars')}
                            className={`px-2 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                              shareChartType === 'bars'
                                ? 'bg-gold text-dark-bg shadow-sm'
                                : 'text-gray-400 hover:text-white'
                            }`}
                            title="Ranked Progress Bars View"
                          >
                            <List className="w-3.5 h-3.5 inline mr-1" />
                            Ranked
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between mt-1">
                        <p className="text-xs text-gray-400">
                          Proportion of distributed funds allocated among project heads (excluding Takaful)
                        </p>
                        {(reportData.headBreakdown?.length || 0) > 7 && shareChartType !== 'bars' && (
                          <button
                            type="button"
                            onClick={() => setShareGroupMode(shareGroupMode === 'all' ? 'top' : 'all')}
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-lg border transition-all cursor-pointer shrink-0 ml-2 ${
                              shareGroupMode === 'top'
                                ? 'bg-sky-500/15 text-sky-400 border-sky-500/30'
                                : 'bg-white/5 text-gray-400 border-white/10 hover:text-white'
                            }`}
                          >
                            {shareGroupMode === 'top' ? 'Top 6 + Others' : 'Show All'}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Chart / List Visual Area */}
                    {shareChartType === 'bars' ? (
                      /* Full Ranked Progress Bars View */
                      <div className="max-h-[340px] overflow-y-auto space-y-2 custom-scrollbar pr-1.5 py-1">
                        {processedShareData.map((h, idx) => {
                          const isTop = idx === 0;
                          return (
                            <div
                              key={h.head}
                              onMouseEnter={() => setHoveredHead(h.head)}
                              onMouseLeave={() => setHoveredHead(null)}
                              className={`p-2.5 rounded-xl border transition-all cursor-pointer ${
                                hoveredHead === h.head
                                  ? 'bg-white/[0.06] border-gold/40 shadow-sm'
                                  : 'bg-white/[0.02] border-white/5 hover:border-white/15'
                              }`}
                            >
                              <div className="flex items-center justify-between text-xs mb-1.5">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black shrink-0 ${
                                    isTop
                                      ? 'bg-gold text-dark-bg'
                                      : idx === 1
                                        ? 'bg-slate-300 text-dark-bg'
                                        : idx === 2
                                          ? 'bg-amber-700 text-white'
                                          : 'bg-white/10 text-gray-400'
                                  }`}>
                                    {idx + 1}
                                  </span>
                                  <span className="font-bold text-white truncate" title={h.head}>
                                    {h.head}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="font-extrabold text-white">
                                    ₹{(h.totalAmount || 0).toLocaleString('en-IN')}
                                  </span>
                                  <span className="font-bold text-[11px] px-1.5 py-0.5 rounded-md bg-white/5 text-gold border border-white/10">
                                    {h.percentage}%
                                  </span>
                                </div>
                              </div>
                              <div className="w-full bg-white/5 h-2 rounded-full overflow-hidden">
                                <div
                                  className="h-full rounded-full transition-all duration-500"
                                  style={{
                                    width: `${Math.min(100, Math.max(3, h.percentage))}%`,
                                    backgroundColor: h.color
                                  }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      /* Donut or Rose Chart + Sleek Scrollable Project Breakdown */
                      <div className="space-y-3">
                        <div className="h-60 sm:h-64 w-full relative">
                          <EChartWrapper option={projectShareOption} />
                        </div>

                        {/* Interactive Project Breakdown List */}
                        <div className="bg-[#0c1224]/80 p-2.5 rounded-xl border border-white/5 space-y-1.5">
                          <div className="flex items-center justify-between text-[11px] font-bold text-gray-400 uppercase tracking-wider px-1">
                            <span>Project Breakdown</span>
                            <span className="text-gray-500 font-normal">
                              {processedShareData.length} Schemes • Scroll for all
                            </span>
                          </div>

                          <div className="max-h-36 overflow-y-auto space-y-1 custom-scrollbar pr-1">
                            {processedShareData.map((h, idx) => {
                              const isHovered = hoveredHead === h.head;
                              return (
                                <div
                                  key={h.head}
                                  onMouseEnter={() => setHoveredHead(h.head)}
                                  onMouseLeave={() => setHoveredHead(null)}
                                  className={`flex items-center justify-between py-1.5 px-2 rounded-lg text-xs transition-all cursor-pointer ${
                                    isHovered
                                      ? 'bg-gold/15 text-white font-bold border border-gold/30'
                                      : 'hover:bg-white/5 text-gray-300'
                                  }`}
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span
                                      className="w-2.5 h-2.5 rounded-full shrink-0 shadow-sm"
                                      style={{ backgroundColor: h.color }}
                                    />
                                    <span className="truncate text-left" title={h.head}>
                                      {h.head}
                                    </span>
                                  </div>

                                  <div className="flex items-center gap-2 shrink-0 ml-2">
                                    <span className="font-semibold text-gray-200">
                                      ₹{(h.totalAmount || 0).toLocaleString('en-IN')}
                                    </span>
                                    <span
                                      className="text-[10px] font-extrabold px-1.5 py-0.2 rounded"
                                      style={{
                                        backgroundColor: `${h.color}22`,
                                        color: h.color,
                                        border: `1px solid ${h.color}44`
                                      }}
                                    >
                                      {h.percentage}%
                                    </span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Card Footer */}
                    <div className="pt-3 border-t border-white/5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5">
                        <span className="text-gray-400">Total Distributed:</span>
                        <span className="font-extrabold text-gold">
                          ₹{(reportData.summary?.totalDistributed || 0).toLocaleString('en-IN')}
                        </span>
                      </div>
                      {reportData.headBreakdown?.[0] && (
                        <div className="text-[11px] text-gray-400">
                          Top: <span className="text-white font-bold">{reportData.headBreakdown[0].head}</span> ({reportData.headBreakdown[0].percentage}%)
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Graph 4: Project Allocation Ranking & Average Comparison */}
                  <div className="lg:col-span-7 glass-card rounded-2xl p-4 sm:p-5 border border-white/10 flex flex-col justify-between space-y-3.5">
                    {/* Header with Title and Mode Controls */}
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                            <BarChart3 className="w-4 h-4 text-gold shrink-0" />
                            <span>Project Allocation & Monthly Average Comparison</span>
                          </h3>
                        </div>

                        {/* Metric View Switcher */}
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {/* Toggle Include Takaful */}
                          <button
                            type="button"
                            onClick={() => setHeadIncludeTakaful(!headIncludeTakaful)}
                            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-bold transition-all cursor-pointer border ${
                              headIncludeTakaful
                                ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40 shadow-sm shadow-emerald-500/10'
                                : 'bg-white/5 text-gray-400 border-white/10 hover:text-white hover:bg-white/10'
                            }`}
                            title="Toggle inclusion of Takaful Retained Fund Balance in comparison"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>{headIncludeTakaful ? 'Takaful Included' : '+ Include Takaful'}</span>
                          </button>

                          <div className="flex items-center gap-1 bg-[#0c1224] p-1 rounded-xl border border-white/10 text-[11px]">
                            <button
                              type="button"
                              onClick={() => setHeadChartMetric('both')}
                              className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                                headChartMetric === 'both'
                                  ? 'bg-gold text-dark-bg shadow-sm'
                                  : 'text-gray-400 hover:text-white'
                              }`}
                              title="Dual Comparison: Total & Monthly Average"
                            >
                              Both
                            </button>
                            <button
                              type="button"
                              onClick={() => setHeadChartMetric('total')}
                              className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                                headChartMetric === 'total'
                                  ? 'bg-gold text-dark-bg shadow-sm'
                                  : 'text-gray-400 hover:text-white'
                              }`}
                              title="Total Funds Allocated per Scheme"
                            >
                              Total
                            </button>
                            <button
                              type="button"
                              onClick={() => setHeadChartMetric('average')}
                              className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                                headChartMetric === 'average'
                                  ? 'bg-gold text-dark-bg shadow-sm'
                                  : 'text-gray-400 hover:text-white'
                              }`}
                              title="Monthly Average Run-Rate (₹/mo)"
                            >
                              Avg/Mo
                            </button>
                            <button
                              type="button"
                              onClick={() => setHeadChartMetric('table')}
                              className={`px-2 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                                headChartMetric === 'table'
                                  ? 'bg-gold text-dark-bg shadow-sm'
                                  : 'text-gray-400 hover:text-white'
                              }`}
                              title="Detailed Matrix Table"
                            >
                              <Table className="w-3.5 h-3.5 inline mr-1" />
                              Matrix
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Subtitle & Secondary Filters Row */}
                      <div className="flex flex-wrap items-center justify-between gap-2 mt-1.5 pt-1.5 border-t border-white/5 text-xs text-gray-400">
                        <p className="line-clamp-1">
                          Comparing total funds received vs monthly average run-rate per project head
                        </p>

                        <div className="flex items-center gap-2">
                          {/* Limit Toggle */}
                          <div className="flex items-center gap-1 bg-[#0c1224] p-0.5 rounded-lg border border-white/10 text-[10px]">
                            <button
                              type="button"
                              onClick={() => setHeadDisplayCount('top8')}
                              className={`px-2 py-0.5 rounded font-bold transition-all cursor-pointer ${
                                headDisplayCount === 'top8'
                                  ? 'bg-white/20 text-white'
                                  : 'text-gray-400 hover:text-white'
                              }`}
                            >
                              Top 8
                            </button>
                            <button
                              type="button"
                              onClick={() => setHeadDisplayCount('all')}
                              className={`px-2 py-0.5 rounded font-bold transition-all cursor-pointer ${
                                headDisplayCount === 'all'
                                  ? 'bg-white/20 text-white'
                                  : 'text-gray-400 hover:text-white'
                              }`}
                            >
                              All ({(reportData.headBreakdown || []).length})
                            </button>
                          </div>

                          {/* Sort Toggle */}
                          <button
                            type="button"
                            onClick={() => setHeadSortOrder(prev => prev === 'desc' ? 'asc' : prev === 'asc' ? 'alpha' : 'desc')}
                            className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#0c1224] hover:bg-white/10 border border-white/10 text-[10px] text-gray-300 font-semibold cursor-pointer transition-colors"
                            title="Toggle sorting (Highest, Lowest, or Alphabetical)"
                          >
                            <ArrowUpDown className="w-3 h-3 text-gold" />
                            <span>
                              {headSortOrder === 'desc' ? 'Highest' : headSortOrder === 'asc' ? 'Lowest' : 'A-Z'}
                            </span>
                          </button>
                        </div>
                      </div>

                      {/* Quick Benchmark Stat Chips */}
                      {headStats && (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
                          <div className="bg-white/[0.02] border border-white/5 rounded-xl px-2.5 py-1.5">
                            <span className="text-[10px] text-gray-400 block font-medium">Top Scheme</span>
                            <span className="text-xs font-bold text-gold truncate block" title={headStats.highestTotal?.head}>
                              {headStats.highestTotal?.head || '—'}
                            </span>
                            <span className="text-[10px] text-gray-400 block">
                              ₹{(headStats.highestTotal?.totalAmount || 0).toLocaleString('en-IN')}
                            </span>
                          </div>

                          <div className="bg-white/[0.02] border border-white/5 rounded-xl px-2.5 py-1.5">
                            <span className="text-[10px] text-gray-400 block font-medium">Top Run-Rate</span>
                            <span className="text-xs font-bold text-sky-400 truncate block" title={headStats.highestAvg?.head}>
                              {headStats.highestAvg?.head || '—'}
                            </span>
                            <span className="text-[10px] text-gray-400 block">
                              ₹{(headStats.highestAvg?.monthlyAverage || 0).toLocaleString('en-IN')}/mo
                            </span>
                          </div>

                          <div className="bg-white/[0.02] border border-white/5 rounded-xl px-2.5 py-1.5">
                            <span className="text-[10px] text-gray-400 block font-medium">Avg per Scheme</span>
                            <span className="text-xs font-bold text-white block mt-0.5">
                              ₹{headStats.avgPerScheme.toLocaleString('en-IN')}
                            </span>
                            <span className="text-[10px] text-emerald-400 block font-medium">Benchmark</span>
                          </div>

                          <div className="bg-white/[0.02] border border-white/5 rounded-xl px-2.5 py-1.5">
                            <span className="text-[10px] text-gray-400 block font-medium">Active Schemes</span>
                            <span className="text-xs font-bold text-white block mt-0.5">
                              {headStats.count} {headIncludeTakaful ? 'Heads' : 'Projects'}
                            </span>
                            <span className="text-[10px] text-gray-400 block">{headIncludeTakaful ? 'Incl. Takaful' : 'Excl. Takaful'}</span>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Chart or Matrix Visual Area */}
                    {headChartMetric === 'table' ? (
                      /* Matrix Comparison Table */
                      <div className="max-h-[360px] overflow-y-auto overflow-x-auto rounded-xl border border-white/10 bg-[#070b16] custom-scrollbar">
                        <table className="w-full text-xs text-left border-collapse">
                          <thead className="sticky top-0 bg-[#0e1830] z-10">
                            <tr className="border-b border-white/10 text-gray-400 uppercase text-[10px] tracking-wider font-semibold">
                              <th className="py-2.5 px-3">#</th>
                              <th className="py-2.5 px-3">Project Scheme</th>
                              <th className="py-2.5 px-3 text-right">Total Allocated</th>
                              <th className="py-2.5 px-3 text-center">Share (%)</th>
                              <th className="py-2.5 px-3 text-right">Monthly Run-rate</th>
                              <th className="py-2.5 px-3 text-center">vs Avg Scheme</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-white/5">
                            {processedHeadData.map((h, idx) => {
                              const avg = headStats?.avgPerScheme || 1;
                              const diff = (h.totalAmount || 0) - avg;
                              const diffPct = avg > 0 ? ((diff / avg) * 100).toFixed(1) : 0;
                              const isAbove = diff >= 0;
                              const isTakaful = h.isBalance || h.head?.includes('Takaful');

                              return (
                                <tr key={h.head} className={`transition-colors ${isTakaful ? 'bg-emerald-500/[0.06] hover:bg-emerald-500/[0.1]' : 'hover:bg-white/[0.03]'}`}>
                                  <td className="py-2 px-3 text-gray-400 font-mono text-[11px]">
                                    {idx + 1}
                                  </td>
                                  <td className="py-2 px-3 font-bold text-white">
                                    <div className="flex items-center gap-2">
                                      <span>{h.head}</span>
                                      {isTakaful && (
                                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 font-bold uppercase tracking-wider">
                                          Fund
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td className={`py-2 px-3 text-right font-extrabold ${isTakaful ? 'text-emerald-400' : 'text-gold'}`}>
                                    ₹{(h.totalAmount || 0).toLocaleString('en-IN')}
                                  </td>
                                  <td className="py-2 px-3 text-center">
                                    <div className="flex items-center justify-center gap-1.5">
                                      <span className="font-semibold text-gray-200 text-[11px]">{h.percentage}%</span>
                                      <div className="w-12 bg-white/10 h-1.5 rounded-full overflow-hidden hidden sm:block">
                                        <div
                                          className={`h-full rounded-full ${isTakaful ? 'bg-emerald-500' : 'bg-gold'}`}
                                          style={{ width: `${Math.min(h.percentage || 0, 100)}%` }}
                                        />
                                      </div>
                                    </div>
                                  </td>
                                  <td className={`py-2 px-3 text-right font-semibold ${isTakaful ? 'text-teal-400' : 'text-sky-400'}`}>
                                    ₹{(h.monthlyAverage || 0).toLocaleString('en-IN')}<span className="text-[10px] text-gray-400 font-normal">/mo</span>
                                  </td>
                                  <td className="py-2 px-3 text-center">
                                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                      isAbove
                                        ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                                        : 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                                    }`}>
                                      {isAbove ? `+${diffPct}%` : `${diffPct}%`}
                                    </span>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      /* ECharts Horizontal Bar Chart */
                      <div className={`${headDisplayCount === 'all' && processedHeadData.length > 8 ? 'max-h-[380px] overflow-y-auto custom-scrollbar pr-1' : ''}`}>
                        <div style={{ height: `${Math.max(300, processedHeadData.length * (headChartMetric === 'both' ? 38 : 28))}px` }}>
                          <EChartWrapper option={headAverageOption} />
                        </div>
                      </div>
                    )}

                    {/* Card Legend / Visual Legend Footer */}
                    <div className="pt-2.5 border-t border-white/5 flex flex-wrap items-center justify-between gap-3 text-xs text-gray-400">
                      <div className="flex items-center gap-4 flex-wrap">
                        {(headChartMetric === 'both' || headChartMetric === 'total') && (
                          <div className="flex items-center gap-1.5">
                            <span className="w-3 h-2 rounded bg-gradient-to-r from-gold to-amber-500" />
                            <span>Total Allocated</span>
                          </div>
                        )}
                        {(headChartMetric === 'both' || headChartMetric === 'average') && (
                          <div className="flex items-center gap-1.5">
                            <span className="w-3 h-2 rounded bg-gradient-to-r from-sky-400 to-sky-600" />
                            <span>Monthly Average</span>
                          </div>
                        )}
                        {headIncludeTakaful && (
                          <div className="flex items-center gap-1.5">
                            <span className="w-3 h-2 rounded bg-gradient-to-r from-emerald-500 to-teal-500" />
                            <span className="text-emerald-400 font-medium">Takaful Fund Balance</span>
                          </div>
                        )}
                        <div className="flex items-center gap-1.5 text-[11px] text-gray-500">
                          <span className="w-3 border-t border-dashed border-gold" />
                          <span>Dashed = Benchmark Average</span>
                        </div>
                      </div>

                      <div className="text-[11px] font-medium text-gray-400">
                        Showing {processedHeadData.length} of {headIncludeTakaful ? (reportData.headBreakdownWithBalance?.length || (reportData.headBreakdown?.length + 1)) : (reportData.headBreakdown || []).length} heads
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* ========================================== */}
              {/* DISTRIBUTION REPORT TABLE (SORT BY DATE)   */}
              {/* ========================================== */}
              <div className="glass-card rounded-2xl p-4 sm:p-6 border border-white/10 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-white/5 pb-4">
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-gold shrink-0" />
                      <span>Distribution Records History</span>
                    </h3>
                    <p className="text-xs text-gray-400 mt-0.5">
                      Showing {filteredRecords.length} records • Sorted by Date ({reportSortDir === 'desc' ? 'Newest first' : 'Oldest first'})
                    </p>
                  </div>

                  <div className="flex items-center gap-2 self-start sm:self-auto">
                    <button
                      type="button"
                      onClick={handleToggleSortDate}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-gold hover:bg-gold/10 border border-gold/30 transition-all cursor-pointer whitespace-nowrap"
                    >
                      <ArrowUpDown className="w-3.5 h-3.5 shrink-0" />
                      <span>Sort by Date: {reportSortDir === 'desc' ? 'Newest First' : 'Oldest First'}</span>
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto -mx-1 sm:mx-0 px-1 sm:px-0">
                  <table className="w-full text-xs text-left border-collapse min-w-[760px]">
                    <thead>
                      <tr className="border-b border-white/10 text-gray-400 uppercase text-[10px] tracking-wider font-semibold">
                        <th
                          className="py-3 px-3 cursor-pointer hover:text-white transition-colors"
                          onClick={handleToggleSortDate}
                          title="Click to toggle date sort"
                        >
                          <div className="flex items-center gap-1.5">
                            <span>Period / Date</span>
                            {reportSortDir === 'desc' ? (
                              <ArrowDown className="w-3 h-3 text-gold" />
                            ) : (
                              <ArrowUp className="w-3 h-3 text-gold" />
                            )}
                          </div>
                        </th>
                        <th className="py-3 px-3 text-right">Total Collection (All)</th>
                        <th className="py-3 px-3 text-right">Total Takaful Collection</th>
                        <th className="py-3 px-3 text-right">Distributed (Projects)</th>
                        <th className="py-3 px-3 text-right">Remaining Takaful (Balance)</th>
                        <th className="py-3 px-3 text-center">Rate (%)</th>
                        <th className="py-3 px-3">Top Project</th>
                        <th className="py-3 px-3 text-center">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {filteredRecords.length > 0 ? (
                        filteredRecords.map(r => {
                          const isExpanded = expandedRowId === r._id;
                          return (
                            <React.Fragment key={r._id}>
                              <tr className="hover:bg-white/[0.02] transition-colors">
                                <td className="py-3 px-3 font-semibold text-white">
                                  <div className="flex items-center gap-2">
                                    <div className="w-2 h-2 rounded-full bg-gold shrink-0" />
                                    <span>{r.month} {r.year}</span>
                                  </div>
                                </td>
                                <td className="py-3 px-3 text-right text-gray-400">
                                  ₹{(r.grandTotalCollection || 0).toLocaleString('en-IN')}
                                </td>
                                <td className="py-3 px-3 text-right font-medium text-sky-400">
                                  ₹{(r.takafulCollection || 0).toLocaleString('en-IN')}
                                </td>
                                <td className="py-3 px-3 text-right font-bold text-gold">
                                  ₹{(r.totalDistributed || 0).toLocaleString('en-IN')}
                                </td>
                                <td className="py-3 px-3 text-right font-semibold">
                                  <span className={(r.remainingBalance || 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                                    ₹{(r.remainingBalance || 0).toLocaleString('en-IN')}
                                  </span>
                                </td>
                                <td className="py-3 px-3 text-center">
                                  <div className="flex flex-col items-center">
                                    <span className="font-bold text-white text-[11px] mb-1">{r.distributionRate || 0}%</span>
                                    <div className="w-16 bg-white/10 h-1.5 rounded-full overflow-hidden">
                                      <div
                                        className="h-full bg-gold rounded-full"
                                        style={{ width: `${Math.min(r.distributionRate || 0, 100)}%` }}
                                      />
                                    </div>
                                  </div>
                                </td>
                                <td className="py-3 px-3">
                                  {r.topHead ? (
                                    <div className="flex items-center gap-1.5">
                                      <span className="px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-[11px] text-gray-200 truncate max-w-[140px]" title={r.topHead.head}>
                                        {r.topHead.head}
                                      </span>
                                      <span className="text-[10px] text-gold font-semibold">
                                        ₹{r.topHead.amount.toLocaleString('en-IN')}
                                      </span>
                                    </div>
                                  ) : (
                                    <span className="text-gray-500 italic">None</span>
                                  )}
                                </td>
                                <td className="py-3 px-3 text-center">
                                  <div className="flex items-center justify-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setExpandedRowId(isExpanded ? null : r._id)}
                                      className="px-2.5 py-1 rounded-lg text-xs font-semibold text-gray-300 hover:text-white bg-white/5 hover:bg-white/10 transition-colors flex items-center gap-1 cursor-pointer"
                                      title="Toggle Head Allocations Breakdown"
                                    >
                                      <span>Details</span>
                                      {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleEditRecord(r.month, r.year)}
                                      className="p-1.5 rounded-lg text-gold hover:bg-gold/10 transition-colors cursor-pointer"
                                      title="Edit in Monthly Distribution Matrix"
                                    >
                                      <Edit3 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </td>
                              </tr>

                              {/* Accordion Detail Breakdown for this Period */}
                              {isExpanded && (
                                <tr className="bg-[#0c1224]/70">
                                  <td colSpan="8" className="p-4 border-y border-white/5">
                                    <div className="space-y-3">
                                      <div className="flex flex-wrap items-center justify-between text-xs gap-2">
                                        <h4 className="font-bold text-white flex items-center gap-2">
                                          <Sliders className="w-3.5 h-3.5 text-gold" />
                                          Distribution Breakdown for {r.month} {r.year}
                                        </h4>
                                        <div className="flex items-center gap-3">
                                          <span className="text-gray-400">
                                            Projects: <strong className="text-gold">₹{(r.totalDistributed || 0).toLocaleString('en-IN')}</strong>
                                          </span>
                                          <span className="text-gray-400">
                                            Takaful Balance: <strong className="text-emerald-400">₹{(r.remainingBalance || 0).toLocaleString('en-IN')}</strong>
                                          </span>
                                          <span className="text-gray-400">
                                            Total Takaful: <strong className="text-white">₹{(r.takafulCollection || 0).toLocaleString('en-IN')}</strong>
                                          </span>
                                        </div>
                                      </div>

                                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5 pt-1">
                                        {/* Takaful Retained Fund Balance Card (only shown when amount > 0) */}
                                        {(r.remainingBalance || 0) > 0 && (
                                          <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex flex-col justify-between">
                                            <div className="flex items-center justify-between">
                                              <span className="text-emerald-400 text-xs font-bold">
                                                Takaful (Retained Balance)
                                              </span>
                                              <span className="text-[10px] bg-emerald-500/20 text-emerald-300 px-1.5 py-0.2 rounded font-bold">
                                                FUND
                                              </span>
                                            </div>
                                            <div className="flex items-baseline justify-between mt-2">
                                              <span className="font-black text-white text-xs">
                                                ₹{(r.remainingBalance || 0).toLocaleString('en-IN')}
                                              </span>
                                              <span className="text-[10px] text-emerald-300 font-semibold">
                                                {r.takafulCollection > 0 ? ((r.remainingBalance / r.takafulCollection) * 100).toFixed(1) : 0}% of Takaful
                                              </span>
                                            </div>
                                          </div>
                                        )}

                                        {/* Project Heads (filter out heads where amount is 0) */}
                                        {(r.distributions || [])
                                          .filter(d => Number(d.amount || 0) > 0)
                                          .map((d, dIdx) => {
                                            const pct = r.totalDistributed > 0
                                              ? ((Number(d.amount) / r.totalDistributed) * 100).toFixed(1)
                                              : '0';
                                            return (
                                              <div
                                                key={dIdx}
                                                className="p-2.5 rounded-xl bg-white/[0.03] border border-white/5 flex flex-col justify-between"
                                              >
                                                <span className="text-gray-300 text-xs font-medium truncate" title={d.head}>
                                                  {d.head}
                                                </span>
                                                <div className="flex items-baseline justify-between mt-1.5">
                                                  <span className="font-bold text-white text-xs">
                                                    ₹{Number(d.amount || 0).toLocaleString('en-IN')}
                                                  </span>
                                                  <span className="text-[10px] text-gray-400 font-semibold">
                                                    {pct}% of projects
                                                  </span>
                                                </div>
                                              </div>
                                            );
                                          })}

                                        {/* Fallback if no non-zero allocations exist */}
                                        {(r.distributions || []).filter(d => Number(d.amount || 0) > 0).length === 0 && (!r.remainingBalance || r.remainingBalance <= 0) && (
                                          <div className="col-span-full py-4 text-center text-xs text-gray-500 italic">
                                            No positive allocations or balance recorded for this period.
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })
                      ) : (
                        <tr>
                          <td colSpan="8" className="py-8 text-center text-gray-500 italic">
                            No distribution records found for the selected period.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* ========================================== */}
              {/* HEAD-WISE AGGREGATE SUMMARY TABLE          */}
              {/* ========================================== */}
              {reportData.headBreakdown?.length > 0 && (
                <div className="glass-card rounded-2xl p-4 sm:p-6 border border-white/10 space-y-4">
                  <div className="border-b border-white/5 pb-3">
                    <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                      <Layers className="w-4 h-4 text-gold shrink-0" />
                      <span>Project Head Summary & Averages</span>
                    </h3>
                    <p className="text-xs text-gray-400 mt-0.5">
                      Aggregated distribution performance, monthly averages, and fund allocation across all periods including Takaful balance
                    </p>
                  </div>

                  <div className="overflow-x-auto -mx-1 sm:mx-0 px-1 sm:px-0">
                    <table className="w-full text-xs text-left border-collapse min-w-[550px]">
                      <thead>
                        <tr className="border-b border-white/10 text-gray-400 uppercase text-[10px] tracking-wider font-semibold">
                          <th className="py-2.5 px-3">Project / Scheme Head</th>
                          <th className="py-2.5 px-3 text-right">Total Allocated</th>
                          <th className="py-2.5 px-3 text-right">Monthly Average</th>
                          <th className="py-2.5 px-3 text-center">Share of Total Takaful</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {/* 1. Takaful Fund Balance Row */}
                        <tr className="hover:bg-white/[0.02] bg-emerald-500/[0.04]">
                          <td className="py-3 px-3 font-bold text-white flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full shrink-0 bg-emerald-400" />
                            <span className="text-emerald-300 font-extrabold text-sm">Takaful</span>
                            <span className="text-[10px] bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded-full font-bold uppercase tracking-wider">
                              Remaining Balance
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right font-black text-emerald-400 text-sm">
                            ₹{(reportData.summary?.totalRemainingBalance || 0).toLocaleString('en-IN')}
                          </td>
                          <td className="py-3 px-3 text-right font-bold text-emerald-300">
                            ₹{Math.round((reportData.summary?.totalRemainingBalance || 0) / (reportData.summary?.distributionCount || 1)).toLocaleString('en-IN')}/mo
                          </td>
                          <td className="py-3 px-3 text-center">
                            <span className="font-bold text-emerald-400">
                              {reportData.summary?.totalTakafulCollection > 0
                                ? (((reportData.summary?.totalRemainingBalance || 0) / reportData.summary?.totalTakafulCollection) * 100).toFixed(1)
                                : '0'}%
                            </span>
                          </td>
                        </tr>

                        {/* 2. Project Heads Rows */}
                        {reportData.headBreakdown.map((h, idx) => {
                          const shareOfTakaful = reportData.summary?.totalTakafulCollection > 0
                            ? ((h.totalAmount / reportData.summary?.totalTakafulCollection) * 100).toFixed(1)
                            : h.percentage;

                          return (
                            <tr key={idx} className="hover:bg-white/[0.01]">
                              <td className="py-2.5 px-3 font-medium text-white flex items-center gap-2">
                                <span
                                  className="w-2.5 h-2.5 rounded-full shrink-0"
                                  style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                                />
                                <span>{h.head}</span>
                              </td>
                              <td className="py-2.5 px-3 text-right font-bold text-gold">
                                ₹{h.totalAmount.toLocaleString('en-IN')}
                              </td>
                              <td className="py-2.5 px-3 text-right font-semibold text-gray-300">
                                ₹{h.monthlyAverage.toLocaleString('en-IN')}/mo
                              </td>
                              <td className="py-2.5 px-3 text-center">
                                <span className="font-semibold text-gray-200">{shareOfTakaful}%</span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot className="border-t-2 border-white/10 font-bold bg-white/[0.02]">
                        <tr>
                          <td className="py-3 px-3 text-white uppercase text-[11px] tracking-wider font-extrabold flex items-center gap-2">
                            <span>Total Takaful Collection</span>
                            <span className="text-[10px] text-gray-400 font-normal lowercase">(projects + takaful balance)</span>
                          </td>
                          <td className="py-3 px-3 text-right text-white font-black text-sm">
                            ₹{(reportData.summary?.totalTakafulCollection || 0).toLocaleString('en-IN')}
                          </td>
                          <td className="py-3 px-3 text-right text-sky-400 font-bold">
                            ₹{(reportData.summary?.monthlyAverageTakafulCollection || 0).toLocaleString('en-IN')}/mo
                          </td>
                          <td className="py-3 px-3 text-center text-gold font-black">
                            100%
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ========================================== */}
      {/* VIEW 3: HEADS CRUD VIEW                    */}
      {/* ========================================== */}
      {activeTab === 'heads' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
          {/* Create new head form */}
          <div className="space-y-4">
            <form onSubmit={handleAddHead} className="glass-card rounded-2xl p-4 sm:p-5 border border-white/10 space-y-4">
              <h3 className="font-bold text-white text-base">New Distribution Head</h3>
              
              <div className="flex flex-col space-y-1">
                <label className="text-xs text-gray-400 font-bold uppercase tracking-wider">Head Name</label>
                <input
                  type="text"
                  placeholder="e.g. Eid Food Kit"
                  value={newHeadName}
                  onChange={e => setNewHeadName(e.target.value)}
                  className="w-full bg-[#0c1224] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:border-gold/50"
                />
              </div>

              {headError && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-rose-400 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" /> {headError}
                </div>
              )}
              {headSuccess && (
                <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-emerald-400 text-xs flex items-center gap-2">
                  <CheckCircle className="w-4 h-4 shrink-0" /> {headSuccess}
                </div>
              )}

              <button
                type="submit"
                disabled={!newHeadName.trim()}
                className="w-full py-2 px-4 rounded-xl text-sm font-bold text-dark-bg bg-gold hover:bg-gold-accent disabled:opacity-50 transition-all cursor-pointer flex items-center justify-center gap-2"
              >
                <Plus className="w-4 h-4" /> Add Head
              </button>
            </form>
          </div>

          {/* List all configured heads */}
          <div className="lg:col-span-2 space-y-4">
            <div className="glass-card rounded-2xl p-4 sm:p-6 border border-white/10 space-y-4">
              <h3 className="font-bold text-white text-base border-b border-white/5 pb-2.5">
                All Distribution Heads
              </h3>

              <div className="overflow-x-auto -mx-1 sm:mx-0 px-1 sm:px-0">
                <table className="w-full text-xs text-left border-collapse min-w-[320px]">
                  <thead>
                    <tr className="border-b border-white/10 text-gray-500 uppercase text-[10px] tracking-wider font-semibold">
                      <th className="pb-2 text-left">Head Name</th>
                      <th className="pb-2 text-center">Status</th>
                      <th className="pb-2 text-center">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {allHeads.map(h => (
                      <tr key={h._id} className="hover:bg-white/[0.01]">
                        <td className="py-2.5 text-sm">
                          {editingHead && editingHead._id === h._id ? (
                            <input
                              type="text"
                              value={editingName}
                              onChange={e => setEditingName(e.target.value)}
                              className="bg-[#0c1224] border border-white/10 rounded-lg px-2 py-1 text-xs text-white focus:outline-none"
                            />
                          ) : (
                            <span className="text-white font-medium">{h.name}</span>
                          )}
                        </td>
                        <td className="py-2.5 text-center">
                          <button
                            onClick={() => handleToggleActive(h._id)}
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border cursor-pointer ${
                              h.isActive
                                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                                : 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                            }`}
                          >
                            {h.isActive ? 'Active' : 'Inactive'}
                          </button>
                        </td>
                        <td className="py-2.5">
                          <div className="flex justify-center gap-2">
                            {editingHead && editingHead._id === h._id ? (
                              <>
                                <button
                                  onClick={handleSaveEdit}
                                  className="p-1 rounded-lg text-emerald-400 hover:bg-emerald-500/10 transition-colors cursor-pointer"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => setEditingHead(null)}
                                  className="p-1 rounded-lg text-gray-400 hover:bg-white/5 transition-colors cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  onClick={() => handleStartEdit(h)}
                                  className="px-2 py-1 rounded-lg text-xs text-gray-400 hover:text-white hover:bg-white/5 border border-white/5 transition-colors cursor-pointer"
                                >
                                  Rename
                                </button>
                                <button
                                  onClick={() => handleDeleteHead(h._id)}
                                  className="p-1 rounded-lg text-gray-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                    {allHeads.length === 0 && (
                      <tr>
                        <td colSpan="3" className="py-4 text-center text-gray-500 italic">No distribution heads found</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* ALL MONTHLY AVERAGES & METRICS BREAKDOWN POPUP MODAL      */}
      {/* ========================================================= */}
      <AnimatePresence>
        {showAveragesModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setShowAveragesModal(false)}
            className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-2.5 sm:p-5 md:p-6 overflow-y-auto"
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 15 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 15 }}
              transition={{ duration: 0.2 }}
              onClick={(e) => e.stopPropagation()}
              className="glass-card w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl sm:rounded-3xl p-4 sm:p-6 md:p-7 border border-white/15 space-y-4 sm:space-y-5 shadow-2xl relative bg-[#0b1329]/95 text-white my-auto"
            >
              {/* Modal Header */}
              <div className="flex items-start justify-between border-b border-white/10 pb-3 sm:pb-4 gap-2">
                <div className="flex items-center gap-2.5 sm:gap-3">
                  <div className="p-2.5 sm:p-3 rounded-2xl bg-gold/10 border border-gold/20 text-gold shadow-inner shrink-0">
                    <Calculator className="w-5 h-5 sm:w-6 sm:h-6" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-xl font-bold text-white flex items-center gap-2">
                      All Monthly Averages & Metrics
                    </h3>
                    <p className="text-[11px] sm:text-xs text-gray-400 mt-0.5">
                      Evaluated across <strong className="text-white">{reportData.summary?.distributionCount || 0} active months</strong> • Financial Year: <span className="text-gold font-semibold">{reportFY === 'all' ? 'All Financial Years' : `FY ${reportFY}-${parseInt(reportFY) + 1}`}</span>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAveragesModal(false)}
                  className="p-1.5 sm:p-2 rounded-xl text-gray-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                  title="Close (Esc)"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* 4 Core Inflow & Outflow Averages */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
                {/* 1. Monthly Average Distributed to Projects */}
                <div className="p-3.5 sm:p-4 rounded-2xl bg-white/[0.02] border border-gold/30 relative overflow-hidden flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-gold uppercase tracking-wider">Distributed Avg</span>
                      <span className="text-[9px] bg-gold/20 text-gold px-1.5 py-0.2 rounded font-bold">PROJECTS</span>
                    </div>
                    <div className="text-lg sm:text-xl font-black text-gold mt-2 font-sans">
                      ₹{(reportData.summary?.monthlyAverageDistributed || 0).toLocaleString('en-IN')}
                      <span className="text-xs font-normal text-gray-400 ml-1">/mo</span>
                    </div>
                  </div>
                  <div className="mt-3 pt-2.5 border-t border-white/5 text-[11px] text-gray-400 flex items-center justify-between">
                    <span>Total Distributed:</span>
                    <span className="font-semibold text-white">₹{(reportData.summary?.totalDistributed || 0).toLocaleString('en-IN')}</span>
                  </div>
                </div>

                {/* 2. Monthly Average Remaining Takaful Balance */}
                <div className="p-3.5 sm:p-4 rounded-2xl bg-white/[0.02] border border-emerald-500/30 relative overflow-hidden flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-emerald-400 uppercase tracking-wider">Takaful Balance Avg</span>
                      <span className="text-[9px] bg-emerald-500/20 text-emerald-400 px-1.5 py-0.2 rounded font-bold">RETAINED</span>
                    </div>
                    <div className="text-lg sm:text-xl font-black text-emerald-400 mt-2 font-sans">
                      ₹{avgRemainingBalance.toLocaleString('en-IN')}
                      <span className="text-xs font-normal text-gray-400 ml-1">/mo</span>
                    </div>
                  </div>
                  <div className="mt-3 pt-2.5 border-t border-white/5 text-[11px] text-gray-400 flex items-center justify-between">
                    <span>Total Retained:</span>
                    <span className="font-semibold text-white">₹{(reportData.summary?.totalRemainingBalance || 0).toLocaleString('en-IN')}</span>
                  </div>
                </div>

                {/* 3. Monthly Average Total Takaful Collection */}
                <div className="p-3.5 sm:p-4 rounded-2xl bg-white/[0.02] border border-sky-500/30 relative overflow-hidden flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-sky-400 uppercase tracking-wider">Takaful Pool Avg</span>
                      <span className="text-[9px] bg-sky-500/20 text-sky-400 px-1.5 py-0.2 rounded font-bold">POOL</span>
                    </div>
                    <div className="text-lg sm:text-xl font-black text-sky-400 mt-2 font-sans">
                      ₹{(reportData.summary?.monthlyAverageTakafulCollection || 0).toLocaleString('en-IN')}
                      <span className="text-xs font-normal text-gray-400 ml-1">/mo</span>
                    </div>
                  </div>
                  <div className="mt-3 pt-2.5 border-t border-white/5 text-[11px] text-gray-400 flex items-center justify-between">
                    <span>Total Takaful:</span>
                    <span className="font-semibold text-white">₹{(reportData.summary?.totalTakafulCollection || 0).toLocaleString('en-IN')}</span>
                  </div>
                </div>

                {/* 4. Monthly Average Grand Collection (All Inflows) */}
                <div className="p-3.5 sm:p-4 rounded-2xl bg-white/[0.02] border border-white/15 relative overflow-hidden flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-gray-300 uppercase tracking-wider">Grand Total Avg</span>
                      <span className="text-[9px] bg-white/10 text-gray-300 px-1.5 py-0.2 rounded font-bold">ALL INFLOWS</span>
                    </div>
                    <div className="text-lg sm:text-xl font-black text-white mt-2 font-sans">
                      ₹{(reportData.summary?.monthlyAverageGrandCollection || 0).toLocaleString('en-IN')}
                      <span className="text-xs font-normal text-gray-400 ml-1">/mo</span>
                    </div>
                  </div>
                  <div className="mt-3 pt-2.5 border-t border-white/5 text-[11px] text-gray-400 flex items-center justify-between">
                    <span>Grand Inflow:</span>
                    <span className="font-semibold text-white">₹{(reportData.summary?.totalGrandCollection || 0).toLocaleString('en-IN')}</span>
                  </div>
                </div>
              </div>

              {/* Accounting Formula Banner */}
              <div className="p-3 sm:p-3.5 bg-white/[0.02] border border-white/10 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-gray-300">
                <div className="flex items-center gap-2">
                  <Info className="w-4 h-4 text-gold shrink-0" />
                  <span>
                    <strong>Monthly Pool Balance Equation:</strong>
                  </span>
                </div>
                <div className="font-semibold text-white flex flex-wrap items-center gap-1.5">
                  <span className="text-gold">₹{(reportData.summary?.monthlyAverageDistributed || 0).toLocaleString('en-IN')}/mo (Projects)</span>
                  <span className="text-gray-400">+</span>
                  <span className="text-emerald-400">₹{avgRemainingBalance.toLocaleString('en-IN')}/mo (Takaful Balance)</span>
                  <span className="text-gray-400">=</span>
                  <span className="text-sky-400 font-bold">₹{(reportData.summary?.monthlyAverageTakafulCollection || 0).toLocaleString('en-IN')}/mo (100% Takaful Pool)</span>
                </div>
              </div>

              {/* Head-wise Averages Breakdown */}
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                  <h4 className="text-sm font-bold text-white flex items-center gap-2">
                    <Layers className="w-4 h-4 text-gold shrink-0" />
                    <span>Monthly Averages by Project Head & Takaful</span>
                  </h4>
                  <span className="text-xs text-gray-400">
                    Distribution Efficiency Rate: <strong className="text-gold">{reportData.summary?.averageDistributionRate || 0}%</strong>
                  </span>
                </div>

                <div className="overflow-x-auto -mx-1 sm:mx-0 px-1 sm:px-0 rounded-xl border border-white/10 bg-white/[0.01]">
                  <table className="w-full text-xs text-left border-collapse min-w-[500px]">
                    <thead>
                      <tr className="border-b border-white/10 text-gray-400 uppercase text-[10px] tracking-wider font-semibold bg-white/[0.02]">
                        <th className="py-2.5 px-3">Project / Head</th>
                        <th className="py-2.5 px-3 text-right">Total Allocated</th>
                        <th className="py-2.5 px-3 text-right">Monthly Average</th>
                        <th className="py-2.5 px-3 text-center">Share of Projects</th>
                        <th className="py-2.5 px-3 text-center">Share of Total Takaful</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {/* Takaful Fund Balance Row */}
                      <tr className="bg-emerald-500/[0.04] hover:bg-emerald-500/[0.07]">
                        <td className="py-2.5 px-3 font-bold text-white flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 shrink-0" />
                          <span className="text-emerald-300 font-bold">Takaful (Retained Balance)</span>
                          <span className="text-[9px] bg-emerald-500/20 text-emerald-400 px-1.5 py-0.2 rounded font-bold uppercase">Fund</span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold text-emerald-400">
                          ₹{(reportData.summary?.totalRemainingBalance || 0).toLocaleString('en-IN')}
                        </td>
                        <td className="py-2.5 px-3 text-right font-black text-emerald-300">
                          ₹{avgRemainingBalance.toLocaleString('en-IN')}/mo
                        </td>
                        <td className="py-2.5 px-3 text-center text-gray-500 italic">—</td>
                        <td className="py-2.5 px-3 text-center font-bold text-emerald-400">
                          {reportData.summary?.totalTakafulCollection > 0
                            ? (((reportData.summary?.totalRemainingBalance || 0) / reportData.summary?.totalTakafulCollection) * 100).toFixed(1)
                            : '0'}%
                        </td>
                      </tr>

                      {/* Project Heads */}
                      {(reportData.headBreakdown || []).map((h, idx) => {
                        const shareOfTakaful = reportData.summary?.totalTakafulCollection > 0
                          ? ((h.totalAmount / reportData.summary?.totalTakafulCollection) * 100).toFixed(1)
                          : h.percentage;

                        return (
                          <tr key={idx} className="hover:bg-white/[0.02]">
                            <td className="py-2.5 px-3 font-medium text-white flex items-center gap-2">
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                              />
                              <span>{h.head}</span>
                            </td>
                            <td className="py-2.5 px-3 text-right font-semibold text-gray-300">
                              ₹{h.totalAmount.toLocaleString('en-IN')}
                            </td>
                            <td className="py-2.5 px-3 text-right font-bold text-gold">
                              ₹{h.monthlyAverage.toLocaleString('en-IN')}/mo
                            </td>
                            <td className="py-2.5 px-3 text-center font-medium text-gray-200">
                              {h.percentage}%
                            </td>
                            <td className="py-2.5 px-3 text-center font-medium text-gray-200">
                              {shareOfTakaful}%
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="border-t border-white/10 font-bold bg-white/[0.03]">
                      <tr>
                        <td className="py-2.5 px-3 text-white uppercase text-[10px] tracking-wider font-extrabold">
                          Total Takaful Collection
                        </td>
                        <td className="py-2.5 px-3 text-right text-white font-bold">
                          ₹{(reportData.summary?.totalTakafulCollection || 0).toLocaleString('en-IN')}
                        </td>
                        <td className="py-2.5 px-3 text-right text-sky-400 font-black">
                          ₹{(reportData.summary?.monthlyAverageTakafulCollection || 0).toLocaleString('en-IN')}/mo
                        </td>
                        <td className="py-2.5 px-3 text-center text-gray-400">100%</td>
                        <td className="py-2.5 px-3 text-center text-gold font-bold">100%</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              {/* Month-by-Month vs Average Comparison Table */}
              {(reportData.monthlyTrend || []).length > 0 && (
                <div className="space-y-3 pt-2 border-t border-white/10">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold text-white flex items-center gap-2">
                      <TrendingUp className="w-4 h-4 text-gold shrink-0" />
                      <span>Month-by-Month Comparison vs Average (₹{(reportData.summary?.monthlyAverageDistributed || 0).toLocaleString('en-IN')}/mo)</span>
                    </h4>
                  </div>
                  <div className="max-h-48 overflow-y-auto overflow-x-auto -mx-1 sm:mx-0 px-1 sm:px-0 rounded-xl border border-white/10 bg-white/[0.01]">
                    <table className="w-full text-xs text-left border-collapse min-w-[500px]">
                      <thead className="sticky top-0 bg-[#0e1830] z-10">
                        <tr className="border-b border-white/10 text-gray-400 uppercase text-[10px] tracking-wider font-semibold">
                          <th className="py-2 px-3">Period</th>
                          <th className="py-2 px-3 text-right">Distributed</th>
                          <th className="py-2 px-3 text-center">Variance vs Avg</th>
                          <th className="py-2 px-3 text-right">Takaful Pool</th>
                          <th className="py-2 px-3 text-right">Remaining Balance</th>
                          <th className="py-2 px-3 text-center">Rate</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {reportData.monthlyTrend.map((m, mIdx) => {
                          const avg = reportData.summary?.monthlyAverageDistributed || 0;
                          const diff = (m.totalDistributed || 0) - avg;
                          const diffPct = avg > 0 ? ((diff / avg) * 100).toFixed(1) : 0;
                          const isAbove = diff >= 0;

                          return (
                            <tr key={mIdx} className="hover:bg-white/[0.02]">
                              <td className="py-2 px-3 font-semibold text-white">
                                {m.month} '{String(m.year).slice(-2)}
                              </td>
                              <td className="py-2 px-3 text-right font-bold text-gold">
                                ₹{(m.totalDistributed || 0).toLocaleString('en-IN')}
                              </td>
                              <td className="py-2 px-3 text-center font-bold">
                                <span className={`text-[10px] px-1.5 py-0.5 rounded ${
                                  isAbove
                                    ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/25'
                                    : 'bg-rose-500/15 text-rose-400 border border-rose-500/25'
                                }`}>
                                  {isAbove ? `+₹${diff.toLocaleString('en-IN')} (+${diffPct}%)` : `-₹${Math.abs(diff).toLocaleString('en-IN')} (${diffPct}%)`}
                                </span>
                              </td>
                              <td className="py-2 px-3 text-right text-sky-400 font-semibold">
                                ₹{(m.takafulCollection || 0).toLocaleString('en-IN')}
                              </td>
                              <td className="py-2 px-3 text-right text-emerald-400 font-semibold">
                                ₹{(m.remainingBalance || 0).toLocaleString('en-IN')}
                              </td>
                              <td className="py-2 px-3 text-center text-gray-300 font-semibold">
                                {m.rate}%
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Close Button at bottom */}
              <div className="flex justify-end pt-2 border-t border-white/5">
                <button
                  type="button"
                  onClick={() => setShowAveragesModal(false)}
                  className="px-5 py-2 rounded-xl text-xs font-bold bg-white/10 hover:bg-white/15 text-white transition-colors cursor-pointer"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default DistributionEntry;
