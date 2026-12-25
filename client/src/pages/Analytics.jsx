import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useApp } from '../context/AppContext';
import client from '../api/client';
import EChartWrapper from '../components/EChartWrapper';
import {
  BarChart3, PieChart, LineChart, Award, TrendingDown, ArrowUp,
  Download, Search, FileSpreadsheet, Users, ChevronLeft, ChevronRight,
  ArrowUpDown, X, Calendar, Check, ChevronDown
} from 'lucide-react';
import * as XLSX from 'xlsx';

const MONTHS_ORDER = [
  'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December', 'January', 'February', 'March'
];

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

const Analytics = () => {
  const { financialYears, selectedFY, selectedModule } = useApp();
  const [monthlyData, setMonthlyData] = useState([]);
  const [categoryData, setCategoryData] = useState([]);
  const [highestMonth, setHighestMonth] = useState(null);
  const [lowestMonth, setLowestMonth] = useState(null);
  const [loading, setLoading] = useState(true);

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
  const [fySelection, setFySelection] = useState(selectedFY?.year || selectedFY?._id || 'all');
  const [reportingPeriodLabel, setReportingPeriodLabel] = useState('');

  // Sync FY selection when top navbar FY changes
  useEffect(() => {
    if (selectedFY && selectedFY._id !== 'all') {
      setFySelection(selectedFY.year || selectedFY._id);
    } else if (selectedFY?._id === 'all') {
      setFySelection('all');
    }
  }, [selectedFY]);

  // ── PRO-Wise Individual Collection Report State ──
  const [proReport, setProReport] = useState(null);
  const [proLoading, setProLoading] = useState(false);
  const [proSearch, setProSearch] = useState('');
  const [selectedProIds, setSelectedProIds] = useState([]); // empty means All PROs
  const [proDropdownOpen, setProDropdownOpen] = useState(false);
  const [proFilterSearch, setProFilterSearch] = useState('');
  const proDropdownRef = useRef(null);
  const [proSortField, setProSortField] = useState('total'); // 'total', 'average', 'name', 'rank'
  const [proSortAsc, setProSortAsc] = useState(false);
  const [proPage, setProPage] = useState(1);
  const [proPageSize, setProPageSize] = useState(15);

  // Close PRO dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (proDropdownRef.current && !proDropdownRef.current.contains(e.target)) {
        setProDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Build query string for duration & filters
  const buildQueryParams = () => {
    const params = new URLSearchParams();
    params.set('periodType', periodType);

    if (periodType === 'financialYear') {
      params.set('financialYear', fySelection);
    } else if (periodType === 'custom') {
      if (appliedCustomRange.startMonth) params.set('startMonth', appliedCustomRange.startMonth);
      if (appliedCustomRange.endMonth) params.set('endMonth', appliedCustomRange.endMonth);
    }

    if (selectedModule && selectedModule.code !== 'all') {
      params.set('module', selectedModule._id);
    }

    return params.toString();
  };

  // Fetch Charts Data
  const fetchData = async () => {
    setLoading(true);
    try {
      const qParams = buildQueryParams();
      const [monthlyRes, categoryRes] = await Promise.all([
        client.get(`/api/analytics/monthly?${qParams}`),
        client.get(`/api/analytics/category?${qParams}`)
      ]);

      if (monthlyRes.data.success) {
        const mData = monthlyRes.data.data.monthlyData || [];
        setMonthlyData(mData);
        setHighestMonth(monthlyRes.data.data.highestMonth);
        setLowestMonth(monthlyRes.data.data.lowestMonth);
        if (monthlyRes.data.data.periodLabel) {
          setReportingPeriodLabel(monthlyRes.data.data.periodLabel);
        }
      }
      if (categoryRes.data.success) {
        setCategoryData(categoryRes.data.data);
      }
    } catch (err) {
      console.error('Failed to load analytics data', err);
    } finally {
      setLoading(false);
    }
  };

  // Fetch PRO-Wise Monthly Report
  const fetchProReport = async () => {
    setProLoading(true);
    try {
      const qParams = buildQueryParams();
      const res = await client.get(`/api/analytics/pro-monthly-report?${qParams}`);
      if (res.data.success) {
        setProReport(res.data.data);
        if (res.data.data.periodLabel) {
          setReportingPeriodLabel(res.data.data.periodLabel);
        }
      }
    } catch (err) {
      console.error('Failed to load PRO monthly report', err);
    } finally {
      setProLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    fetchProReport();
  }, [periodType, fySelection, appliedCustomRange, selectedModule]);

  // Apply Custom Month Range
  const handleApplyCustomRange = () => {
    if (customRange.startMonth && customRange.endMonth && customRange.startMonth > customRange.endMonth) {
      alert('Start month cannot be after End month. Please select a valid month range.');
      return;
    }
    setAppliedCustomRange({ ...customRange });
  };

  // ── 3D-styled Line Chart Option ──
  const lineChartOption = {
    backgroundColor: 'transparent',
    tooltip: {
      trigger: 'axis',
      backgroundColor: 'rgba(13, 27, 42, 0.9)',
      borderColor: 'rgba(245, 197, 24, 0.3)',
      textStyle: { color: '#fff' }
    },
    toolbox: {
      feature: {
        saveAsImage: {
          show: true,
          title: 'Export Image',
          pixelRatio: 2,
          iconStyle: { borderColor: '#f5c518' }
        }
      },
      right: '5%'
    },
    grid: { left: '3%', right: '4%', bottom: '3%', top: '15%', containLabel: true },
    xAxis: {
      type: 'category',
      data: monthlyData.map(m => m.month),
      axisLine: { lineStyle: { color: 'rgba(255,255,255,0.1)' } },
      axisLabel: { color: '#9ca3af', rotate: 30 }
    },
    yAxis: {
      type: 'value',
      axisLine: { lineStyle: { color: 'rgba(255,255,255,0.1)' } },
      splitLine: { lineStyle: { color: 'rgba(255,255,255,0.05)' } },
      axisLabel: { color: '#9ca3af' }
    },
    series: [
      {
        name: 'Monthly Total',
        type: 'line',
        smooth: true,
        showSymbol: true,
        symbolSize: 8,
        itemStyle: { color: '#f5c518' },
        lineStyle: {
          width: 4,
          shadowBlur: 15,
          shadowColor: 'rgba(245, 197, 24, 0.5)',
          shadowOffsetY: 5
        },
        areaStyle: {
          color: {
            type: 'linear',
            x: 0, y: 0, x2: 0, y2: 1,
            colorStops: [
              { offset: 0, color: 'rgba(245, 197, 24, 0.3)' },
              { offset: 1, color: 'transparent' }
            ]
          }
        },
        markPoint: {
          data: [
            { type: 'max', name: 'Max', itemStyle: { color: '#10b981' } },
            { type: 'min', name: 'Min', itemStyle: { color: '#ef4444' } }
          ],
          label: { color: '#fff', fontSize: 10 }
        },
        data: monthlyData.map(m => m.total)
      }
    ]
  };

  // Pie Chart for module breakdown
  const pieChartOption = {
    backgroundColor: 'transparent',
    tooltip: {
      trigger: 'item',
      formatter: '{b}: ₹{c} ({d}%)',
      backgroundColor: 'rgba(13, 27, 42, 0.9)',
      borderColor: 'rgba(245, 197, 24, 0.3)',
      textStyle: { color: '#fff' }
    },
    legend: { orient: 'vertical', right: '5%', top: 'center', textStyle: { color: '#9ca3af' } },
    series: [{
      name: 'Module Contribution',
      type: 'pie',
      radius: ['45%', '75%'],
      center: ['40%', '50%'],
      roseType: 'radius',
      itemStyle: { borderRadius: 8, borderColor: '#0a0f1d', borderWidth: 2, shadowBlur: 10, shadowColor: 'rgba(0,0,0,0.5)' },
      label: { show: true, color: '#e5e7eb', formatter: '{b}: {d}%' },
      data: categoryData.map(c => ({ value: c.value, name: c.name, itemStyle: { color: c.color || '#f5c518' } }))
    }]
  };

  // Monthly Bar Chart
  const barChartOption = {
    backgroundColor: 'transparent',
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      backgroundColor: 'rgba(13, 27, 42, 0.9)',
      borderColor: 'rgba(245, 197, 24, 0.3)',
      textStyle: { color: '#fff' }
    },
    toolbox: { feature: { saveAsImage: { show: true, title: 'Export PNG', pixelRatio: 2, iconStyle: { borderColor: '#f5c518' } } }, right: '5%' },
    grid: { left: '3%', right: '4%', bottom: '3%', top: '10%', containLabel: true },
    xAxis: {
      type: 'category',
      data: monthlyData.map(m => m.month.substring(0, 3)),
      axisLine: { lineStyle: { color: 'rgba(255,255,255,0.1)' } },
      axisLabel: { color: '#9ca3af' }
    },
    yAxis: {
      type: 'value',
      axisLine: { lineStyle: { color: 'rgba(255,255,255,0.1)' } },
      splitLine: { lineStyle: { color: 'rgba(255,255,255,0.05)' } },
      axisLabel: { color: '#9ca3af', formatter: v => v >= 100000 ? `${(v/100000).toFixed(1)}L` : v }
    },
    series: [{
      name: selectedModule?.name || 'Total',
      type: 'bar',
      barWidth: '50%',
      itemStyle: {
        color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [
          { offset: 0, color: selectedModule?.color || '#f5c518' },
          { offset: 1, color: (selectedModule?.color || '#f5c518') + '55' }
        ]},
        borderRadius: [6, 6, 0, 0],
        shadowBlur: 8, shadowColor: (selectedModule?.color || '#f5c518') + '44'
      },
      data: monthlyData.map(m => m.total)
    }]
  };

  // ── Filter and Sort PRO-Wise Data ──
  const months = proReport?.months || MONTHS_ORDER;

  // All unique PROs from the loaded report
  const allPros = useMemo(() => {
    if (!proReport?.rows) return [];
    return [...proReport.rows].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }, [proReport]);

  // Filtered PROs inside the dropdown search
  const dropdownFilteredPros = useMemo(() => {
    if (!proFilterSearch.trim()) return allPros;
    const q = proFilterSearch.toLowerCase();
    return allPros.filter(p =>
      (p.name && p.name.toLowerCase().includes(q)) ||
      (p.area && p.area.toLowerCase().includes(q))
    );
  }, [allPros, proFilterSearch]);

  const toggleProSelection = (id) => {
    setSelectedProIds(prev => {
      if (prev.includes(id)) {
        return prev.filter(x => x !== id);
      } else {
        return [...prev, id];
      }
    });
    setProPage(1);
  };

  const handleSelectAllPros = () => {
    if (selectedProIds.length === allPros.length) {
      setSelectedProIds([]);
    } else {
      setSelectedProIds(allPros.map(p => p.proId));
    }
    setProPage(1);
  };

  const handleClearProSelection = () => {
    setSelectedProIds([]);
    setProPage(1);
  };

  const filteredProRows = useMemo(() => {
    if (!proReport || !proReport.rows) return [];
    let list = [...proReport.rows];

    // Filter by selected PRO(s)
    if (selectedProIds.length > 0) {
      list = list.filter(r => selectedProIds.includes(r.proId));
    }

    // Search query (PRO Name or Area)
    if (proSearch.trim()) {
      const q = proSearch.toLowerCase();
      list = list.filter(r =>
        (r.name && r.name.toLowerCase().includes(q)) ||
        (r.area && r.area.toLowerCase().includes(q)) ||
        (r.designation && r.designation.toLowerCase().includes(q))
      );
    }

    // Sort
    list.sort((a, b) => {
      let valA = a[proSortField];
      let valB = b[proSortField];
      if (typeof valA === 'string') {
        valA = valA.toLowerCase();
        valB = (valB || '').toLowerCase();
        return proSortAsc ? valA.localeCompare(valB) : valB.localeCompare(valA);
      }
      valA = Number(valA || 0);
      valB = Number(valB || 0);
      return proSortAsc ? valA - valB : valB - valA;
    });

    return list;
  }, [proReport, selectedProIds, proSearch, proSortField, proSortAsc]);

  const totalPages = Math.ceil(filteredProRows.length / proPageSize) || 1;
  const paginatedProRows = useMemo(() => {
    const start = (proPage - 1) * proPageSize;
    return filteredProRows.slice(start, start + proPageSize);
  }, [filteredProRows, proPage, proPageSize]);

  // Top PRO
  const topPRO = useMemo(() => {
    if (!proReport?.rows || proReport.rows.length === 0) return null;
    return proReport.rows[0];
  }, [proReport]);

  // Handle Sort Change
  const handleSort = (field) => {
    if (proSortField === field) {
      setProSortAsc(!proSortAsc);
    } else {
      setProSortField(field);
      setProSortAsc(false);
    }
  };

  // ── Export Excel (Excludes Area, Designation, Status as requested) ──
  const exportProExcel = () => {
    if (!proReport || !proReport.rows) return;

    // PRO Monthly & Average Report
    const sheetData = filteredProRows.map(r => {
      const rowObj = {
        'Rank': r.rank,
        'PRO Name': r.name,
      };
      months.forEach(m => {
        rowObj[m] = r.monthlyAmounts[m] || 0;
      });
      rowObj['Total Collection (₹)'] = r.total || 0;
      rowObj['Monthly Average (₹)'] = r.average || 0;
      return rowObj;
    });

    // Add Totals row
    const totalsRow = {
      'Rank': 'TOTAL',
      'PRO Name': selectedProIds.length === 1
        ? (filteredProRows[0]?.name || 'PRO Officer')
        : selectedProIds.length > 1
          ? `Selected PROs (${filteredProRows.length})`
          : `All PROs (${filteredProRows.length})`,
    };
    months.forEach(m => {
      totalsRow[m] = filteredProRows.reduce((sum, r) => sum + (r.monthlyAmounts[m] || 0), 0);
    });
    totalsRow['Total Collection (₹)'] = filteredProRows.reduce((sum, r) => sum + (r.total || 0), 0);
    totalsRow['Monthly Average (₹)'] = Math.round(totalsRow['Total Collection (₹)'] / Math.max(1, months.length));
    sheetData.push(totalsRow);

    const ws = XLSX.utils.json_to_sheet(sheetData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'PRO Monthly & Average');

    const periodSafe = (reportingPeriodLabel || selectedFY?.label || selectedFY?.year || 'FY').replace(/[^a-zA-Z0-9_-]/g, '_');
    const proSuffix = selectedProIds.length === 1
      ? `_${(filteredProRows[0]?.name || 'PRO').replace(/[^a-zA-Z0-9_-]/g, '_')}`
      : selectedProIds.length > 1
        ? `_${selectedProIds.length}_PROs`
        : '';
    XLSX.writeFile(wb, `PRO_Wise_Collection_Report_${periodSafe}${proSuffix}.xlsx`);
  };

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center min-h-[400px]">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-gold" />
      </div>
    );
  }

  return (
    <div className="p-6 space-y-8">
      {/* ── Page Header ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-3xl font-bold text-white">
              Collection <span className="gold-gradient-text">Analysis</span>
            </h1>
            {reportingPeriodLabel ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1 rounded-full border border-gold/40 text-gold bg-gold/10">
                <Calendar className="w-3.5 h-3.5" />
                {reportingPeriodLabel}
              </span>
            ) : selectedFY?._id === 'all' && (
              <span className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-full border"
                style={{ color: '#d4af37', borderColor: '#d4af3744', background: '#d4af3718' }}>
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: '#d4af37' }} />
                Scope: All Years
              </span>
            )}
          </div>
          <p className="text-gray-400 text-sm mt-1">
            Detailed visual breakdown & individual PRO performance for {reportingPeriodLabel || selectedFY?.label}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={exportProExcel}
            className="flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-gold to-gold-accent text-dark-bg font-bold rounded-xl text-xs transition-all cursor-pointer hover:shadow-lg shadow-gold/10"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Export Report (Excel){selectedProIds.length > 0 ? ` (${selectedProIds.length} Selected)` : ''}</span>
          </button>
        </div>
      </div>

      {/* ── Select Reporting Duration Toolbar ── */}
      <div className="glass-card p-5 rounded-2xl border border-white/10 space-y-4">
        {/* Row 1: Duration Presets */}
        <div>
          <div className="flex items-center justify-between mb-2.5">
            <label className="text-xs font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#F5C518]" />
              Select Reporting Duration
            </label>
            <span className="text-[11px] text-[#00A896] font-medium hidden sm:inline">
              Recalculates all charts & PRO records dynamically
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
            {DURATION_PRESETS.map(preset => {
              const isActive = periodType === preset.id;
              return (
                <button
                  key={preset.id}
                  onClick={() => setPeriodType(preset.id)}
                  className={`flex flex-col items-center justify-center p-3 rounded-xl border text-center transition cursor-pointer ${
                    isActive
                      ? 'bg-[#F5C518]/15 border-[#F5C518] text-[#F5C518] shadow-lg shadow-[#F5C518]/10'
                      : 'bg-white/[0.02] border-white/5 text-gray-300 hover:border-white/20 hover:bg-white/5'
                  }`}
                >
                  <span className="text-xs font-extrabold">{preset.label}</span>
                  <span className="text-[10px] text-gray-400 mt-0.5 line-clamp-1">{preset.desc}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Row 2: Conditional Controls (FY Picker or Custom Date Inputs) */}
        {(periodType === 'financialYear' || periodType === 'custom') && (
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 pt-3 border-t border-white/5 items-center">
            {/* Conditional: Financial Year Selector */}
            {periodType === 'financialYear' && (
              <div>
                <label className="text-[11px] text-gray-400 block mb-1 font-semibold">Select Financial Year</label>
                <select
                  value={fySelection}
                  onChange={(e) => setFySelection(e.target.value)}
                  className="w-full bg-[#0D1B2A] border border-white/10 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#F5C518] cursor-pointer"
                >
                  <option value="all">All Financial Years</option>
                  {(financialYears || []).filter(y => y._id !== 'all').map(fy => (
                    <option key={fy._id} value={fy.year || fy._id}>
                      FY {fy.year || fy.label} {fy.isActive ? '(Active)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Conditional: Custom Month Range Pickers */}
            {periodType === 'custom' && (
              <div className="md:col-span-3 flex flex-wrap sm:flex-nowrap items-center gap-2">
                <div className="flex-1 min-w-[130px]">
                  <label className="text-[11px] text-gray-400 block mb-1 font-semibold flex items-center gap-1">
                    <Calendar className="w-3 h-3 text-[#F5C518]" />
                    <span>Start Month</span>
                  </label>
                  <input
                    type="month"
                    value={customRange.startMonth || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) return;
                      setCustomRange(prev => ({ ...prev, startMonth: val }));
                    }}
                    className="w-full bg-[#0D1B2A] border border-white/10 rounded-xl px-3 py-1.5 text-xs font-bold text-white focus:outline-none focus:border-[#F5C518] [color-scheme:dark] cursor-pointer"
                  />
                </div>
                <div className="flex-1 min-w-[130px]">
                  <label className="text-[11px] text-gray-400 block mb-1 font-semibold flex items-center gap-1">
                    <Calendar className="w-3 h-3 text-[#F5C518]" />
                    <span>End Month</span>
                  </label>
                  <input
                    type="month"
                    value={customRange.endMonth || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) return;
                      setCustomRange(prev => ({ ...prev, endMonth: val }));
                    }}
                    className="w-full bg-[#0D1B2A] border border-white/10 rounded-xl px-3 py-1.5 text-xs font-bold text-white focus:outline-none focus:border-[#F5C518] [color-scheme:dark] cursor-pointer"
                  />
                </div>
                <div className="pt-4 sm:pt-5 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={handleApplyCustomRange}
                    className="w-full sm:w-auto px-4 py-2 rounded-xl bg-[#00A896] hover:bg-[#028090] text-white text-xs font-bold transition cursor-pointer flex items-center justify-center gap-1.5 shadow-md whitespace-nowrap"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Apply Range</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Row 1: Line Chart & KPI Highlight ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 glass-card rounded-2xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-bold text-white flex items-center">
              <LineChart className="w-5 h-5 mr-2 text-gold" />
              Monthly Total Collection
            </h3>
          </div>
          <div className="h-80">
            <EChartWrapper option={lineChartOption} />
          </div>
        </div>

        {/* Highlights */}
        <div className="space-y-6 flex flex-col justify-between">
          {highestMonth && (
            <div className="glass-card rounded-2xl p-6 relative overflow-hidden flex-1 flex flex-col justify-center">
              <div className="absolute top-0 right-0 p-3 bg-emerald-500/10 text-emerald-400 rounded-bl-2xl">
                <ArrowUp className="w-5 h-5" />
              </div>
              <p className="text-xs font-medium text-emerald-400 uppercase tracking-widest">Peak Month</p>
              <h3 className="text-2xl font-bold text-white mt-1">{highestMonth.month}</h3>
              <p className="text-3xl font-extrabold text-gold mt-2">
                ₹{highestMonth.total.toLocaleString('en-IN')}
              </p>
              <p className="text-xs text-gray-400 mt-2">
                Recorded highest total collection with {highestMonth.count} entries.
              </p>
            </div>
          )}

          {lowestMonth && (
            <div className="glass-card rounded-2xl p-6 relative overflow-hidden flex-1 flex flex-col justify-center">
              <div className="absolute top-0 right-0 p-3 bg-rose-500/10 text-rose-400 rounded-bl-2xl">
                <TrendingDown className="w-5 h-5" />
              </div>
              <p className="text-xs font-medium text-rose-400 uppercase tracking-widest">Lowest Month</p>
              <h3 className="text-2xl font-bold text-white mt-1">{lowestMonth.month}</h3>
              <p className="text-3xl font-extrabold text-white mt-2">
                ₹{lowestMonth.total.toLocaleString('en-IN')}
              </p>
              <p className="text-xs text-gray-400 mt-2">
                Recorded lowest total non-zero collection with {lowestMonth.count} entries.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* ── Row 2: Category Pie & Bar Chart ── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-card rounded-2xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-bold text-white flex items-center">
              <PieChart className="w-5 h-5 mr-2 text-gold" />
              Category Contribution Share
            </h3>
          </div>
          <div className="h-80">
            <EChartWrapper option={pieChartOption} />
          </div>
        </div>

        <div className="glass-card rounded-2xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-bold text-white flex items-center">
              <BarChart3 className="w-5 h-5 mr-2 text-gold" />
              Monthly Comparison (Grouped)
            </h3>
          </div>
          <div className="h-80">
            <EChartWrapper option={barChartOption} />
          </div>
        </div>
      </div>

      {/* ── Row 3: PRO-Wise Individual Collection Report (Month-Wise & Average) ── */}
      <div className="glass-card rounded-2xl p-6 space-y-6 border border-white/10 shadow-2xl">
        {/* Section Header */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-5">
          <div>
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-gold/10 border border-gold/20 text-gold">
                <Users className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-xl font-extrabold text-white tracking-wide">
                  PRO-Wise Individual Collection Report
                </h2>
                <p className="text-xs text-gray-400 mt-0.5">
                  Month-by-month collection performance and average per PRO for {reportingPeriodLabel || selectedFY?.label}
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              onClick={exportProExcel}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-gradient-to-r from-gold to-gold-accent text-dark-bg font-extrabold rounded-lg text-xs transition-all cursor-pointer hover:shadow-lg shadow-gold/20"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Excel{selectedProIds.length > 0 ? ` (${selectedProIds.length} Selected)` : ''}</span>
            </button>
          </div>
        </div>

        {/* PRO KPI Quick Cards */}
        {proReport && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="bg-white/[0.02] border border-white/10 rounded-xl p-4">
              <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest block">Total PRO Collection</span>
              <span className="text-lg sm:text-xl font-extrabold text-gold mt-1 block">
                ₹{proReport.grandTotal.toLocaleString('en-IN')}
              </span>
            </div>
            <div className="bg-white/[0.02] border border-white/10 rounded-xl p-4">
              <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest block">Overall Monthly Average</span>
              <span className="text-lg sm:text-xl font-extrabold text-emerald-400 mt-1 block">
                ₹{proReport.grandAverage.toLocaleString('en-IN')}<span className="text-xs font-semibold text-gray-400">/mo</span>
              </span>
            </div>
            <div className="bg-white/[0.02] border border-white/10 rounded-xl p-4">
              <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest block">Active Contributing PROs</span>
              <span className="text-lg sm:text-xl font-extrabold text-white mt-1 block">
                {proReport.contributingPros} <span className="text-xs font-normal text-gray-400">/ {proReport.totalPros}</span>
              </span>
            </div>
            <div className="bg-white/[0.02] border border-white/10 rounded-xl p-4">
              <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest block">Top Performer</span>
              <span className="text-sm sm:text-base font-extrabold text-white mt-1 block truncate" title={topPRO?.name}>
                {topPRO ? topPRO.name : '—'}
              </span>
              <span className="text-[11px] font-bold text-gold block">
                {topPRO ? `₹${topPRO.total.toLocaleString('en-IN')}` : ''}
              </span>
            </div>
          </div>
        )}

        {/* Filter and Search Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white/[0.01] p-3 rounded-xl border border-white/5">
          <div className="flex items-center gap-3 flex-1 max-w-md">
            <div className="relative w-full">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search PRO name, area, designation..."
                value={proSearch}
                onChange={(e) => { setProSearch(e.target.value); setProPage(1); }}
                className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-900/80 border border-white/10 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-gold/50"
              />
              {proSearch && (
                <button
                  onClick={() => setProSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            {/* PRO Name Multi-Select Filter */}
            <div className="flex items-center gap-1.5 text-xs relative" ref={proDropdownRef}>
              <span className="text-gray-400 font-medium whitespace-nowrap">PRO Name:</span>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setProDropdownOpen(!proDropdownOpen)}
                  className={`flex items-center justify-between gap-2 bg-slate-900 border rounded-lg px-2.5 py-1 text-xs text-white focus:outline-none cursor-pointer transition-colors ${
                    selectedProIds.length > 0
                      ? 'border-gold text-gold shadow-sm shadow-gold/20'
                      : 'border-white/10 hover:border-gold/50'
                  }`}
                  style={{ minWidth: '160px', maxWidth: '240px' }}
                >
                  <span className="truncate text-left font-semibold">
                    {selectedProIds.length === 0
                      ? 'All PROs'
                      : selectedProIds.length === 1
                        ? (allPros.find(p => p.proId === selectedProIds[0])?.name || '1 PRO Selected')
                        : `${selectedProIds.length} PROs Selected`}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    {selectedProIds.length > 0 && (
                      <span className="bg-gold text-dark-bg font-extrabold text-[10px] px-1.5 py-0.2 rounded-full">
                        {selectedProIds.length}
                      </span>
                    )}
                    <ChevronDown className="w-3.5 h-3.5 text-gold shrink-0" />
                  </div>
                </button>

                {selectedProIds.length > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleClearProSelection();
                    }}
                    title="Reset to All PROs"
                    className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-rose-500 text-white flex items-center justify-center hover:bg-rose-600 text-[10px] shadow cursor-pointer z-10"
                  >
                    <X className="w-2.5 h-2.5 stroke-[3]" />
                  </button>
                )}
              </div>

              {/* Popover Dropdown */}
              {proDropdownOpen && (
                <div className="absolute top-full left-0 mt-1.5 z-50 w-72 bg-[#0c1427] border border-gold/30 rounded-xl shadow-2xl p-2.5 backdrop-blur-md">
                  {/* Search inside PRO dropdown */}
                  <div className="relative mb-2">
                    <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Search PRO by name or area..."
                      value={proFilterSearch}
                      onChange={(e) => setProFilterSearch(e.target.value)}
                      className="w-full pl-8 pr-2.5 py-1 text-xs bg-slate-900 border border-white/10 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-gold/50"
                      autoFocus
                    />
                    {proFilterSearch && (
                      <button
                        onClick={() => setProFilterSearch('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  {/* Header actions: Select All / Reset */}
                  <div className="flex items-center justify-between px-1 py-1 border-b border-white/5 mb-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={handleSelectAllPros}
                      className="text-gold hover:underline font-bold cursor-pointer"
                    >
                      {selectedProIds.length === allPros.length ? 'Deselect All' : 'Select All'}
                    </button>
                    <button
                      type="button"
                      onClick={handleClearProSelection}
                      className={`cursor-pointer ${
                        selectedProIds.length === 0 ? 'text-gold font-bold' : 'text-gray-400 hover:text-white'
                      }`}
                    >
                      All PROs (Default)
                    </button>
                  </div>

                  {/* PRO List with Checkboxes */}
                  <div className="max-h-60 overflow-y-auto space-y-0.5 custom-scrollbar pr-0.5">
                    {dropdownFilteredPros.length === 0 ? (
                      <div className="text-gray-500 text-xs p-3 text-center">No PRO officers found</div>
                    ) : (
                      dropdownFilteredPros.map(p => {
                        const isSelected = selectedProIds.includes(p.proId);
                        return (
                          <button
                            key={p.proId}
                            type="button"
                            onClick={() => toggleProSelection(p.proId)}
                            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs text-left transition-colors cursor-pointer ${
                              isSelected ? 'bg-gold/15 text-white' : 'text-gray-300 hover:bg-white/5'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 transition-all ${
                                isSelected ? 'bg-gold border-gold text-dark-bg' : 'border-white/20'
                              }`}>
                                {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                              </span>
                              <span className={`truncate font-medium ${isSelected ? 'text-gold font-bold' : ''}`}>
                                {p.name}
                              </span>
                            </div>
                            {p.area && (
                              <span className="text-[10px] text-gray-500 shrink-0 ml-2 truncate max-w-[80px]">
                                {p.area}
                              </span>
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>

                  {/* Dropdown footer */}
                  <div className="mt-2 pt-2 border-t border-white/5 flex items-center justify-between text-[11px] text-gray-400 px-1">
                    <span>
                      {selectedProIds.length === 0
                        ? `All (${allPros.length}) will export`
                        : `${selectedProIds.length} of ${allPros.length} selected`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setProDropdownOpen(false)}
                      className="px-2.5 py-0.5 bg-gold/20 hover:bg-gold/30 text-gold font-bold rounded-md transition-colors cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5 text-xs">
              <span className="text-gray-400">Sort:</span>
              <select
                value={proSortField}
                onChange={(e) => handleSort(e.target.value)}
                className="bg-slate-900 border border-white/10 rounded-lg px-2.5 py-1 text-xs text-white focus:outline-none focus:border-gold/50 cursor-pointer"
              >
                <option value="total">Total Collection</option>
                <option value="average">Monthly Average</option>
                <option value="name">PRO Name</option>
                <option value="rank">Rank</option>
              </select>
              <button
                onClick={() => setProSortAsc(!proSortAsc)}
                className="p-1.5 bg-slate-900 border border-white/10 rounded-lg text-gray-300 hover:text-white cursor-pointer"
                title={proSortAsc ? 'Ascending' : 'Descending'}
              >
                <ArrowUpDown className="w-3.5 h-3.5 text-gold" />
              </button>
            </div>

            <div className="flex items-center gap-1.5 text-xs">
              <span className="text-gray-400">Show:</span>
              <select
                value={proPageSize}
                onChange={(e) => { setProPageSize(Number(e.target.value)); setProPage(1); }}
                className="bg-slate-900 border border-white/10 rounded-lg px-2 py-1 text-xs text-white focus:outline-none focus:border-gold/50 cursor-pointer"
              >
                <option value={10}>10</option>
                <option value={15}>15</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>All</option>
              </select>
            </div>
          </div>
        </div>

        {/* ── Month-Wise Table ── */}
        <div className="relative overflow-x-auto rounded-xl border border-white/10 bg-[#070b16]">
          {proLoading ? (
            <div className="flex items-center justify-center p-12">
              <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-gold" />
            </div>
          ) : filteredProRows.length === 0 ? (
            <div className="text-center p-12 text-gray-400 text-sm">
              No PRO collection records found matching your filters.
            </div>
          ) : (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-[#0f172a] text-gray-300 uppercase text-[11px] font-bold border-b border-white/10">
                  <th className="py-3 px-3 text-center w-12 sticky left-0 z-20 bg-[#0f172a] border-r border-white/10 shadow-[2px_0_5px_rgba(0,0,0,0.3)]">
                    #
                  </th>
                  <th className="py-3 px-4 min-w-[200px] sticky left-12 z-20 bg-[#0f172a] border-r border-white/10 shadow-[2px_0_5px_rgba(0,0,0,0.3)]">
                    PRO Officer
                  </th>
                  {months.map(m => (
                    <th key={m} className="py-3 px-3 text-right min-w-[95px] border-r border-white/5">
                      {m.length > 8 && !m.includes("'") ? m.substring(0, 3) : m}
                    </th>
                  ))}
                  <th className="py-3 px-4 text-right min-w-[130px] text-gold font-extrabold border-r border-white/10 bg-gold/5">
                    Total Collection
                  </th>
                  <th className="py-3 px-4 text-right min-w-[120px] text-emerald-400 font-extrabold bg-emerald-500/5">
                    Monthly Avg
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {paginatedProRows.map((row) => (
                  <tr key={row.proId} className="hover:bg-white/[0.03] transition-colors group">
                    <td className="py-2.5 px-3 text-center text-gray-400 font-semibold sticky left-0 z-10 bg-[#070b16] group-hover:bg-[#0c1326] border-r border-white/10 shadow-[2px_0_5px_rgba(0,0,0,0.3)]">
                      {row.rank}
                    </td>
                    <td className="py-2.5 px-4 sticky left-12 z-10 bg-[#070b16] group-hover:bg-[#0c1326] border-r border-white/10 shadow-[2px_0_5px_rgba(0,0,0,0.3)]">
                      <div className="font-bold text-white group-hover:text-gold transition-colors truncate max-w-[180px]">
                        {row.name}
                      </div>
                      <div className="text-[10px] text-gray-400 truncate max-w-[180px]">
                        {row.area} {row.status === 'inactive' && <span className="text-rose-400 font-semibold ml-1">(Inactive)</span>}
                      </div>
                    </td>
                    {months.map(m => {
                      const val = row.monthlyAmounts[m] || 0;
                      return (
                        <td
                          key={m}
                          className={`py-2.5 px-3 text-right border-r border-white/5 ${
                            val > 0 ? 'text-gray-200 font-semibold' : 'text-gray-600 font-normal'
                          }`}
                        >
                          {val > 0 ? `₹${val.toLocaleString('en-IN')}` : '—'}
                        </td>
                      );
                    })}
                    <td className="py-2.5 px-4 text-right font-extrabold text-gold bg-gold/[0.02] border-r border-white/10">
                      ₹{row.total.toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 px-4 text-right font-bold text-emerald-400 bg-emerald-500/[0.02]">
                      ₹{row.average.toLocaleString('en-IN')}<span className="text-[9px] text-gray-500 block font-normal">/mo</span>
                    </td>
                  </tr>
                ))}
              </tbody>
              {/* Grand Totals Footer */}
              <tfoot>
                <tr className="bg-[#0c1529] font-extrabold text-white border-t-2 border-white/20">
                  <td className="py-3 px-3 text-center text-gold sticky left-0 z-20 bg-[#0c1529] border-r border-white/10">
                    Σ
                  </td>
                  <td className="py-3 px-4 sticky left-12 z-20 bg-[#0c1529] border-r border-white/10 uppercase tracking-wider text-xs">
                    MONTHLY TOTALS ({filteredProRows.length} PROs)
                  </td>
                  {months.map(m => {
                    const mTotal = filteredProRows.reduce((sum, r) => sum + (r.monthlyAmounts[m] || 0), 0);
                    return (
                      <td key={m} className="py-3 px-3 text-right border-r border-white/5 text-gray-200 font-bold">
                        {mTotal > 0 ? `₹${mTotal.toLocaleString('en-IN')}` : '—'}
                      </td>
                    );
                  })}
                  <td className="py-3 px-4 text-right text-gold text-sm font-extrabold bg-gold/10 border-r border-white/10">
                    ₹{filteredProRows.reduce((sum, r) => sum + (r.total || 0), 0).toLocaleString('en-IN')}
                  </td>
                  <td className="py-3 px-4 text-right text-emerald-400 text-sm font-extrabold bg-emerald-500/10">
                    ₹{(proReport?.grandAverage || Math.round(filteredProRows.reduce((sum, r) => sum + (r.total || 0), 0) / Math.max(1, months.length))).toLocaleString('en-IN')}
                    <span className="text-[9px] text-gray-400 block font-normal">/mo avg</span>
                  </td>
                </tr>
              </tfoot>
            </table>
          )}
        </div>

        {/* Pagination Footer */}
        {filteredProRows.length > proPageSize && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-gray-400 pt-2">
            <span>
              Showing {(proPage - 1) * proPageSize + 1} to {Math.min(proPage * proPageSize, filteredProRows.length)} of {filteredProRows.length} PROs
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setProPage(p => Math.max(1, p - 1))}
                disabled={proPage === 1}
                className="p-1.5 bg-slate-900 border border-white/10 rounded-lg text-gray-300 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-3 py-1 font-bold text-white bg-slate-900 border border-white/10 rounded-lg">
                Page {proPage} of {totalPages}
              </span>
              <button
                onClick={() => setProPage(p => Math.min(totalPages, p + 1))}
                disabled={proPage === totalPages}
                className="p-1.5 bg-slate-900 border border-white/10 rounded-lg text-gray-300 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default Analytics;
